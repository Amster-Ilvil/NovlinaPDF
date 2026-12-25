// Local-only EPUB octet reader, ordinary omission repair, and generalized missing-paragraph backfill.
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

const BACKFILL_PID=/^(?:V(\d+)-)?E(\d{2,5})-P(\d{3,6})$/u;
const BACKFILL_TID=/^(?:V(\d+)-)?E(\d{2,5})-TITLE$/u;
const CHECK_ID=/^(?:V\d+-)?E\d{2,5}-(?:P\d{3,6}|TITLE)$/u;
const EMBEDDED_PID=/(?:V\d+-)?E\d{2,5}-P\d{3,6}/u;
const BODY_PH=/^[\s]*[〔【\[(（]\s*(?:译文|正文|原文(?:段落|此段)?|此段|段落)?(?:缺口|未译|未重译|漏段|缺失)[^〕】\])）]{0,45}[〕】\])）][\s]*$/u;
const TITLE_GAP_WORD='(?:分[段部])?(?:原?标题(?:内容)?缺口|原题缺口|标题缺失|缺失标题|未译标题|待补译标题|旧译标题保留|缺口|TITLE_GAP|MISSING_TITLE)';
const TITLE_PH=new RegExp('(?:（【标题缺口】|【'+TITLE_GAP_WORD+'[^】]{0,40}】|\\['+TITLE_GAP_WORD+'[^\\]]{0,40}\\]|〔'+TITLE_GAP_WORD+'[^〕]{0,40}〕|（'+TITLE_GAP_WORD+'[^）]{0,40}）|\\('+TITLE_GAP_WORD+'[^)]{0,40}\\))','u');
const TITLE_EMBEDDED_PID=/(?:V\d+-)?E\d{2,5}-P\d{3,6}/u;
const EP_FILE=/(?:episode|ep|e|ch|chapter)[_-]?0*(\d+)\.x?html?$/iu;
const FILLABLE=new Set(['正文缺口','标题缺口','缺口','译文缺口','未重译缺口','gap','缺口（未能完整重译）','缺口（未完整重译）','缺口（插入位置）','排除','普通漏段','排版漏段','导出漏段','排版丢段']);
const ID_HEADERS=new Set(['段号','稳定段号','段落号','段落编号','id','ID','编号']);
const KIND_HEADERS=new Set(['类型','类别','说明','处理状态','状态','kind','原因','最终处理']);
const KANA=/[\u3041-\u3096\u309d-\u309f\u30a1-\u30fa\u30fc-\u30ff]/u;
const KANA_G=/[\u3041-\u3096\u309d-\u309f\u30a1-\u30fa\u30fc-\u30ff]/gu;
const HAN_G=/[\u4e00-\u9fff]/gu;
const EDGE=/^[ \t\r\n\u3000\u00a0]+|[ \t\r\n\u3000\u00a0]+$/gu;
const XML_LANG='http://www.w3.org/XML/1998/namespace';
const HEADING=/^h[1-6]$/u;
const MARKUP=/\.(?:xhtml|html|htm|ncx)$/iu;
const META_NAME=/(?:nav|toc|cover|colophon|titlepage|caution|bookwalker|copyright|info)/u;
const clean=s=>String(s??'').replace(/\r/gu,'').replace(EDGE,'');
const xmlEsc=s=>String(s).replace(/&/gu,'&amp;').replace(/</gu,'&lt;').replace(/>/gu,'&gt;');
const padChapter=n=>String(n).padStart(3,'0');
const padPara=k=>String(k).padStart(4,'0');
const paraId=(n,k)=>'E'+padChapter(n)+'-P'+padPara(k);
const titleId=n=>'E'+padChapter(n)+'-TITLE';
const baseName=href=>String(href??'').split('/').at(-1)||'';
const isNavOrMeta=href=>META_NAME.test(baseName(href).toLowerCase());
const kanaCount=s=>(String(s??'').match(KANA_G)||[]).length;
const pidParts=id=>{
  const m=String(id??'').match(BACKFILL_PID);
  return m?{vol:m[1]?Number(m[1]):0,ep:Number(m[2]),p:Number(m[3]),epWidth:m[2].length,pWidth:m[3].length,volPrefix:m[1]?'V'+m[1]+'-':''}:null;
};
const tidParts=id=>{
  const m=String(id??'').match(BACKFILL_TID);
  return m?{vol:m[1]?Number(m[1]):0,ep:Number(m[2]),epWidth:m[2].length,volPrefix:m[1]?'V'+m[1]+'-':''}:null;
};
const formatPid=(meta,p)=> (meta.volPrefix||'')+'E'+String(meta.ep).padStart(meta.epWidth||3,'0')+'-P'+String(p).padStart(meta.pWidth||4,'0');
const formatTid=meta=>(meta.volPrefix||'')+'E'+String(meta.ep).padStart(meta.epWidth||3,'0')+'-TITLE';
const gapOrder=id=>{
  const t=tidParts(id); if(t)return [t.vol,t.ep,0];
  const p=pidParts(id); if(p)return [p.vol,p.ep,p.p];
  return [0,0,0];
};
const byGap=(a,b)=>{const A=gapOrder(a.id??a),B=gapOrder(b.id??b);return A[0]-B[0]||A[1]-B[1]||A[2]-B[2];};
const episodeFromName=href=>{
  const m=baseName(href).match(EP_FILE);
  return m?Number(m[1]):null;
};

export function inspectKana(text){
  const txt=String(text??'');
  if(!KANA.test(txt))return null;
  const han=(txt.match(HAN_G)||[]).length, kana=(txt.match(KANA_G)||[]).length;
  const total=kana+han, ratio=kana/Math.max(total,1);
  if((kana>=5&&ratio>=0.25)||(kana>=8&&han===0)||(kana>=4&&total<=8&&ratio>=0.5))
    return {level:'problem',reason:'donor text looks Japanese (kana)',han,kana};
  return {level:'warning',reason:'donor Chinese text keeps a short Japanese fragment (kana)',han,kana};
}

export function isBodyPlaceholder(text){return BODY_PH.test(String(text??'').trim());}
export function isTitlePlaceholder(text){return TITLE_PH.test(String(text??''));}

function titleMatch(text){
  const orig=String(text??'');
  const m=orig.match(TITLE_PH);
  return m?{text:m[0],index:m.index??orig.indexOf(m[0])}:null;
}

function numericTitlePrefix(text){
  const m=String(text??'').match(/^(第\s*0*\d+\s*[话章回节]|0*\d+[A-Za-z]?)([ \t\u3000]*)/u);
  if(!m)return null;
  const num=Number((m[1].match(/\d+/u)||[])[0]);
  return {raw:m[0],label:m[1],sep:m[2]||'',num:Number.isFinite(num)?num:null};
}

function smartMergeTitle(oldTitle,ph,donorTitle){
  const orig=String(oldTitle??'');
  const donor=String(donorTitle??'').trim();
  const at=ph?orig.indexOf(ph):-1;
  const before=at>=0?orig.slice(0,at):'';
  const pre=numericTitlePrefix(before);
  if(!pre)return donor;
  const don=numericTitlePrefix(donor);
  if(don||donor.startsWith(pre.label)||donor.startsWith(pre.raw.trim()))return donor;
  const sep=pre.sep||(orig.includes('\u3000')?'\u3000':' ');
  return pre.label+sep+donor;
}

export function resolveTitlePlaceholder(headingText,donorTitle){
  const orig=String(headingText??'').trim();
  const donor=String(donorTitle??'');
  const found=titleMatch(orig);
  const prefix=found?orig.slice(0,found.index):orig.split('〔标题缺口')[0];
  const newTitle=smartMergeTitle(orig,found?.text||'',donor);
  const replacement=newTitle.startsWith(prefix)?newTitle.slice(prefix.length):newTitle;
  return {prefix,newTitle,replacement,orig};
}

function isFillableKind(kind,kindKnown){
  if(!kindKnown)return true;
  const k=String(kind??'').trim();
  if(!k)return true;
  if(/保留/u.test(k))return false;
  if(FILLABLE.has(k)||FILLABLE.has(k.toLowerCase()))return true;
  return [...FILLABLE].some(f=>k.toLowerCase().includes(f.toLowerCase()));
}

function headerIndex(cells,names){
  return cells.findIndex(c=>names.has(c)||[...names].some(n=>c===n||c.includes(n)));
}

export function parseBackfillChecklist(input){
  const entries=[];
  const raw=String(input??'').replace(/^\uFEFF/u,'');
  const lines=raw.split(/\r?\n/u);
  let headerAt=-1, idCol=-1, kindCol=-1;
  for(const [i,line] of lines.entries()){
    if(!line.includes('\t'))continue;
    const cells=line.split('\t').map(x=>x.trim());
    if(cells.some(c=>CHECK_ID.test(c)||PID.test(c)||BACKFILL_TID.test(c)))continue;
    const foundId=headerIndex(cells,ID_HEADERS);
    if(foundId<0)continue;
    headerAt=i;idCol=foundId;kindCol=headerIndex(cells,KIND_HEADERS);
    break;
  }
  for(const [i,line] of lines.entries()){
    if(i<=headerAt||!line.includes('\t'))continue;
    const cells=line.split('\t').map(x=>x.trim());
    let id='', kind='', kindKnown=true;
    if(headerAt>=0){
      id=cells[idCol]||'';
      if(!CHECK_ID.test(id)){
        const ids=cells.filter(c=>CHECK_ID.test(c));
        if(ids.length!==1)continue;
        id=ids[0];
      }
      if(kindCol>=0)kind=cells[kindCol]||'';
      else{kindKnown=false;kind=cells.at(-1)===id?'':(cells.at(-1)||'');if(kind&&kind!==id)kindKnown=true;}
    }else{
      const ids=cells.filter(c=>CHECK_ID.test(c));
      if(!ids.length)continue;
      if(ids.length!==1)fail('清单第 '+(i+1)+' 行段号不明确');
      id=ids[0];
      kind=cells.at(-1);
      if(kind===id){kind='';kindKnown=false;}
    }
    if(!CHECK_ID.test(id))continue;
    entries.push({line:i+1,id,kind,title:cells[0],fillable:isFillableKind(kind,kindKnown)});
    if(entries.length>20000)fail('缺口清单过大，请拆分');
  }
  const ids=entries.map(e=>e.id);
  if(new Set(ids).size!==ids.length)fail('清单存在重复段号');
  return entries;
}

export function detectRepairMode(listText){
  if(listText==null||!String(listText).trim())return 'auto';
  const text=String(listText);
  if(/(?:V\d+-)?E\d{2,5}-TITLE/u.test(text)||/(?:正文缺口|标题缺口|译文缺口|未重译缺口)/u.test(text))return 'checklist';
  try{parseGapList(text);return 'legacy';}catch{}
  return 'checklist';
}

export function alignChapters(targetSpine,donorSpine){
  const tSpine=[...targetSpine], dSpine=[...donorSpine];
  const dByBase=new Map(dSpine.map(h=>[baseName(h),h]));
  const tContent=tSpine.filter(h=>!isNavOrMeta(h));
  const dContent=dSpine.filter(h=>!isNavOrMeta(h));
  const exactHits=tContent.filter(h=>dByBase.has(baseName(h))).length;
  if(tContent.length&&exactHits>=Math.max(1,Math.trunc(tContent.length*0.8))){
    const mapping=new Map();
    for(const h of tSpine){const d=dByBase.get(baseName(h));if(d)mapping.set(h,d);}
    return {mapping,strategy:'exact_basename',warning:null};
  }
  if(tContent.length===dContent.length&&tContent.length>0){
    return {mapping:new Map(tContent.map((h,i)=>[h,dContent[i]])),strategy:'spine_1to1',warning:null};
  }
  const tEp=new Map(), dEp=new Map();
  for(const h of tContent){const n=episodeFromName(h);if(n)tEp.set(n,h);}
  for(const h of dContent){const n=episodeFromName(h);if(n)dEp.set(n,h);}
  if(tEp.size&&dEp.size){
    const ratio=Math.min(tEp.size,dEp.size)/Math.max(tEp.size,dEp.size);
    if(ratio>=0.9){
      const mapping=new Map();
      for(const [ep,h] of tEp)if(dEp.has(ep))mapping.set(h,dEp.get(ep));
      return {mapping,strategy:'episode_num',warning:null};
    }
  }
  return {mapping:new Map(),strategy:'mismatch',warning:'chapter_count_mismatch:target='+tContent.length+',donor='+dContent.length};
}

function richText(el){
  let out='';
  const walk=n=>{
    if(n.nodeType===3||n.nodeType===4)out+=n.nodeValue;
    else if(n.nodeType===1){
      if(n.localName==='br')out+='\n';
      else if(n.localName!=='rt'&&n.localName!=='rp')for(const c of n.childNodes)walk(c);
    }
  };
  if(el)for(const c of el.childNodes)walk(c);
  return out;
}
const langOf=n=>(n.getAttributeNS(XML_LANG,'lang')||n.getAttribute('lang')||'').toLowerCase();
const isJa=n=>langOf(n).startsWith('ja');
const localHeads=body=>[...body.children].filter(h=>h.namespaceURI===XHTML&&HEADING.test(h.localName));
function pickChineseTitle(heads){
  if(!heads.length)return null;
  const zh=heads.filter(h=>langOf(h).startsWith('zh'));
  if(zh.length)return clean(richText(zh.at(-1)));
  const texts=heads.map(h=>clean(richText(h))).filter(Boolean);
  if(texts.length>=2){
    const k0=kanaCount(texts[0]), k1=kanaCount(texts[1]);
    if(k0===0&&k1>0)return texts[0];
    if(k1===0&&k0>0)return texts[1];
    return k0<=k1?texts[0]:texts[1];
  }
  const nonja=heads.filter(h=>!isJa(h)&&!KANA.test(richText(h)));
  if(heads.length>1&&nonja.length)return clean(richText(nonja.at(-1)));
  const h0=clean(richText(heads.length===1?heads[0]:(nonja.at(-1)||heads.at(-1))));
  if(h0.includes('\n')){
    const lines=h0.split('\n').map(s=>s.trim()).filter(Boolean);
    lines.sort((a,b)=>kanaCount(a)-kanaCount(b));
    return lines[0]||h0;
  }
  return h0;
}
function isNavDoc(doc){
  const body=nodes(doc,'body',XHTML)[0];
  return !body||nodes(body,'nav',XHTML).length>0;
}
function pairLangDonor(href,ps){
  const paras=[];
  let pending=null;
  for(const p of ps){
    const t=richText(p);
    if(isJa(p)){paras.push(pending==null?null:clean(richText(pending)));pending=null;}
    else if(t.replace(EDGE,'')){
      if(pending!=null)fail(href+'：连续两个非日文段落，无法配对');
      pending=p;
    }
  }
  if(pending!=null)fail(href+'：末尾中文段落没有对应日文');
  return paras;
}
export function detectDonorMode(nonEmpty){
  const n=nonEmpty.length;
  if(!n)return {mode:'empty',paras:[]};
  const even=nonEmpty.filter((_,i)=>i%2===0), odd=nonEmpty.filter((_,i)=>i%2===1);
  const evenKana=even.filter(s=>kanaCount(s)>=2).length, oddKana=odd.filter(s=>kanaCount(s)>=2).length;
  const looksJp=paras=>paras.filter(s=>kanaCount(s)>=2).length>=Math.max(1,Math.trunc(paras.length*0.5));
  if(n>=2&&(
    (oddKana>=Math.max(2,Math.trunc(odd.length*0.25))&&evenKana<=Math.max(1,Math.trunc(oddKana*0.35)))||
    (evenKana>=Math.max(2,Math.trunc(even.length*0.25))&&oddKana<=Math.max(1,Math.trunc(evenKana*0.35)))
  )){
    const picked=evenKana<=oddKana?{mode:'paired_zh_jp',paras:even}:{mode:'paired_jp_zh',paras:odd};
    return looksJp(picked.paras)?{mode:'jp_only',paras:nonEmpty}:picked;
  }
  if(evenKana+oddKana>=Math.max(3,Math.trunc(n*0.5)))return {mode:'jp_only',paras:nonEmpty};
  if(n%2===0&&evenKana!==oddKana){
    const picked=evenKana<oddKana?{mode:'paired_zh_jp',paras:even}:{mode:'paired_jp_zh',paras:odd};
    return looksJp(picked.paras)?{mode:'jp_only',paras:nonEmpty}:picked;
  }
  return {mode:'zh_only',paras:nonEmpty};
}
function extractDonorChapter(href,doc){
  const body=bodyOf(doc), title=pickChineseTitle(localHeads(body))||clean(richText(nodes(doc,'title',XHTML)[0]||doc.getElementsByTagName('title')[0]));
  const ps=nodes(body,'p',XHTML), hasJa=ps.some(isJa);
  if(hasJa)return {href,title,paras:pairLangDonor(href,ps),mode:'paired_zh_jp'};
  const nonEmpty=[];
  for(const p of ps)if(richText(p).replace(EDGE,''))nonEmpty.push(clean(richText(p)));
  return {href,title,...detectDonorMode(nonEmpty)};
}

async function inspectBackfill(zip){
  if(zip.names.includes('META-INF/encryption.xml'))fail('本工具不处理带加密或 DRM 的 EPUB');
  if(utf8.decode(await zip.get('mimetype'))!==MIME)fail('请选择有效的 EPUB');
  const c=parse(await zip.get('META-INF/container.xml'));
  const rootfile=nodes(c,'rootfile',CONTAINER)[0]?.getAttribute('full-path');
  if(!rootfile||!pathOK(rootfile))fail('EPUB 无法定位书籍目录');
  const m=parse(await zip.get(rootfile));
  const entryNodes=nodes(m,'item',OPF);
  if(entryNodes.some(n=>/(?:^|\s)(?:scripted|remote-resources)(?:\s|$)/u.test(n.getAttribute('properties')??'')))fail('不处理声明包含脚本或远程资源的 EPUB');
  const items=new Map(entryNodes.map(n=>[n.getAttribute('id'),n]));
  if(items.size!==entryNodes.length)fail('EPUB 清单有重复 ID');
  const manifest=[];
  let navHref=null, ncxHref=null;
  for(const item of items.values()){
    const href=item.getAttribute('href')??'';
    if(!href)continue;
    const resolved=relative(rootfile,href);
    manifest.push(resolved);
    const props=item.getAttribute('properties')??'';
    const media=item.getAttribute('media-type')??'';
    if(/(?:^|\s)nav(?:\s|$)/u.test(props))navHref=resolved;
    if(media==='application/x-dtbncx+xml')ncxHref=resolved;
  }
  const chapters=[], spine=[], docs=new Map();
  for(const n of nodes(m,'itemref',OPF)){
    const item=items.get(n.getAttribute('idref'));
    if(!item)fail('EPUB 的正文目录不是完整 XHTML 顺序');
    const media=item.getAttribute('media-type')??'';
    const href=relative(rootfile,item.getAttribute('href')??'');
    if(media!=='application/xhtml+xml'&&!/\.(?:xhtml|html|htm)$/iu.test(href))fail('EPUB 的正文目录不是完整 XHTML 顺序');
    spine.push(href);
    const doc=parse(await zip.get(href));
    docs.set(href,doc);
    if(/(?:^|\s)nav(?:\s|$)/u.test(item.getAttribute('properties')??''))continue;
    if(isNavDoc(doc))continue;
    chapters.push({href,doc});
  }
  if(!chapters.length||chapters.length>1500||new Set(chapters.map(c=>c.href)).size!==chapters.length)fail('EPUB 目录为空或存在重复正文');
  return {title:textOf(nodes(m,'title',DC)[0])||'书稿',chapters,spine,docs,manifest,rootfile,navHref,ncxHref};
}

function classList(el){return (el.getAttribute('class')||'').split(/\s+/u).filter(Boolean);}
function chapterMetaFromDoc(doc,href,fallbackEp){
  const meta={vol:0,ep:fallbackEp||1,epWidth:3,pWidth:4,volPrefix:'',headingHasP1:false,usesPids:false};
  for(const el of bodyOf(doc).getElementsByTagName('*')){
    if(el.namespaceURI!==XHTML)continue;
    const id=el.getAttribute('id')||'';
    const p=pidParts(id), t=tidParts(id);
    if(p){
      meta.usesPids=true;meta.ep=p.ep;meta.epWidth=p.epWidth;meta.pWidth=p.pWidth;
      if(p.vol){meta.vol=p.vol;meta.volPrefix=p.volPrefix;}
    }else if(t){
      meta.ep=t.ep;meta.epWidth=t.epWidth;
      if(t.vol){meta.vol=t.vol;meta.volPrefix=t.volPrefix;}
    }
    if(HEADING.test(el.localName)&&/-P0*1$/u.test(id))meta.headingHasP1=true;
  }
  if(!meta.usesPids){
    const named=episodeFromName(href);
    if(named)meta.ep=named;
    else if(fallbackEp)meta.ep=fallbackEp;
  }
  return meta;
}

function indexTargetChapter(n,href,doc){
  const body=bodyOf(doc), paras=new Map(), ids=[], occupied=new Set();
  const meta=chapterMetaFromDoc(doc,href,n);
  let nonEmptyOrd=0;
  for(const p of nodes(body,'p',XHTML)){
    const pid=p.getAttribute('id')||'';
    const text=richText(p).trim();
    const cls=classList(p);
    const parts=pidParts(pid);
    if(parts){ids.push(parts.p);occupied.add(parts.p);}
    if(text)nonEmptyOrd++;
    const placeholder=!!(text&&BODY_PH.test(text));
    const emptyPid=!!(!text&&parts&&!cls.includes('blank'));
    if(!placeholder&&!emptyPid){
      if(parts)paras.set(pid,{chapter:n,href,text,placeholder:false,empty:false,pnum:parts.p,elId:pid,matchText:text});
      continue;
    }
    let pnum=parts?parts.p:null, id=parts?pid:'';
    if(!pnum&&placeholder){
      const emb=text.match(EMBEDDED_PID);
      if(emb){pnum=pidParts(emb[0])?.p??Number(emb[0].match(/P(\d+)$/u)?.[1]);id=emb[0];}
      else pnum=nonEmptyOrd;
    }
    if(!id)id=formatPid(meta,pnum||nonEmptyOrd||1);
    paras.set(id,{chapter:n,href,text,placeholder:true,empty:emptyPid,pnum,elId:pid,matchText:text,gapClass:cls.includes('gap')});
  }
  let title=null;
  const titleEl=nodes(doc,'title',XHTML)[0]||doc.getElementsByTagName('title')[0];
  const docTitle=titleEl?richText(titleEl):'';
  for(const h of body.getElementsByTagName('*')){
    if(h.namespaceURI===XHTML&&HEADING.test(h.localName)){
      const headingText=richText(h);
      const headingFound=titleMatch(headingText), titleFound=titleMatch(docTitle);
      const found=headingFound||titleFound;
      const text=headingFound?headingText:(titleFound?docTitle:headingText);
      const hid=h.getAttribute('id')||'';
      const tid=tidParts(hid)?hid:formatTid(meta);
      let pnum=null;
      if(found){
        const emb=found.text.match(TITLE_EMBEDDED_PID);
        if(emb)pnum=pidParts(emb[0])?.p??null;
      }
      title={id:tid,text,placeholder:found?found.text:null,href,pnum,orig:text,heading:headingText,docTitle};
      break;
    }
  }
  if(!title&&(titleMatch(docTitle)||docTitle)){
    const found=titleMatch(docTitle);
    title={id:formatTid(meta),text:docTitle,placeholder:found?found.text:null,href,pnum:null,orig:docTitle,heading:'',docTitle};
  }
  return {href,paras,ids,occupied,title,meta};
}

function considerDonorText(id,txt,problems,warnings,item){
  if(!txt){problems.push({id,reason:'donor has no Chinese text'});return false;}
  const guard=inspectKana(txt);
  if(guard?.level==='problem'){problems.push({id,reason:guard.reason,text:txt});return false;}
  if(guard?.level==='warning'){item.warning=guard.reason;warnings.push({id,text:txt});}
  return true;
}

export async function prepareBackfill(source,target,list=null,{mode}={}){
  const checklistText=list==null||list===''?null:String(list);
  const resolved=mode||(checklistText?'checklist':'auto');
  if(resolved==='checklist'&&!checklistText)fail('清单模式需要缺口清单');
  if(!['checklist','auto'].includes(resolved))fail('不支持的回填模式');
  const src=readZip(source), dst=readZip(target);
  const [donor,book]=await Promise.all([inspectBackfill(src),inspectBackfill(dst)]);
  const aligned=alignChapters(book.spine,donor.spine);
  if(aligned.strategy==='mismatch'||!aligned.mapping.size)fail((aligned.warning||'chapter_count_mismatch')+' 章节数不一致: donor '+donor.chapters.length+' vs target '+book.chapters.length);
  const dch=[], tch=[];
  book.chapters.forEach((ch,i)=>{
    const donorHref=aligned.mapping.get(ch.href);
    const donorDoc=donorHref?donor.docs.get(donorHref):null;
    if(!donorDoc){
      dch.push({href:donorHref||'',title:null,paras:[],mode:'empty'});
      tch.push(indexTargetChapter(i+1,ch.href,ch.doc));
      return;
    }
    dch.push(extractDonorChapter(donorHref,donorDoc));
    tch.push(indexTargetChapter(i+1,ch.href,ch.doc));
  });
  const tparas=new Map(), ttitles=new Map();
  tch.forEach((ch,i)=>{
    for(const [id,info] of ch.paras)tparas.set(id,info);
    if(ch.title)ttitles.set(ch.title.id,ch.title);
    else ttitles.set(formatTid(ch.meta),{id:formatTid(ch.meta),text:'',placeholder:null,href:ch.href,pnum:null,orig:''});
  });
  const bookUsesPids=tch.some(ch=>ch.meta.usesPids||ch.ids.length);
  const checklist=checklistText?parseBackfillChecklist(checklistText):null;
  const gaps=[], skipped=[], problems=[], warnings=[];
  if(resolved==='checklist'){
    for(const e of checklist){
      if(e.fillable)gaps.push(e.id);
      else skipped.push({id:e.id,reason:'not fillable: '+e.kind});
    }
  }else{
    for(const [pid,info] of tparas)if(info.placeholder)gaps.push(pid);
    for(const [tid,info] of ttitles)if(info.placeholder)gaps.push(tid);
    if(bookUsesPids)tch.forEach((ch,i)=>{
      const donorLen=dch[i].paras.length;
      if(!donorLen||dch[i].mode==='jp_only')return;
      const maxExisting=ch.ids.length?Math.max(...ch.ids):0;
      if(maxExisting>donorLen){
        problems.push({id:formatTid(ch.meta).replace(/-TITLE$/u,''),reason:'target_max_exceeds_donor'});
        return;
      }
      for(let k=1;k<=donorLen;k++){
        if(k===1&&ch.meta.headingHasP1)continue;
        const pid=formatPid(ch.meta,k);
        if(!ch.occupied.has(k)&&!gaps.includes(pid)&&!tparas.has(pid))gaps.push(pid);
      }
    });
  }
  const unique=[...new Set(gaps)].sort(byGap);
  const items=[];
  const chapterIndexByEp=new Map();
  tch.forEach((ch,i)=>chapterIndexByEp.set((ch.meta.vol||0)+':'+ch.meta.ep,i));
  const locate=id=>{
    const parts=tidParts(id)||pidParts(id);
    if(!parts)return -1;
    const key=(parts.vol||0)+':'+parts.ep;
    if(chapterIndexByEp.has(key))return chapterIndexByEp.get(key);
    if(parts.ep>=1&&parts.ep<=tch.length)return parts.ep-1;
    return -1;
  };
  for(const gid of unique){
    if(BACKFILL_TID.test(gid)||tidParts(gid)){
      const n=locate(gid);
      if(n<0||n>=dch.length){problems.push({id:gid,reason:'chapter out of range'});continue;}
      const info=ttitles.get(gid)||tch[n].title;
      if(info&&!info.placeholder&&!String(info.text).includes('缺口')){skipped.push({id:gid,reason:'title already present'});continue;}
      if(dch[n].mode==='jp_only'){problems.push({id:gid,reason:'donor_chapter_jp_only'});continue;}
      let txt=dch[n].title;
      if(info?.pnum&&info.pnum>=1&&info.pnum<=dch[n].paras.length)txt=dch[n].paras[info.pnum-1]||txt;
      const item={id:gid,chapter:n+1,state:'title',text:txt,href:book.chapters[n].href,placeholder:info?.placeholder||null,orig:info?.text||info?.orig||''};
      if(!considerDonorText(gid,txt,problems,warnings,item))continue;
      items.push(item);
    }else{
      const parts=pidParts(gid);
      if(!parts){problems.push({id:gid,reason:'invalid id'});continue;}
      const n=locate(gid);
      if(n<0||n>=dch.length){problems.push({id:gid,reason:'chapter out of range'});continue;}
      const info=tparas.get(gid);
      const k=info?.pnum||parts.p;
      if(k<1||k>dch[n].paras.length){problems.push({id:gid,reason:'paragraph out of donor range'});continue;}
      if(dch[n].mode==='jp_only'){problems.push({id:gid,reason:'donor_chapter_jp_only'});continue;}
      const txt=dch[n].paras[k-1];
      let state;
      if(!info)state='insert';
      else if(info.placeholder)state='replace-placeholder';
      else {skipped.push({id:gid,reason:'already translated'});continue;}
      const item={id:gid,chapter:n+1,number:k,state,text:txt,href:book.chapters[n].href,elId:info?.elId||'',matchText:info?.matchText||'',empty:!!info?.empty};
      if(!considerDonorText(gid,txt,problems,warnings,item))continue;
      items.push(item);
    }
  }
  items.sort(byGap);
  const byState={};
  for(const it of items)byState[it.state]=(byState[it.state]||0)+1;
  const kinds=checklist?checklist.reduce((acc,e)=>(acc[e.kind]=(acc[e.kind]||0)+1,acc),{}):null;
  return {
    mode:resolved,strategy:aligned.strategy,checklistEntries:checklist?checklist.length:null,checklistKinds:kinds,
    gapsConsidered:unique.length,items,skipped,problems,warnings,byState,
    donorChapters:dch,targetChapters:tch,target:dst,book:{title:book.title,chapters:book.chapters.map(c=>c.href),manifest:book.manifest,navHref:book.navHref,ncxHref:book.ncxHref,spine:book.spine}
  };
}

function setElementText(doc,el,text){
  while(el.firstChild)el.removeChild(el.firstChild);
  String(text??'').split('\n').forEach((line,i)=>{
    if(i)el.append(doc.createElementNS(XHTML,'br'));
    el.append(doc.createTextNode(line));
  });
}
function stripGapClass(el){
  const next=classList(el).filter(c=>c!=='gap');
  if(next.length)el.setAttribute('class',next.join(' '));
  else el.removeAttribute('class');
}
function findTargetParagraph(body,item){
  const ps=nodes(body,'p',XHTML);
  if(item.elId){
    const hit=ps.find(p=>p.getAttribute('id')===item.elId);
    if(hit)return hit;
  }
  const byId=ps.find(p=>p.getAttribute('id')===item.id);
  if(byId)return byId;
  if(item.matchText){
    const hits=ps.filter(p=>richText(p).trim()===item.matchText);
    if(hits.length===1)return hits[0];
  }
  return null;
}

function insertAbsentParagraphs(xhtml,inserts){
  const doc=parse(enc.encode(xhtml)), body=bodyOf(doc);
  for(const it of [...inserts].sort((a,b)=>a.number-b.number)){
    const ps=nodes(body,'p',XHTML).filter(p=>BACKFILL_PID.test(p.getAttribute('id')||''));
    const after=ps.find(p=>pidParts(p.getAttribute('id')).p>it.number);
    const before=ps.filter(p=>pidParts(p.getAttribute('id')).p<it.number);
    const tmpl=before.at(-1)||after;
    const cls=tmpl?.getAttribute('class');
    const node=doc.createElementNS(XHTML,'p');
    node.setAttribute('id',it.id);
    if(cls&&cls!=='blank'&&!classList(tmpl).includes('gap'))node.setAttribute('class',cls);
    String(it.text).split('\n').forEach((line,i)=>{if(i)node.append(doc.createElementNS(XHTML,'br'));node.append(doc.createTextNode(line));});
    if(after)after.parentNode.insertBefore(node,after);
    else if(before.length)before.at(-1).after(node);
    else{
      const heads=[...body.children].filter(h=>h.namespaceURI===XHTML&&/^h[1-3]$/u.test(h.localName));
      if(heads.length)heads.at(-1).after(node);
      else body.append(node);
    }
  }
  return new XMLSerializer().serializeToString(doc);
}

function resolveHref(base,href){
  const raw=String(href??'').split('#')[0];
  if(!raw)return '';
  try{return relative(base.includes('/')?base:'/'+base,raw);}catch{return raw;}
}
function parseLoose(text){
  const stripped=String(text??'').replace(/<!DOCTYPE[^>]*>/igu,'');
  if(/<!ENTITY/i.test(stripped))fail('不支持含外部实体声明的 EPUB');
  const d=new DOMParser().parseFromString(stripped,'application/xml');
  if(d.querySelector('parsererror'))fail('EPUB 的 XML 格式无效');
  return d;
}

export async function exportBackfill(plan,pack){
  if(!plan?.items?.length)fail('没有可回填的缺口');
  const decoded=new Map();
  const get=async name=>{
    if(!decoded.has(name))decoded.set(name,utf8.decode(await plan.target.get(name)));
    return decoded.get(name);
  };
  const applied=[], problems=[...plan.problems], insertions=new Map(), titleUpdates=new Map();
  const serializer=new XMLSerializer();
  const chapterDocs=new Map();
  const chapterDoc=async href=>{
    if(!chapterDocs.has(href))chapterDocs.set(href,parse(enc.encode(await get(href))));
    return chapterDocs.get(href);
  };
  for(const item of plan.items){
    const {id,href}=item;
    if(item.state==='replace-placeholder'){
      const doc=await chapterDoc(href), body=bodyOf(doc), el=findTargetParagraph(body,item);
      if(!el){problems.push({id,reason:'placeholder paragraph not found'});continue;}
      setElementText(doc,el,item.text);
      stripGapClass(el);
      applied.push(item);
    }else if(item.state==='insert'){
      const list=insertions.get(item.chapter)??[];list.push(item);insertions.set(item.chapter,list);
      applied.push(item);
    }else if(item.state==='title'){
      const doc=await chapterDoc(href);
      const info=plan.targetChapters[item.chapter-1]?.title;
      const headingOrig=info?.heading||info?.text||item.orig||'';
      const titleOrig=info?.docTitle||'';
      const orig=titleMatch(headingOrig)?headingOrig:(titleMatch(titleOrig)?titleOrig:(info?.text||item.orig||headingOrig||titleOrig));
      const resolved=resolveTitlePlaceholder(orig||item.placeholder||'',item.text);
      let found=false;
      for(const el of bodyOf(doc).getElementsByTagName('*')){
        if(el.namespaceURI!==XHTML||!HEADING.test(el.localName))continue;
        const ht=richText(el);
        if(titleMatch(ht)||ht===headingOrig||ht===orig||!found){
          setElementText(doc,el,resolved.newTitle);found=true;break;
        }
      }
      const titleEls=[...new Set([...doc.getElementsByTagName('title'),...nodes(doc,'title',XHTML)])];
      for(const tel of titleEls)setElementText(doc,tel,resolved.newTitle);
      if(!found&&!titleEls.length){problems.push({id,reason:'title placeholder not found in chapter'});continue;}
      item.resolved=resolved;item.origHeading=headingOrig||orig;
      titleUpdates.set(href,{orig:headingOrig||orig,origTitle:titleOrig,newTitle:resolved.newTitle,prefix:resolved.prefix,replacement:resolved.replacement,placeholder:titleMatch(orig)?.text||item.placeholder});
      applied.push(item);
    }
  }
  for(const [href,doc] of chapterDocs)decoded.set(href,serializer.serializeToString(doc));
  if(titleUpdates.size){
    const propagate=new Set([...(plan.book.manifest||[]),...plan.target.names].filter(name=>MARKUP.test(name)&&plan.target.names.includes(name)));
    for(const name of propagate){
      if(chapterDocs.has(name))continue;
      let s=decoded.has(name)?decoded.get(name):utf8.decode(await plan.target.get(name));
      let doc, changed=false;
      try{doc=parseLoose(s);}catch{
        for(const [,info] of titleUpdates){
          if(info.orig&&s.includes(info.orig)){s=s.split(info.orig).join(xmlEsc(info.newTitle));changed=true;}
          else if(info.origTitle&&s.includes(info.origTitle)){s=s.split(info.origTitle).join(xmlEsc(info.newTitle));changed=true;}
        }
        if(changed)decoded.set(name,s);
        continue;
      }
      const base=name;
      for(const a of [...nodes(doc,'a',XHTML),...doc.getElementsByTagName('a')]){
        const resolved=resolveHref(base,a.getAttribute('href'));
        if(!titleUpdates.has(resolved))continue;
        const info=titleUpdates.get(resolved);
        setElementText(doc,a,info.newTitle);changed=true;
      }
      for(const np of [...doc.getElementsByTagName('navPoint')]){
        let content=null, textEl=null;
        for(const ch of np.children||np.childNodes){
          if(ch.nodeType!==1)continue;
          if(ch.localName==='content')content=ch;
          if(ch.localName==='navLabel')for(const sub of ch.children||ch.childNodes)if(sub.nodeType===1&&sub.localName==='text')textEl=sub;
        }
        if(!content||!textEl)continue;
        const resolved=resolveHref(base,content.getAttribute('src'));
        if(!titleUpdates.has(resolved))continue;
        const info=titleUpdates.get(resolved);
        textEl.textContent=info.newTitle;changed=true;
      }
      if(!changed){
        for(const [,info] of titleUpdates){
          if(info.orig&&s.includes(info.orig)){s=s.split(info.orig).join(xmlEsc(info.newTitle));changed=true;}
          else if(info.origTitle&&s.includes(info.origTitle)){s=s.split(info.origTitle).join(xmlEsc(info.newTitle));changed=true;}
        }
        if(changed)decoded.set(name,s);
        continue;
      }
      decoded.set(name,serializer.serializeToString(doc));
    }
  }
  for(const [chapter,list] of insertions){
    const href=plan.book.chapters[chapter-1];
    decoded.set(href,insertAbsentParagraphs(decoded.has(href)?decoded.get(href):utf8.decode(await plan.target.get(href)),list));
  }
  const files=[['mimetype',MIME]];
  for(const name of plan.target.names)if(name!=='mimetype')files.push([name,decoded.has(name)?enc.encode(decoded.get(name)):await plan.target.get(name)]);
  const epub=await pack(files,{compress:true});
  const txt=[];
  for(const path of plan.book.chapters){
    const body=bodyOf(parse(decoded.has(path)?enc.encode(decoded.get(path)):await plan.target.get(path)));
    if(txt.length)txt.push('');
    for(const el of body.children){
      if(el.namespaceURI!==XHTML||![HEADING,/^p$/u].some(rx=>rx.test(el.localName)))continue;
      txt.push(richText(el));
      if(HEADING.test(el.localName))txt.push('');
    }
  }
  const byState={};
  for(const it of applied)byState[it.state]=(byState[it.state]||0)+1;
  const safe=plan.book.title.normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/gu,'＿').replace(/\s+/gu,' ').trim().slice(0,90)||'书稿';
  return {
    epub,txt:new Blob([txt.join('\n')+'\n'],{type:'text/plain;charset=utf-8'}),
    base:safe+'（回填副本）·中文重译',
    report:{mode:plan.mode,strategy:plan.strategy,applied:applied.length,byState,skipped:plan.skipped,problems,warnings:plan.warnings,titles:Object.fromEntries([...titleUpdates].map(([k,v])=>[k,{before:v.orig,after:v.newTitle}]))}
  };
}
