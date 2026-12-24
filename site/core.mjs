// NovlinaPDF: geometry-first extraction. no OCR or language guessing.
export const VERSION='1.1.6';
const med=a=>{let b=[...a].sort((x,y)=>x-y);return b.length?(b[Math.floor((b.length-1)/2)]+b[Math.floor(b.length/2)])/2:10};
const min=(a,k)=>Math.min(...a.map(x=>x[k])),max=(a,k)=>Math.max(...a.map(x=>x[k]));
export const compact=s=>s.replace(/\s/gu,'');
const newHash=()=>({a:0x811c9dc5,b:0x9e3779b9});
function hashFeed(hash,value){const s=String(value);let {a,b}=hash;for(let i=0;i<s.length;i++){const c=s.charCodeAt(i);a=Math.imul(a^c,0x01000193);b=Math.imul(b^c,0x85ebca6b);b^=b>>>13}return {a:Math.imul(a,0x01000193)>>>0,b:Math.imul(b,0x85ebca6b)>>>0}}
const hashText=hash=>hash.a.toString(16).padStart(8,'0')+hash.b.toString(16).padStart(8,'0');
function identityHash(prefix,value){return prefix+'-'+hashText(hashFeed(newHash(),JSON.stringify(value)))}
const identityNumber=n=>Number.isFinite(n)?Math.round(n*100)/100:null;
const semantic=s=>Array.from(s,c=>/[\u2f00-\u2fd5\ufe10-\ufe19\ufe30-\ufe48]/u.test(c)?c.normalize('NFKC'):c).join('');
const native=c=>c.w===1||Math.abs(c.dir[1])>Math.abs(c.dir[0]);
export function parseRanges(s,n){const out=new Set();for(const t of s.split(/[,，、\s]+/u).filter(Boolean)){const m=/^(\d+)(?:[-–](\d+))?$/.exec(t);if(!m)throw Error('无效页码范围: '+t);const a=+m[1],b=+(m[2]||m[1]);if(a<1||b<a||b>n)throw Error('页码超出范围: '+t);for(let i=a;i<=b;i++)out.add(i)}return out}
// Keep this criterion identical in thumbnails and extraction. Scanned books
// can have a useful text layer, so overlap is evidence for review, not removal.
export function isFullPageImage([x,y,r,b],[x0,y0,x1,y1]){
  const w=Math.max(0,Math.min(r,x1)-Math.max(x,x0));
  const h=Math.max(0,Math.min(b,y1)-Math.max(y,y0));
  const area=(r-x)*(b-y);
  return area>0&&w*h>=.9*area;
}
export function collect(page,threshold=8,captureSpaces=false,unclip=false,inspectImages=false){
  let fullPageImage=false;
  const bounds=page.getBounds(),[ox,oy,x1,y1]=bounds,chars=[],lines=[],spaces=[];
  let current=null,small=0,rubySmall=0,otherSmall=0,order=0,sourceOrder=0,pageHash=newHash();
  const feedPage=value=>{pageHash=hashFeed(pageHash,JSON.stringify(value))};
  const point=n=>identityNumber(n);
  feedPage(['bounds',bounds.map(point)]);
  const options='preserve-whitespace'+(unclip?',clip=no':'')+(inspectImages?',preserve-images':'');
  const st=page.toStructuredText(options);
  try{st.walk({
    onImageBlock(box,matrix,image){
      try{
        fullPageImage ||= isFullPageImage(bounds,box);
        let size=[];try{size=[image.getWidth(),image.getHeight()]}catch{}
        feedPage(['image',Array.from(box,point),Array.from(matrix||[],point),size]);
      }finally{image.destroy()}
    },
    beginLine(_b,w,dir){current={w,dir,chars:[],gap:'',previous:null};lines.push(current);feedPage(['line',point(w),Array.from(dir||[],point)])},
    onChar(c,o,_font,size,q){
      let bold=false;
      try{if(captureSpaces&&size>=threshold&&c.trim())bold=!!_font.isBold?.()}finally{_font.destroy()}
      if(!current)throw Error('Missing line');
      const stableOrder=sourceOrder++;
      const origin=[point(o[0]-ox),point(o[1]-oy)],quad=Array.from(q||[],point);
      feedPage(['char',String(c),origin,quad,point(size),point(current.w),Array.from(current.dir||[],point)]);
      if(c.trim())current.chars.push({x:o[0]-ox,y:o[1]-oy});
      if(size<threshold){current.gap='';current.previous=null;small++;if(c.trim()){if(native(current)&&Math.abs(size-7)<.25)rubySmall++;else otherSmall++}return}
      if(!c.trim()){
        if(current.previous!==null&&!native(current)&&/^[ \u00a0\u3000]+$/u.test(c))current.gap+=c;
        if(captureSpaces)spaces.push({c:semantic(c),x:o[0]-ox,y:o[1]-oy,size,w:current.w,dir:current.dir});
        return;
      }
      const x0=Math.min(q[0],q[2],q[4],q[6])-ox,x1=Math.max(q[0],q[2],q[4],q[6])-ox,y0=Math.min(q[1],q[3],q[5],q[7])-oy,y1=Math.max(q[1],q[3],q[5],q[7])-oy;
      chars.push({c:semantic(c),raw:c,x:o[0]-ox,y:o[1]-oy,x0,x1,y0,y1,size,w:current.w,dir:current.dir,order:order++,sourceOrder:stableOrder,...(current.gap?{gap:current.gap,previous:current.previous}:{}),...(captureSpaces?{bold}:{})});
      current.previous=order-1;current.gap='';
    }
  })}finally{st.destroy()}
  let v=0,h=0,a=0;
  for(const l of lines){let n=l.chars.length;if(!n)continue;if(native(l)){v+=n;continue}if(n<3){a+=n;continue}let x=max(l.chars,'x')-min(l.chars,'x'),y=max(l.chars,'y')-min(l.chars,'y');if(y>x*1.25)v+=n;else if(x>y*1.25)h+=n;else a+=n}
  return {width:x1-ox,height:y1-oy,physicalPageIdentity:'page-'+hashText(pageHash),chars,small,rubySmall,otherSmall,...(fullPageImage?{fullPageImage:true}:{}),...(captureSpaces?{spaces}:{}),orientation:h>Math.max(1,v)*2&&h>=a*.25?'horizontal':'vertical'};
}
// This key is scoped to one open document. Compare normalized extraction
// settings, not EPUB-only metadata or the spelling/order of page ranges.
export function reviewProcessingKey(s,skip,illustrations){
  const ordered=ns=>[...ns].sort((a,b)=>a-b);
  const tags=Object.entries(s.pageTags||{}).filter(([,tag])=>tag!=='body').sort(([a],[b])=>Number(a)-Number(b));
  return JSON.stringify([Number(s.threshold),s.direction||'auto',s.split||'auto',Number(s.cover||0),
    ordered(skip),ordered(illustrations),tags,s.indent!==false,s.filterNotes!==false]);
}
export function reviewProcessAction(previousKey,nextKey,decisions,discard=false){
  if(!decisions)return 'process';
  return previousKey===nextKey?'preserve':discard===true?'process':'confirm-discard';
}
// Keep MuPDF's visible word separators only when both sides still occupy the
// same horizontal output row in their original order. Never infer spaces from
// distances, cross a line/filtered glyph, or contaminate vertical ruby grids.
function horizontalGap(g,i){return i>0&&g[i].gap&&g[i].previous===g[i-1].order?g[i].gap:''}
function rowText(g){return g.map((c,i)=>horizontalGap(g,i)+c.c).join('')}
function groupContent(g,horizontal){
  let text='',index=0;const damage=[];
  for(let i=0;i<g.length;i++){
    const c=g[i],gap=horizontal?horizontalGap(g,i):'';
    text+=gap+c.c;index+=gap.length;
    if(c.c.includes('\ufffd'))damage.push({index,bbox:[c.x0,c.y0,c.x1,c.y1]});
    index+=c.c.length;
  }
  return {text,damage};
}
// Test a complete horizontal footer row before deleting any glyph. A numeric
// suffix embedded in text is never treated as a standalone page number.
function footer(chars,w,h,profile=false,no=0){
  const rows=tracks(chars.filter(c=>!native(c)&&c.y>h*.88),'horizontal');
  const remove=new Set();let verifiedPageNumber=null,suspectPageNumber=null;const suspectRows=[];
  for(const row of rows){
    const text=rowText(row),size=med(row.map(c=>c.size));
    if(!/^[0-9]{1,4}$/u.test(text))continue;
    const center=(min(row,'x')+max(row,'x')+size)/2;
    if(Math.abs(center-w/2)>w*.16||row.some((c,i)=>i>0&&c.x-row[i-1].x>Math.max(c.size,row[i-1].size)*1.25))continue;
    const isolated=!chars.some(c=>native(c)&&c.y0<max(row,'y1')&&c.y1>min(row,'y0')&&c.x0<max(row,'x1')+size*.5&&c.x1>min(row,'x0')-size*.5);
    const known=!!profile&&webDimensions({width:w,height:h});
    const templateRow=known&&row.every(c=>Math.abs(c.y-538.58)<.3&&Math.abs(c.size-12)<.2&&c.x>=385&&c.x<=465);
    let exact=templateRow&&no>1&&text===String(no-1);
    // One expected single-digit footer may have been reprinted at a
    // different point size. Require both boxes to cover the same ink
    // location, an exact original template digit, and no touching body.
    if(!exact&&known&&isolated&&no>=2&&no<=10&&row.length===2&&row.every(c=>c.c===String(no-1))){
      const [a,b]=row;
      const canonical=row.some(c=>Math.abs(c.y-538.58)<.3&&Math.abs(c.size-12)<.2&&c.x>=385&&c.x<=465);
      const area=c=>(c.x1-c.x0)*(c.y1-c.y0);
      const overlap=Math.max(0,Math.min(a.x1,b.x1)-Math.max(a.x0,b.x0))*Math.max(0,Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0));
      const smaller=Math.min(area(a),area(b));
      if(canonical&&smaller>0&&row.every(c=>c.size>=10&&c.size<=16)&&Math.abs(a.x-b.x)<2&&Math.abs(a.y-b.y)<2&&overlap/smaller>=.85)exact=true;
    }
    if(profile&&!known){
      // Within a recognized publication leave its pre-existing off-size
      // fallback unchanged; document-level corroboration is for generic PDFs.
      if(isolated)for(const c of row)remove.add(c.order);else suspectPageNumber=text;
      continue;
    }
    if(!profile){
      // Position alone cannot distinguish a date, value or section number
      // from a folio. Keep it in the page cache until other pages corroborate it.
      suspectPageNumber=text;
      if(isolated){
        const top=min(row,'y0'),left=min(row,'x0')-size/2,right=max(row,'x1')+size/2,ids=new Set(row.map(c=>c.order));
        if(chars.every(c=>ids.has(c.order)||c.y1<top-size*(c.x0<right&&c.x1>left?1:.7)))suspectRows.push(row);
      }
      continue;
    }
    if(!exact){suspectPageNumber=text;if(templateRow)suspectRows.push(row);continue}
    for(const c of row)remove.add(c.order);
    if(exact)verifiedPageNumber=String(no-1);
  }
  return [chars.filter(c=>!remove.has(c.order)),remove.size,verifiedPageNumber,suspectPageNumber,suspectRows];
}
export function splitY(chars,w,h,mode='auto'){if(mode==='off')return null;const fallback=mode==='force'?h/2:null;if(chars.length<80)return fallback;const intervals=chars.map(c=>[c.y0,c.y1]).sort((a,b)=>a[0]-b[0]),occupied=[];for(const [a,b] of intervals){const last=occupied.at(-1);if(last&&a<=last[1])last[1]=Math.max(last[1],b);else occupied.push([a,b])}const gaps=[],minGap=Math.max(6,med(chars.map(c=>c.size))*.72);for(let i=1;i<occupied.length;i++){const a=occupied[i-1][1],b=occupied[i][0],mid=(a+b)/2;if(b-a>=minGap&&mid/h>=.42&&mid/h<=.58)gaps.push({gap:b-a,mid})}gaps.sort((a,b)=>b.gap-a.gap||Math.abs(a.mid/h-.5)-Math.abs(b.mid/h-.5));if(!gaps.length)return fallback;const y=gaps[0].mid,t=chars.filter(c=>c.y<y),b=chars.filter(c=>c.y>=y),n=Math.max(40,Math.floor(chars.length*.18));if(Math.min(t.length,b.length)<n||Math.min(t.length,b.length)/Math.max(t.length,b.length)<.35)return fallback;const overlap=Math.max(0,Math.min(max(t,'x1'),max(b,'x1'))-Math.max(min(t,'x0'),min(b,'x0')));if(overlap/Math.max(1,Math.min(max(t,'x1')-min(t,'x0'),max(b,'x1')-min(b,'x0')))<.55||Math.min(max(t,'y1')-min(t,'y0'),max(b,'y1')-min(b,'y0'))<h*.18)return fallback;return y}
export function tracks(chars,orientation){if(!chars.length)return [];const v=orientation==='vertical',axis=v?'x':'y',inline=v?'y':'x',tol=Math.max(.75,Math.min(med(chars.map(c=>c.size))*.42,4.4,5)),clusters=[];const sorted=[...chars].sort((a,b)=>(v?-1:1)*(a[axis]-b[axis])||a[inline]-b[inline]||a.order-b.order);for(const c of sorted){let best=null,dist=tol+1;for(const g of clusters){const d=Math.abs(g.center-c[axis]);if(d<=tol&&d<dist){best=g;dist=d}}if(!best)clusters.push({center:c[axis],chars:[c]});else{best.chars.push(c);const n=best.chars.length;best.center=(best.chars[Math.floor((n-1)/2)][axis]+best.chars[Math.floor(n/2)][axis])/2}}clusters.sort((a,b)=>(v?-1:1)*(a.center-b.center));return clusters.map(g=>g.chars.sort((a,b)=>v?(Math.round(a.y*100)-Math.round(b.y*100)||Number(native(b))-Number(native(a))||a.y-b.y||a.order-b.order):(a.x-b.x||a.order-b.order)))}
// In some typeset PDFs the two horizontal exclamation marks following a
// vertical fullwidth Latin glyph share its cell. Their baseline is about
// 0.05pt above the native glyph: sorting by Y alone rotates the group.
// Work on the already isolated generic column, never across its neighbors.
function orderGenericCell(g){
  if(g.length<3||!g.some(c=>c.w===0&&c.c==='!'))return g;
  for(let i=0;i+2<g.length;i++){
    const three=g.slice(i,i+3),letter=three.find(c=>c.w===1&&c.dir[1]>.99&&/^[Ａ-Ｚａ-ｚ]$/u.test(c.c));
    if(!letter)continue;
    const marks=three.filter(c=>c.w===0&&c.dir[0]>.99&&c.c==='!').sort((a,b)=>a.x-b.x);
    if(marks.length!==2)continue;
    const [a,b]=marks,z=letter.size,tol=Math.min(.15,z*.02);
    if(!(z>0)||three.some(c=>Math.abs(c.size-z)>.1||Math.abs(c.y-letter.y)>tol)||
       [g[i-1],g[i+3]].some(c=>c&&Math.abs(c.y-letter.y)<=tol))continue;
    if(a.x<=letter.x+.05*z||b.x-a.x<.15*z||b.x-a.x>.5*z||
       a.x0<letter.x0||b.x1>letter.x1+.04*z||Math.abs(b.x0-a.x1)>.07*z||
       Math.abs((a.x0+b.x1-letter.x0-letter.x1)/2)>.08*z)continue;
    g[i]=letter;g[i+1]=a;g[i+2]=b;i+=2;
  }
  return g;
}
const physicalPageId=no=>`P${String(no).padStart(4,'0')}`;
function sourceFingerprintFor(block){
  if(typeof block?.text!=='string'||!Array.isArray(block.box)||block.box.some(n=>!Number.isFinite(n)))return null;
  return identityHash('srcf',[block.text,block.box.map(identityNumber),block.orientation||'']);
}
function sourceIdentityFor(block){
  const fingerprint=block?.sourceFingerprint||sourceFingerprintFor(block);
  return fingerprint?(block.physicalPageIdentity?identityHash('src',[block.physicalPageIdentity,fingerprint]):fingerprint):null;
}
function assignPageIds(result,no){
  result.pageId=physicalPageId(no);
  result.physicalPageIdentity??=null;
  for(const [i,block] of result.blocks.entries()){
    block.pageId=result.pageId;
    block.segmentId=`${result.pageId}-S${String(i+1).padStart(4,'0')}`;
    block.physicalPageIdentity=result.physicalPageIdentity;
    block.sourceFingerprint??=sourceFingerprintFor(block);
    block.sourceIdentity??=sourceIdentityFor(block);
  }
  return result;
}
export function attachStableSegmentIds(pages,formatted){
  for(const page of pages){
    page.pageId??=physicalPageId(page.page);
    for(const [i,block] of page.blocks.entries()){
      block.pageId??=page.pageId;
      block.segmentId??=`${page.pageId}-S${String(i+1).padStart(4,'0')}`;
      block.physicalPageIdentity??=page.physicalPageIdentity??null;
      block.sourceFingerprint??=sourceFingerprintFor(block);
      block.sourceIdentity??=sourceIdentityFor(block);
    }
  }
  const pageIdentityCounts=new Map();
  for(const page of pages)if(page.physicalPageIdentity)pageIdentityCounts.set(page.physicalPageIdentity,(pageIdentityCounts.get(page.physicalPageIdentity)||0)+1);
  for(const page of pages)if(page.physicalPageIdentity&&pageIdentityCounts.get(page.physicalPageIdentity)>1){
    page.physicalPageIdentityAmbiguous=true;
    for(const block of page.blocks){block.sourceIdentity=null;block.identityWarnings=[...new Set([...(block.identityWarnings||[]),'duplicate-page-identity'])]}
  }
  const raw=pages.flatMap(page=>page.blocks),sources=formatted.map(block=>
    (Array.isArray(block.source)?block.source:[]).map(i=>Number.isInteger(i)&&i>=0?raw[i]||null:null));
  const rawIdCounts=new Map(),sourceIdentityCounts=new Map();
  for(const block of raw){
    if(block.segmentId)rawIdCounts.set(block.segmentId,(rawIdCounts.get(block.segmentId)||0)+1);
    if(block.sourceIdentity)sourceIdentityCounts.set(block.sourceIdentity,(sourceIdentityCounts.get(block.sourceIdentity)||0)+1);
  }
  for(const block of raw){
    const warnings=new Set(block.identityWarnings||[]);
    if(block.segmentId&&rawIdCounts.get(block.segmentId)>1)warnings.add('duplicate-segment-id');
    if(block.sourceIdentity&&sourceIdentityCounts.get(block.sourceIdentity)>1){warnings.add('duplicate-source-identity');block.sourceIdentity=null}
    if(warnings.size)block.identityWarnings=[...warnings];
  }
  const totals=new Map();
  for(const rows of sources){const base=rows[0]?.segmentId;if(base)totals.set(base,(totals.get(base)||0)+1)}
  const occurrences=new Map();
  for(const [i,block] of formatted.entries()){
    const rows=sources[i],ids=rows.map(row=>row?.segmentId).filter(Boolean),sourceIdentities=rows.map(row=>row?.sourceIdentity??null),sourceFingerprints=rows.map(row=>row?.sourceFingerprint??null),base=ids[0];
    const warnings=new Set(block.identityWarnings||[]);
    for(const row of rows)for(const warning of row?.identityWarnings||[])warnings.add(warning);
    const sourceValid=rows.length>0&&rows.every(row=>row&&row.sourceFingerprint);
    if(!sourceValid||sourceIdentities.some(id=>!id))warnings.add('missing-source-identity');
    block.pageId=physicalPageId(block.page);
    block.sourceSegmentIds=ids;
    block.sourceIdentities=sourceIdentities;
    block.sourcePageIdentities=rows.map(row=>row?.physicalPageIdentity??null);
    const page=pages.find(item=>item.page===block.page);
    block.physicalPageIdentity=page?.physicalPageIdentity??rows[0]?.physicalPageIdentity??null;
    if(base){
      const occurrence=(occurrences.get(base)||0)+1;
      occurrences.set(base,occurrence);
    block.segmentId=totals.get(base)>1?`${base}~${occurrence}`:base;
    }else block.segmentId=null;
    block.sourceFingerprints=sourceFingerprints;
    block.segmentFingerprint=sourceValid?identityHash('segf',[sourceFingerprints,block.text,!!block.heading]):null;
    block.segmentIdentity=warnings.size?null:identityHash('seg',[sourceIdentities,block.text,!!block.heading]);
    if(warnings.size)block.identityWarnings=[...warnings];
  }
  const segmentIdentityCounts=new Map();
  for(const block of formatted)if(block.segmentIdentity)segmentIdentityCounts.set(block.segmentIdentity,(segmentIdentityCounts.get(block.segmentIdentity)||0)+1);
  for(const block of formatted)if(block.segmentIdentity&&segmentIdentityCounts.get(block.segmentIdentity)>1){
    block.segmentIdentity=null;
    block.identityWarnings=[...new Set([...(block.identityWarnings||[]),'duplicate-formatted-identity'])];
  }
  return formatted;
}
export function extractPage(page,no,{threshold=8,direction='auto',split='auto',webProfile=false,webTail=false}={}){const d=collect(page,threshold,webProfile,false,!webProfile);if(webProfile&&direction==='auto'&&split==='auto'){restoreQuartzGrid(d);snapWebNarrowGlyphs(d)}const header=legacyHeader(d,webProfile,no),[chars,removed,verifiedPageNumber,suspectPageNumber,suspectRows]=footer(d.chars,d.width,d.height,webProfile,no),y=d.quartzGrid?null:splitY(chars,d.width,d.height,split),orientation=direction!=='auto'?direction:
    // A long verified horizontal running title can outweigh an otherwise
    // entirely native-vertical page in the original orientation vote.
    webProfile?.legacy&&header&&verifiedPageNumber&&chars.length&&chars.every(c=>c.w===1&&Math.abs(c.dir[1])>.9)?'vertical':d.orientation,regions=y===null?[[0,d.quartzGrid?Math.max(d.height+14,max(chars,'y')+.1):d.height,'full']]:[[0,y,'top'],[y,d.height,'bottom']],blocks=[];for(const [a,b,part] of regions){const rr=chars.filter(c=>c.y>=a&&c.y<b),separate=orientation==='vertical'?suspectRows.filter(row=>row.every(c=>c.y>=a&&c.y<b)):[],separateIds=new Set(separate.flatMap(row=>row.map(c=>c.order)));for(const g of [...tracks(rr.filter(c=>!separateIds.has(c.order)),orientation),...separate]){const blockOrientation=separate.includes(g)?'horizontal':orientation;if(!webProfile&&blockOrientation==='vertical')orderGenericCell(g);const {text,damage}=groupContent(g,blockOrientation==='horizontal');if(!text)continue;const avg=g.reduce((s,x)=>s+x.size,0)/g.length;blocks.push({page:no,part,orientation:blockOrientation,text,box:[min(g,'x'),min(g,'y'),max(g,'x')+avg,max(g,'y')+avg],region:[0,a,d.width,b],sourceOrder:Math.min(...g.map(c=>c.sourceOrder)),...(webProfile?{titleBold:g.every(c=>c.bold===true)}:{}),damage})}}const result={page:no,width:d.width,height:d.height,physicalPageIdentity:d.physicalPageIdentity,orientation,...(!blocks.length&&!d.chars.length&&(d.rubySmall+d.otherSmall)>0?{noBodyReason:"below-threshold"}:{}),small:d.small,rubySmall:d.rubySmall,otherSmall:d.otherSmall,footer:removed,verifiedPageNumber,suspectPageNumber,header,split:y,blocks,...(d.quartzGrid?{quartzGrid:true}:{})};
  if(d.fullPageImage&&blocks.length)result.fullPageImageText=true;
  // A filtered-empty page is not necessarily an illustration. Certify a
  // full-page raster only in the absence of actual glyphs at *any* size,
  // including those discarded as ruby, small print or running furniture.
  if(d.fullPageImage&&!d.chars.length&&!d.rubySmall&&!d.otherSmall){
    result.fullPageImageOnly=true;
    result.noBodyReason='image-no-text';
  }
  if(!webProfile&&suspectRows.length===1){
  const row=suspectRows[0],last=blocks.at(-1),size=med(row.map(c=>c.size));
  if(last?.text===rowText(row)&&last.orientation==='horizontal'&&Math.abs(last.box[1]-min(row,'y'))<.05&&
    last.text===String(Number(last.text))&&Number(last.text)>0&&blocks.slice(0,-1).some(b=>/[^\s\d]/u.test(b.text))){
    result.genericFolio={number:Number(last.text),x:(min(row,'x0')+max(row,'x1'))/2,y:min(row,'y'),size};
  }
}if(webProfile&&direction==='auto'&&split==='auto'&&webDimensions(d)){if(webTail){const mixed=webMixed(chars,d,result);if(mixed)return assignPageIds(mixed,no)}if(orientation==='vertical'&&y===null)webSpaces(result,d);if(result.webGrid||result.blocks[0]?.heading)recoverOverflowTitle(page,result,d,threshold)}return assignPageIds(result,no)}
// Confirm a repeated physical-footer sequence without mutating cached or
// user-excluded pages. One genuinely empty page (e.g. plate) may interrupt
// printing but the physical-page offset and typography must continue exactly.
export function confirmGenericFolios(pages){
  const out=pages.slice();let run=[];
  function flush(){
    if(run.length>=3)for(const i of run){
      const p=pages[i],b=p.blocks.at(-1);
      out[i]={...p,blocks:p.blocks.slice(0,-1),footer:p.footer+b.text.length,
        suspectPageNumber:null,verifiedPageNumber:b.text};
    }
    run=[];
  }
  for(let i=0;i<pages.length;i++){
    const p=pages[i],f=p.genericFolio;
    if(!f||p.skipped||f.number>p.page||p.page-f.number>32){
      if((p.skipped&&!p.pureIllustration)||p.blocks.length)flush();
      continue;
    }
    const previous=pages[run.at(-1)],anchor=pages[run[0]];
    if(previous&&(!(p.page>previous.page&&p.page-previous.page<=2)||
      p.page-f.number!==anchor.page-anchor.genericFolio.number||
      Math.abs(anchor.width-p.width)>1||Math.abs(anchor.height-p.height)>1||
      Math.abs(anchor.genericFolio.size-f.size)>.35||Math.abs(anchor.genericFolio.y-f.y)>1||
      Math.abs(anchor.genericFolio.x-f.x)>Math.max(2,f.size*.45)))flush();
    run.push(i);
  }
  flush();return out;
}
// Generic layouts use the same exact standalone title for both paragraph
// boundaries and the heading flag shared by the reader, TXT ZIP and EPUB.
const chapterHeading=s=>/^(?:第[一二三四五六七八九十百千〇零0-9０-９]+[章話節巻回幕篇編]|序章|終章|プロローグ|エピローグ)$/u.test(s);
const structural=s=>chapterHeading(s)||/^(?:あとがき|後書き|[×＊*◇◆・…―─\s]{2,})$/u.test(s);
const strong=/[。．︒！？!?‼⁉…‥—―」』﹂﹄）)】》]$/u;
const quotePairs=[['「','」'],['『','』'],['（','）'],['(',')'],['【','】'],['《','》']];
const count=(s,c)=>s.split(c).length-1;const unclosed=s=>quotePairs.some(([a,b])=>count(s,a)>count(s,b));
const startsQuote=s=>/^[「『]/u.test(s);
function bodyBottoms(blocks){const result=new Map(),groups=new Map();for(const b of blocks){if(b.orientation!=='vertical'||structural(b.text))continue;let glyph=Math.max(1,b.box[2]-b.box[0]);if(b.box[3]-b.box[1]<glyph*10)continue;let k=b.page+':'+b.part;if(!groups.has(k))groups.set(k,[]);groups.get(k).push({b,glyph,y:b.box[3]})}for(const items of groups.values()){let clusters=[];for(const i of items.sort((a,b)=>a.y-b.y)){let c=clusters.at(-1);if(c&&Math.abs(i.y-c[0].y)<=Math.min(i.glyph,c[0].glyph)*.6)c.push(i);else clusters.push([i])}let c=clusters.filter(c=>c.length>=3).sort((a,b)=>b.length-a.length||b.at(-1).y-a.at(-1).y)[0];if(c){let bottom=c.reduce((s,i)=>s+i.y,0)/c.length;for(const i of items)result.set(i.b,bottom)}}return result}
function fullish(b,bottoms){const glyph=Math.max(1,b.box[2]-b.box[0]),bottom=bottoms.get(b);if(bottom!==undefined)return Math.abs(bottom-b.box[3])<=glyph*1.5;return (b.box[3]-b.region[1])/(b.region[3]-b.region[1])>=.855&&b.region[3]-b.box[3]<=Math.max(84,glyph*6)}
function canJoin(text,last,next,bottoms){if(last.heading||next.heading||structural(text)||structural(next.text)||last.orientation!=='vertical'||next.orientation!=='vertical'||next.page-last.page>1)return false;const s=next.text;const same=last.page===next.page&&last.part===next.part;const indent=same&&next.box[1]-last.box[1]>=Math.max(5,Math.min(last.box[2]-last.box[0],next.box[2]-next.box[0])*.65);if(!unclosed(text)&&indent)return false;if(unclosed(text))return !startsQuote(s)||/^(「「|『『)/u.test(s);if(!fullish(last,bottoms))return false;if(/[」』]$/u.test(text)&&/^(から|まで|より|って|[をがにへとではのもや])/u.test(s))return true;if(strong.test(text)||startsQuote(s))return false;return /^[\u2e80-\u2fff\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff々〃〆ヶヵー０-９、。！？!?」』]/u.test(s)}
function splitDialogue(s){const out=[],spans=[];let depth=0,start=0;for(let i=0;i<s.length;i++){if(s[i]==='「'){if(depth===0)start=i;depth++}else if(s[i]==='」'&&depth>0&&--depth===0)spans.push([start,i+1])}let pos=0;for(const [a,b] of spans){if(a===0||(pos>0&&!s.slice(pos,a).trim())||/[。！？!?‼⁉]$/u.test(s.slice(0,a).trimEnd())){if(s.slice(pos,a).trim())out.push(s.slice(pos,a).trim());out.push(s.slice(a,b));pos=b}}if(s.slice(pos).trim())out.push(s.slice(pos).trim());return out.length?out:[s]}
// Explicit continuity is a second pass, limited to adjacent source pages. It never rewrites glyphs.
function explicit(groups,bottoms){const out=[];const near=(a,b,same=false)=>same?a.last.page===b.first.page:b.first.page-a.last.page<=1;const inline=s=>/^[「『]/u.test(s)&&s.indexOf(s[0]==='「'?'」':'』',1)===s.length-1;const term=s=>{if(!startsQuote(s))return false;const n=s.indexOf(s[0]==='「'?'」':'』',1);return n>0&&n<s.length-1};const join=(a,b)=>({first:a.first,last:b.last,text:a.text+b.text,source:[...a.source,...b.source]});for(let i=0;i<groups.length;i++){let a=groups[i],b=groups[i+1],c=groups[i+2];if(b&&!a.first.heading&&!b.first.heading&&!structural(a.text)&&!structural(b.text)&&near(a,b)){if(c&&!c.first.heading&&!structural(c.text)&&near(a,b,true)&&near(b,c,true)&&!startsQuote(a.text)&&!strong.test(a.text)&&inline(b.text)&&/^(と|って|とも|などと|そう)/u.test(c.text)){out.push(join(join(a,b),c));i+=2;continue}if((/^(──|――|—|―)/u.test(b.text)&&!strong.test(a.text)&&fullish(a.last,bottoms))||(!startsQuote(a.text)&&a.text.endsWith('、')&&startsQuote(b.text)&&near(a,b,true))||(!startsQuote(a.text)&&!strong.test(a.text)&&term(b.text))){out.push(join(a,b));i++;continue}if(c&&!c.first.heading&&a.text.endsWith('、')&&/^（.{0,38}）$/u.test(b.text)&&c.text.length<=24&&strong.test(c.text)&&near(a,b,true)&&near(b,c,true)){out.push(join(join(a,b),c));i+=2;continue}}out.push(a)}return out}
export function formatBlocks(blocks,{indent=true}={}){const bottoms=bodyBottoms(blocks),groups=[],out=[];for(let i=0;i<blocks.length;i++){let first=blocks[i],last=first,s=first.text,ids=[i];while(i+1<blocks.length&&ids.length<65&&canJoin(s,last,blocks[i+1],bottoms)){last=blocks[++i];s+=last.text;ids.push(i)}groups.push({first,last,text:s,source:ids})}for(const g of explicit(groups,bottoms)){if(g.first.heading){out.push({page:g.first.page,endPage:g.last.page,source:g.source,text:g.text,heading:true});continue}for(const text of splitDialogue(g.text)){out.push({page:g.first.page,endPage:g.last.page,source:g.source,text:indent&&!structural(text)&&!startsQuote(text)?'　'+text:text,heading:chapterHeading(text)})}}const before=compact(blocks.map(b=>b.text).join('')),after=compact(out.map(b=>b.text).join(''));if(before!==after)throw Error('字符保全失败，拒绝导出格式化文本');return out}

// Narrow profile: signature plus known A4 landscape grid. Other documents retain general extraction.
const webDimensions=d=>Math.abs(d.width-841.89)<1&&Math.abs(d.height-595.28)<1;
export function identifyWeb(page){const d=collect(page,0),t=d.chars.map(c=>c.c).join('');if(!webDimensions(d)||!t.includes('pdfnovels.net'))return false;if(t.includes('タテ書き小説ネット'))return true;if(!t.normalize('NFKC').includes('PDF小説ネット')||!t.includes('ウメ研究所'))return false;const horizontal=d.chars.filter(c=>!native(c)&&c.size>=12);const rows=tracks(horizontal,'horizontal');const title=rows[0]?.map(c=>c.c).join('');return title?{legacy:true,title}:false}
// Legacy generated PDF headers are a single repeated title at x=99.21, y=68.03, 12 pt.
// Require exact title from the signed cover, not an arbitrary running header.
function legacyHeader(d,profile,no){if(no<=1||!profile?.legacy||!webDimensions(d))return 0;const header=d.chars.filter(c=>!native(c)&&Math.abs(c.y-68.03)<.3&&Math.abs(c.size-12)<.2).sort((a,b)=>a.x-b.x);if(!header.length||Math.abs(header[0].x-99.21)>.5||header.map(c=>c.c).join('')!==profile.title)return 0;const ids=new Set(header.map(c=>c.order));d.chars=d.chars.filter(c=>!ids.has(c.order));return header.length}

const webTitle=s=>/^(?:[０-９0-9]{1,5}(?:[（(](?:後書き|あとがき|前書き|まえがき)[）)])?|.{0,40}[〜～~][０-９0-9]{1,4}[〜～~])$/u.test(s.trim())||structural(s);
const webStructural=s=>structural(s)||/^[＋+]{2,}$/u.test(s.trim());
const webTerminal=/[。！？!?」』）】…‥]$/u;
const webUnclosed=s=>[['「','」'],['『','』'],['（','）'],['〈','〉'],['《','》']].some(([a,b])=>s.split(a).length>s.split(b).length);
// The site uses a distinct title column, offset from the body grid.
// A signed pdfnovels cover plus the original 14 pt / 22.68 pt grid is
// required. Quartz re-emits the vertical glyphs as horizontal singletons,
// shifted exactly 14 pt upward; the footer is still a horizontal 12 pt row.
// Do not promote a general horizontal document or simulate bold text.
function restoreQuartzGrid(d){
  if(!webDimensions(d))return false;
  const body=d.chars.filter(c=>Math.abs(c.size-14)<.2), horizontal=body.filter(c=>!native(c));
  if(body.length<4||horizontal.length/body.length<.97)return false;
  const onGrid=c=>Math.abs((741.35-c.x)/22.68-Math.round((741.35-c.x)/22.68))<.04&&Math.abs((c.y-97.36)/14-Math.round((c.y-97.36)/14))<.08;
  const grid=horizontal.filter(onGrid);if(grid.length/body.length<.97)return false;
  const columns=new Map();for(const c of grid){const k=Math.round((741.35-c.x)/22.68);if(!columns.has(k))columns.set(k,new Set());columns.get(k).add(Math.round((c.y-97.36)/14))}
  if(![...columns.values()].some(c=>c.size>=4))return false;
  const promote=c=>{c.w=1;c.dir=[0,1];c.y+=14;if(c.y0!==undefined){c.y0+=14;c.y1+=14}};
  for(const c of horizontal)if(onGrid(c))promote(c);
  for(const c of d.spaces||[])if(!native(c)&&Math.abs(c.size-14)<.2&&Math.abs(c.x-(741.35-Math.round((741.35-c.x)/22.68)*22.68))<=5.3&&Math.abs((c.y-97.36)/14-Math.round((c.y-97.36)/14))<.08)promote(c);
  d.quartzGrid=true;d.orientation='vertical';return true;
}
// Proportional ASCII punctuation can be emitted with a 5.5 pt x-offset.
// Snap only when the original grid has both adjacent physical glyphs and
// the punctuation's slot is empty. Never move ordinary Japanese glyphs.
function snapWebNarrowGlyphs(d){
  if(!webDimensions(d))return;
  const body=d.chars.filter(c=>c.w===1&&Math.abs(c.size-14)<.2);
  const slot=c=>[Math.round((741.35-c.x)/22.68),Math.round((c.y-111.36)/14)];
  const key=(k,j)=>k+':'+j, cells=new Set();
  for(const c of body){const [k,j]=slot(c);if(Math.abs(c.x-(741.35-22.68*k))<.8&&Math.abs(c.y-(111.36+14*j))<.2)cells.add(key(k,j))}
  for(const c of body){
    if(!/^[!"'(),.:;?]$/u.test(c.raw))continue;
    const [k,j]=slot(c),x=741.35-22.68*k,dx=c.x-x;
    if(Math.abs(dx)<=.8||Math.abs(dx)>6.5||Math.abs(c.y-(111.36+14*j))>.2||cells.has(key(k,j))||!cells.has(key(k,j-1))||!cells.has(key(k,j+1)))continue;
    c.x=x;cells.add(key(k,j));
  }
}
function webTitleGeometry(bs,d){
  const b=bs[0];if(!b||b.text.trim()==='注意事項'||/^[\s◆◇＊*＋+…‥―—─・×]+$/u.test(b.text))return false;
  const pitch=22.68,right=741.35;
  // The Quartz title starts at 111.33 before correction / 125.33 after.
  // Indented prose starts at 111.36 / 125.36. A broad tolerance produces
  // known false positives; accept the narrow proven title signature only.
  const evidence=b.titleBold===true||(d.quartzGrid&&Math.abs(b.box[1]-125.33)<.012&&Math.abs(b.box[2]-b.box[0]-14)<.4);
  return evidence&&Math.abs(b.box[0]-right)<=pitch*.35&&(bs.length===1||b.box[0]-bs[1].box[0]>=pitch*2.5);
}
// One right-edge title column is full; the adjacent second column has the
// same type and top. A gap of at least 2.5 column pitches separates both
// from normal body type. This is a layout signature, not a title regex.
function isWrappedWebTitle(p){
  if(!p||p.skipped||!webDimensions(p)||p.blocks.length<3)return false;
  const [a,b,c]=p.blocks;
  if(!a.titleBold||!b.titleBold||c.titleBold||[a,b].some(x=>x.orientation!=='vertical'||Math.abs(x.box[1]-125.33)>.8||Math.abs(x.box[2]-x.box[0]-14)>.4)||Math.abs(a.box[0]-741.35)>8||Math.abs(b.box[0]-718.67)>.8||a.box[0]-b.box[0]<16||a.box[0]-b.box[0]>24||Math.abs(a.box[3]-531.33)>1||b.box[0]-c.box[0]<22.68*2.5||p.blocks.slice(2).some(x=>x.heading))return false;
  return true;
}
function webSpaces(p,d){
  if(!p.blocks.length)return;const sz=med(d.chars.filter(c=>c.w===1).map(c=>c.size));if(Math.abs(sz-14)>.2)return;
  const onGrid=b=>Math.abs((741.35-b.box[0])/22.68-Math.round((741.35-b.box[0])/22.68))<.05;
  const titleGeometry=webTitleGeometry(p.blocks,d),grid=p.blocks.every((b,i)=>onGrid(b)||(i===0&&titleGeometry));const wrapped=!grid&&isWrappedWebTitle(p);if(!grid&&!titleGeometry&&!wrapped)return;if(grid)p.webGrid=true;
  for(const [i,b] of p.blocks.entries()){
    if(!grid&&i!==0&&!(wrapped&&i===1))continue;
    const glyphs=d.chars.filter(c=>c.w===1&&Math.abs(c.size-14)<.2&&Math.abs(c.x-b.box[0])<.8&&c.y>=b.box[1]-.5&&c.y<=b.box[3]-13.5).sort((a,b)=>a.y-b.y||a.order-b.order);
    const exact=glyphs.map(c=>c.c).join('')===b.text;
    const matches=(d.spaces||[]).filter(c=>c.w===1&&Math.abs(c.size-14)<.2&&Math.abs(c.x-b.box[0])<(exact?5.3:.8));
    const lead=matches.filter(c=>c.y<b.box[1]-.5&&b.box[1]-c.y<=15).sort((a,b)=>a.y-b.y);
    const inner=matches.filter(c=>c.y>b.box[1]+.5&&c.y<b.box[3]-1).sort((a,b)=>a.y-b.y);
    if(exact){
      // The last cell can contain a real ideographic space. Keep its
      // evidence separate from the physical text: it is an internal space
      // only if webFormat independently joins the following column.
      if(grid&&!b.titleBold&&Math.abs(b.box[3]-517.36)<.2){
        const edge=matches.filter(c=>Math.abs(c.y-517.36)<.2);
        if(edge.length===1&&edge[0].c==='　'&&Math.abs(edge[0].x-b.box[0])<.2)b.joinSpace=edge[0].c;
      }
      const last=glyphs.at(-1)?.y??0, slots=new Map();
      for(const c of inner){if(c.y>=last-.5||glyphs.some(g=>Math.abs(g.y-c.y)<.5))continue;const pos=glyphs.filter(g=>g.y<c.y-.5).length;if(pos>0&&pos<glyphs.length)slots.set(pos,(slots.get(pos)||'')+c.c)}
      b.text=glyphs.map((g,j)=>(slots.get(j)||'')+g.c).join('');
    }else{
      // These positions count physical grid cells, not UTF-16 code units.
      // A supplementary ideograph occupies one cell and must remain intact.
      const glyphText=Array.from(b.text);
      for(const c of [...inner].reverse()){
        const pos=Math.round((c.y-b.box[1])/c.size)-inner.filter(x=>x.y<c.y).length;
        if(pos>0&&pos<glyphText.length)glyphText.splice(pos,0,c.c);
      }
      b.text=glyphText.join('');
    }
    // Damage boxes keep PDF coordinates, but their offsets point into the
    // final block text (JS UTF-16), including restored source whitespace.
    if(b.damage?.length){
      const offsets=Array.from(b.text.matchAll(/\uFFFD/gu),m=>m.index);
      if(offsets.length===b.damage.length)b.damage=b.damage.map((d,j)=>({...d,index:offsets[j]}));
    }
    b.leading=lead.map(c=>c.c).join('');b.heading=i===0&&titleGeometry;
    if(b.heading&&d.quartzGrid&&!b.titleBold)b.headingEvidence='quartz-title-grid';
  }
}
// Generated PDFs can paint long bold titles beyond the paper edge. Recover only the
// proven same-column suffix, never indiscriminately extract off-page text.
function recoverOverflowTitle(page,result,d,threshold){
  const h=result.blocks[0];
  // Quartz reprints flatten vertical glyphs and lose their bold font flag.
  // Reopen only a signed, proven title column crossing the physical edge.
  const quartz=!!(h?.headingEvidence==='quartz-title-grid'&&result.quartzGrid&&h.box[3]>=d.height);
  if(!h?.heading||(!h.titleBold&&!quartz)||h.box[3]<d.height-14||h.orientation!=='vertical')return;
  try{
    // A one-cell gap at the edge is allowed *only* when MuPDF already
    // returned that same title tail with ordinary clipping. Do not widen
    // clip=no into a path for unrelated or deliberately clipped text.
    const edgeGap=h.box[3]<d.height-2;
    const u=edgeGap?d:collect(page,threshold,true,true);if(quartz&&!restoreQuartzGrid(u))return;
    if(!edgeGap)snapWebNarrowGlyphs(u);
    const glyph=Math.max(1,h.box[2]-h.box[0]);
    const same=c=>c.w===1&&Math.abs(c.dir[1])>.9&&Math.abs(c.x-h.box[0])<.8&&Math.abs(c.size-glyph)<.4&&c.y>=h.box[1]-.8;
    const chars=u.chars.filter(c=>same(c)&&(quartz||c.bold)).sort((a,b)=>a.y-b.y||a.order-b.order);
    if(!chars.length||chars.length>256||!chars.some(c=>c.y>=d.height))return;
    for(let i=1;i<chars.length;i++)if(chars[i].y-chars[i-1].y<glyph*.45||chars[i].y-chars[i-1].y>glyph*3.1)return;
    const candidate={...h,text:chars.map(c=>c.c).join(''),box:[h.box[0],chars[0].y,h.box[2],chars.at(-1).y+glyph]};
    const single={blocks:[candidate]};webSpaces(single,u);
    const visible=compact(h.text),full=compact(candidate.text);if(!single.webGrid||!full.startsWith(visible)||full.length<=visible.length||full.length-visible.length>160)return;
    const a=scanJapaneseQuotes(h.text),b=scanJapaneseQuotes(candidate.text);
    if(b.issues.length||b.stack.length||(a.issues.length>0)||candidate.text.includes('\ufffd'))return;
    h.overflowTitle={addedChars:[...full.slice(visible.length)].length,originalLength:h.text.length,source:quartz?'same-quartz-title-column-clip-no':'same-bold-column-clip-no'};
    h.text=candidate.text;h.box=candidate.box;
  }catch{/* keep the visible title if exact source evidence is unavailable */}
}
// A Quartz reprint can mark every left-hand vertical glyph as horizontal.
// Rebuild that one known publisher page only; a generic last-page column
// sort (or only recognizing a URL) could scramble or suppress a real story.
const quartzPublisherRows=[
  'pdf小説ネット発足にあたって','pdf小説ネット(現、タテ書き小説ネット)は2007年、ル',
  'ビ対応の縦書き小説をインターネット上で配布するという目的の基、',
  '小説家になろうの子サイトとして誕生しました。ケータイ小説が流',
  '行し、最近では横書きの書籍も誕生しており、既存書籍の電子出版',
  'など一部を除きインターネット関連=横書きという考えが定着しよ',
  'うとしています。そんな中、誰もが簡単にpdf形式の小説を作成、',
  '公開できるようにしたのがこのpdf小説ネットです。インターネ',
  'ット発の縦書き小説を思う存分、堪能してください。'
];
// The two verified editions differ by this parenthetical name only. Compare the
// entire normalized imprint across physical lines, not just its first phrase.
const publisherWithAlias=quartzPublisherRows.join('');
const publisherImprints=new Set([publisherWithAlias,publisherWithAlias.replace('(現、タテ書き小説ネット)','')]);
function quartzPublisherGroups(chars,d,result){
  if(!webDimensions(d)||!chars.length||result.verifiedPageNumber!==String(result.page-1)||
    !chars.every(c=>c.w===0&&c.dir[0]>.99&&Math.abs(c.dir[1])<.01))return null;
  const vg=tracks(chars.filter(c=>c.x<365),'vertical'),hg=tracks(chars.filter(c=>c.x>=365),'horizontal');
  if(vg.length!==9||hg.length!==4)return null;
  for(const [i,g] of vg.entries()){
    const x=i===0?304.81:265.13-(i-1)*22.677,y=i===0?111.33:i===1?111.36:97.36;
    if(normalizeWebMatter(g.map(c=>c.c).join(''))!==quartzPublisherRows[i]||
       Math.abs(g[0].y-y)>.3||!g.every(c=>Math.abs(c.size-14)<.2&&Math.abs(c.x-x)<.4&&
       Math.abs((c.y-y)/14-Math.round((c.y-y)/14))<.04))return null;
  }
  // Another print layout moves all four lines up and prints the date
  // at 14 pt. Keep each geometry as a unit, never mix slots across editions.
  const layouts=[
    [[425.2,450.71,12],[428.03,462.51,11],[425.2,487.56,12],[425.2,510.24,12]],
    [[425.2,433.70,12],[428.03,445.50,11],[425.2,470.55,12],[425.2,498.90,14]]
  ];
  if(!layouts.some(slots=>hg.every((g,i)=>Math.abs(g[0].x-slots[i][0])<.8&&
    g.every(c=>Math.abs(c.y-slots[i][1])<.8&&Math.abs(c.size-slots[i][2])<.3))))return null;
  const [detail,link,title,date]=hg.map(g=>normalizeWebMatter(rowText(g)));
  if(detail!==detailLabel||!sourceURL.test(link)||!title||!issueDate.test(date))return null;
  return {vg,hg};
}
function webMixed(chars,d,result){
  const v=chars.filter(c=>c.w===1&&Math.abs(c.dir[1])>.9),h=chars.filter(c=>c.w===0&&Math.abs(c.dir[0])>.9);
  let vg,hg,verifiedTitle='';
  if(!v.length){
    const groups=quartzPublisherGroups(chars,d,result);
    if(!groups)return null;
    ({vg,hg}=groups);verifiedTitle=rowText(hg[2]);
  }else{
    if(!h.length||v.length+h.length!==chars.length||Math.max(...v.map(c=>c.x1))>=Math.min(...h.map(c=>c.x0)))return null;
    vg=tracks(v,'vertical');hg=tracks(h,'horizontal');if(vg.length!==9)return null;
    // One extra printed title line is only accepted in its exact slots.
    const wrapped=hg.length===5&&normalizeWebMatter(rowText(hg[0]))===detailLabel
      &&sourceURL.test(normalizeWebMatter(rowText(hg[1])))&&issueDate.test(normalizeWebMatter(rowText(hg[4])))
      &&[2,3].every(i=>hg[i].every(c=>Math.abs(c.y-[470.55,487.56][i-2])<.8&&Math.abs(c.size-12)<.3)
        &&Math.abs(hg[i][0].x-425.2)<.8);
    if(hg.length!==4&&!wrapped)return null;
    if(wrapped)verifiedTitle=rowText(hg[2])+rowText(hg[3]);
  }
  const blocks=[];for(const [groups,orientation] of [[vg,'vertical'],[hg,'horizontal']])for(const g of groups){const {text,damage}=groupContent(g,orientation==='horizontal'),avg=g.reduce((s,c)=>s+c.size,0)/g.length;blocks.push({page:result.page,part:'full',orientation,text,box:[min(g,'x'),min(g,'y'),max(g,'x')+avg,max(g,'y')+avg],region:[0,0,d.width,d.height],sourceOrder:Math.min(...g.map(c=>c.sourceOrder)),damage})}const inv=a=>[...compact(a.map(b=>b.text).join(''))].sort().join('');if(inv(blocks)!==inv(result.blocks))return null;return {...result,blocks,orientation:'mixed',webMixed:true,...(verifiedTitle?{webColophonTitle:verifiedTitle}:{})}}
function webFormat(bs,geom,indent){let out=[];for(let i=0;i<bs.length;i++){const b=bs[i],prev=bs[i-1],s=b.text;const isTitle=b.heading===true;const prevTitle=prev?.heading===true;let join=false;if(prev&&!isTitle&&!prevTitle&&!webStructural(s)&&!webStructural(prev.text)&&b.orientation==='vertical'&&prev.orientation==='vertical'&&b.page-prev.page<=1){const same=b.page===prev.page,near=same?Math.abs(prev.box[0]-b.box[0]-geom.pitch)<1:Math.abs(prev.box[0]-geom.left)<1&&Math.abs(b.box[0]-geom.right)<1;const open=webUnclosed(out.at(-1)?.text||prev.text);const full=prev.box[3]>=geom.bottom-0.8||(open&&prev.box[3]>=geom.bottom-14.8);const atTop=Math.abs(b.box[1]-geom.top)<0.8;const unindented=!b.leading;const explicitContinuation= /^[」』〉》）】、。]|^[ぁぃぅぇぉっゃゅょァィゥェォッャュョー]/u.test(s);const end=prev.text.trimEnd();const repeatedDash=/[―—─]$/u.test(end)&&/^[―—─]/u.test(s);const noBreak=repeatedDash||(webUnclosed(out.at(-1)?.text||prev.text)&&!startsQuote(s))||!webTerminal.test(end)||explicitContinuation||(/[」』]$/u.test(end)&&/^(?:から|まで|より|って|[をがにへとではのもや])/u.test(s));join=near&&full&&atTop&&unindented&&noBreak;}if(join){out.at(-1).text+=(prev.joinSpace||'')+s;out.at(-1).endPage=b.page;out.at(-1).source.push(i)}else out.push({page:b.page,endPage:b.page,source:[i],text:s,heading:isTitle,leading:b.leading||''})}return out.map(b=>({...b,text:indent&&!b.heading?b.leading+b.text:b.text}))}

function formatDocumentBase(pages,{indent=true,webProfile=false}={}){
  const all=pages.flatMap(p=>p.blocks);
  if(!webProfile)return formatBlocks(all,{indent});
  const first=pages.findIndex(p=>p.webGrid&&(p.blocks[0]?.heading||p.webBodyStart));
  if(first<0&&!pages.some(p=>p.webMixed))return formatBlocks(all,{indent});
  const out=[];let offset=0,run=[],mode=null;
  const flush=()=>{
    if(!run.length)return;
    const fmt=mode==='web'?webFormat(run,{top:111.36,bottom:531.4,pitch:22.68,left:83.71,right:741.35},indent)
      :mode==='mixed'?run.map((b,i)=>({page:b.page,endPage:b.page,source:[i],text:b.text,heading:false}))
      :formatBlocks(run,{indent});
    // A homogeneous run can be a whole novel. Spreading its paragraphs into
    // one function call exceeds engine-dependent argument limits on long books.
    for(const b of fmt)out.push({...b,source:b.source.map(i=>i+offset)});
    offset+=run.length;run=[];
  };
  for(const [i,p] of pages.entries()){
    if(!p.blocks.length)continue;
    const m=p.webMixed?'mixed':first>=0&&i>=first&&p.webGrid?'web':'general';
    if(mode!==m){flush();mode=m}
    for(const block of p.blocks)run.push(block);
  }
  flush();
  if(compact(out.map(b=>b.text).join(''))!==compact(all.map(b=>b.text).join('')))throw Error('字符保全失败');
  return out;
}

// Lossless final boundary review, adapted from Novel Formatter's PDF-text rules:
// quote-proven adjacency first, physical geometry for ordinary cross-page joins,
// unresolved punctuation is evidence only. Never synthesize or delete a glyph.
export function scanJapaneseQuotes(text){
  const expected={'「':'」','『':'』'},stack=[],issues=[];
  for(let i=0;i<text.length;i++){
    const ch=text[i];
    if(expected[ch])stack.push({ch,expected:expected[ch],offset:i});
    else if(ch==='」'||ch==='』'){
      if(!stack.length)issues.push({code:'orphan_closer',glyph:ch,offset:i});
      else if(stack.at(-1).expected!==ch)issues.push({code:'mismatched_closer',glyph:ch,expected:stack.at(-1).expected,offset:i});
      else stack.pop();
    }
  }
  return {stack,issues};
}
function quoteProof(left,right){
  const a=scanJapaneseQuotes(left);
  if(!a.stack.length||a.issues.length)return false;
  const b=scanJapaneseQuotes(left+right);
  // A new same-level speaker is not automatically a continuation. A different
  // nested opening quote is allowed only if the actual outer closer is present.
  if(right.trimStart().startsWith(a.stack.at(-1).ch))return false;
  return !b.stack.length&&!b.issues.length;
}
const boundaryStructural=b=>b.heading===true||webStructural(b.text.trim())||/^(?:第一巻[　 ]*完|[完終][　 ]*|了)$/u.test(b.text.trim());
const lastPage=b=>Number(b.endPage)||Number(b.page);
function boundaryContext(pages){
  const raw=pages.flatMap(p=>p.blocks),pageMap=new Map(pages.map(p=>[p.page,p])),bottoms=bodyBottoms(raw),tops=new Map();
  for(const p of pages){const candidates=p.blocks.filter(b=>b.orientation==='vertical'&&b.box&&b.box[3]-b.box[1]>=Math.max(1,b.box[2]-b.box[0])*10);if(candidates.length>=3)tops.set(p.page,Math.min(...candidates.map(b=>b.box[1])))}
  function eligible(a,b){
    if(!a||!b||boundaryStructural(a)||boundaryStructural(b))return false;
    const gap=Number(b.page)-lastPage(a);if(gap<0||gap>1)return false;
    if(pageMap.get(lastPage(a))?.webMixed||pageMap.get(Number(b.page))?.webMixed||pageMap.get(lastPage(a))?.skipped||pageMap.get(Number(b.page))?.skipped)return false;
    const ai=a.source?.at(-1),bi=b.source?.[0],x=raw[ai],y=raw[bi];
    if(!x||!y||x.orientation!==y.orientation||x.heading||y.heading||bi>ai+1)return false;
    return bi>=ai||a.source.some(i=>i===bi);
  }
  function geometry(a,b,bridge=false){
    const x=raw[a.source?.at(-1)],y=raw[b.source?.[0]];
    if(!x||!y||Number(b.page)!==lastPage(a)+(bridge?2:1)||b.source[0]!==a.source.at(-1)+1||x.orientation!=='vertical'||y.orientation!=='vertical'||y.leading)return false;
    const top=tops.get(y.page),glyph=Math.max(1,y.box[2]-y.box[0]);
    const web=pageMap.get(x.page)?.webGrid&&pageMap.get(y.page)?.webGrid;
    return web?(x.box[3]>=530.6&&Math.abs(x.box[0]-83.71)<1&&Math.abs(y.box[0]-741.35)<1&&Math.abs(y.box[1]-111.36)<.8):(top!==undefined&&Math.abs(y.box[1]-top)<=glyph*.55&&(fullish(x,bottoms)||((x.box[3]-x.region[1])/(x.region[3]-x.region[1])>=.92&&x.region[3]-x.box[3]<=Math.max(0,glyph*2))));
  }
  function imageBridge(a,b){
    if(!a||!b||boundaryStructural(a)||boundaryStructural(b)||Number(b.page)!==lastPage(a)+2)return false;
    const image=pageMap.get(lastPage(a)+1),lp=pageMap.get(lastPage(a)),rp=pageMap.get(Number(b.page));
    // Untagged plates may explain a physical gap, but do not implicitly
    // add an EPUB image. Explicit exclusions always override auto evidence.
    if(!image||image.blocks.length||!(image.skipped?image.pureIllustration:image.fullPageImageOnly)||
       lp?.webMixed||rp?.webMixed||lp?.skipped||rp?.skipped)return false;
    const x=raw[a.source?.at(-1)],y=raw[b.source?.[0]];
    if(!x||!y||x!==lp?.blocks.at(-1)||y!==rp?.blocks[0]||x.heading||y.heading||
       x.part==='top'||y.part==='bottom'||b.leading||/^\s/u.test(y.text)||startsQuote(b.text.trimStart()))return false;
    return geometry(a,b,true);
  }
  function indented(b){const y=raw[b.source?.[0]],top=tops.get(y?.page);return !!y&&(!!y.leading||(top!==undefined&&y.box[1]-top>=Math.max(5,(y.box[2]-y.box[0])*.65)))}
  function authoredParagraph(b){const y=raw[b.source?.[0]];return !!(y&&pageMap.get(y.page)?.webGrid&&(y.leading||b.leading))}
  return {raw,pageMap,bottoms,eligible,geometry,imageBridge,indented,authoredParagraph};
}
const grammarPrefix=/^(?:から|まで|より|って|ので|のに|けれど|ながら|つつ|たり|[がをにへとでの])/u;
const explicitPrefix=/^[」』、。ぁぃぅぇぉっゃゅょァィゥェォッャュョー]/u;
const postQuote=(l,r)=>/[」』]$/u.test(l)&&/^(?:から|まで|より|って|[をがにへとではのもや])/u.test(r);
function continuation(a,b,ctx){
  const l=a.text.trimEnd(),r=b.text.trimStart();
  if(!ctx.geometry(a,b)||startsQuote(r))return false;
  if(postQuote(l,r))return true;
  if(strong.test(l))return false;
  return /、$/u.test(l)||explicitPrefix.test(r)||grammarPrefix.test(r)||(/し$/u.test(l)&&/^く/u.test(r));
}
function appendBoundary(a,b,ctx,indent,code){
  const source=ctx.raw[b.source[0]],synthetic=indent&&!b.leading&&!source?.leading&&b.text.startsWith('　')&&!(source?.text||'').startsWith('　');
  const right=synthetic?b.text.slice(1):b.text;
  const joined={...a,text:a.text+right,endPage:lastPage(b),source:[...new Set([...a.source,...b.source])].sort((x,y)=>x-y),
    boundaryRepairs:[...(a.boundaryRepairs||[]),...(b.boundaryRepairs||[]),{code,page:b.page,fromPage:lastPage(a),source:[...b.source]}]};
  const imageBreaks=[...(a.imageBreaks||[]),...(code==='illustration_quote_join'?[{page:lastPage(a)+1,offset:a.text.length}]:[]),...(b.imageBreaks||[]).map(x=>({...x,offset:a.text.length+x.offset-(synthetic?1:0)}))];
  if(imageBreaks.length)joined.imageBreaks=imageBreaks;
  delete joined.quoteIssues;delete joined.boundaryReview;delete joined.reviewDecision;
  return joined;
}
function scoreBoundary(a,b,ctx){
  if(!ctx.eligible(a,b)||ctx.authoredParagraph(b))return null;
  const l=a.text.trimEnd(),r=b.text.trimStart(),left=scanJapaneseQuotes(l),open=left.stack.length>0&&!left.issues.length;
  const gap=Number(b.page)-lastPage(a);
  if(!l||!r||/^(?:#|[-*+]|[・●◼]|[0-9０-９]+[.)．、])/u.test(r))return null;
  if(startsQuote(r)&&(!open||r.startsWith(left.stack.at(-1).ch)))return null;
  if(gap===0&&!open)return null;
  if(gap===1&&b.source[0]!==a.source.at(-1)+1)return null;
  if(open&&scanJapaneseQuotes(l+r).issues.length)return null;
  if(!open&&strong.test(l)&&(!postQuote(l,r)||(gap===1&&ctx.indented(b))))return null;
  let score=gap===1?6:2;const reasons=[gap===1?'物理页相邻':'同页引号续接'];
  if(!strong.test(l)||postQuote(l,r)){score+=4;reasons.push(postQuote(l,r)?'闭引号后存在语法续接':'前段未见强句末标点')}
  if(open){score+=4;reasons.push('前段引号未闭合')}
  if(grammarPrefix.test(r)||explicitPrefix.test(r)){score+=3;reasons.push('后段有续接词或标点')}
  if(/^[\u3040-\u30ff\u3400-\u9fff々〃〆ヶヵー]/u.test(r)){score++;reasons.push('日文字符开头')}
  if(ctx.geometry(a,b)){score+=2;reasons.push('版面坐标支持续接')}
  else if(gap===1){score-=2;reasons.push('缺少足够版面证据')}
  if(ctx.raw[b.source[0]]?.leading||b.leading){score-=3;reasons.push('原文段首缩进，倾向保留')}
  if(score<6)return null;
  return {score,confidence:score>=12?'medium':'low',fromPage:lastPage(a),toPage:b.page,reasons,leftSource:[...a.source],leftText:a.text};
}
// Track quotation scope independently of paragraph boundaries. Explicit PDF
// indentation is not a signal to erase a paragraph inside a long speech.
export function annotateQuoteScopes(pages,formatted,ctx=boundaryContext(pages)){
  const out=formatted.map(b=>{const c={...b};delete c.quoteIssues;delete c.quoteFlow;return c});
  const pairs={'「':'」','『':'』'},stack=[];let nextGroup=0,previous=null;
  const issue=(i,code,glyph,offset,expected)=>{const b=out[i];(b.quoteIssues??=[]).push({code,glyph,offset,...(expected?{expected}:{})})};
  function finish(){for(const x of stack)issue(x.index,'unclosed_quote',x.glyph,x.offset,x.expected);stack.length=0}
  function markFlow(first,last){if(first===last)return;const id=++nextGroup;const common={id,fromPage:out[first].page,toPage:lastPage(out[last]),paragraphs:last-first+1};for(let i=first;i<=last;i++){(out[i].quoteFlow??=[]).push({...common,role:i===first?'start':i===last?'end':'inside'})}}
  for(const [i,b] of out.entries()){
    if(previous&&!ctx.eligible(previous,b)&&!ctx.imageBridge(previous,b))finish();
    if(boundaryStructural(b)){
      finish();previous=null;
      // Titles are a hard scope boundary, but their own punctuation still needs review.
      if(b.heading){const q=scanJapaneseQuotes(b.text);for(const x of q.issues)issue(i,x.code,x.glyph,x.offset,x.expected);for(const x of q.stack)issue(i,'unclosed_quote',x.ch,x.offset,x.expected)}
      continue;
    }
    for(let offset=0;offset<b.text.length;offset++){
      const glyph=b.text[offset];
      if(pairs[glyph])stack.push({index:i,glyph,expected:pairs[glyph],offset});
      else if(glyph==='」'||glyph==='』'){
        if(!stack.length)issue(i,'orphan_closer',glyph,offset);
        else if(stack.at(-1).expected!==glyph){issue(i,'mismatched_closer',glyph,offset,stack.at(-1).expected);finish()}
        else {const opener=stack.pop();if(!stack.length)markFlow(opener.index,i)}
      }
    }
    previous=b;
  }
  finish();return out;
}
function annotateBoundaries(pages,formatted,ctx=boundaryContext(pages)){
  const out=annotateQuoteScopes(pages,formatted,ctx);
  for(const [i,b] of out.entries()){
    delete b.boundaryReview;
    if(b.heading)continue;
    const candidate=scoreBoundary(out[i-1],b,ctx);
    if(candidate){
      const keep=b.reviewDecision?.kind==='keep'&&b.reviewDecision.leftText===candidate.leftText&&JSON.stringify(b.reviewDecision.leftSource)===JSON.stringify(candidate.leftSource);
      if(!keep)b.boundaryReview=candidate;
    }
  }
  return out;
}
export function reviewFormattedBoundaries(pages,formatted,{indent=true}={}){
  const ctx=boundaryContext(pages),out=[];
  for(let i=0;i<formatted.length;i++){
    const b={...formatted[i],source:[...(formatted[i].source||[])]},a=out.at(-1);
    if(ctx.imageBridge(a,b)&&!ctx.authoredParagraph(b)&&quoteProof(a.text,b.text)){out[out.length-1]=appendBoundary(a,b,ctx,indent,'illustration_quote_join');continue}
    if(ctx.eligible(a,b)&&!ctx.authoredParagraph(b)){
      const q=quoteProof(a.text,b.text);
      if(q||continuation(a,b,ctx)){out[out.length-1]=appendBoundary(a,b,ctx,indent,q?'balanced_quote_join':'cross_page_continuation');continue}
      // Require exact closure within at most three following fragments, with
      // original outer opener still present until closure. Never skip a block.
      const initial=scanJapaneseQuotes(a.text);
      if(initial.stack.length&&!initial.issues.length){
        let joined=a;
        for(let j=i;j<Math.min(formatted.length,i+3);j++){
          const next=formatted[j],before=scanJapaneseQuotes(joined.text);
          if(!ctx.eligible(joined,next)||ctx.authoredParagraph(next)||!before.stack.length||next.text.trimStart().startsWith(before.stack.at(-1).ch))break;
          const trial=appendBoundary(joined,next,ctx,indent,'balanced_quote_join');
          const after=scanJapaneseQuotes(trial.text);
          if(after.issues.length)break;
          if(!after.stack.length){out[out.length-1]=trial;i=j;joined=null;break}
          if(after.stack[0].offset!==initial.stack[0].offset)break;
          joined=trial;
        }
        if(joined===null)continue;
      }
    }
    out.push(b);
  }
  if(compact(formatted.map(b=>b.text).join(''))!==compact(out.map(b=>b.text).join('')))throw Error('段落修复字符保全失败');
  return annotateBoundaries(pages,out,ctx);
}
export function applyBoundaryReview(pages,formatted,index,decision,{indent=true}={}){
  const ctx=boundaryContext(pages),a=formatted[index-1],b=formatted[index];
  if(!Number.isInteger(index)||!b?.boundaryReview||!ctx.eligible(a,b)||!['merge','keep'].includes(decision))throw Error('当前段落没有可确认的续接边界');
  const out=formatted.slice();
  if(decision==='merge')out.splice(index-1,2,appendBoundary(a,b,ctx,indent,'manual_boundary_join'));
  else out[index]={...b,reviewDecision:{kind:'keep',leftSource:[...a.source],leftText:a.text}};
  if(compact(formatted.map(b=>b.text).join(''))!==compact(out.map(b=>b.text).join('')))throw Error('人工复核字符保全失败');
  return annotateBoundaries(pages,out,ctx);
}
export function formatDocument(pages,options={}){
  if(!options.webProfile||!pages.some(isWrappedWebTitle))
    return reviewFormattedBoundaries(pages,formatDocumentBase(pages,options),options);
  // Keep original physical column blocks (and their evidence indexes) intact
  // for raw TXT/JSON, while all reading and chapter exports see one heading.
  const starts=new Set();let offset=0;
  const shaped=pages.map(p=>{
    const start=offset;offset+=p.blocks.length;
    if(!isWrappedWebTitle(p))return p;
    starts.add(start);
    const [a,b,...body]=p.blocks;
    return {...p,blocks:[{...a,heading:true},{...b,heading:true},...body]};
  });
  const formatted=[];
  for(const block of formatDocumentBase(shaped,options)){
    const a=formatted.at(-1);
    if(a?.heading&&block.heading&&a.source.length===1&&block.source.length===1&&
      starts.has(a.source[0])&&block.source[0]===a.source[0]+1)
      formatted[formatted.length-1]={...a,text:a.text+block.text,source:[a.source[0],block.source[0]]};
    else formatted.push(block);
  }
  return reviewFormattedBoundaries(pages,formatted,options);
}

// The supported PDF template emits author notes as explicit, bold episode headings on separate
// physical pages. Never infer notes from prose or delete a bare chapter title.
export function filterChapterNotes(pages,{enabled=true,webProfile=false,verifiedCoverTitle=null,verifiedCoverAuthor=null,readSkippedNotice=null}={}){
  const records=[];
  if(!enabled||!webProfile)return {pages,records};
  const normalize=s=>compact(String(s||'').normalize('NFKC'));
  const provenHeading=b=>b?.heading&&(b.titleBold||b.headingEvidence==='quartz-title-grid');
  const note=b=>{if(!provenHeading(b))return null;const m=normalize(b.text).match(/^(.*)\((前書き?|後書き?|まえがき|あとがき)\)$/u);return m?{base:m[1],kind:/^(?:前書|まえ)/u.test(m[2])?'preface':'afterword'}:null};
  const continuous=(a,b)=>{const x=a.blocks.at(-1),y=b.blocks[0];return !a.skipped&&!b.skipped&&b.page===a.page+1&&a.webGrid&&b.webGrid&&x&&y&&!y.heading&&x.orientation==='vertical'&&y.orientation==='vertical'&&Math.abs(x.box[0]-83.71)<1&&x.box[3]>=517&&Math.abs(y.box[0]-741.35)<1&&Math.abs(y.box[1]-111.36)<1};
  // Two-column title wrapping is not a regular grid heading. Accept it for
  // preface removal only when the next physical page repeats the complete
  // bare title and both pages have the same verified title-column geometry.
  const wrappedTitle=p=>isWrappedWebTitle(p)?normalize(p.blocks[0].text+p.blocks[1].text):null;
  const noteTitle=s=>s?.match(/^(.+)\((前書き?|後書き?|まえがき|あとがき)\)$/u);
  // Wrapped afterwords need both the preceding live episode's exact title
  // and the following independent chapter start. Never delete across an
  // intervening heading, skipped page, gap, or unproven continuation.
  const provedTitle=p=>p&&!p.skipped?(wrappedTitle(p)||(provenHeading(p.blocks[0])?normalize(p.blocks[0].text):null)):null;
  const previousTitle=(i,base)=>{
    let empty=0;
    for(let j=i-1;j>=0&&pages[i].page-pages[j].page<=12;j--){
      const p=pages[j];if(p.skipped||pages[j+1].page!==p.page+1)return false;
      // An empty physical page is not deleted. Permit a single verified
      // number-only page in the backward evidence search, never a manual skip.
      if(!p.blocks.length){if(++empty>1||!webDimensions(p)||p.small!==0||p.verifiedPageNumber!==String(p.page-1)||p.header)return false;continue}
      const title=provedTitle(p);if(title)return title===base&&!noteTitle(title);
      if(p.blocks.some(b=>b.heading||b.titleBold))return false;
    }
    return false;
  };
  const verifiedGridContinuation=(a,b)=>!a.skipped&&!b.skipped&&b.page===a.page+1&&a.webGrid&&b.webGrid&&
    a.verifiedPageNumber===String(a.page-1)&&b.verifiedPageNumber===String(b.page-1)&&
    b.blocks.length>0&&b.blocks.every(x=>!x.heading&&!x.titleBold&&x.orientation==='vertical');
  const previousEpisode=(i,base)=>{
    for(let j=i-1;j>=0&&pages[i].page-pages[j].page<=250;j--){
      const p=pages[j];if(p.skipped||pages[j+1].page!==p.page+1)return false;
      if(!p.blocks.length){if(p.verifiedPageNumber!==String(p.page-1)||p.small!==0)return false;continue}
      const title=provedTitle(p);if(title)return title===base&&!noteTitle(title);
      if(!p.webGrid||p.blocks.some(b=>b.heading||b.titleBold))return false;
    }
    return false;
  };
  // Some signed short stories reserve the title columns but print no
  // episode title. Verify a fresh body start immediately after a short,
  // explicit preface. Never search forward for the end of an unnamed note.
  function untitledStart(notice,p,body){
    const grid=q=>q&&!q.skipped&&webDimensions(q)&&q.webGrid&&q.verifiedPageNumber===String(q.page-1);
    if(notice?.page!==2||p.page!==3||body?.page!==4||!verifiedCoverTitle||!grid(p)||!grid(body))return false;
    const at=(b,x)=>b?.orientation==='vertical'&&!b.titleBold&&!b.heading&&
      Math.abs(b.box[0]-x)<.3&&Math.abs(b.box[2]-b.box[0]-14)<.3&&
      (Math.abs(b.box[1]-111.36)<.2||Math.abs(b.box[1]-125.36)<.2);
    const h=p.blocks[0];
    const starts=h.titleBold&&h.orientation==='vertical'&&Math.abs(h.box[0]-741.35)<.3&&Math.abs(h.box[1]-125.33)<.2&&
      at(p.blocks[1],673.31)&&p.blocks.slice(1).every(b=>b.orientation==='vertical'&&!b.titleBold&&b.box[0]>129.5)&&
      at(body.blocks[0],673.31)&&at(body.blocks[1],650.64)&&body.blocks.every(b=>!b.heading&&!b.titleBold);
    if(!starts)return false;
    // A manual exclusion is not evidence of a notice. Verify the original
    // P2 only for this exact P3/P4 layout; never restore it to output pages.
    const proof=notice.skipped?readSkippedNotice?.():notice;
    if(proof?.page!==2||!grid(proof))return false;
    const fields=noticeFields(proof,verifiedCoverTitle,verifiedCoverAuthor,pages.at(-1));
    return !!fields&&!fields.prefixOnly&&fields.title===normalizeWebMatter(verifiedCoverTitle);
  }
  const out=pages.slice();
  for(let i=0;i<pages.length;i++){
    const p=pages[i],b=p.blocks[0],info=note(b);
    if(!info&&!p.skipped){
      const title=wrappedTitle(p),next=pages[i+1],m=title?.match(/^(.+)\((前書き?|まえがき)\)$/u);
      if(m&&next?.page===p.page+1&&wrappedTitle(next)===m[1]){
        records.push({kind:'preface',title:b.text+p.blocks[1].text,fromPage:p.page,toPage:p.page,blocks:p.blocks.length,characters:[...compact(p.blocks.map(x=>x.text).join(''))].length,reason:'verified-wrapped-title-pair'});
        out[i]={...p,skipped:true,noteFiltered:true,blocks:[]};continue;
      }
      const after=title?.match(/^(.+)\((後書き?|あとがき)\)$/u),nextTitle=provedTitle(next),nextNote=noteTitle(nextTitle);
      if(after&&next?.page===p.page+1&&nextTitle&&nextTitle!==after[1]&&(!nextNote||(/^(?:前書|まえ)/u.test(nextNote[2])&&nextNote[1]!==after[1]))&&previousTitle(i,after[1])){
        records.push({kind:'afterword',title:b.text+p.blocks[1].text,fromPage:p.page,toPage:p.page,blocks:p.blocks.length,characters:[...compact(p.blocks.map(x=>x.text).join(''))].length,reason:'verified-wrapped-afterword-pair'});
        out[i]={...p,skipped:true,noteFiltered:true,blocks:[]};continue;
      }
    }
    if(p.skipped||!info||p.blocks.slice(1).some(x=>x.heading))continue;
    // A bare note has no episode identity. A valid layout/grid and the next
    // afterword can also bracket a complete untitled short story. When the
    // very next physical page is not independently titled, retain the note
    // and *all* possible narrative rather than looking ahead for a terminator.
    const following=pages[i+1];
    if(!info.base&&following&&(following.page!==p.page+1||!provedTitle(following))){
      if(info.kind==='preface'&&untitledStart(pages[i-1],p,following)){
        records.push({kind:info.kind,title:b.text,fromPage:p.page,toPage:p.page,blocks:p.blocks.length,
          characters:[...compact(p.blocks.map(q=>q.text).join(''))].length,reason:'verified-untitled-story-start'});
        out[i]={...p,skipped:true,noteFiltered:true,blocks:[]};
        out[i+1]={...following,webBodyStart:true};
        continue;
      }
      records.push({kind:info.kind,title:b.text,fromPage:p.page,toPage:p.page,blocks:0,characters:0,retained:true,reason:'unnamed-note-without-immediate-boundary'});
      continue;
    }
    let end=i,boundary=null;
    const canSpanParagraphs=info.kind==='preface'||previousEpisode(i,info.base);
    // A matching named preface or a subsequent independently recognized title
    // bounds a note. Intermediate pages must be physical continuations.
    for(let j=i+1;j<pages.length&&pages[j].page-p.page<=12;j++){
      const q=pages[j],first=q.blocks[0];if(q.skipped||q.page!==pages[j-1].page+1||!first)break;
      if(first.heading){const next=note(first);if(info.kind==='preface'&&info.base?(!next&&normalize(first.text)===info.base):true)boundary=j;break}
      if(!continuous(pages[j-1],q)&&!(canSpanParagraphs&&verifiedGridContinuation(pages[j-1],q)))break;
    }
    if(boundary!==null)end=boundary-1;
    const uncertainTail=boundary===null&&i+1<pages.length&&(continuous(p,pages[i+1])||(canSpanParagraphs&&verifiedGridContinuation(p,pages[i+1])));
    // If a continuation is plausible but its end is unproven, retain the
    // entire note rather than produce a truncated note or swallow an episode.
    if(uncertainTail){records.push({kind:info.kind,title:b.text,fromPage:p.page,toPage:p.page,blocks:0,characters:0,retained:true,reason:'unproven-note-end'});continue}
    const removed=pages.slice(i,end+1).flatMap(q=>q.blocks);
    records.push({kind:info.kind,title:b.text,fromPage:p.page,toPage:pages[end].page,blocks:removed.length,characters:[...compact(removed.map(q=>q.text).join(''))].length,reason:boundary===null?'explicit-single-page-note':'verified-next-heading'});
    for(let j=i;j<=end;j++)out[j]={...pages[j],skipped:true,noteFiltered:true,blocks:[]};
    i=end;
  }
  const webMatter=filterWebPdfMatter(out,verifiedCoverTitle,verifiedCoverAuthor);
  return {pages:webMatter.pages,records:[...records,...webMatter.records]};
}

const normalizeWebMatter=s=>compact(s.normalize('NFKC')).toLowerCase();

const detailLabel='この小説の詳細については以下のurlをご覧ください。';
const sourceURL=/^https?:\/\/(?:ncode|novel18)\.syosetu\.com\/n\d{4}[a-z]{1,2}\/?$/u;
const issueDate=/^\d{4}年\d{1,2}月\d{1,2}日\d{1,2}時\d{2}分発行$/u;

function coverDetails(page){
  if(page?.page!==1||page.blocks.length<4||page.blocks.length>6)return null;
  const rows=page.blocks.map(b=>b.text.trim()),service=normalizeWebMatter(rows.at(-2)),url=normalizeWebMatter(rows.at(-1));
  if(!/^https?:\/\/pdfnovels\.net\/?$/u.test(url))return null;
  const rating='!18禁要素を含みます。本作品は18歳未満の方が閲覧してはいけません!';
  let tail=0;
  if(service==='タテ書き小説ネットbyヒナプロジェクト'||service==='pdf小説ネットbyウメ研究所')tail=2;
  // This five-line co-branded edition is attested on a centred A4 cover.
  // Do not infer arbitrary combinations of publisher name and rating.
  else if(service==='タテ書き小説ネット[r18指定]byヒナプロジェクト'&&rows.length===5
    &&normalizeWebMatter(rows[2])===rating&&webDimensions(page)
    &&[[246.61,20],[354.33,12],[453.54,12],[489.88,10],[510.24,12]].every(([y,h],i)=>{
      const b=page.blocks[i],box=b.box;
      return b.orientation==='horizontal'&&box?.length===4&&Math.abs(box[1]-y)<.8&&Math.abs(box[3]-box[1]-h)<.4
        &&(i>=2||Math.abs((box[0]+box[2])/2-page.width/2)<4);
    }))tail=3;
  else if(((service==='タテ書き小説ネット[x指定]byヒナプロジェクト'||service==='タテ書き小説ネット[r18指定]byナイトランタン')&&normalizeWebMatter(rows.at(-3))===rating)
    ||(normalizeWebMatter(rows.at(-3))==='pdf小説ネット'&&service==='byウメ研究所'))tail=3;
  else return null;
  const creditStart=rows.length-tail;
  if(creditStart!==2&&creditStart!==3)return null;
  if(rows.slice(0,creditStart).some(x=>!x))return null;
  // A second row is title, not another author or caption, only on this
  // measured A4 cover: two centred 20pt lines and a distant 12pt byline.
  if(creditStart===3&&(!webDimensions(page)||![[229.6,20],[258,20],[354.3,12]].every(([y,size],i)=>{
    const b=page.blocks[i],box=b.box;
    return b.orientation==='horizontal'&&box?.length===4&&Math.abs(box[1]-y)<.8
      &&Math.abs(box[3]-box[1]-size)<.4&&Math.abs((box[0]+box[2])/2-page.width/2)<4;
  })))return null;
  return {title:rows.slice(0,creditStart-1).join(''),author:rows[creditStart-1],creditStart};
}
export function readWebCover(page){
  const r=coverDetails(page);return r?{title:r.title,author:r.author}:null;
}

// Recognize every character in the fixed platform notice before permitting a
// prefix-only removal. No wildcard may absorb a novel sentence. Use fields,
// not font size alone, to delimit title / N-code / author / synopsis.
const oldNotice='注意事項このpdfファイルは小説サイト「小説家になろう」で掲載中の小説を、「pdf小説ネット」の変換システムが自動的にpdf化したものです。この小説の著作権は作者にあり、作者または「小説家になろう」および「pdf小説ネット」を運営するウメ研究所に無断でこのpdfファイルおよび小説を引用を超える範囲で転載、改変、再配布、販売することを一切禁止します。小説の紹介や個人用途での印刷および個人用途での保存はご自由にどうぞ。';
const notices=new Set([oldNotice]);
for(const [site,owner] of [
  ['「小説家になろう」','「小説家になろう」および「タテ書き小説ネット」を運営するヒナプロジェクト'],
  ['「小説家になろう」','「小説家になろう」および「タテ書き小説ネット」を運営する当社'],
  ['「ノクターンノベルズ」「ムーンライトノベルズ」「ミッドナイトノベルズ」','当社'],
  ['「ノクターンノベルズ」「ムーンライトノベルズ」「ミッドナイトノベルズ」','ヒナプロジェクト'],
  ['「ノクターンノベルズ」または「ムーンライトノベルズ」','ヒナプロジェクト'],
])notices.add('注意事項このpdfファイルは'+site+'で掲載中の小説を「タテ書き小説ネット」のシステムが自動的にpdf化させたものです。この小説の著作権は小説の作者にあります。そのため、作者または'+owner+'に無断でこのpdfファイル及び小説を、引用の範囲を超える形で転載、改変、再配布、販売することを一切禁止致します。小説の紹介や個人用途での印刷および保存はご自由にどうぞ。');
// Fold a wave glyph ONLY when comparing the bibliographic slot of an
// attested old notice. No fuzzy match or replacement in the source text.
function signedWaveVariant(title,coverTitle,author,coverAuthor,ncode,last){
  if(!coverTitle||!coverAuthor||author!==normalizeWebMatter(coverAuthor)||
    title.replace(/〜/gu,'~')!==coverTitle.replace(/〜/gu,'~')||!last||last.page<=2||last.skipped||last.blocks.some(b=>b.heading))return false;
  const rows=last.blocks.map(b=>normalizeWebMatter(b.text)),k=rows.indexOf(detailLabel),url=rows[k+1]||'';
  return k>0&&rows.length===k+4&&publisherImprints.has(rows.slice(0,k).join(''))&&
    sourceURL.test(url)&&url.replace(/\/$/u,'').split('/').at(-1)===ncode&&rows[k+2]===coverTitle&&issueDate.test(rows[k+3]);
}
function noticeFields(page,verifiedTitle,verifiedAuthor,last){
  if(page?.page!==2||page.skipped)return null;
  const bs=page.blocks,rows=bs.map(b=>normalizeWebMatter(b.text));
  const title=rows.findIndex(x=>x==='【小説タイトル】'||x==='【小説名】'),nc=rows.indexOf('【nコード】'),au=rows.indexOf('【作者名】'),end=rows.indexOf('【あらすじ】');
  if(title<1||nc<title+2||nc>title+5||au!==nc+2||end<au+2||end>au+4
    ||!/^n\d{4}[a-z]{1,2}$/u.test(rows[nc+1])||!notices.has(rows.slice(0,title).join(''))
    ||bs.slice(0,end+1).some(b=>b.heading)||rows.slice(title+1,nc).some(x=>!x)
    ||rows.slice(au+1,end).some(x=>!x||/[【】]/u.test(x)))return null;
  const name=rows.slice(title+1,nc).join('');
  // An attested one-row title can be bracketed, or end in a single bracketed
  // subtitle. Both need an exact independent cover match. Nested groups and
  // metadata tags are not titles, even inside a corroborated-looking string.
  let prefixOnly=false;
  if(/[【】]/u.test(name)){
    if(nc!==title+2||!/^[^【】]*【[^【】]+】$/u.test(name)||
      /【(?:小説タイトル|小説名|nコード|作者名|あらすじ)】/u.test(name)||typeof verifiedTitle!=='string')return null;
    const coverTitle=normalizeWebMatter(verifiedTitle);
    if(name!==coverTitle){
      if(rows.slice(0,title).join('')!==oldNotice||!signedWaveVariant(name,coverTitle,rows.slice(au+1,end).join(''),verifiedAuthor,rows[nc+1],last))return null;
      prefixOnly=true; // title identity does not identify synopsis/episode boundaries
    }
  }
  return {end:end+1,title:name,ncode:rows[nc+1],prefixOnly};
}

function filterWebPdfMatter(pages,verifiedCoverTitle,verifiedCoverAuthor){
  const out=pages.slice(),records=[];
  const remove=(indexes,firstBlock,kind,reason)=>{
    const removed=[];
    for(const [offset,index] of indexes.entries()){
      const page=out[index],start=offset===0?firstBlock:0;
      const blocks=page.blocks.slice(start);
      if(!blocks.length)continue;
      removed.push(...blocks);
      out[index]={...page,blocks:page.blocks.slice(0,start),skipped:start===0,webMatterFiltered:true};
    }
    if(removed.length)records.push({
      kind,fromPage:pages[indexes[0]].page,toPage:pages[indexes.at(-1)].page,
      blocks:removed.length,characters:[...compact(removed.map(b=>b.text).join(''))].length,reason,
    });
  };

  const coverIndex=pages.findIndex(p=>readWebCover(p));
  if(coverIndex>=0)remove([coverIndex],coverDetails(pages[coverIndex]).creditStart,'web-front-matter','verified-pdfnovels-cover-credit');

  // The notice starts on physical page 2. Require its metadata labels and
  // a separate, recognized episode heading before dropping whole pages.
  const noticeIndex=pages.findIndex(p=>p.page===2);
  const noticePage=pages[noticeIndex];
  const cover=coverIndex>=0?readWebCover(pages[coverIndex]):null;
  const fields=noticeFields(noticePage,cover?.title??verifiedCoverTitle,cover?.author??verifiedCoverAuthor,pages.at(-1));
  const isChapter=p=>{const b=p?.blocks[0];return !!(b?.heading&&(b.titleBold||b.headingEvidence==='quartz-title-grid'))};
  if(fields){
    const next=pages[noticeIndex+1],after=pages[noticeIndex+2];
    // A later titled chapter is NOT evidence that the intervening untitled
    // pages are still a synopsis. Even if they use the template's grid and
    // page numbers, they may be an entire short story. Never consume them.
    const boundary=next?.page===3&&(isChapter(next)||(next.noteFiltered&&after?.page===4&&(isChapter(after)||after.webBodyStart)));
    if(boundary&&!fields.prefixOnly&&!noticePage.blocks.slice(fields.end).some(b=>b.heading||b.titleBold))
      remove([noticeIndex],0,'web-front-matter','verified-pdfnovels-notice');
    else{
      const kept=noticePage.blocks.slice(fields.end),removed=noticePage.blocks.slice(0,fields.end);
      out[noticeIndex]={...noticePage,blocks:kept,skipped:kept.length===0,webMatterFiltered:true};
      records.push({kind:'web-front-matter',fromPage:2,toPage:2,blocks:removed.length,
        characters:[...compact(removed.map(b=>b.text).join(''))].length,reason:'verified-pdfnovels-notice-prefix'});
    }
  }

  // Match the publisher's explicit final page, including the source link
  // and publication line. A link or a quoted phrase in prose is insufficient.
  const last=pages.at(-1);
  if(last&&!last.skipped){
    const rows=last.blocks.map(b=>normalizeWebMatter(b.text));
    const detail=rows.indexOf(detailLabel),url=rows[detail+1]||'';
    const titleRows=rows.slice(detail+2,-1),title=titleRows.join('');
    const verifiedTitles=[fields?.title,coverIndex>=0?readWebCover(pages[coverIndex]).title:null,verifiedCoverTitle]
      .filter(s=>typeof s==='string'&&s.length).map(normalizeWebMatter);
    // Only corroborated titles belong in the bibliographic slot: an omitted
    // or extra sentence must not be silently treated as publisher material.
    const exactTitle=verifiedTitles.includes(title)&&
      (titleRows.length===1||titleRows.length===2&&typeof last.webColophonTitle==='string'&&
        title===normalizeWebMatter(last.webColophonTitle))&&titleRows.every(Boolean);
    const imprint=detail>0&&publisherImprints.has(rows.slice(0,detail).join(''));
    const validURL=sourceURL.test(url)&&(!fields||url.replace(/\/$/u,'').split('/').at(-1)===fields.ncode);
    if(imprint&&exactTitle&&validURL&&issueDate.test(rows.at(-1)||'')&&!last.blocks.some(b=>b.heading)){
      remove([pages.length-1],0,'web-publisher-matter','verified-pdfnovels-colophon');
    }
  }
  return {pages:out,records};
}

// A compiled range can repeat the individually published episodes. Report
// only ranges whose numbered episodes all recur verbatim and in order.
// Do not delete the bundle: it may contain an exclusive prologue or notes.
export function findRepeatedBundles(blocks){
  const sections=[];let s=null;
  for(const b of blocks){if(b.heading){s={title:b.text,page:b.page,parts:[]};sections.push(s)}else if(s)s.parts.push(b.text)}
  for(const s of sections)s.body=compact(s.parts.join(''));
  const normalize=s=>compact(s.normalize('NFKC'));
  const hits=[];
  for(let i=0;i<sections.length;i++){
    const s=sections[i],m=normalize(s.title).match(/^第\d+章第(\d+)話[〜~～―—–-]第(\d+)話(?:\(.*\))?$/u);
    if(!m)continue;const first=+m[1],last=+m[2];
    if(last<=first||last-first>99)continue;
    for(let j=i+1;j+last-first<sections.length;j++){
      const candidates=sections.slice(j,j+last-first+1);
      if(!candidates.every((q,k)=>normalize(q.title).match(/^第(\d+)話/u)?.[1]===String(first+k)&&q.body.length>=64))continue;
      let pos=0;
      if(!candidates.every(q=>{const offset=s.body.indexOf(q.body,pos);if(offset<0)return false;pos=offset+q.body.length;return true}))continue;
      hits.push({title:s.title,fromPage:s.page,toPage:sections[i+1].page-1,episodes:candidates.length,individualFromPage:candidates[0].page});break;
    }
  }
  return hits;
}

// Filtering a signed notice marks its page 'skipped' to prevent cross-page
// joins. That internal flag does NOT say the reader excluded the page.
export function pageExtractionOutcomes(pages){
  let taggedOrExcluded=0,autoFiltered=0;
  const emptyReasons={};
  for(const p of pages){
    if(p.blocks.length)continue; // a partial notice with surviving text is a body page
    const filtered=!!(p.noteFiltered||p.webMatterFiltered);
    if(p.skipped&&!filtered){taggedOrExcluded++;continue}
    if(filtered&&p.skipped)autoFiltered++;
    const reason=filtered?'filtered-matter':(p.noBodyReason||'no-retained-text');
    emptyReasons[reason]=(emptyReasons[reason]||0)+1;
  }
  return {taggedOrExcluded,autoFiltered,emptyReasons};
}
