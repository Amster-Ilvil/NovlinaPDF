// Local-only EPUB octet reader and ordinary omission repair.
const XHTML='http://www.w3.org/1999/xhtml', OPF='http://www.idpf.org/2007/opf';
const CONTAINER='urn:oasis:names:tc:opendocument:xmlns:container', DC='http://purl.org/dc/elements/1.1/';
const MIME='application/epub+zip';
const MB=1024*1024, LIMIT=96*MB, MAX_ENTRY=16*MB, MAX_XML=4*MB;
const utf8=new TextDecoder('utf-8',{fatal:true});
const enc=new TextEncoder();
const crcTable=Uint32Array.from({length:256},(_,i)=>{for(let j=0;j<8;j++)i=(i>>>1)^((i&1)?0xedb88320:0);return i>>>0});
const crc=b=>{let n=-1;for(const c of b)n=crcTable[(n^c)&255]^(n>>>8);return (n^-1)>>>0};
const fail=msg=>{throw new Error(msg)};
const nodes=(el,n,ns)=>[...el.getElementsByTagNameNS(ns,n)];
const kids=(el,n)=>[...el.children].filter(c=>c.namespaceURI===XHTML&&c.localName===n);
const textOf=n=>n?.textContent?.trim()??'';
const elementText=n=>[...n.childNodes].map(c=>c.nodeType===3||c.nodeType===4?c.nodeValue:c.nodeType===1?(c.localName==='br'?'\n':elementText(c)):'').join('');
const pathOK=s=>s.length>0&&!s.startsWith('/')&&!/[\\:%\u0000-\u001f\u007f]/u.test(s)&&s.split('/').every(i=>i&&i!=='.'&&i!=='..');
function relative(base,href){
  let h;try{h=decodeURIComponent(href)}catch{fail('EPUB 的路径编码无效')};
  if(/[?#]/u.test(h)||!pathOK(h))fail('EPUB 含外部或不支持的文件路径');
  return base.slice(0,base.lastIndexOf('/')+1)+h;
}
function parse(bytes){
  if(bytes.length>MAX_XML)fail('EPUB 的 XML 文件超出本地解析上限');
  let s=utf8.decode(bytes);
  // Strip only the simple EPUB XHTML doctype. Never allow internal or external entity declarations.
  s=s.replace(/<!DOCTYPE\s+html\s*>/ig,'');
  if(/<!DOCTYPE|<!ENTITY/i.test(s))fail('不支持含外部实体声明的 EPUB');
  const d=new DOMParser().parseFromString(s,'application/xml');
  if(d.querySelector('parsererror'))fail('EPUB 的 XML 格式无效');
  return d;
}

export function readZip(buffer){
  const b=new Uint8Array(buffer), d=new DataView(buffer);
  if(b.length<22||b.length>LIMIT)fail('EPUB 大小不在支持范围内');
  const u16=i=>d.getUint16(i,true),u32=i=>d.getUint32(i,true);
  let end=b.length-22;
  while(end>=Math.max(0,b.length-65557)){
    if(u32(end)===0x06054b50&&end+22+u16(end+20)===b.length)break;
    end--;
  }
  if(end<0||end< b.length-65557||u32(end)!==0x06054b50)fail('找不到 EPUB 文件目录');
  const count=u16(end+10), stop=u32(end+16)+u32(end+12);
  if(!count||count>4096||stop!==end||u16(end+4)||u16(end+6)||count!==u16(end+8))fail('不支持分卷、ZIP64 或损坏的 EPUB');
  const map=new Map(), ranges=[];
  let i=u32(end+16), expanded=0;
  for(let n=0;n<count;n++){
    if(i+46>stop||u32(i)!==0x02014b50)fail('EPUB 文件目录无效');
    const flags=u16(i+8), method=u16(i+10), checksum=u32(i+16), packed=u32(i+20), size=u32(i+24);
    const len=u16(i+28), extra=u16(i+30), comment=u16(i+32), off=u32(i+42), start=i+46;
    if(!len||start+len+extra+comment>stop||u16(i+34)!==0||flags&0x2041||![0,8].includes(method))fail('不支持加密或未知压缩方式');
    const name=utf8.decode(b.subarray(start,start+len)), dir=name.endsWith('/');
    if(!pathOK(dir?name.slice(0,-1):name)||map.has(name)||off+30>u32(end+16)||u32(off)!==0x04034b50)fail('EPUB 内文件路径或文件头无效');
    const from=off+30+u16(off+26)+u16(off+28), to=from+packed;
    if(from>u32(end+16)||to>u32(end+16)||u16(off+8)!==method||u16(off+6)!==flags||
        utf8.decode(b.subarray(off+30,off+30+u16(off+26)))!==name||
        size>MAX_ENTRY||(!method&&packed!==size))fail('EPUB 单项大小或文件头无效');
    expanded+=size;
    if(expanded>LIMIT)fail('EPUB 解包总量超过上限');
    map.set(name,{from,to,size,method,checksum,dir});ranges.push([off,to]);i=start+len+extra+comment;
  }
  ranges.sort((a,b)=>a[0]-b[0]);
  if(i!==stop||ranges.some((r,n)=>n&&r[0]<ranges[n-1][1]))fail('EPUB 文件目录有重叠或多余数据');
  return {
    names:[...map.keys()].filter(k=>!map.get(k).dir),
    async get(name){
      const e=map.get(name);
      if(!e||e.dir)fail('EPUB 缺少清单中引用的文件');
      let raw;
      if(e.method===0)raw=b.subarray(e.from,e.to);
      else {
        if(typeof DecompressionStream!=='function')fail('当前浏览器不支持本地 ZIP 解压');
        const r=new Blob([b.subarray(e.from,e.to)]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
        raw=new Uint8Array(e.size);let p=0;
        try{for(;;){const {done,value}=await r.read();if(done)break;
          if(p+value.length>e.size)fail('EPUB 实际解包大小超出声明');
          raw.set(value,p);p+=value.length;}
          if(p!==e.size)fail('EPUB 解包长度不符');
        }finally{await r.cancel().catch(()=>{});r.releaseLock();}
      }
      if(crc(raw)!==e.checksum)fail('EPUB 内文件校验失败');
      return raw;
    }
  };
}

async function inspect(zip){
  if(zip.names.includes('META-INF/encryption.xml'))fail('本工具不处理带加密或 DRM 的 EPUB');
  if(utf8.decode(await zip.get('mimetype'))!==MIME)fail('请选择有效的 EPUB');
  const c=parse(await zip.get('META-INF/container.xml'));
  const rootfile=nodes(c,'rootfile',CONTAINER)[0]?.getAttribute('full-path');
  if(!rootfile||!pathOK(rootfile))fail('EPUB 无法定位书籍目录');
  const m=parse(await zip.get(rootfile));
  const uid=m.documentElement.getAttribute('unique-identifier');
  const id=nodes(m,'identifier',DC).find(n=>n.getAttribute('id')===uid);
  const raw=textOf(id);
  if(!raw)fail('EPUB 缺少可核对的主书籍标识');
  const ident=raw.match(/^(?:urn:)?syosetu[.:](n\d+[a-z]+)(?::(?:zh-hans|zh-cn))?$/i)?.[1]?.toLowerCase()??raw;
  const entryNodes=nodes(m,'item',OPF);
  if(entryNodes.some(n=>/(?:^|\s)(?:scripted|remote-resources)(?:\s|$)/u.test(n.getAttribute('properties')??'')))fail('不处理声明包含脚本或远程资源的 EPUB');
  const items=new Map(entryNodes.map(n=>[n.getAttribute('id'),n]));
  if(items.size!==entryNodes.length)fail('EPUB 清单有重复 ID');
  const chapters=nodes(m,'itemref',OPF).map(n=>{
    const item=items.get(n.getAttribute('idref'));
    if(!item||item.getAttribute('media-type')!=='application/xhtml+xml')fail('EPUB 的正文目录不是完整 XHTML 顺序');
    return relative(rootfile,item.getAttribute('href')??'');
  });
  if(!chapters.length||chapters.length>1500||new Set(chapters).size!==chapters.length)fail('EPUB 目录为空或存在重复正文');
  return {ident,title:textOf(nodes(m,'title',DC)[0])||'书稿',chapters};
}

const PID=/^E(\d{3,5})-P(\d{4,6})$/u;
const ORDINARY=new Set(['普通漏段','导出漏段','排版漏段','排版丢段','ordinary omission']);
const gapHeading=/^(?:(?:二[、.]|2[、.])\s*)?(?:缺口|未收入缺口)(?:[（(:：]|$)/u;
const nextHeading=/^(?:[三四五六七八九][、.]|[3-9][、.]|原附件仅有|原文插图|其他说明)/u;
export function parseGapList(input){
  const result=new Map();
  let inside=false, seen=false;
  for(const raw of input.replace(/^\uFEFF/u,'').split(/\r?\n/u)){
    const line=raw.trim();
    if(gapHeading.test(line)){inside=true;seen=true;continue;}
    if(nextHeading.test(line)){inside=false;continue;}
    if(!inside||!line.includes('\t'))continue;
    const cells=line.split('\t').map(x=>x.trim()), ids=cells.filter(x=>PID.test(x));
    if(!ids.length&&!cells.some(c=>/\bE\d+-P\d+\b/u.test(c)))continue;
    if(ids.length!==1||result.has(ids[0]))fail('缺口清单存在重复或不明确的段号');
    result.set(ids[0],ORDINARY.has(cells.at(-1).toLowerCase()));
    if(result.size>5000)fail('缺口清单过大，请拆分');
  }
  if(!seen)fail('请使用含“缺口”小节的缺口清单');
  return result;
}
const chapterNum=(path,donor)=>Number(path.split('/').at(-1)?.match(donor?/^(?:episode|e)0*(\d+)\.xhtml$/i:/^e0*(\d+)\.xhtml$/i)?.[1]??0);
const bodyOf=d=>nodes(d,'body',XHTML)[0]??fail('正文缺少 XHTML body');
const lang=n=>(n.getAttributeNS('http://www.w3.org/XML/1998/namespace','lang')||n.getAttribute('lang')||'').toLowerCase();
function pairOld(doc){
  const p=kids(bodyOf(doc),'p'), out=[];
  let old=null;
  for(const node of p){
    if(!textOf(node))continue;
    if(/^ja(?:-|$)/.test(lang(node))){out.push(old);old=null;}
    else if(old===null)old=node;
    else fail('双语 EPUB 中存在无法定位的连续旧译段落');
  }
  if(old!==null)fail('双语 EPUB 中存在无对应日文的末段');
  return out;
}
const key=n=>Number(n.match(PID)?.[2]);
const matchesChapter=(s,n)=>PID.test(s)&&key(s)>0&&s==='E'+String(n).padStart(3,'0')+'-P'+String(key(s)).padStart(4,'0');
export async function prepareRepair(source,target,list){
  const declarations=parseGapList(list), src=readZip(source), dst=readZip(target);
  const [s,t]=await Promise.all([inspect(src),inspect(dst)]);
  if(s.ident!==t.ident||s.chapters.length!==t.chapters.length)fail('两份 EPUB 书籍标识或目录数量不一致，未执行回填');
  const rows=[], docs=new Map(), expected=new Set();
  for(const [id,allowed] of declarations){
    const n=Number(id.match(PID)[1]);
    if(n<1||n>t.chapters.length||!matchesChapter(id,n))fail('缺口清单的章节不在 EPUB 范围内');
    if(!allowed)rows.push({id,state:'excluded'});
    else expected.add(n);
  }
  for(let n=1;n<=t.chapters.length;n++){
    const a=s.chapters[n-1], b=t.chapters[n-1];
    if(chapterNum(a,true)!==n||chapterNum(b,false)!==n)fail('目录顺序与原章节编号不一致；不会按位置猜测');
    if(!expected.has(n))continue;
    const sd=parse(await src.get(a)), td=parse(await dst.get(b)), body=bodyOf(td), old=pairOld(sd);
    const ps=kids(body,'p');
    if(!ps.length)fail('缺少可确认的目标段落锚点');
    const sources=new Map();
    let prev=0;
    for(const p of ps){
      if(!matchesChapter(p.id,n)||key(p.id)<=prev||key(p.id)>old.length)fail('目标段号缺失、重复、乱序或超出范围');
      prev=key(p.id);sources.set(prev,p);
    }
    docs.set(n,{td,body,ps,path:b});
    for(const [id,allowed] of declarations)if(allowed&&matchesChapter(id,n)){
      const p=key(id);
      if(sources.has(p)){rows.push({id,state:'existing'});continue;}
      const origin=old[p-1];
      if(!origin||origin.querySelector('img, svg, audio, video')||origin.textContent.length>24000){
        rows.push({id,state:'unavailable'});continue;
      }
      const value=elementText(origin).trim();
      if(!value||/[ぁ-ヿ]/u.test(value)){rows.push({id,state:'unavailable'});continue;}
      rows.push({id,state:'candidate',text:value,chapter:n,number:p});
    }
  }
  for(const [id,allowed] of declarations)if(allowed&&!rows.some(r=>r.id===id))fail('缺口段号无效');
  rows.sort((a,b)=>Number(a.id.match(PID)[1])-Number(b.id.match(PID)[1])||key(a.id)-key(b.id));
  return {rows,docs,target:dst,book:t};
}

export async function exportRepair(plan, chosen, pack){
  const pending=plan.rows.filter(r=>chosen.has(r.id)&&r.state==='candidate');
  if(!pending.length||pending.length!==chosen.size)fail('未选中可回填的普通漏段');
  const byChap=new Map();
  for(const r of pending){
    const a=byChap.get(r.chapter)??[];a.push(r);byChap.set(r.chapter,a);
  }
  const replacements=new Map(), serializer=new XMLSerializer();
  for(const [ch,rs] of byChap){
    const f=plan.docs.get(ch), td=f.td.cloneNode(true), body=bodyOf(td);
    for(const r of rs.sort((a,b)=>a.number-b.number)){
      const ps=kids(body,'p'), after=ps.find(p=>key(p.id)>r.number);
      const p=td.createElementNS(XHTML,'p');p.setAttribute('id',r.id);
      r.text.split('\n').forEach((line,i)=>{if(i)p.append(td.createElementNS(XHTML,'br'));p.append(td.createTextNode(line));});
      if(after)body.insertBefore(p,after);
      else ps.at(-1).after(p);
    }
    replacements.set(f.path,enc.encode(serializer.serializeToString(td)));
  }
  const txt=[], expected=new Map(pending.map(r=>[r.id,r.text]));
  for(const path of plan.book.chapters){
    const body=bodyOf(parse(replacements.get(path)??await plan.target.get(path)));
    if(txt.length)txt.push('');
    for(const el of body.children){
      if(el.namespaceURI!==XHTML||![/^h[1-6]$/u,/^p$/u].some(rx=>rx.test(el.localName)))continue;
      const value=elementText(el);
      if(expected.has(el.id)){
        if(value!==expected.get(el.id))fail('校验 TXT 正文时发现段落错位');
        expected.delete(el.id);
      }
      txt.push(value);
      if(/^h[1-6]$/u.test(el.localName))txt.push('');
    }
  }
  if(expected.size)fail('导出前核对发现漏段');
  const files=[['mimetype',MIME]];
  for(const name of plan.target.names)if(name!=='mimetype')files.push([name,replacements.get(name)??await plan.target.get(name)]);
  const epub=await pack(files,{compress:true});
  const safe=plan.book.title.normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/gu,'＿').replace(/\s+/gu,' ').trim().slice(0,90)||'书稿';
  return {epub,txt:new Blob([txt.join('\n')+'\n'],{type:'text/plain;charset=utf-8'}),base:safe+'（回填副本）·中文重译'};
}
