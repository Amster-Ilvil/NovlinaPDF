// Local-only novel reader. EPUB resources are parsed as data; no archived markup,
// scripts, CSS, URLs or external resources are inserted into the document.
import {readZip} from './epub-repair-core.mjs';
const MB=1024*1024;
export const NOVEL_LIMITS=Object.freeze({epubBytes:96*MB,txtBytes:32*MB,xmlBytes:4*MB,chapters:2400,blocks:350000,textChars:32*MB,handoffMinutes:15});
const UTF8=new TextDecoder('utf-8',{fatal:true});
const XHTML='http://www.w3.org/1999/xhtml', OPF='http://www.idpf.org/2007/opf',
  CONTAINER='urn:oasis:names:tc:opendocument:xmlns:container', DC='http://purl.org/dc/elements/1.1/',
  NCX='http://www.daisy.org/z3986/2005/ncx/', EPUB='http://www.idpf.org/2007/ops';
const fail=msg=>{throw new Error(msg);};
const ns=(n,tag,space)=>[...n.getElementsByTagNameNS(space,tag)];
const local=(n,tag)=>[...n.getElementsByTagName('*')].filter(e=>e.localName===tag);
const kids=(el,tag)=>[...el.children].filter(c=>c.localName===tag);
const cleanTitle=s=>String(s||'').replace(/\s+/gu,' ').trim().slice(0,512);
const baseName=s=>s.split('/').at(-1)||s;
const sansExtension=name=>name.replace(/\.(?:epub|txt)$/iu,'');
function safeXml(bytes){
  if(bytes.length>NOVEL_LIMITS.xmlBytes)fail('EPUB 单个 XML 文件超过 4 MiB 上限。');
  let xml;try{xml=UTF8.decode(bytes);}catch{fail('EPUB XML 不是有效 UTF-8。');}
  xml=xml.replace(/<!DOCTYPE\s+html\s*>/ig,'');
  if(/<!DOCTYPE|<!ENTITY/iu.test(xml))fail('EPUB XML 含不支持的 DTD 或实体声明。');
  const doc=new DOMParser().parseFromString(xml,'application/xml');
  if(doc.querySelector('parsererror'))fail('EPUB XML 格式损坏。');
  return doc;
}
function pathOK(path){
  return !!path&&!path.startsWith('/')&&!/[\\:%\u0000-\u001f\u007f?#]/u.test(path)&&path.split('/').every(p=>p&&p!=='.'&&p!=='..');
}
// Resolve local EPUB URI references without allowing network or archive traversal.
// Fragment IDs remain data, never HTML or CSS; repeated names are not collapsed.
function resolveRef(base,raw,{fragment=true}={}){
  if(typeof raw!=='string'||!raw.trim())return null;
  let href,anchor='';
  try{
    const hash=raw.indexOf('#');
    href=decodeURIComponent(hash<0?raw:raw.slice(0,hash));
    if(hash>=0)anchor=decodeURIComponent(raw.slice(hash+1));
  }catch{return null;}
  if(/[\\:%?\u0000-\u001f\u007f]/u.test(href)||href.startsWith('/')||/[\u0000-\u001f\u007f]/u.test(anchor)||(!fragment&&anchor))return null;
  if(!href)return {path:base,anchor};
  const parts=base.split('/').slice(0,-1);
  for(const p of href.split('/')){
    if(p===''||p==='.')continue;
    if(p==='..'){if(!parts.length)return null;parts.pop();}else parts.push(p);
  }
  const path=parts.join('/');
  return pathOK(path)?{path,anchor}:null;
}
const BAD_TAGS=new Set(['script','style','link','iframe','frame','frameset','object','embed','applet','form','input','button','select','textarea','video','audio','source','track','canvas','svg','math','template','noscript','meta','base']);
const BLOCK_TAGS=new Set(['address','article','aside','blockquote','dd','details','div','dl','dt','fieldset','figcaption','figure','footer','header','hgroup','hr','li','main','nav','ol','p','pre','section','summary','table','tbody','td','th','thead','tfoot','tr','ul','h1','h2','h3','h4','h5','h6']);
const TERMINAL_TAGS=new Set(['p','pre','h1','h2','h3','h4','h5','h6','hr','td','th']);
const HEADING=/^h[1-6]$/u;
function addText(runs,text){
  if(!text)return;
  const last=runs.at(-1);
  if(last?.kind==='text')last.text+=text;else runs.push({kind:'text',text});
}
function anchorOf(n){
  const id=n.getAttribute('id')||n.getAttributeNS('http://www.w3.org/XML/1998/namespace','id')||(n.localName==='a'?n.getAttribute('name'):'')||'';
  return id&&id.length<=1024&&!/[\u0000-\u001f\u007f]/u.test(id)?id:null;
}
function inline(n,runs,anchors,stats,depth=0){
  if(depth>256)fail('EPUB 正文嵌套过深。');
  if(n.nodeType===3||n.nodeType===4){addText(runs,n.nodeValue||'');return;}
  if(n.nodeType!==1)return;
  const tag=n.localName.toLowerCase();
  if(BAD_TAGS.has(tag)){stats.omitted++;return;}
  const anchor=anchorOf(n);if(anchor)anchors.push(anchor);
  if(tag==='br'){addText(runs,'\n');return;}
  if(tag==='img'||tag==='image'){
    stats.images++;
    addText(runs,'〔插图'+(n.getAttribute('alt')?'：'+n.getAttribute('alt'):'')+'〕');
    return;
  }
  if(tag==='ruby'){
    let base='',rt='';
    for(const child of n.childNodes){
      if(child.nodeType===1&&child.localName==='rt'){const annotation=[];for(const node of child.childNodes)inline(node,annotation,anchors,stats,depth+1);rt+=annotation.map(r=>r.text).join('');continue;}
      if(child.nodeType===1&&child.localName==='rp')continue;
      const tmp=[];inline(child,tmp,anchors,stats,depth+1);base+=tmp.map(r=>r.text).join('');
    }
    if(base&&rt){runs.push({kind:'ruby',text:base,annotation:rt});return;}
    addText(runs,base||rt);return;
  }
  for(const child of n.childNodes)inline(child,runs,anchors,stats,depth+1);
}
function chapterBlocks(body,stats){
  const blocks=[],knownAnchors=new Set(),pending=[];
  function addBlock(type,runs,anchors=[],level){
    const text=runs.map(r=>r.text).join('');
    const unique=[...new Set([...pending.splice(0),...anchors])].filter(a=>{if(knownAnchors.has(a))return false;knownAnchors.add(a);return true;});
    stats.blocks++;stats.chars+=text.length+runs.reduce((n,r)=>n+(r.annotation?.length||0),0);
    if(stats.blocks>NOVEL_LIMITS.blocks||stats.chars>NOVEL_LIMITS.textChars)fail('EPUB 阅读正文超出安全上限。');
    blocks.push({type,text,...(level?{level}:{}),...(unique.length?{anchors:unique}:{}),...(runs.some(r=>r.kind==='ruby')?{runs}:{})});
  }
  function terminal(el,context){
    const tag=el.localName.toLowerCase(),runs=[],anchors=[];
    const a=anchorOf(el);if(a)anchors.push(a);
    if(tag==='hr'){addBlock('separator',[],anchors);return;}
    for(const child of el.childNodes)inline(child,runs,anchors,stats);
    const text=runs.map(r=>r.text).join('');
    const type=HEADING.test(tag)?'heading':tag==='pre'?'pre':context==='quote'?'quote':context==='list'?'list':text.trim()?'paragraph':'blank';
    addBlock(type,runs,anchors,HEADING.test(tag)?Number(tag[1]):undefined);
  }
  function walk(el,context='paragraph',depth=0){
    if(depth>256)fail('EPUB 正文嵌套过深。');
    const tag=el.localName.toLowerCase();
    if(BAD_TAGS.has(tag)){stats.omitted++;return;}
    if(TERMINAL_TAGS.has(tag)){terminal(el,context);return;}
    if(tag==='blockquote')context='quote';
    if(tag==='li')context='list';
    const a=anchorOf(el);if(a)pending.push(a);
    let runs=[],anchors=[];
    function flush(){
      // Indentation between XHTML block elements is not a separate paragraph.
      if(runs.some(r=>r.kind==='ruby'||/\S/u.test(r.text))||runs.some(r=>r.text.includes('\n')&&r.text.trim())){
        addBlock(context==='quote'?'quote':context==='list'?'list':'paragraph',runs,anchors);
      }else pending.push(...anchors);
      runs=[];anchors=[];
    }
    for(const child of el.childNodes){
      if(child.nodeType===1&&BLOCK_TAGS.has(child.localName.toLowerCase())){flush();walk(child,context,depth+1);}
      else inline(child,runs,anchors,stats);
    }
    flush();
  }
  walk(body);
  if(pending.length)addBlock('anchor',[]);
  if(!blocks.length)addBlock('blank',[]);
  return blocks;
}
function navEntries(doc,navPath,chapterMap,warnings){
  const nav=local(doc,'nav').find(el=>(el.getAttributeNS(EPUB,'type')||el.getAttribute('epub:type')||'').split(/\s+/u).includes('toc'))||local(doc,'nav')[0];
  const ol=nav&&kids(nav,'ol')[0];
  if(!ol)return [];
  const entries=[];
  function descend(list,depth){
    if(depth>64)fail('EPUB 目录嵌套过深。');
    for(const li of kids(list,'li')){
      const a=kids(li,'a')[0]||kids(li,'span')[0];
      const href=a?.getAttribute('href');
      if(href){
        const resolved=resolveRef(navPath,href);
        const ix=resolved&&chapterMap.get(resolved.path);
        if(ix!==undefined&&ix!==null){
          entries.push({title:cleanTitle(a.textContent)||'章节',chapterIndex:ix,anchor:resolved.anchor||null,depth});
        }else warnings.push('目录中一个外部或无法定位的链接已忽略。');
      }
      for(const child of kids(li,'ol'))descend(child,depth+1);
      if(entries.length>10000)fail('EPUB 目录条目过多。');
    }
  }
  descend(ol,0);
  return entries;
}
function ncxEntries(doc,ncxPath,chapterMap,warnings){
  const navMap=ns(doc,'navMap',NCX)[0]||local(doc,'navMap')[0];
  if(!navMap)return [];
  const entries=[];
  function descend(parent,depth){
    if(depth>64)fail('EPUB 目录嵌套过深。');
    for(const point of kids(parent,'navPoint')){
      const content=kids(point,'content')[0], label=kids(point,'navLabel')[0];
      const ref=resolveRef(ncxPath,content?.getAttribute('src')||'');
      const ix=ref&&chapterMap.get(ref.path);
      if(ix!==undefined&&ix!==null)entries.push({title:cleanTitle(label?.textContent)||'章节',chapterIndex:ix,anchor:ref.anchor||null,depth});
      else warnings.push('NCX 中一个无法定位的链接已忽略。');
      descend(point,depth+1);
      if(entries.length>10000)fail('EPUB 目录条目过多。');
    }
  }
  descend(navMap,0);return entries;
}
async function fingerprint(buffer){
  try{const digest=await crypto.subtle.digest('SHA-256',buffer);return 'novel-v1-'+[...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');}
  catch{fail('浏览器不支持安全书籍指纹；请使用 HTTPS 或本地受信任网页。');}
}
async function readEpub(buffer,name){
  const zip=readZip(buffer),warnings=[];
  if(zip.names.includes('META-INF/encryption.xml'))fail('不支持加密或 DRM EPUB。');
  if(UTF8.decode(await zip.get('mimetype'))!=='application/epub+zip')fail('文件不是有效 EPUB。');
  const files=new Set(zip.names), container=safeXml(await zip.get('META-INF/container.xml'));
  const root=ns(container,'rootfile',CONTAINER)[0]?.getAttribute('full-path');
  if(!root||!pathOK(root)||!files.has(root))fail('EPUB 书籍目录文件缺失或路径无效。');
  const opf=safeXml(await zip.get(root)), metadata=ns(opf,'metadata',OPF)[0];
  const title=cleanTitle(metadata&&ns(metadata,'title',DC)[0]?.textContent)||sansExtension(name);
  const author=cleanTitle(metadata&&ns(metadata,'creator',DC).map(n=>n.textContent).join('、'));
  const itemNodes=ns(opf,'item',OPF), manifest=new Map();
  for(const n of itemNodes){
    const id=n.getAttribute('id');
    if(!id||manifest.has(id))fail('EPUB 清单含缺失或重复的 ID。');
    const href=n.getAttribute('href')||'',ref=resolveRef(root,href,{fragment:false});
    manifest.set(id,{ref,media:n.getAttribute('media-type')||'',props:(n.getAttribute('properties')||'').split(/\s+/u)});
  }
  const spineEl=ns(opf,'spine',OPF)[0], spine=spineEl?ns(spineEl,'itemref',OPF):[];
  if(!spine.length||spine.length>NOVEL_LIMITS.chapters)fail('EPUB 阅读顺序为空或过大。');
  const chapters=[],chapterMap=new Map(),stats={blocks:0,chars:0,omitted:0,images:0};
  // Respect all spine references, including linear=no; no sorting by filenames.
  for(const ref of spine){
    const item=manifest.get(ref.getAttribute('idref'));
    if(!item?.ref||!files.has(item.ref.path))fail('EPUB 阅读顺序引用不存在或无效的文件。');
    if(item.props.includes('nav'))continue;
    if(!['application/xhtml+xml','text/html'].includes(item.media))fail('EPUB 阅读正文不是支持的 XHTML/HTML 格式。');
    const path=item.ref.path, doc=safeXml(await zip.get(path));
    const body=ns(doc,'body',XHTML)[0]||local(doc,'body')[0];
    if(!body)fail('EPUB 章节缺少正文。');
    const blocks=chapterBlocks(body,stats);
    const heading=blocks.find(b=>b.type==='heading'&&b.text.trim());
    const chapterTitle=cleanTitle(heading?.text)||cleanTitle((ns(doc,'title',XHTML)[0]||local(doc,'title')[0])?.textContent)||'第 '+(chapters.length+1)+' 章';
    if(!chapterMap.has(path))chapterMap.set(path,chapters.length);
    chapters.push({id:'chapter-'+chapters.length,title:chapterTitle,blocks,source:path});
  }
  if(!chapters.length)fail('EPUB 中没有可阅读正文。');
  let toc=[];
  const nav=[...manifest.values()].find(it=>it.props.includes('nav')&&it.ref&&files.has(it.ref.path));
  if(nav)try{toc=navEntries(safeXml(await zip.get(nav.ref.path)),nav.ref.path,chapterMap,warnings);}catch(e){warnings.push('EPUB 导航目录无法读取，改用 NCX 或正文顺序：'+e.message);}
  if(!toc.length){
    const ncx=manifest.get(spineEl?.getAttribute('toc'))||[...manifest.values()].find(it=>it.media==='application/x-dtbncx+xml');
    if(ncx?.ref&&files.has(ncx.ref.path))try{toc=ncxEntries(safeXml(await zip.get(ncx.ref.path)),ncx.ref.path,chapterMap,warnings);}catch(e){warnings.push('EPUB NCX 目录无法读取，改用正文顺序：'+e.message);}
  }
  // A nav can cover only some spine files: keep all chapters discoverable.
  const known=new Set(toc.map(t=>t.chapterIndex));
  for(let i=0;i<chapters.length;i++)if(!known.has(i)){
    const entry={title:chapters[i].title,chapterIndex:i,anchor:null,depth:0};
    const at=toc.findIndex(t=>t.chapterIndex>i);if(at<0)toc.push(entry);else toc.splice(at,0,entry);
  }
  toc.forEach((t,i)=>{t.id='toc-'+i;const ch=chapters[t.chapterIndex];if(t.anchor&&!ch.blocks.some(b=>b.anchors?.includes(t.anchor)))t.anchor=null;});
  if(stats.omitted)warnings.push('书内脚本、样式和可执行/嵌入对象已忽略，仅以安全文本阅读。');
  if(stats.images)warnings.push('本地文本阅读模式不加载插图（含外部或内嵌图片），保留插图文字说明。');
  warnings.push('保留目录、正文顺序及段落；正文超链接不执行，原 EPUB 排版样式不加载。');
  return {title,author,format:'epub',chapters,toc,warnings:[...new Set(warnings)]};
}
const TITLE_LINE=/^(?:第\s*[0-9０-９一二三四五六七八九十百千〇零]+\s*[章話话節节回巻卷部篇集]|(?:序章|终章|終章|序言|前言|后记|後記|跋|幕間|幕间|間話|间话|番外(?:編|篇)?)(?:\s|[：:・—－\-～~　.、]|$)|(?:chapter|part|prologue|epilogue)\s*(?:\d+|[ivxlcdm]+)?(?:\s|[:.\-]|$))/iu;
function readTxt(buffer,name){
  let data;try{data=UTF8.decode(buffer);}catch{fail('TXT 不是有效 UTF-8 文本，请转换编码后重试。');}
  if(/\u0000/u.test(data))fail('TXT 含二进制数据，不是有效小说文本。');
  data=data.replace(/^\uFEFF/u,'').replace(/\r\n?/gu,'\n');
  if(!data.trim())fail('TXT 没有可阅读正文。');
  const chapters=[],toc=[],warnings=[];
  let blocks=[],title='开头',chars=0,lineCount=0,totalBlocks=0;
  function finish(){
    if(!blocks.length)return;
    const i=chapters.length;
    if(i>=NOVEL_LIMITS.chapters)fail('TXT 章节过多，请分卷阅读。');
    chapters.push({id:'chapter-'+i,title,blocks});
    toc.push({id:'toc-'+i,title,chapterIndex:i,anchor:null,depth:0});
    blocks=[];chars=0;lineCount=0;
  }
  const lines=data.split('\n');
  // A final newline is already preserved by text joins; retaining an empty
  // final block also preserves deliberately empty final lines.
  for(const line of lines){
    const candidate=line.trim(), heading=candidate.length<=150&&TITLE_LINE.test(candidate);
    if(heading){finish();title=candidate;}
    else if(blocks.length&&(chars+line.length>100000||lineCount>=1500)){
      const prior=title;finish();title=(prior==='开头'?'正文':prior)+' · '+(chapters.length+1);
    }
    if(++totalBlocks>NOVEL_LIMITS.blocks)fail('TXT 行数超过安全上限，请分卷阅读。');
    blocks.push({type:heading?'heading':line.trim()?'paragraph':'blank',text:line,...(heading?{level:2}:{})});
    chars+=line.length;lineCount++;
  }
  finish();
  if(toc.every(t=>t.title==='开头'||/正文 ·|开头 ·/u.test(t.title)))warnings.push('未检测到明确章节标题，已按完整行和正文长度顺序分段。');
  return {title:sansExtension(name),author:'',format:'txt',chapters,toc,warnings};
}
export async function openNovelBook(file){
  if(!file||typeof file.arrayBuffer!=='function')fail('请选择本地 EPUB 或 UTF-8 TXT 文件。');
  const name=file.name||'小说.txt', ext=name.split('.').at(-1).toLowerCase();
  if(!['epub','txt'].includes(ext))fail('仅支持 EPUB 和 UTF-8 TXT 小说。');
  const max=ext==='epub'?NOVEL_LIMITS.epubBytes:NOVEL_LIMITS.txtBytes;
  if(file.size<1||file.size>max)fail('文件为空或超过'+(max/MB)+' MiB 阅读上限。');
  const buffer=await file.arrayBuffer();
  if(buffer.byteLength<1||buffer.byteLength>max)fail('实际文件大小超出阅读上限。');
  const book=ext==='epub'?await readEpub(buffer,name):readTxt(buffer,name);
  book.id=await fingerprint(buffer);return book;
}
// Render only data-model nodes. Never assign innerHTML, href, src, styles or
// book-provided attributes. The generated anchors are data attributes only.
export function renderNovelChapter(chapter,container){
  if(!chapter||!Array.isArray(chapter.blocks)||!container?.ownerDocument)fail('无效的阅读章节。');
  const doc=container.ownerDocument,frag=doc.createDocumentFragment();
  for(const [i,b] of chapter.blocks.entries()){
    const tag=b.type==='heading'?'h'+Math.max(1,Math.min(6,Number(b.level)||2)):b.type==='quote'?'blockquote':b.type==='pre'?'pre':b.type==='separator'?'hr':b.type==='anchor'?'span':'p';
    const el=doc.createElement(tag);el.className='reader-block reader-block-'+b.type;
    el.dataset.readerBlock=String(i);
    for(const anchor of b.anchors||[]){
      const a=doc.createElement('span');a.dataset.readerAnchor=anchor;el.append(a);
    }
    if(b.type!=='separator'){
      for(const run of b.runs||[{kind:'text',text:b.text}]){
        if(run.kind==='ruby'){
          const ruby=doc.createElement('ruby'),rt=doc.createElement('rt');
          ruby.append(doc.createTextNode(run.text));rt.textContent=run.annotation;ruby.append(rt);el.append(ruby);
        }else el.append(doc.createTextNode(run.text||''));
      }
    }
    frag.append(el);
  }
  container.replaceChildren(frag);
}
const DB='novlinapdf-novel-handoff-v1',STORE='books',TTL=NOVEL_LIMITS.handoffMinutes*60*1000;
function openDB(){
  return new Promise((resolve,reject)=>{
    if(typeof indexedDB==='undefined'){reject(new Error('此浏览器不支持本地文件交接，请直接从阅读页导入文件。'));return;}
    let request;try{request=indexedDB.open(DB,1);}catch(e){reject(new Error('本地文件交接不可用：'+e.message));return;}
    request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains(STORE))request.result.createObjectStore(STORE,{keyPath:'token'});};
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(new Error('无法打开本地文件交接存储。'));
    request.onblocked=()=>reject(new Error('本地文件交接存储正在升级，请关闭旧页面后重试。'));
  });
}
const tokenOK=t=>typeof t==='string'&&/^[0-9a-f]{32}$/u.test(t);
function makeToken(){
  const bytes=crypto.getRandomValues(new Uint8Array(16));return [...bytes].map(b=>b.toString(16).padStart(2,'0')).join('');
}
function waitTx(tx){return new Promise((res,rej)=>{tx.oncomplete=()=>res();tx.onabort=tx.onerror=()=>rej(new Error('本地文件交接失败，可能存储空间不足或权限受限。'));});}
export async function saveNovelHandoff(blob,{name='小说.epub'}={}){
  if(!(blob instanceof Blob)||!blob.size)fail('没有可交接的小说文件。');
  const ext=name.split('.').at(-1).toLowerCase(),max=ext==='epub'?NOVEL_LIMITS.epubBytes:ext==='txt'?NOVEL_LIMITS.txtBytes:0;
  if(!max||blob.size>max)fail('交接文件格式不支持或超过阅读上限。');
  const token=makeToken(),now=Date.now(),db=await openDB();
  try{
    const tx=db.transaction(STORE,'readwrite'),store=tx.objectStore(STORE),done=waitTx(tx);
    // Bound stored handoffs: discard expired entries and retain at most the
    // most recent two pending entries. Each token is consumed at most once.
    const rows=store.getAll();
    rows.onsuccess=()=>{
      const active=rows.result.filter(r=>r.expires>now).sort((a,b)=>b.expires-a.expires);
      const keep=new Set(active.slice(0,2).map(r=>r.token));
      for(const r of rows.result)if(!keep.has(r.token))store.delete(r.token);
      store.put({token,blob,name,expires:now+TTL});
    };
    await done;return token;
  }finally{db.close();}
}
export async function consumeNovelHandoff(token){
  if(!tokenOK(token))fail('无效的小说交接标识。');
  const db=await openDB();
  try{
    const tx=db.transaction(STORE,'readwrite'),store=tx.objectStore(STORE),done=waitTx(tx),request=store.get(token);let row;
    request.onsuccess=()=>{row=request.result;if(row)store.delete(token);const cursor=store.openCursor();cursor.onsuccess=()=>{const c=cursor.result;if(c){if(c.value.expires<=Date.now())c.delete();c.continue();}};};
    await done;
    if(!row||row.expires<=Date.now()||!(row.blob instanceof Blob))fail('小说交接已过期、已读取或不存在，请从原页面重新打开阅读。');
    return new File([row.blob],row.name,{type:row.blob.type});
  }finally{db.close();}
}

