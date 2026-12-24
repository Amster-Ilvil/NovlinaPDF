let repairCffUnicode,cffRepair=null;
let mupdf,extractPage,formatDocument,identifyWeb,isFullPageImage,compact,parseRanges,VERSION,makeEpub,localPageOutline,makeChapterTxtZip,applyBoundaryReview,filterChapterNotes,readWebCover,confirmGenericFolios,findRepeatedBundles,reviewProcessingKey,reviewProcessAction,pageExtractionOutcomes,attachStableSegmentIds;
let stage='文字处理模块';const boot=s=>postMessage({type:'boot-stage',stage:s});try{boot(stage);({extractPage,formatDocument,identifyWeb,isFullPageImage,compact,parseRanges,VERSION,applyBoundaryReview,filterChapterNotes,readWebCover,confirmGenericFolios,findRepeatedBundles,reviewProcessingKey,reviewProcessAction,pageExtractionOutcomes,attachStableSegmentIds}=await import('./core.mjs?ui=115'));stage='EPUB 模块';boot(stage);({makeEpub,localPageOutline,makeChapterTxtZip}=await import('./epub.mjs?ui=115'));stage='CFF Unicode 修复模块';boot(stage);({repairCffUnicode}=await import('./cff-repair.mjs?ui=115'));stage='MuPDF 内嵌引擎预加载';boot(stage);const {prepareMuPDF}=await import('./wasm-loader.mjs?ui=115');const wasmBinary=await prepareMuPDF(boot);stage='MuPDF WASM 编译与初始化';boot(stage);globalThis.$libmupdf_wasm_Module={wasmBinary};try{mupdf=await import('./vendor/mupdf.js?ui=115')}finally{delete globalThis.$libmupdf_wasm_Module}}catch(e){postMessage({type:'init-error',message:stage+'：'+String(e?.message||e)});}
let doc=null,result=null,settings=null,busy=false,cacheKey=null,webProfile=false,bookCover=null,pageCache=new Map();const post=(type,data={})=>postMessage({type,...data});
let reviewHistory=[],processedKey=null;
function publishResult(reviewUpdate=false,target=null,reviewPreserved=false){
  const {pages,formatted,summary}=result;attachStableSegmentIds(pages,formatted);const raw=pages.flatMap(p=>p.blocks);
  summary.formatted=formatted.length;
  Object.assign(summary,pageExtractionOutcomes(pages));
  summary.fullPageImageTextPages=pages.filter(p=>p.fullPageImageText&&p.blocks.length).map(p=>p.page);
  summary.duplicateBundles=findRepeatedBundles(formatted);
  summary.headerChars=pages.reduce((n,p)=>n+(p.header||0),0);summary.headerPages=pages.filter(p=>p.header).length;
  summary.verifiedFooterPages=pages.filter(p=>p.verifiedPageNumber!==null&&p.verifiedPageNumber!==undefined).length;summary.suspectFooterPages=pages.filter(p=>p.suspectPageNumber!==null&&p.suspectPageNumber!==undefined).length;summary.rubySmall=pages.reduce((n,p)=>n+(p.rubySmall||0),0);summary.otherSmall=pages.reduce((n,p)=>n+(p.otherSmall||0),0);
  summary.boundaryRepairs=formatted.reduce((a,b)=>a+(b.boundaryRepairs?.length||0),0);
  summary.quoteReview=formatted.filter(b=>b.quoteIssues?.length).length;
  summary.headingQuoteReview=formatted.filter(b=>b.heading&&b.quoteIssues?.length).length;
  summary.quoteFlows=new Set(formatted.flatMap(b=>(b.quoteFlow||[]).map(q=>q.id))).size;
  summary.quoteFlowParagraphs=formatted.filter(b=>b.quoteFlow?.length).length;
  const recovered=raw.filter(b=>b.overflowTitle);summary.overflowTitles=recovered.length;summary.overflowTitleChars=recovered.reduce((n,b)=>n+b.overflowTitle.addedChars,0);
  summary.boundaryReview=formatted.filter(b=>b.boundaryReview).length;
  summary.reviewPending=formatted.filter(b=>b.quoteIssues?.length||b.boundaryReview).length;
  summary.manualDecisions=formatted.reduce((n,b)=>n+(b.reviewDecision?1:0)+(b.boundaryRepairs||[]).filter(x=>x.code==='manual_boundary_join').length,0);
  summary.identityIssues=formatted.filter(b=>!b.segmentIdentity||b.identityWarnings?.length).length;
  summary.identityPageIssues=pages.filter(p=>p.physicalPageIdentityAmbiguous).length;
  const blocks=formatted.map(({page,endPage,text,heading,pageId,physicalPageIdentity,segmentId,segmentIdentity,segmentFingerprint,sourceSegmentIds,sourceIdentities,sourceFingerprints,sourcePageIdentities,identityWarnings,quoteIssues,boundaryRepairs,boundaryReview,quoteFlow,source},i)=>{
    const evidence=quoteIssues?.length||boundaryReview?[...new Set([...(formatted[i-1]?.source?.slice(-1)||[]),...source.slice(0,3)])].map(j=>({page:raw[j]?.page,text:raw[j]?.text||''})):undefined;
    return {page,endPage,text,heading,pageId,physicalPageIdentity,segmentId,segmentIdentity,segmentFingerprint,sourceSegmentIds,sourceIdentities,sourceFingerprints,sourcePageIdentities,identityWarnings,quoteIssues,boundaryRepairs,boundaryReview,quoteFlow,evidence};
  });
  post('done',{summary,blocks,reviewUpdate,reviewPreserved,undoAvailable:reviewHistory.length>0,target});
}
function emptyExtractionReason(page, extracted){
  if(extracted.noBodyReason)return extracted.noBodyReason;
  // An actual text layer can also yield no surviving lines (e.g. off-page
  // characters). A missing image block is not proof that a page is blank.
  let st=null;
  try{st=page.toStructuredText('preserve-images');let image=false,text=false;
    st.walk({onImageBlock(_box,_matrix,item){image=true;item.destroy()},onChar(c,_o,font){try{if(c.trim())text=true}finally{font.destroy()}}});
    return text?'no-retained-text':image?'image-no-text':'no-detected-text';
  }catch{return 'unknown'}finally{st?.destroy()}
}
// Read only when the signed short-story check needs evidence from
// an excluded P2. A failed probe must not abort an otherwise valid export.
function readSkippedNotice(){
  const cached=pageCache.get(2);
  if(cached)return cached;
  let p;
  try{p=doc.loadPage(1);return extractPage(p,2,{...settings,webProfile})}
  catch{return null}finally{p?.destroy()}
}
function isPureIllustration(n){
  const p=doc.loadPage(n-1);try{const st=p.toStructuredText('preserve-whitespace');try{return !compact(st.asText())}finally{st.destroy()}}catch{return false}finally{p.destroy()}
}
// MuPDF 1.26.4 asJPEG already returns an owned HEAPU8.slice, not a
// WASM-heap view. Release the pixmap before text extraction or transfer.
function renderPage(p,scale,cap){
  const b=p.getBounds(),s=Math.min(scale,cap/Math.max(b[2]-b[0],b[3]-b[1]));
  const pix=p.toPixmap([s,0,0,s,0,0],mupdf.ColorSpace.DeviceRGB,false);
  try{return pix.asJPEG(90)}finally{pix.destroy()}
}
function pageImage(n,scale=2,cap=2200){
  const p=doc.loadPage(n-1);
  try{return renderPage(p,scale,cap)}finally{p.destroy()}
}
function thumbnail(n){
  const p=doc.loadPage(n-1);
  try{
    const bytes=renderPage(p,.32,256);
    let hint='';
    try{
      const st=p.toStructuredText(webProfile?'':'preserve-images');
      try{
        let chars=0;
        for(const c of st.asText())if(c.trim()&&++chars>30)break;
        if(chars<=30)hint=chars===0?'无文字层 · 建议复核':'少量文字 · 建议复核';
        // Scans with text layers can be accurate OCR, or OCR noise on art.
        // Flag the overlap only. Never infer a tag or discard any text.
        if(chars&&!webProfile){
          const bounds=p.getBounds();
          st.walk({onImageBlock(box,_matrix,image){
            try{if(isFullPageImage(bounds,box))hint='整页图含文字层 · 建议复核'}finally{image.destroy()}
          }});
        }
      }finally{st.destroy()}
    }catch{/* text hint is optional even when rendering succeeds */}
    return {page:n,bytes,hint};
  }finally{p.destroy()}
}
// Count Unicode scalars without allocating a second full-book string
// and an array of every character. Pair even a surrogate split at a block.
function countCharacters(blocks){
  let n=0,high=false;
  for(const block of blocks)for(const c of compact(block.text)){
    const code=c.charCodeAt(0);
    if(!high||code<0xdc00||code>0xdfff)n++;
    high=c.length===1&&code>=0xd800&&code<=0xdbff;
  }
  return n;
}
self.onmessage=async({data:m})=>{if(busy)return;busy=true;try{if(m.type==='open'){processedKey=null;bookCover=null;doc?.destroy();doc=null;result=null;settings=null;cffRepair=null;reviewHistory=[];cacheKey=null;pageCache.clear();post('open-stage',{message:'正在解析 PDF 文件结构…'});doc=mupdf.Document.openDocument(new Uint8Array(m.bytes),'application/pdf');if(doc.needsPassword())throw Error('加密 PDF 暂不支持，请先使用合法解密后的 PDF');post('open-stage',{message:'正在检查 PDF 字体映射…'});cffRepair=await repairCffUnicode(doc,p=>post('open-stage',{message:p.stage==='scan'?'正在检查 PDF 对象与字体 '+p.done+' / '+p.total:p.stage==='evidence'?'正在核对字体映射证据…':'正在应用已验证字体映射…'}));post('open-stage',{message:'正在识别 PDF 排版与页数…'});webProfile=false;if(doc.countPages()){const first=doc.loadPage(0);try{webProfile=identifyWeb(first);if(webProfile)bookCover=readWebCover(extractPage(first,1,{webProfile}))}finally{first.destroy()}}post('opened',{total:doc.countPages(),version:VERSION,webProfile,cffRepair,bookAuthor:bookCover?.author||'',bookTitle:bookCover?.title||'',bookCover:!!bookCover})}else{if(!doc)throw Error('请先载入 PDF');if(m.type==='thumbnails'){
const pages=m.pages;if(!Array.isArray(pages)||pages.length>12||pages.some(n=>!Number.isInteger(n)||n<1||n>doc.countPages()))throw Error('缩略图页码无效');
const items=[],transfer=[];
for(const n of [...new Set(pages)]){
  try{
    const item=thumbnail(n);
    items.push(item);transfer.push(item.bytes.buffer);
  }catch{items.push({page:n,hint:'缩略图生成失败'})}
}
postMessage({type:'thumbnails',requestId:m.requestId,items},transfer)
}else if(m.type==='tag-zoom'){
const n=Number(m.page);let bytes=null;
try{if(Number.isInteger(n)&&n>=1&&n<=doc.countPages())bytes=pageImage(n,2.5)}catch{/* report in viewer, not as a fatal extraction error */}
postMessage({type:'tag-zoom',page:n,requestId:m.requestId,bytes},bytes?[bytes.buffer]:[])
}else if(m.type==='preview'){const n=Number(m.page);if(!Number.isInteger(n)||n<1||n>doc.countPages())throw Error('页码超出范围');const bytes=pageImage(n,1.6),p=result?.pages.find(p=>p.page===n);postMessage({type:'preview',page:n,bytes,text:p?.blocks.map(b=>b.text).join('\n')??'',skipped:p?.skipped??false,autoFiltered:!!(p?.skipped&&(p.noteFiltered||p.webMatterFiltered))},[bytes.buffer])}else if(m.type==='review'){if(!result)throw Error('请先处理整卷');if(m.decision==='undo'){if(!reviewHistory.length)throw Error('没有可撤销的操作');const previous=reviewHistory.pop();result.formatted=previous.formatted;publishResult(true,previous.index); }else{const index=Number(m.index),before=result.formatted;const next=applyBoundaryReview(result.pages,before,index,m.decision,{indent:settings.indent});reviewHistory.push({formatted:before,index});if(reviewHistory.length>10)reviewHistory.shift();result.formatted=next;publishResult(true,m.decision==='merge'?index-1:index)}}else if(m.type==='resume-review'){
  if(!result||!result.summary.manualDecisions)throw Error('当前没有可恢复的人工复核结果');
  publishResult(false,null,true);
}else if(m.type==='process'){const n=doc.countPages(),s=m.settings,threshold=Number(s.threshold),cover=Number(s.cover||0);if(!Number.isFinite(threshold)||threshold<0||threshold>100)throw Error('字号必须在0–100pt之间');if(!Number.isInteger(cover)||cover<0||cover>n)throw Error('封面页码无效');const skip=parseRanges(s.skip,n),illustrations=parseRanges(s.images,n);if(cover)skip.add(cover);for(const i of illustrations)skip.add(i);
const nextKey=reviewProcessingKey(s,skip,illustrations);
const action=reviewProcessAction(processedKey,nextKey,result?.summary.manualDecisions,m.discardReviewed);
if(action==='preserve'){publishResult(false,null,true);return}
if(action==='confirm-discard'){post('review-discard-needed',{settings,count:result.summary.manualDecisions});return}
result=null;reviewHistory=[];processedKey=nextKey;settings={...s,filterNotes:s.filterNotes!==false,threshold,cover,illustrations:[...illustrations].filter(x=>x!==cover)};const key=JSON.stringify([threshold,s.direction,s.split]);if(key!==cacheKey){pageCache.clear();cacheKey=key}let pages=[],start=performance.now(),lastProgress=start,reused=0;post('progress',{done:0,total:n});for(let i=1;i<=n;i++){if(skip.has(i)){const tag=s.pageTags?.[i];const pureIllustration=i!==cover&&illustrations.has(i)&&(!tag||tag==='illustration'||tag==='color')&&isPureIllustration(i);pages.push({page:i,skipped:true,pureIllustration,blocks:[],small:0,footer:0})}else if(pageCache.has(i)){pages.push(pageCache.get(i));reused++}else{const p=doc.loadPage(i-1);try{const extracted=extractPage(p,i,{...settings,webProfile,webTail:i===n});if(!extracted.blocks.length)extracted.noBodyReason=emptyExtractionReason(p,extracted);pages.push(extracted);pageCache.set(i,extracted)}finally{p.destroy()}}if(i===n||performance.now()-lastProgress>=100){post('progress',{done:i,total:n});lastProgress=performance.now()}}if(!webProfile)pages=confirmGenericFolios(pages);const filteredNotes=filterChapterNotes(pages,{enabled:settings.filterNotes,webProfile,verifiedCoverTitle:bookCover?.title,verifiedCoverAuthor:bookCover?.author,readSkippedNotice});pages=filteredNotes.pages;const noteRecords=filteredNotes.records,removedNotes=noteRecords.filter(x=>!x.retained&&(x.kind==='preface'||x.kind==='afterword')),webMatterRecords=noteRecords.filter(x=>x.kind.startsWith('web-'));const blocks=pages.flatMap(p=>p.blocks),formatted=formatDocument(pages,{indent:s.indent,webProfile}),summary={noteFilterEnabled:settings.filterNotes,noteFilterSupported:!!webProfile,prefaceNotes:removedNotes.filter(x=>x.kind==='preface').length,afterwordNotes:removedNotes.filter(x=>x.kind==='afterword').length,notePages:pages.filter(x=>x.noteFiltered).length,noteCharacters:removedNotes.reduce((n,x)=>n+x.characters,0),webMatterPages:pages.filter(p=>p.webMatterFiltered).length,webMatterCharacters:webMatterRecords.reduce((n,x)=>n+x.characters,0),noteRetained:noteRecords.filter(x=>x.retained).length,cffRepair,total:n,reused,webProfile,boundaryRepairs:formatted.reduce((a,b)=>a+(b.boundaryRepairs?.length||0),0),quoteReview:formatted.filter(b=>b.quoteIssues?.length).length,body:pages.filter(p=>p.blocks.length).length,skipped:pages.filter(p=>p.skipped).length,empty:pages.filter(p=>!p.skipped&&!p.blocks.length).length,raw:blocks.length,formatted:formatted.length,characters:countCharacters(blocks),small:pages.reduce((a,p)=>a+p.small,0),footer:pages.reduce((a,p)=>a+p.footer,0),damage:blocks.reduce((a,b)=>a+b.damage.length,0),split:pages.filter(p=>p.split!=null).length,headings:formatted.filter(b=>b.heading).map(b=>({page:b.page,text:b.text})),seconds:(performance.now()-start)/1000};result={pages,formatted,summary,noteRecords};publishResult()}else if(m.type==='export'){if(!result||(!result.summary.characters&&m.format!=='json'))throw Error('没有可导出的正文');if(result.summary.damage&&!m.allowDamage&&m.format!=='json')throw Error('文字层存在 U+FFFD，请先检查证据并明确允许导出');let blob;if(m.format==='json')blob=new Blob([JSON.stringify({schemaVersion:2,version:VERSION,metadata:{title:m.title,author:m.author,vertical:m.vertical},settings,result:{...result,outline:webProfile?[]:localPageOutline(doc)}})],{type:'application/json'});else if(m.format==='raw'||m.format==='txt')blob=new Blob([(m.format==='raw'?result.pages.flatMap(p=>p.blocks):result.formatted).map(b=>b.text).join('\n\n')],{type:'text/plain;charset=utf-8'});else if(m.format==='chapters')blob=await makeChapterTxtZip(result.formatted);else if(m.format==='epub'){const images=[];if(settings.cover)images.push({page:settings.cover,cover:true,bytes:pageImage(settings.cover,3)});for(const n of settings.illustrations)images.push({page:n,cover:false,bytes:pageImage(n,3)});blob=await makeEpub(result.formatted,{title:m.title,author:m.author,vertical:m.vertical,images,outline:webProfile?[]:localPageOutline(doc),requireSegmentIdentities:true})}else throw Error('未知导出类型');post('exported',{format:m.format,blob})}}}catch(e){post('error',{message:String(e?.message||e)})}finally{busy=false}};

if(mupdf&&typeof formatDocument==="function"&&typeof makeEpub==="function")post("engine-ready",{version:VERSION});
