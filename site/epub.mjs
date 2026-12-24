const enc=new TextEncoder();
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const xmlOK=s=>!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/u.test(s);
const table=Uint32Array.from({length:256},(_,i)=>{let n=i;for(let k=0;k<8;k++)n=(n&1)?(0xedb88320^(n>>>1)):(n>>>1);return n>>>0});
function crc(a){let c=0xffffffff;for(const b of a)c=table[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0}
export async function zip(files,{compress=true,type='application/epub+zip'}={}){let chunks=[],central=[],pos=0,centralSize=0;const hdr=n=>new Uint8Array(n),write=(b,vals)=>{const v=new DataView(b.buffer);for(const [off,val,len] of vals)len===2?v.setUint16(off,val,true):v.setUint32(off,val,true)};for(const [name,input] of files){const data=typeof input==='string'?enc.encode(input):input,n=enc.encode(name),sum=crc(data),h=hdr(30),c=hdr(46);let payload=data,method=0;if(compress&&name!=='mimetype'&&/\.(xhtml|opf|css|xml|txt)$/u.test(name)&&typeof CompressionStream==='function'){try{const z=new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());if(z.length<data.length){payload=z;method=8}}catch{/* unsupported platform or compressor failure: lossless STORE fallback */}}if(pos+30+n.length+payload.length>0xffffffff||data.length>0xffffffff||files.length>65535)throw Error('EPUB exceeds ZIP32 limits');write(h,[[0,0x04034b50,4],[4,20,2],[6,0x800,2],[8,method,2],[12,33,2],[14,sum,4],[18,payload.length,4],[22,data.length,4],[26,n.length,2]]);write(c,[[0,0x02014b50,4],[4,20,2],[6,20,2],[8,0x800,2],[10,method,2],[14,33,2],[16,sum,4],[20,payload.length,4],[24,data.length,4],[28,n.length,2],[42,pos,4]]);chunks.push(h,n,payload);central.push(c,n);pos+=h.length+n.length+payload.length;centralSize+=c.length+n.length}if(pos+centralSize+22>0xffffffff)throw Error('EPUB exceeds ZIP32 limits');const e=hdr(22);write(e,[[0,0x06054b50,4],[8,files.length,2],[10,files.length,2],[12,centralSize,4],[16,pos,4]]);return new Blob([...chunks,...central,e],{type})}
// Retain only verifiable whole-page local destinations. A PDF may instead
// encode coordinates, actions, ambiguous duplicate targets or a hierarchy:
// preserve the normal generated TOC rather than invent jump locations.
export function localPageOutline(doc) {
  try {
    const src=doc.loadOutline(), total=doc.countPages();
    if(!Array.isArray(src)||src.length>10000||src.some(x=>x?.down?.length))return [];
    const found=new Map();let last=0;
    for(const x of src){
      const m=typeof x?.uri==='string'&&/^#page=([1-9]\d*)(?:&view=Fit)?$/u.exec(x.uri);
      if(!m||typeof x.title!=='string')continue;
      const page=Number(m[1]),title=x.title.trim();
      if(!Number.isSafeInteger(page)||page<1||page>total||page!==x.page+1||!title||title.length>256||!xmlOK(title)||/[\p{Cs}\p{Cc}]/u.test(title))continue;
      if(page<last)return [];
      last=page;found.set(page,found.has(page)?null:title);
    }
    return [...found].flatMap(([page,title])=>title?[{page,title}]:[]);
  }catch{return []} // No outline is an ordinary PDF, not an export failure.
}
function pageAnchors(blocks,outline){
  const titles=new Map(outline.map(x=>[x.page,x.title])),existing=new Set(),at=new Map();
  for(const b of blocks)if(b.heading&&titles.get(b.page)===b.text.trim())existing.add(b.page);
  let latestStart=0,through=0;
  for(const b of blocks){
    const start=b.page,end=b.endPage??start;
    if(!Number.isInteger(start)||!Number.isInteger(end)||end<start||start<latestStart)return new Map();
    // If an earlier paragraph already spans this physical page, its real
    // page start lies inside that paragraph. Never jump to a later block.
    if(start>through&&!b.heading&&!existing.has(start)&&titles.has(start)&&b.text.trim())
      at.set(b,{page:start,title:titles.get(start)});
    latestStart=start;through=Math.max(through,end);
  }
  return at;
}
export function makeEpub(blocks,{title='无标题',author='',vertical=true,images=[],compress=true,outline=[],requireSegmentIdentities=false,includeTranslations=false}={}){if(!blocks.length)throw Error('没有可导出的正文');if(![title,author,...blocks.flatMap(b=>[b.text,b.translation||''])].every(xmlOK))throw Error('发现 XML 不允许的控制字符，请先检查 JSON');if(includeTranslations&&blocks.some(b=>!b.heading&&!(typeof b.translation==='string'&&b.translation.trim())))throw Error('有正文段缺少译文，未生成双语 EPUB');title=String(title??'').trim()||'无标题';author=String(author??'').trim();
const stableIdentity=/^seg-[a-f0-9]{16}$/u,stableIds=blocks.map(b=>b.segmentIdentity);if(requireSegmentIdentities&&(stableIds.some(id=>typeof id!=='string'||!stableIdentity.test(id))||new Set(stableIds).size!==stableIds.length))throw Error('段落来源身份缺失或冲突，已拒绝导出 EPUB 锚点');
const anchors=outline.length?pageAnchors(blocks,outline):new Map(),usedSegmentIds=new Set();const segmentAnchor=b=>{const stable=typeof b.segmentIdentity==='string'&&stableIdentity.test(b.segmentIdentity),raw=stable?b.segmentIdentity:b.segmentId,id=stable?'segment-'+raw:typeof raw==='string'&&/^P\d{4,}-S\d{4,}(?:~\d+)?$/u.test(raw)?'segment-'+raw:'';if(!id||usedSegmentIds.has(id)){if(requireSegmentIdentities)throw Error('EPUB 段落锚点重复，已拒绝导出');return ''}usedSegmentIds.add(id);return id};
const translated=b=>includeTranslations&&typeof b.translation==='string'&&b.translation.trim()?'<p class="translation" lang="zh-CN">'+esc(b.translation)+'</p>':'';
const files=[['mimetype','application/epub+zip'],['META-INF/container.xml','<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>']],manifest=[],spine=[],toc=[],ncx=[];const uid='urn:uuid:'+crypto.randomUUID();let current=null;const sections=[];const add=(label)=>{current={label,parts:[],targets:[]};sections.push(current);return current};const safeImg=(im,i,inline=false)=>{const path='image-'+i+'.jpg';files.push(['EPUB/'+path,im.bytes]);manifest.push('<item id="img'+i+'" href="'+path+'" media-type="image/jpeg"'+(im.cover?' properties="cover-image"':'')+'/>');const tag=inline?'span':'div';return '<'+tag+' class="illustration"><img src="'+path+'" alt="'+(im.cover?'封面':'插图')+'"/></'+tag+'>'};// A manually chosen cover is publication-level front matter, not an inline
// illustration. Place it first even when its source PDF page is later, so
// a cover cannot terminate a chapter or capture that chapter's following text.
const covers=images.filter(im=>im.cover);
if(covers.length>1)throw Error('EPUB 只能指定一个封面');
const sorted=[...covers,...images.filter(im=>!im.cover).sort((a,b)=>a.page-b.page)];
let j=0;const insert=()=>{const im=sorted[j],p=safeImg(im,j);if(im.cover){add('封面').parts.push(p);if(im.page===1)current.navLabel=outline.find(x=>x.page===1)?.title;current=null}else{if(!current)add('插图');current.parts.push(p)}j++};if(covers.length)insert();
for(const b of blocks){const sourceId=segmentAnchor(b);while(j<sorted.length&&sorted[j].page<b.page)insert();if(b.heading){add(b.text.trim());current.parts.push('<h1'+(sourceId?' id="'+sourceId+'"':'')+'>'+esc(b.text.trim())+'</h1>'+translated(b))}else{if(!current)add('正文');let text='',offset=0;for(const anchor of b.imageBreaks||[]){if(!Number.isInteger(anchor.offset)||anchor.offset<offset||anchor.offset>b.text.length)throw Error('插图锚点无效');if(j<sorted.length&&sorted[j].page===anchor.page&&!sorted[j].cover){text+=esc(b.text.slice(offset,anchor.offset))+safeImg(sorted[j],j,true);offset=anchor.offset;j++}}const marker=anchors.get(b),id=marker?'source-page-'+marker.page:'';
      if(marker)current.targets.push({id,title:marker.title});
      current.parts.push((sourceId?'<span id="'+sourceId+'"></span>':'')+'<p'+(id?' id="'+id+'"':'')+'>'+text+esc(b.text.slice(offset))+'</p>'+translated(b))}}while(j<sorted.length)insert();const wrapper=(label,body)=>'<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="ja"><head><title>'+esc(label)+'</title><link rel="stylesheet" href="style.css"/></head><body>'+body+'</body></html>';for(const [i,s] of sections.entries()){if(!s.parts.length)continue;const id='s'+i,path=id+'.xhtml';files.push(['EPUB/'+path,wrapper(s.label,s.parts.join('\n'))]);manifest.push('<item id="'+id+'" href="'+path+'" media-type="application/xhtml+xml"/>');spine.push('<itemref idref="'+id+'"/>');for(const [label,href] of [[s.navLabel||s.label,path],...s.targets.map(t=>[t.title,path+'#'+t.id])]){
      toc.push('<li><a href="'+href+'">'+esc(label)+'</a></li>');
      const order=toc.length;
      ncx.push('<navPoint id="np'+order+'" playOrder="'+order+'"><navLabel><text>'+esc(label)+'</text></navLabel><content src="'+href+'"/></navPoint>');
    }}files.push(['EPUB/style.css','html{writing-mode:'+(vertical?'vertical-rl':'horizontal-tb')+';'+(vertical?'-epub-writing-mode:vertical-rl;':'')+'}body{font-family:serif;line-height:1.8;margin:5%}p{margin:0;white-space:pre-wrap}.translation{margin-block:.9em 1.8em;padding-inline-start:.6em;border-inline-start:.1em solid currentColor;font-size:.94em}h1{font-size:1.3em;break-before:page;white-space:pre-wrap}.illustration{display:block;writing-mode:horizontal-tb;text-align:center;break-before:page;break-after:page}.illustration img{max-width:100%;max-height:90vh;object-fit:contain}']);files.push(['EPUB/nav.xhtml',wrapper('目次','<nav epub:type="toc" id="toc"><h1>目次</h1><ol>'+toc.join('')+'</ol></nav>')]);files.push(['EPUB/toc.ncx','<?xml version="1.0" encoding="UTF-8"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="'+esc(uid)+'"/><meta name="dtb:depth" content="1"/></head><docTitle><text>'+esc(title)+'</text></docTitle><navMap>'+ncx.join('')+'</navMap></ncx>']);files.push(['EPUB/content.opf','<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="ja"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">'+esc(uid)+'</dc:identifier><dc:title>'+esc(title)+'</dc:title>'+(author?'<dc:creator>'+esc(author)+'</dc:creator>':'')+'<dc:language>ja</dc:language>'+(includeTranslations?'<dc:language>zh-CN</dc:language>':'')+'<meta property="dcterms:modified">'+new Date().toISOString().replace(/\.\d+Z$/,'Z')+'</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="style.css" media-type="text/css"/><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>'+manifest.join('')+'</manifest><spine toc="ncx" page-progression-direction="'+(vertical?'rtl':'ltr')+'">'+spine.join('')+'</spine></package>']);return zip(files,{compress})}


// Use the same heading flags as EPUB, preserving every non-heading paragraph.
// Pre-heading text is not silently discarded; sequence numbers prevent collisions.
export function makeChapterTxtZip(blocks,{compress=true}={}){
  if(!blocks.length)throw Error('没有可导出的正文');
  const sections=[];let current=null;
  for(const b of blocks){
    if(b.heading){current={title:b.text.trim(),paragraphs:[]};sections.push(current)}
    else{if(!current){current={title:'正文',paragraphs:[]};sections.push(current)}current.paragraphs.push(b.text)}
  }
  const width=Math.max(3,String(sections.length).length);
  const files=sections.map(({title,paragraphs},i)=>{
    const full=title.replace(/[<>:"/\\|?*\u0000-\u001f]/gu,'_').replace(/[. ]+$/u,'')||'正文';
    let safe='';for(const c of full){if(enc.encode(safe+c).length>220)break;safe+=c}
    return [String(i+1).padStart(width,'0')+'_'+safe+'.txt',title+'\n\n'+paragraphs.join('\n')+'\n'];
  });
  return zip(files,{compress,type:'application/zip'});
}
