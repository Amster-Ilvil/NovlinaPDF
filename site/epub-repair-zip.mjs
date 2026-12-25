// Local-only ZIP bundle importer for the EPUB backfill workbench.
// A bounded outer archive reader; individual EPUBs remain intact and use the repair core.
import {readZip, detectDonorMode, detectRepairMode, parseGapList, parseBackfillChecklist} from './epub-repair-core.mjs';
const MB=1024*1024;
export const ZIP_LIMITS=Object.freeze({archiveBytes:192*MB,expandedBytes:192*MB,entryBytes:96*MB,textBytes:2*MB,entryCount:2048});
const utf8=new TextDecoder('utf-8',{fatal:true});
const crcTable=Uint32Array.from({length:256},(_,i)=>{for(let j=0;j<8;j++)i=(i>>>1)^((i&1)?0xedb88320:0);return i>>>0});
function crc(bytes){let n=-1;for(const c of bytes)n=crcTable[(n^c)&255]^(n>>>8);return (n^-1)>>>0;}
const fail=s=>{throw new Error(s);};
function validPath(path){
  const p=path.endsWith('/')?path.slice(0,-1):path;
  return p.length>0&&p.length<=1024&&!p.startsWith('/')&&!/[\\:%\u0000-\u001f\u007f]/u.test(p)&&p.split('/').every(n=>n&&n!=='.'&&n!=='..');
}
function decodeName(bytes){try{return utf8.decode(bytes);}catch{fail('ZIP 文件名不是有效 UTF-8，请重新压缩（推荐 UTF-8 文件名）。');}}
const ignored=path=>path.split('/').some(n=>n==='__MACOSX'||n==='.DS_Store'||n.startsWith('._'));
function readBundle(buffer){
  const b=new Uint8Array(buffer),d=new DataView(buffer),l=ZIP_LIMITS;
  if(b.length<22||b.length>l.archiveBytes)fail('ZIP 文件过小或超过 192 MiB 上限。');
  const u16=i=>d.getUint16(i,true),u32=i=>d.getUint32(i,true);
  let end=b.length-22;
  const minimum=Math.max(0,b.length-65557);
  while(end>=minimum&&(u32(end)!==0x06054b50||end+22+u16(end+20)!==b.length))end--;
  if(end<minimum)fail('ZIP 已损坏，找不到文件目录。');
  const count=u16(end+10),offset=u32(end+16),stop=offset+u32(end+12);
  if(!count||count>l.entryCount||stop!==end||u16(end+4)||u16(end+6)||u16(end+8)!==count)fail('ZIP 不支持分卷、ZIP64、空档案或过多条目。');
  const entries=[],seen=new Map(),ranges=[];
  let i=offset,declared=0;
  for(let j=0;j<count;j++){
    if(i+46>stop||u32(i)!==0x02014b50)fail('ZIP 中央目录损坏。');
    const flags=u16(i+8),method=u16(i+10),checksum=u32(i+16),packed=u32(i+20),size=u32(i+24);
    const len=u16(i+28),extra=u16(i+30),comment=u16(i+32),off=u32(i+42),start=i+46,attrs=u32(i+38);
    if(!len||start+len+extra+comment>stop||u16(i+34)||flags&0x2041||![0,8].includes(method))fail('ZIP 含加密、未知压缩方式或无效目录。');
    const path=decodeName(b.subarray(start,start+len)),dir=path.endsWith('/');
    if(!validPath(path))fail('ZIP 含不安全的文件路径：'+path);
    const key=path.replace(/\/$/u,'').normalize('NFC').toLowerCase();
    if(seen.has(key))fail('ZIP 含重复路径：'+path);
    if(((attrs>>>16)&0xf000)===0xa000)fail('ZIP 不允许符号链接。');
    seen.set(key,dir);
    if(size>l.entryBytes||(!method&&size!==packed)||off+30>offset||u32(off)!==0x04034b50)fail('ZIP 条目大小或文件头无效：'+path);
    const localNameLen=u16(off+26),from=off+30+localNameLen+u16(off+28),to=from+packed;
    if(from>offset||to>offset||u16(off+6)!==flags||u16(off+8)!==method||decodeName(b.subarray(off+30,off+30+localNameLen))!==path)fail('ZIP 文件头与目录不一致：'+path);
    if(!(flags&8)&&(u32(off+14)!==checksum||u32(off+18)!==packed||u32(off+22)!==size))fail('ZIP 文件大小或校验信息不一致：'+path);
    if(dir&&size)fail('ZIP 目录条目含意外数据：'+path);
    declared+=size;
    if(declared>l.expandedBytes)fail('ZIP 解压声明总量超过 192 MiB 上限。');
    ranges.push([off,to]);entries.push({path,dir,from,to,method,size,checksum});i=start+len+extra+comment;
  }
  ranges.sort((a,b)=>a[0]-b[0]);
  if(i!==stop||ranges.some((r,k)=>k&&r[0]<ranges[k-1][1]))fail('ZIP 文件目录含重叠或多余数据。');
  for(const key of seen.keys()){const parts=key.split('/');parts.pop();while(parts.length){const parent=parts.join('/');if(seen.get(parent)===false)fail('ZIP 文件与目录路径冲突：'+key);parts.pop();}}
  let actualTotal=0;
  return {entries,async get(e){
    let raw;
    if(e.method===0)raw=b.subarray(e.from,e.to);
    else {
      if(typeof DecompressionStream!=='function')fail('当前浏览器不支持本地 ZIP 解压。');
      const r=new Blob([b.subarray(e.from,e.to)]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      raw=new Uint8Array(e.size);let p=0;
      try{for(;;){const {done,value}=await r.read();if(done)break;
        if(p+value.length>e.size||actualTotal+p+value.length>l.expandedBytes)fail('ZIP 实际解压大小超过声明或上限：'+e.path);
        raw.set(value,p);p+=value.length;
      }if(p!==e.size)fail('ZIP 实际解压长度不符：'+e.path);}
      finally{await r.cancel().catch(()=>{});r.releaseLock();}
    }
    actualTotal+=raw.length;
    if(actualTotal>l.expandedBytes||crc(raw)!==e.checksum)fail('ZIP 解压校验失败：'+e.path);
    return raw;
  }};
}
function parseXml(bytes){
  if(bytes.length>4*MB)fail('EPUB XML 超过 4 MiB 上限');
  const s=utf8.decode(bytes).replace(/<!DOCTYPE\s+html\s*>/ig,'');
  if(/<!DOCTYPE|<!ENTITY/iu.test(s))fail('EPUB XML 含 DTD 或外部实体');
  const d=new DOMParser().parseFromString(s,'application/xml');
  if(d.querySelector('parsererror'))fail('EPUB XML 格式无效');
  return d;
}
const byNS=(d,n,ns)=>[...d.getElementsByTagNameNS(ns,n)];
const C='urn:oasis:names:tc:opendocument:xmlns:container', O='http://www.idpf.org/2007/opf', X='http://www.w3.org/1999/xhtml';
const basename=p=>p.split('/').at(-1);
async function epubRole(bytes,path){
  const z=readZip(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
  if(z.names.includes('META-INF/encryption.xml'))fail('不处理带加密或 DRM 的 EPUB');
  if(utf8.decode(await z.get('mimetype'))!=='application/epub+zip')fail('不是有效 EPUB');
  const container=parseXml(await z.get('META-INF/container.xml'));
  const root=byNS(container,'rootfile',C)[0]?.getAttribute('full-path');
  if(!root||!validPath(root)||root.endsWith('/'))fail('EPUB 无法定位书籍目录');
  const opf=parseXml(await z.get(root));
  const items=byNS(opf,'item',O);
  if(items.some(it=>/(?:^|\s)(?:scripted|remote-resources)(?:\s|$)/u.test(it.getAttribute('properties')||'')))fail('EPUB 声明含脚本或远程资源');
  const map=new Map(items.map(it=>[it.getAttribute('id'),it]));
  if(map.size!==items.length)fail('EPUB 清单 ID 重复');
  const spine=byNS(opf,'itemref',O).map(ref=>{
    const item=map.get(ref.getAttribute('idref'));
    if(!item)fail('EPUB 目录引用缺失');
    const href=decodeURIComponent(item.getAttribute('href')||'');
    if(!validPath(href)||href.endsWith('/')||/[?#]/u.test(href))fail('EPUB 目录含不安全路径');
    const resolved=root.slice(0,root.lastIndexOf('/')+1)+href;
    if(!z.names.includes(resolved))fail('EPUB 正文文件缺失');
    return {resolved,nav:/(?:^|\s)nav(?:\s|$)/u.test(item.getAttribute('properties')||'')};
  });
  if(!spine.length||spine.length>1500||new Set(spine.map(s=>s.resolved)).size!==spine.length)fail('EPUB 目录为空、重复或过大');
  let paired=0,zh=0,jp=0,paragraphs=0;
  const candidates=spine.filter(s=>!s.nav);
  const samples=[...new Set(Array.from({length:Math.min(10,candidates.length)},(_,i)=>candidates[Math.round(i*(candidates.length-1)/Math.max(1,Math.min(10,candidates.length)-1))]?.resolved))].filter(Boolean);
  for(const h of samples){
    const doc=parseXml(await z.get(h));
    const ps=byNS(doc,'p',X).filter(p=>p.textContent.trim()).slice(0,240);
    if(!ps.length)continue;
    paragraphs+=ps.length;
    const ja=ps.some(p=>/^ja(?:-|$)/iu.test(p.getAttributeNS('http://www.w3.org/XML/1998/namespace','lang')||p.getAttribute('lang')||''));
    const cn=ps.some(p=>/^zh(?:-|$)/iu.test(p.getAttributeNS('http://www.w3.org/XML/1998/namespace','lang')||p.getAttribute('lang')||''));
    const texts=ps.map(p=>p.textContent.trim());
    const mode=detectDonorMode(texts).mode;
    const kanaTexts=texts.filter(t=>(t.match(/[ぁ-ゖァ-ヺ]/gu)||[]).length>=2).length;
    if((ja&&cn)||mode.startsWith('paired'))paired++;
    else if(ja||mode==='jp_only'||kanaTexts>=Math.ceil(texts.length*0.75))jp++;
    else if(mode==='zh_only')zh++;
  }
  const name=basename(path);
  const donorName=/(?:中日|日中|雙語|双语|对照|對照|未修改|原件|旧译|舊譯|参考|參考|bilingual|donor|reference)/iu.test(name);
  const targetName=/(?:纯中文|純中文|重译|重譯|终稿|終稿|回填目标|回填目標|target|zh[-_ ]?only|chinese[-_ ]?only)/iu.test(name);
  if(paired)return {roleHints:['donor'],reason:'正文抽样含中日配对段落'};
  if(jp&&!zh)return {roleHints:[],reason:'疑似纯日文 EPUB，不是可回填的中文参考译文'};
  if(zh&&!jp&&donorName&&!targetName)return {roleHints:['donor'],reason:'正文含中文，文件名标识参考译本'};
  if(zh&&!jp&&targetName&&!donorName)return {roleHints:['target'],reason:'正文含中文，文件名标识目标译本'};
  return {roleHints:['donor','target'],reason:paragraphs?'EPUB 有正文，但无法可靠区分参考/目标':'未能从正文抽样区分，需手动确认'};
}
function checklistRole(bytes,path){
  if(bytes.length>ZIP_LIMITS.textBytes)fail('TXT/TSV 超过 2 MiB 上限：'+path);
  const s=utf8.decode(bytes);
  const mode=detectRepairMode(s);
  const rows=mode==='legacy'?[...parseGapList(s)]:parseBackfillChecklist(s);
  if(!rows.length)return null;
  return {roleHints:['gapList'],reason:'已识别 '+rows.length+' 条段号/标题号'};
}
export async function scanRepairZip(file){
  if(!file||typeof file.arrayBuffer!=='function'||file.size>ZIP_LIMITS.archiveBytes)fail('请选择不超过 192 MiB 的 ZIP 压缩包。');
  const z=readBundle(await file.arrayBuffer()),entries=[],warnings=[];
  for(const e of z.entries){
    let bytes;
    try{bytes=await z.get(e);}catch(err){fail('ZIP 解包失败：'+e.path+'（'+err.message+'）');}
    if(e.dir||ignored(e.path))continue;
    const ext=e.path.split('.').at(-1)?.toLowerCase();
    if(!['epub','txt','tsv'].includes(ext))continue;
    try{
      const role=ext==='epub'?await epubRole(bytes,e.path):checklistRole(bytes,e.path);
      if(!role)continue;
      if(!role.roleHints.length){warnings.push(e.path+'：'+role.reason);continue;}
      entries.push({path:e.path,file:new File([bytes],basename(e.path),{type:ext==='epub'?'application/epub+zip':'text/plain;charset=utf-8'}),kind:ext==='epub'?'epub':'gapList',...role});
    }catch(err){warnings.push(e.path+'：'+err.message);}
  }
  const suggestions={donor:null,target:null,gapList:null},conflicts={donor:[],target:[],gapList:[]};
  // Auto-assign only a unique role-specific entry; if one EPUB is confidently
  // assigned, the sole other ambiguous EPUB is allowed as its complement.
  const epubs=entries.filter(e=>e.kind==='epub');
  for(const role of ['donor','target','gapList']){
    const hints=entries.filter(e=>e.roleHints.includes(role));
    const exclusive=hints.filter(e=>e.roleHints.length===1);
    if(hints.length===1&&exclusive.length===1)suggestions[role]=exclusive[0];
  }
  if(epubs.length===2){
    for(const [role,other] of [['donor','target'],['target','donor']]){
      const explicit=epubs.filter(e=>e.roleHints.length===1&&e.roleHints[0]===role);
      if(explicit.length===1){
        const complement=epubs.find(e=>e!==explicit[0]);
        if(complement.roleHints.includes(other)){
          suggestions[role]=explicit[0];
          suggestions[other]=complement;
        }
      }
    }
  }
  for(const role of ['donor','target','gapList']){
    if(!suggestions[role])conflicts[role]=entries.filter(e=>e.roleHints.includes(role));
  }
  for(const role of ['donor','target']){
    if(!suggestions[role]&&!conflicts[role].length)warnings.push(role==='donor'?'ZIP 中未识别到中日对照/纯中文参考 EPUB，可继续手动选择。':'ZIP 中未识别到待回填的纯中文 EPUB，可继续手动选择。');
  }
  return {entries,suggestions,conflicts,warnings};
}

