import {parseRanges,VERSION} from './core-v050.js?ui=68';const $=id=>document.getElementById(id);let worker=null,file=null,total=0,ready=false,busy=false,result=false,summary=null,previewURL=null;const exports=[...document.querySelectorAll('[data-format]')];const settingIds=['threshold','direction','split','cover','skip','images','indent','filter-notes'];
const tagNames={body:'正文',cover:'封面',illustration:'插图',color:'彩页',titlepage:'扉页',toc:'目录',colophon:'版权页 / 奥付',blank:'空白页',exclude:'手动排除'};
const imageKinds=new Set(['illustration','color','titlepage']),skipKinds=new Set(['toc','colophon','blank','exclude']);
let appliedCoverOrigin=null,requestedSettings=null,coverOrigin=null,pageTags=new Map(),selectedTags=new Set(),tagOffset=0,thumbURLs=new Map(),thumbHints=new Map(),thumbPending=null;
const TAG_BATCH=12;
function tagNotice(s){$('tag-message').textContent=s}
function tagOf(n){return pageTags.get(n)||'body'}
function readTags(){
  const cover=Number($('cover').value||0);
  if(!Number.isInteger(cover)||cover<0||cover>total)throw Error('封面页码无效');
  const skip=parseRanges($('skip').value,total),images=parseRanges($('images').value,total),next=new Map();
  for(const n of skip)next.set(n,skipKinds.has(tagOf(n))?tagOf(n):'exclude');
  for(const n of images)next.set(n,imageKinds.has(tagOf(n))?tagOf(n):'illustration');
  const old=[...pageTags].find(([,k])=>k==='cover')?.[0]||0;
  if(old!==cover){
    if(coverOrigin?.page===old&&coverOrigin.kind!=='body'&&!next.has(old))next.set(old,coverOrigin.kind);
    coverOrigin=cover?{page:cover,kind:next.get(cover)||'body'}:null;
  }
  if(cover)next.set(cover,'cover');
  pageTags=next;
}
function writeTags(){
  const skip=[],images=[];let cover=0;
  for(const [n,k] of [...pageTags].sort((a,b)=>a[0]-b[0])){
    if(k==='cover')cover=n;else if(imageKinds.has(k))images.push(n);else if(skipKinds.has(k))skip.push(n);
  }
  $('cover').value=String(cover);$('skip').value=skip.join(',');$('images').value=images.join(',');
}
function assignTags(numbers,kind){
  readTags();
  const ns=[...new Set(numbers)];
  if(!Object.hasOwn(tagNames,kind)||!ns.length||ns.some(n=>!Number.isInteger(n)||n<1||n>total))throw Error('请选择有效页面与标签');
  if(kind==='cover'&&ns.length!==1)throw Error('封面只能选择一页');
  if(kind==='cover'&&tagOf(ns[0])!=='cover'){
    const prior=tagOf(ns[0]);
    // Correcting a cover designation is not permission to exclude the old
    // page. Restore its prior explicit tag, otherwise keep it as正文.
    for(const [n,k] of pageTags)if(k==='cover'){
      if(coverOrigin?.page===n&&coverOrigin.kind!=='body')pageTags.set(n,coverOrigin.kind);
      else pageTags.delete(n);
    }
    coverOrigin={page:ns[0],kind:prior};
  }else if(kind!=='cover'&&coverOrigin&&ns.includes(coverOrigin.page))coverOrigin=null;
  for(const n of ns)kind==='body'?pageTags.delete(n):pageTags.set(n,kind);
  writeTags();invalidate();updateTagSummary();status('已标记 '+ns.length+' 页：'+tagNames[kind]+'；处理时仅提取正文');
}
function restoreProcessedControls(s){
  for(const id of ['threshold','direction','split'])$(id).value=String(s[id]);
  $('indent').checked=s.indent!==false;$('filter-notes').checked=s.filterNotes!==false;
  pageTags=new Map(Object.entries(s.pageTags||{}).map(([n,k])=>[Number(n),k]));
  coverOrigin=appliedCoverOrigin?{...appliedCoverOrigin}:null;writeTags();updateTagSummary();
}
function updateTagSummary(){
  $('tag-open').disabled=!ready||busy;$('tag-current').disabled=!ready||busy;$('page').disabled=!ready||busy;
  if(!ready){$('tag-summary').textContent='导入 PDF 后可标记封面、插图、目录等';$('tag-current').value='body';return}
  const counts={};for(const k of pageTags.values())counts[k]=(counts[k]||0)+1;
  $('tag-summary').textContent=['正文 '+(total-pageTags.size)+' 页',...Object.entries(counts).map(([k,v])=>tagNames[k]+' '+v+' 页')].join(' · ');
  $('tag-current').value=tagOf(Math.max(1,Math.min(total,Math.trunc(Number($('page').value)||1))));
}
function clearThumbs(keep=new Set()){
  for(const [n,url] of thumbURLs)if(!keep.has(n)){if(url)URL.revokeObjectURL(url);thumbURLs.delete(n);thumbHints.delete(n)}
}
function resetTags(){
  if($('tag-dialog').open)$('tag-dialog').close();
  clearThumbs();thumbPending=null;appliedCoverOrigin=null;requestedSettings=null;coverOrigin=null;pageTags.clear();selectedTags.clear();tagOffset=0;$('tag-range').value='';$('tag-filter').value='all';$('tag-grid').replaceChildren();
  $('cover').value='0';$('skip').value='';$('images').value='';
}
function filteredPages(){const mode=$('tag-filter').value;return Array.from({length:total},(_,i)=>i+1).filter(n=>mode==='all'||(mode==='body'?tagOf(n)==='body':tagOf(n)!=='body'))}
function refreshTagGrid(){
  if(!$('tag-dialog').open||!ready)return;
  const pages=filteredPages();tagOffset=Math.max(0,Math.min(tagOffset,Math.max(0,Math.ceil(pages.length/TAG_BATCH)-1)));
  const visible=pages.slice(tagOffset*TAG_BATCH,(tagOffset+1)*TAG_BATCH);clearThumbs(new Set(visible));
  const grid=$('tag-grid');grid.replaceChildren();
  for(const n of visible){
    const card=document.createElement('article');card.className='tag-card';card.dataset.kind=tagOf(n);card.dataset.page=String(n);
    const head=document.createElement('div');head.className='tag-card-head';
    const label=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.checked=selectedTags.has(n);check.setAttribute('aria-label','选择第 '+n+' 页');check.onchange=()=>{check.checked?selectedTags.add(n):selectedTags.delete(n);tagControls()};label.append(check,'第 '+n+' 页');
    const badge=document.createElement('span');badge.textContent=tagNames[tagOf(n)];head.append(label,badge);
    const preview=document.createElement('button');preview.className='tag-thumb';preview.type='button';preview.title='查看第 '+n+' 页原图';preview.onclick=()=>{$('tag-dialog').close();showPage(n)};
    if(thumbURLs.get(n)){const im=document.createElement('img');im.src=thumbURLs.get(n);im.alt='第 '+n+' 页缩略图';preview.append(im)}else preview.textContent=thumbURLs.has(n)?'缩略图不可用 · 点击查看':'缩略图加载中…';
    const select=document.createElement('select');select.setAttribute('aria-label','第 '+n+' 页标签');for(const [k,v] of Object.entries(tagNames)){const o=document.createElement('option');o.value=k;o.textContent=v;select.append(o)}select.value=tagOf(n);select.onchange=()=>{try{assignTags([n],select.value);tagNotice('第 '+n+' 页：'+tagNames[tagOf(n)]);refreshTagGrid()}catch(e){select.value=tagOf(n);tagNotice(e.message)}};
    const hint=document.createElement('small');hint.textContent=thumbHints.get(n)||'';card.append(head,preview,select,hint);grid.append(card);
  }
  if(!visible.length){const empty=document.createElement('p');empty.textContent='没有符合当前筛选条件的页面。';grid.append(empty)}
  tagControls();
  const missing=visible.filter(n=>!thumbURLs.has(n));
  if(missing.length&&!busy){thumbPending=missing;busy=true;ui();tagNotice('正在生成本组缩略图…');worker.postMessage({type:'thumbnails',pages:missing})}
}
function tagControls(){
  if(!$('tag-dialog').open)return;
  const pages=filteredPages(),first=pages.length?tagOffset*TAG_BATCH+1:0,last=Math.min(pages.length,(tagOffset+1)*TAG_BATCH);
  $('tag-count').textContent='显示 '+first+'–'+last+' / '+pages.length+' 页 · 已选 '+selectedTags.size+' 页';
  for(const id of ['tag-filter','tag-select-all','tag-clear','tag-range','tag-select-range','tag-kind','tag-apply'])$(id).disabled=busy;
  $('tag-prev').disabled=busy||tagOffset===0;$('tag-next').disabled=busy||last>=pages.length;
  for(const node of $('tag-grid').querySelectorAll('button, input, select'))node.disabled=busy;
}
function finishThumbnails(m){
  const entries=new Map(m.items.map(x=>[x.page,x]));
  for(const n of thumbPending||[]){const item=entries.get(n);thumbURLs.set(n,item?.bytes?URL.createObjectURL(new Blob([item.bytes],{type:'image/jpeg'})):'');if(item?.hint)thumbHints.set(n,item.hint)}
  thumbPending=null;busy=false;ui();
  if($('tag-dialog').open){tagNotice('点击缩略图查看原页；少文字提示仅供人工复核，不会自动排除。');refreshTagGrid()}else clearThumbs();
}
function tagError(e){tagNotice(String(e?.message||e));status(String(e?.message||e),true)}
function bindTags(){
  $('tag-open').onclick=()=>{try{readTags();selectedTags.clear();$('tag-filter').value='all';tagOffset=Math.floor((Math.max(1,Math.min(total,Number($('page').value)||1))-1)/TAG_BATCH);$('tag-dialog').showModal();refreshTagGrid()}catch(e){tagError(e)}};
  $('tag-close').onclick=()=>$('tag-dialog').close();
  $('tag-dialog').addEventListener('close',()=>{if(!thumbPending)clearThumbs()});
  $('tag-filter').onchange=()=>{tagOffset=0;refreshTagGrid()};
  $('tag-prev').onclick=()=>{tagOffset--;refreshTagGrid()};
  $('tag-next').onclick=()=>{tagOffset++;refreshTagGrid()};
  $('tag-select-all').onclick=()=>{for(const n of filteredPages().slice(tagOffset*TAG_BATCH,(tagOffset+1)*TAG_BATCH))selectedTags.add(n);refreshTagGrid()};
  $('tag-clear').onclick=()=>{selectedTags.clear();refreshTagGrid()};
  $('tag-select-range').onclick=()=>{try{const ns=parseRanges($('tag-range').value,total);if(!ns.size)throw Error('请输入页码范围');for(const n of ns)selectedTags.add(n);refreshTagGrid();tagNotice('已加入选择：'+ns.size+' 页')}catch(e){tagError(e)}};
  $('tag-apply').onclick=()=>{try{assignTags([...selectedTags],$('tag-kind').value);tagNotice('标签已应用到 '+selectedTags.size+' 页');selectedTags.clear();refreshTagGrid()}catch(e){tagError(e)}};
  $('tag-current').onchange=()=>{try{assignTags([Math.max(1,Math.min(total,Math.trunc(Number($('page').value)||1)))],$('tag-current').value)}catch(e){tagError(e);updateTagSummary()}};
  $('page').addEventListener('input',updateTagSummary);
  for(const id of ['cover','skip','images'])$(id).addEventListener('change',()=>{if(ready)try{readTags();writeTags();updateTagSummary()}catch(e){status(e.message,true)}});
}


let fullBlocks=[],readerMode='single',readerRendered=false,readerAnchors=[],pageAnchors=new Map(),chapterTarget=null,reviewIndex=null,reviewUndo=false;
const issueNames={unclosed_quote:'未闭合',orphan_closer:'孤立闭引号',mismatched_closer:'嵌套错配'};
const pendingReview=b=>!!(b?.quoteIssues?.length||b?.boundaryReview);
function reviewDetail(){
  const b=fullBlocks[reviewIndex],visible=readerMode==='full'&&result&&pendingReview(b);
  $('review-evidence').hidden=!visible;
  $('review-merge').disabled=!visible||busy||!b.boundaryReview;
  $('review-keep').disabled=!visible||busy||!b.boundaryReview;
  if(!visible){$('review-detail').textContent='';return}
  const c=b.boundaryReview,lines=[];
  if(c)lines.push((c.confidence==='medium'?'中':'低')+'置信度 · '+c.score+' 分 · P'+c.fromPage+' → P'+c.toPage,c.reasons.join('；'));
  if(b.quoteIssues?.length)lines.push(b.quoteIssues.map(x=>(issueNames[x.code]||x.code)+' '+x.glyph+(x.expected?' / 预期 '+x.expected:'')).join('；'));
  if(c&&fullBlocks[reviewIndex-1])lines.push('前段：'+fullBlocks[reviewIndex-1].text.trim().slice(-160));
  lines.push('当前段：'+b.text.trim().slice(0,160));
  if(b.evidence?.length)lines.push('原始物理列：'+b.evidence.map(x=>'P'+x.page+' '+x.text).join('\n'));
  $('review-detail').textContent=lines.join('\n');
}
function readerControls(){
  const canFull=result&&fullBlocks.length>0,filtered=$('review-only').checked;
  $('full').disabled=!canFull||busy;$('single').disabled=!ready||busy;
  $('full').setAttribute('aria-pressed',String(readerMode==='full'));$('single').setAttribute('aria-pressed',String(readerMode==='single'));
  for(const id of ['text-start','text-end','chapter-nav','review-only'])$(id).disabled=!canFull||readerMode!=='full'||busy;
  $('chapter-nav').disabled||=filtered;
  $('quote-nav').disabled=!canFull||readerMode!=='full'||busy||$('quote-nav').options.length<=1;
  $('review-undo').disabled=!result||busy||!reviewUndo;
  if(!ready)$('reader-info').textContent='处理整卷后显示全文';
  else if(readerMode==='single')$('reader-info').textContent='单页物理列 · 第 '+$('page').value+' 页';
  else $('reader-info').textContent=(filtered?'待复核 '+fullBlocks.filter(pendingReview).length:'全文 · '+fullBlocks.length.toLocaleString())+' 段（含标题）';
  reviewDetail();
}
function clearReader(){
  fullBlocks=[];readerMode='single';readerRendered=false;readerAnchors=[];pageAnchors.clear();chapterTarget=null;reviewIndex=null;reviewUndo=false;
  $('review-only').checked=false;$('text').replaceChildren();$('text').scrollTop=0;
  $('chapter-nav').replaceChildren(new Option('章节跳转',''));$('quote-nav').replaceChildren(new Option('段落待复核',''));
}
function loadReader(blocks){
  clearReader();fullBlocks=blocks;
  for(const [i,b] of blocks.entries()){
    if(b.heading)$('chapter-nav').append(new Option(b.text.trim(),String(i)));
    if(pendingReview(b)){
      const c=b.boundaryReview,labels=[...(b.quoteIssues||[]).map(x=>issueNames[x.code]||x.code),...(c?[(c.confidence==='medium'?'中':'低')+'置信续段 '+c.score+' 分']:[])];
      $('quote-nav').append(new Option('P'+b.page+' · '+labels.join(' / ')+' · '+b.text.trim().slice(0,34),String(i)));
    }
  }
}
function scrollReader(node){if(node){const el=$('text');el.scrollTop+=node.getBoundingClientRect().top-el.getBoundingClientRect().top-12}}
function selectReview(i,navigate=true){
  if(!pendingReview(fullBlocks[i]))return;
  reviewIndex=i;$('quote-nav').value=String(i);scrollReader(readerAnchors[i]);readerControls();
  if(navigate){chapterTarget=i;showPage(fullBlocks[i].page)}
}
function renderFull(target=null){
  if(!result||!fullBlocks.length)return;
  readerMode='full';const el=$('text'),filtered=$('review-only').checked;
  if(!readerRendered){
    const frag=document.createDocumentFragment();readerAnchors=[];pageAnchors.clear();let count=0;
    let group=null;
    function flushGroup(){
      if(!group)return;
      const node=document.createElement('span');node.textContent=group.parts.join('\n\n');frag.append(node);
      for(const i of group.indices)readerAnchors[i]=node;
      if(!pageAnchors.has(group.page))pageAnchors.set(group.page,node);
      group=null;
    }
    for(const [i,b] of fullBlocks.entries()){
      if(filtered&&!pendingReview(b))continue;
      const first=Number(b.page),last=Number(b.endPage)||first;
      const ordinary=!b.heading&&!pendingReview(b)&&!b.quoteFlow?.length&&first===last;
      if(ordinary&&group&&group.page===first){group.parts.push(b.text);group.indices.push(i);count++;continue}
      flushGroup();
      if(count++)frag.append(document.createTextNode('\n\n'));
      if(ordinary){group={page:first,parts:[b.text],indices:[i]};continue}
      const node=document.createElement('span');node.textContent=b.text;if(b.heading)node.className='reader-heading';
      if(b.quoteFlow?.length){node.classList.add('quote-flow');node.title=b.quoteFlow.map(q=>'长对白 · P'+q.fromPage+'–'+q.toPage+' · '+q.paragraphs+' 段 · 保留原段落').join('；')}
      if(pendingReview(b)){
        node.classList.add(b.quoteIssues?.length?'quote-review':'review-candidate');
        node.title='点击查看续段与原始物理列证据';node.tabIndex=0;
        node.onclick=()=>selectReview(i);node.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();selectReview(i)}};
      }
      frag.append(node);readerAnchors[i]=node;
      if(Number.isInteger(first)&&first>=1&&first<=total)for(let p=first;p<=Math.min(total,Math.max(first,last));p++)if(!pageAnchors.has(p))pageAnchors.set(p,node);
    }
    flushGroup();
    if(!count)frag.append(document.createTextNode('没有待复核段落。'));
    el.replaceChildren(frag);el.scrollTop=0;readerRendered=true;
  }
  if(target!==null){
    let node=pageAnchors.get(target);
    if(!node){for(let p=target+1;p<=total&&!node;p++)node=pageAnchors.get(p);for(let p=target-1;p>=1&&!node;p--)node=pageAnchors.get(p)}
    scrollReader(node);
  }
  readerControls();
}
function renderSingle(m){
  readerMode='single';readerRendered=false;readerAnchors=[];pageAnchors.clear();reviewIndex=null;
  $('text').textContent=tagOf(m.page)!=='body'?'本页标签：'+tagNames[tagOf(m.page)]+'（不提取正文）':!result?'尚未处理整卷，请先处理以查看文字':m.autoFiltered?'本页已自动过滤为附页或前后书；可关闭过滤后重新处理。':m.skipped?'本页已排除，请重新处理整卷':m.text||'尚未提取本页文字';
  $('text').scrollTop=0;readerControls();
}
function requestReview(decision){
  if(!result||busy||!worker)return;
  if(decision==='undo'?!reviewUndo:!fullBlocks[reviewIndex]?.boundaryReview)return;
  busy=true;ui();worker.postMessage({type:'review',index:reviewIndex,decision});
}
function bindReader(){
  $('full').onclick=()=>{$('review-only').checked=false;readerRendered=false;renderFull(Number($('page').value)||1)};
  $('single').onclick=()=>{readerMode='single';readerRendered=false;chapterTarget=null;showPage($('page').value)};
  $('text-start').onclick=()=>{$('text').scrollTop=0;$('chapter-nav').value=''};
  $('text-end').onclick=()=>{$('text').scrollTop=$('text').scrollHeight;$('chapter-nav').value=''};
  $('chapter-nav').onchange=()=>{const value=$('chapter-nav').value;if(value==='')return;const i=Number(value),b=fullBlocks[i];if(!b)return;chapterTarget=i;scrollReader(readerAnchors[i]);showPage(b.page)};
  $('quote-nav').onchange=()=>{const v=$('quote-nav').value;if(v!=='')selectReview(Number(v))};
  $('review-only').onchange=()=>{readerRendered=false;reviewIndex=null;$('quote-nav').value='';renderFull()};
  $('review-merge').onclick=()=>requestReview('merge');$('review-keep').onclick=()=>requestReview('keep');$('review-undo').onclick=()=>requestReview('undo');
}

let initTimer=null,engineReady=false,pendingBytes=null,bootMessage='正在预加载解析引擎';
function clearInitTimer(){if(initTimer!==null){clearTimeout(initTimer);initTimer=null}}
function initFail(message){reset();file=null;$('file').value='';status(message,true)}
function initStage(message){status(message);clearInitTimer();initTimer=setTimeout(()=>{if(!ready&&(busy||(worker&&!engineReady)))initFail('初始化超时：'+message+'。请检查网络或浏览器扩展后重新选择 PDF。')},120000)}
function noBodyMessage(s){
  if(s.total>0&&s.taggedOrExcluded===s.total)return '所有页面均已标记为非正文。请检查页码与标签，再处理整卷。可导出证据 JSON。';
  const e=s.emptyReasons||{},tips=[];
  if(e['below-threshold'])tips.push('有文字因字号阈值被滤除；可降低“最小字号”后重试。');
  if(e['image-no-text'])tips.push('检测到含图片但无可提取文字的页面；本工具不执行 OCR。若要提取图中文字，请先在本地 OCR。');
  if(e['filtered-matter'])tips.push('选区内有页被自动过滤为附页或前后书；可关闭“过滤前书/后书”后重新处理。');
  if(!tips.length)tips.push('请预览原页并检查筛选设置；空白、矢量线条或无可提取文字均可能出现此结果。');
  return '没有可导出的正文。'+tips.join('')+'可导出证据 JSON。';
}
function emptyMetrics(s){
  const e=s.emptyReasons||{},labels={'image-no-text':'有图片但未检出文字','below-threshold':'文字低于字号阈值','filtered-matter':'过滤附页/注记','no-retained-text':'有文字但未保留为正文','no-detected-text':'未检出文字或位图',unknown:'未能判断'};
  return Object.entries(labels).filter(([k])=>e[k]).map(([k,v])=>v+' '+e[k]+' 页').join('；');
}
function status(s,error=false){$('status').textContent=s;$('status').classList.toggle('error',error)}function ui(){for(const id of ['run','prev','next','preview','exclude'])$(id).disabled=!ready||busy;$('cancel').disabled=!worker&&!busy;for(const e of exports)e.disabled=!result||busy||(!summary?.characters&&e.dataset.format!=='json');for(const id of settingIds)$(id).disabled=busy;$('file').disabled=busy;$('page').max=total||1;updateTagSummary();tagControls();readerControls()}function reset(keepEngine=false){clearInitTimer();pendingBytes=null;if(!keepEngine){worker?.terminate();worker=null;engineReady=false}ready=busy=result=false;summary=null;total=0;clearReader();$('progress').value=0;$('metrics').textContent='';$('text').textContent='';if(previewURL)URL.revokeObjectURL(previewURL);previewURL=null;$('image').removeAttribute('src');resetTags();ui()}function showPage(n){if(!ready||busy)return;n=Math.max(1,Math.min(total,Math.trunc(Number(n)||1)));$('page').value=n;busy=true;ui();worker.postMessage({type:'preview',page:n})}function sendOpen(){if(!engineReady||!worker||!pendingBytes)return;const bytes=pendingBytes;pendingBytes=null;initStage('解析引擎就绪，正在打开 PDF…');worker.postMessage({type:'open',bytes},[bytes])}function setup(){if(worker)return;bootMessage='正在预加载解析引擎';initStage(bootMessage);const active=new Worker(new URL('./worker-v050.js?ui=68',import.meta.url),{type:'module'});worker=active;active.onmessageerror=()=>{if(worker===active)initFail('Worker 消息解码失败，请重新选择 PDF。')};active.onerror=e=>{if(worker!==active)return;initFail('浏览器解析引擎加载失败：Worker 启动异常。'+(e.message||'请检查当前网页是否完整加载、网络或浏览器扩展是否阻止脚本。')+'（'+VERSION+'）')};active.onmessage=({data:m})=>{if(worker!==active)return;switch(m.type){case'boot-stage':bootMessage=m.stage+'…';initStage(bootMessage);break;case'open-stage':initStage(m.message);break;case'init-error':initFail('解析引擎初始化失败：'+m.message+'（'+VERSION+'）');break;case'engine-ready':if(m.version!==VERSION){reset();status('网页与解析引擎版本不一致，请打开新版网页。',true);break}engineReady=true;clearInitTimer();if(pendingBytes)sendOpen();else if(busy)initStage('引擎已就绪，正在读取 PDF…');else{status('解析引擎已就绪，请选择 PDF');ui()}break;case'opened':clearInitTimer();ready=true;busy=false;total=m.total;$('page').value=1;if(!$('author').value.trim()&&m.bookAuthor)$('author').value=m.bookAuthor;if(m.bookTitle&&$('title').value===file?.name.replace(/\.pdf$/i,''))$('title').value=m.bookTitle;if(m.bookCover){pageTags.set(1,'cover');writeTags()}status('已载入 '+total+' 页。'+(m.cffRepair?.mappings?'已恢复 '+m.cffRepair.mappings+' 条 CFF Unicode 映射。':'')+''+(m.webProfile?.legacy?'识别到旧版竖排 PDF 模板。':'')+(m.bookCover?'已识别并标记原封面（可手动修改）。':'先标记封面、插图等页面，或直接处理整卷。'));ui();if(total>0)showPage(1);break;case'thumbnails':finishThumbnails(m);break;case'preview':busy=false;if(previewURL)URL.revokeObjectURL(previewURL);previewURL=URL.createObjectURL(new Blob([m.bytes],{type:'image/jpeg'}));$('image').src=previewURL;if(readerMode==='full'&&result){renderFull(chapterTarget===null?m.page:null);if(chapterTarget!==null){scrollReader(readerAnchors[chapterTarget]);chapterTarget=null}}else renderSingle(m);ui();break;case'progress':$('progress').max=m.total;$('progress').value=m.done;status('正在处理 '+m.done+' / '+m.total+' 页');break;case'review-discard-needed':{
  if(!requestedSettings){busy=false;status('重新处理请求已失效。',true);ui();break}
  if(confirm('当前有 '+m.count+' 项人工复核。按新设置重新处理会清除这些决定和撤销记录。确定要重新处理吗？选择取消会恢复原设置和复核结果。'))
    worker.postMessage({type:'process',settings:requestedSettings,discardReviewed:true});
  else{restoreProcessedControls(m.settings);worker.postMessage({type:'resume-review'})}
  break;
}case'done':if(requestedSettings){appliedCoverOrigin=coverOrigin?{...coverOrigin}:null;requestedSettings=null}busy=false;result=true;summary=m.summary;const wasFiltered=$('review-only').checked;loadReader(m.blocks);reviewUndo=!!m.undoAvailable;if(m.reviewUpdate)$('review-only').checked=wasFiltered;if(fullBlocks.length){renderFull();if(m.reviewUpdate&&Number.isInteger(m.target)){scrollReader(readerAnchors[m.target]);if(pendingReview(fullBlocks[m.target]))selectReview(m.target,false)}}else $('text').textContent=noBodyMessage(summary);$('metrics').textContent=`正文 ${summary.body} 页 · 标记或手动排除 ${summary.taggedOrExcluded} 页 · 其余未提取正文 ${summary.empty+summary.autoFiltered} 页${(summary.empty+summary.autoFiltered)?'（'+emptyMetrics(summary)+'）':''}\n物理列 ${summary.raw} · 格式块 ${summary.formatted} · ${summary.characters.toLocaleString()} 字 · 小字号过滤 ${summary.small}\n独立章节 ${summary.headings.length} · 损坏字符 ${summary.damage} · CFF 恢复映射 ${summary.cffRepair?.mappings||0} · ${summary.seconds.toFixed(2)} 秒 · 复用 ${summary.reused||0} 页\n无损续段修复 ${summary.boundaryRepairs||0} 处 · 引号异常 ${summary.quoteReview||0} 段（标题 ${summary.headingQuoteReview||0}）\n疑似续段 ${summary.boundaryReview||0} 处 · 待复核 ${summary.reviewPending||0} 段 · 人工决定 ${summary.manualDecisions||0} 处\n连续长对白 ${summary.quoteFlows||0} 组 · 保留 ${summary.quoteFlowParagraphs||0} 段\n超长标题恢复 ${summary.overflowTitles||0} 处 · ${summary.overflowTitleChars||0} 字\n旧版书名页眉过滤 ${summary.headerPages||0} 页 · ${summary.headerChars||0} 字\n已核实页码过滤 ${summary.verifiedFooterPages||0} 页 · 可疑页码保留 ${summary.suspectFooterPages||0} 页\n过滤7pt竖排小字 ${summary.rubySmall||0} 字 · 其他小字号 ${summary.otherSmall||0} 字\n前书/后书过滤 ${!summary.noteFilterEnabled?'关闭':!summary.noteFilterSupported?'未识别模板，保留原文':'前书 '+(summary.prefaceNotes||0)+' 组 · 后书 '+(summary.afterwordNotes||0)+' 组 · '+(summary.notePages||0)+' 页 / '+(summary.noteCharacters||0)+' 字 · 边界未证实保留 '+(summary.noteRetained||0)+' 组'}\nPDF 前后附页 ${summary.webMatterPages||0} 页 / ${summary.webMatterCharacters||0} 字\n重复合并话包候选 ${summary.duplicateBundles?.length||0} 组${(summary.duplicateBundles||[]).map(b=>'\n  第 '+b.fromPage+'–'+b.toPage+' 页：'+b.episodes+' 话重复（可能含独有内容，保留供复核）').join('')}`;status(summary.characters?(m.reviewPreserved?'已保留人工复核与撤销记录。':'处理完成，字符保全通过。')+(summary.damage?' 存在损坏字符，须复核。':''):noBodyMessage(summary),!summary.characters||!!summary.damage);ui();break;case'exported':busy=false;const a=document.createElement('a'),u=URL.createObjectURL(m.blob),ext=m.format==='raw'?'raw.txt':m.format==='chapters'?'单话TXT.zip':m.format;a.href=u;a.download=($('title').value.trim()||'NovlinaPDF').replace(/[\\/:*?"<>|]/g,'_')+'.'+ext;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000);status('已生成 '+m.format.toUpperCase());ui();break;case'error':requestedSettings=null;busy=false;if(thumbPending){for(const n of thumbPending)thumbURLs.set(n,'');thumbPending=null;tagNotice(m.message);if($('tag-dialog').open)refreshTagGrid();else clearThumbs()}if(!ready){reset(engineReady);file=null;$('file').value=''}status(m.message,true);ui();break}}}async function open(f){if(!f||busy)return;reset(true);file=f;busy=true;ui();$('title').value=f.name.replace(/\.pdf$/i,'');$('author').value='';initStage('正在读取 PDF（'+(f.size/1048576).toFixed(1)+' MB）…');try{const bytes=await f.arrayBuffer();if(file!==f||!busy)return;pendingBytes=bytes;if(!worker)setup();if(engineReady)sendOpen();else initStage(bootMessage)}catch(e){if(file===f)initFail(String(e))}}$('file').onchange=e=>open(e.target.files[0]);const drop=$('drop');drop.ondragover=e=>{e.preventDefault();if(!busy)drop.classList.add('drag')};drop.ondragleave=()=>drop.classList.remove('drag');drop.ondrop=e=>{e.preventDefault();drop.classList.remove('drag');if(!busy)open(e.dataTransfer.files[0])};$('cancel').onclick=()=>{reset();$('file').value='';file=null;status('已停止并释放解析引擎。请重新选择 PDF。')};$('preview').onclick=()=>showPage($('page').value);$('prev').onclick=()=>showPage(+$('page').value-1);$('next').onclick=()=>showPage(+$('page').value+1);function invalidate(){if(result){result=false;clearReader();$('text').textContent='设置已改变，请重新处理整卷。';status('设置已改变，请重新处理整卷。');ui()}}for(const id of settingIds)$(id).addEventListener('change',invalidate);$('exclude').onclick=()=>{try{readTags();const p=Math.max(1,Math.min(total,Math.trunc(Number($('page').value)||1))),k=tagOf(p);if(k!=='body'&&k!=='exclude'){status('当前页已标记为'+tagNames[k]+'，请通过当前页标签修改。');return}assignTags([p],k==='body'?'exclude':'body')}catch(e){status(e.message,true)}};$('run').onclick=()=>{if(!ready||busy)return;result=false;clearReader();try{readTags();writeTags()}catch(e){status(e.message,true);ui();return}busy=true;status('正在提取文字层…');$('progress').max=total;$('progress').value=0;ui();requestedSettings={threshold:$('threshold').value,direction:$('direction').value,split:$('split').value,cover:$('cover').value,skip:$('skip').value,images:$('images').value,pageTags:Object.fromEntries(pageTags),indent:$('indent').checked,filterNotes:$('filter-notes').checked};worker.postMessage({type:'process',settings:requestedSettings})};for(const b of exports)b.onclick=()=>{if(!result||busy)return;let allowDamage=false;if(summary.damage&&b.dataset.format!=='json'){allowDamage=confirm('文字层存在 '+summary.damage+' 个 U+FFFD，仍保留原样导出？');if(!allowDamage)return}busy=true;ui();status('正在生成 '+b.dataset.format.toUpperCase()+'…');worker.postMessage({type:'export',format:b.dataset.format,title:$('title').value,author:$('author').value,vertical:$('vertical').checked,allowDamage})};bindTags();bindReader();ui();try{setup()}catch(e){initFail(String(e))}
