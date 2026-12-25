import {beginNovelReader,launchNovelReader,cancelNovelReader} from './novel-reader-launch.mjs';
let pendingNovelRead=null;
import {t,systemMessage,getLanguage,setLanguage,bindStatic} from './i18n.mjs?ui=115';
import {parseRanges,VERSION} from './core.mjs?ui=115';const $=id=>document.getElementById(id);let worker=null,file=null,total=0,ready=false,busy=false,result=false,summary=null,previewURL=null;const exports=[...document.querySelectorAll('[data-format],[data-reader]')];const settingIds=['threshold','direction','split','cover','skip','images','indent','filter-notes'];
const tagNames={body:'正文',cover:'封面',illustration:'插图',color:'彩页',titlepage:'扉页',toc:'目录',colophon:'版权页 / 奥付',blank:'空白页',exclude:'手动排除'};
const imageKinds=new Set(['illustration','color','titlepage']),skipKinds=new Set(['toc','colophon','blank','exclude']);
let appliedCoverOrigin=null,requestedSettings=null,coverOrigin=null,pageTags=new Map(),selectedTags=new Set(),tagOffset=0,thumbURLs=new Map(),thumbHints=new Map(),thumbPending=null;
let TAG_BATCH=12;
function tagCapacity(){
  const grid=getComputedStyle($('tag-grid'));
  return Number(grid.getPropertyValue('--tag-cols'))*Number(grid.getPropertyValue('--tag-rows'))||12;
}
let tagNoticeKey='',tagNoticeArgs={};
function tagNotice(key,args={}){
  tagNoticeKey=key;tagNoticeArgs=args;
  $('tag-message').textContent=Object.keys(args).length?t(key,args):systemMessage(key);
}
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
  writeTags();invalidate();updateTagSummary();const n=ns.length;status(()=>t('已标记 {n} 页：{kind}；处理时仅提取正文',{n,kind:t(tagNames[kind])}));
}
function restoreProcessedControls(s){
  for(const id of ['threshold','direction','split'])$(id).value=String(s[id]);
  $('indent').checked=s.indent!==false;$('filter-notes').checked=s.filterNotes!==false;
  pageTags=new Map(Object.entries(s.pageTags||{}).map(([n,k])=>[Number(n),k]));
  coverOrigin=appliedCoverOrigin?{...appliedCoverOrigin}:null;writeTags();updateTagSummary();
}
function updateImageReview(){
  const pages=summary?.fullPageImageTextPages||[],button=$('image-text-review');
  const option=$('tag-filter').querySelector('[value="image-text"]');
  button.hidden=!result||!pages.length;
  button.disabled=button.hidden||busy;
  // Keep an open review window stable while tagging its candidates, but
  // never offer the previous extraction after a settings change or reopen.
  const reviewing=$('tag-dialog').open&&$('tag-filter').value==='image-text';
  option.hidden=option.disabled=!pages.length||(!result&&!reviewing);
  if(!result)$('metrics').textContent='';
  if(button.hidden)return;
  const list=pages.slice(0,6).join(', ')+(pages.length>6?'…':'');
  button.textContent=t('整页图含文字层，已保留文字。点击复核：{pages}',{pages:list});
}
function updateTagSummary(){
  updateImageReview();
  $('page-total').textContent=ready?'/ '+total:' / —';$('page-total').setAttribute('aria-label',ready?t('共 {n} 页',{n:total}):'');
  $('tag-open').disabled=!ready||busy;$('tag-current').disabled=!ready||busy;$('page').disabled=!ready||busy;
  if(!ready){$('tag-summary').textContent=t('导入 PDF 后可标记封面、插图、目录等');$('tag-current').value='body';return}
  const counts={};for(const k of pageTags.values())counts[k]=(counts[k]||0)+1;
  $('tag-summary').textContent=[t('{kind} {n} 页',{kind:t(tagNames.body),n:total-pageTags.size}),...Object.entries(counts).map(([k,v])=>t('{kind} {n} 页',{kind:t(tagNames[k]),n:v}))].join(' · ');
  $('tag-current').value=tagOf(Math.max(1,Math.min(total,Math.trunc(Number($('page').value)||1))));
}
// Retain only compressed JPEGs for recent revisits. Blob URLs are still
// revoked on every page change/close. No DOM images or MuPDF pages cached.
function imageCache(limit,budget){
  const entries=new Map();let bytes=0;
  function remove(key){
    const old=entries.get(key);
    if(old){entries.delete(key);bytes-=old.blob.size}
  }
  return {
    get(key){
      const value=entries.get(key);
      if(value){entries.delete(key);entries.set(key,value)}
      return value;
    },
    store(key,data,hint=''){
      const blob=new Blob([data],{type:'image/jpeg'});
      remove(key);
      if(blob.size<=budget){
        while(entries.size>=limit||bytes+blob.size>budget)remove(entries.keys().next().value);
        entries.set(key,{blob,hint});bytes+=blob.size;
      }
      return blob;
    },
    clear(){entries.clear();bytes=0}
  };
}
const recentThumbs=imageCache(36,2*1024*1024),recentZoom=imageCache(2,3*1024*1024);
function clearThumbs(keep=new Set()){
  for(const [n,url] of thumbURLs)if(!keep.has(n)){if(url)URL.revokeObjectURL(url);thumbURLs.delete(n);thumbHints.delete(n)}
}
function resetTags(){
  recentThumbs.clear();recentZoom.clear();
  if($('tag-zoom-dialog').open)$('tag-zoom-dialog').close();revokeZoom();zoomPending=null;
  if($('tag-dialog').open)$('tag-dialog').close();
  clearThumbs();thumbPending=null;appliedCoverOrigin=null;requestedSettings=null;coverOrigin=null;pageTags.clear();selectedTags.clear();tagOffset=0;$('tag-range').value='';$('tag-filter').value='all';$('tag-grid').replaceChildren();
  $('cover').value='0';$('skip').value='';$('images').value='';
}
let thumbSerial=0,zoomSerial=0,zoomPage=0,zoomURL=null,zoomPending=null;
// Anchor the focused or selected card within the current filter when the
// viewport changes. Resizing is not a filter change: retain all selections.
window.addEventListener('resize',()=>{
  if(!$('tag-dialog').open||!ready)return;
  const capacity=tagCapacity();
  if(capacity===TAG_BATCH)return;
  const {first,visible}=tagWindow();
  const focusPage=Number(document.activeElement?.closest('.tag-card')?.dataset.page);
  const index=visible.includes(focusPage)?visible.indexOf(focusPage):visible.findIndex(n=>selectedTags.has(n));
  TAG_BATCH=capacity;
  tagOffset=Math.floor((first+Math.max(0,index))/TAG_BATCH);
  refreshTagGrid();
});
function tagWindow(){
  const mode=$('tag-filter').value,images=summary?.fullPageImageTextPages||[];
  const count=mode==='all'?total:mode==='body'?total-pageTags.size:mode==='image-text'?images.length:pageTags.size;
  tagOffset=Math.max(0,Math.min(tagOffset,Math.max(0,Math.ceil(count/TAG_BATCH)-1)));
  const first=tagOffset*TAG_BATCH,visible=[];
  if(mode==='all'){for(let i=first+1;i<=total&&visible.length<TAG_BATCH;i++)visible.push(i)}
  else if(mode==='image-text')visible.push(...images.slice(first,first+TAG_BATCH));
  else if(mode==='nonbody'){visible.push(...[...pageTags.keys()].sort((a,b)=>a-b).slice(first,first+TAG_BATCH))}
  else {let seen=0;for(let i=1;i<=total&&visible.length<TAG_BATCH;i++)if(!pageTags.has(i)&&seen++>=first)visible.push(i)}
  return {count,first,visible};
}
function pageLabel(n){return t('第 {page} 页',{page:n})}
function previewLabel(n){return t('放大第 {page} 页',{page:n})}
function paintSelection(){
  for(const card of $('tag-grid').children){const n=Number(card.dataset.page);if(!n)continue;
    const on=selectedTags.has(n);card.dataset.selected=String(on);card.querySelector('input').checked=on;card.querySelector('.tag-thumb').setAttribute('aria-pressed',String(on));}
  tagControls();
}
function toggleSelection(n,on){if(on)selectedTags.add(n);else selectedTags.delete(n);paintSelection()}
function selectSingle(n){selectedTags.clear();selectedTags.add(n);paintSelection()}
function thumbnailContents(card,n){
  const b=card.querySelector('.tag-thumb');
  if(thumbURLs.get(n)){const im=new Image();im.alt='';im.src=thumbURLs.get(n);b.replaceChildren(im)}
  else b.textContent=thumbURLs.has(n)?t('缩略图不可用'):t('缩略图加载中…');
  card.querySelector('small').textContent=t(thumbHints.get(n)||'');
}
function pumpThumbnails(){
  if(thumbPending||busy||!ready||!$('tag-dialog').open||$('tag-zoom-dialog').open)return;
  const missing=tagWindow().visible.filter(n=>!thumbURLs.has(n)).slice(0,3);
  if(!missing.length)return;
  thumbPending={id:++thumbSerial,pages:missing};
  worker.postMessage({type:'thumbnails',requestId:thumbSerial,pages:missing});
}
function refreshTagGrid(){
  if(!$('tag-dialog').open||!ready)return;
  // A single-card change (including cover reassignment) can move a
  // selected page out of the current category without changing filters.
  const filter=$('tag-filter').value;
  if(filter==='body'||filter==='nonbody'){
    for(const n of selectedTags)if(pageTags.has(n)!==(filter==='nonbody'))selectedTags.delete(n);
  }
  const {visible}=tagWindow();clearThumbs(new Set(visible));
  for(const n of visible){
    const hit=recentThumbs.get(n);
    if(!hit||thumbURLs.has(n))continue;
    thumbURLs.set(n,URL.createObjectURL(hit.blob));
    if(hit.hint)thumbHints.set(n,hit.hint);
  }
  const grid=$('tag-grid'),active=document.activeElement,oldCard=active?.closest('#tag-grid .tag-card');
  const restore=oldCard?[oldCard.dataset.page,active.getAttribute('data-action')]:null;
  grid.replaceChildren();
  let firstClick;
  for(const n of visible){
    const card=document.createElement('article');card.className='tag-card';card.dataset.kind=tagOf(n);card.dataset.page=String(n);
    const head=document.createElement('div');head.className='tag-card-head';
    const label=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.dataset.action='check';check.setAttribute('aria-label',t('选择第 {page} 页',{page:n}));check.onchange=()=>toggleSelection(n,check.checked);label.append(check,pageLabel(n));
    const badge=document.createElement('span');badge.textContent=t(tagNames[tagOf(n)]);head.append(label,badge);
    const preview=document.createElement('button');preview.className='tag-thumb';preview.type='button';preview.dataset.action='select';preview.setAttribute('aria-label',t('选择第 {page} 页',{page:n}));preview.title=t('点击选择，双击或按 Z 放大');
    preview.setAttribute('aria-keyshortcuts','Z');
    preview.onclick=e=>{
      // A double-click sends two clicks first. Restore the previous batch
      // selection on zoom without delaying ordinary single-click feedback.
      if(e.detail===1)firstClick={n,selection:new Set(selectedTags)};
      if(e.ctrlKey||e.metaKey)toggleSelection(n,!selectedTags.has(n));else selectSingle(n);
    };
    preview.ondblclick=()=>{
      if(firstClick?.n===n){selectedTags=firstClick.selection;firstClick=null;paintSelection()}
      openTagZoom(n);
    };
    const controls=document.createElement('div');controls.className='tag-card-actions';
    const select=document.createElement('select');select.dataset.action='kind';select.setAttribute('aria-label',t('第 {page} 页标签',{page:n}));for(const [k,v] of Object.entries(tagNames)){const o=document.createElement('option');o.value=k;o.textContent=t(v);select.append(o)}select.value=tagOf(n);select.onchange=()=>{try{assignTags([n],select.value);selectedTags.delete(n);tagNotice(pageLabel(n)+' · '+t(tagNames[tagOf(n)]));refreshTagGrid()}catch(e){select.value=tagOf(n);tagNotice(t(e.message))}};
    controls.append(select);
    const hint=document.createElement('small');card.append(head,preview,controls,hint);grid.append(card);thumbnailContents(card,n);
    card.onclick=e=>{if(!e.target.closest('label,input,select,button'))selectSingle(n)};
  }
  if(!visible.length){const empty=document.createElement('p');empty.textContent=t('没有符合当前筛选条件的页面。');grid.append(empty)}
  paintSelection();if(restore&&restore[1])grid.querySelector('[data-page="'+restore[0]+'"] [data-action="'+restore[1]+'"]')?.focus({preventScroll:true});
  pumpThumbnails();
}
function tagControls(){
  if(!$('tag-dialog').open)return;
  const {count,first,visible}=tagWindow(),last=first+visible.length;
  $('tag-count').textContent=t('显示 {first}–{last} / {count} 页 · 已选 {selected} 页',{first:visible.length?first+1:0,last,count,selected:selectedTags.size});
  $('tag-total').textContent=t('共 {n} 页',{n:total});$('tag-jump-page').max=String(total);
  $('tag-prev').disabled=tagOffset===0;$('tag-next').disabled=last>=count;
  for(const b of $('tag-quick').querySelectorAll('button'))b.disabled=!selectedTags.size||(b.dataset.kind==='cover'&&selectedTags.size!==1);
  $('tag-apply').disabled=!selectedTags.size;
}
function finishThumbnails(m){
  if(!thumbPending||thumbPending.id!==m.requestId)return;
  const pending=thumbPending;thumbPending=null;if(!$('tag-dialog').open||!ready)return;
  const visible=new Set(tagWindow().visible),entries=new Map(m.items.map(x=>[x.page,x]));
  for(const n of pending.pages){if(!visible.has(n))continue;const item=entries.get(n);thumbURLs.set(n,item?.bytes?URL.createObjectURL(recentThumbs.store(n,item.bytes,item.hint)):'');
    if(item?.hint)thumbHints.set(n,item.hint);const card=$('tag-grid').querySelector('[data-page="'+n+'"]');if(card)thumbnailContents(card,n)}
  pumpThumbnails();
}
function revokeZoom(){++zoomSerial;zoomPage=0;$('tag-zoom-img').removeAttribute('src');if(zoomURL)URL.revokeObjectURL(zoomURL);zoomURL=null}
function openTagZoom(n){
  if(!ready||!$('tag-dialog').open||n<1||n>total)return;
  const dialog=$('tag-zoom-dialog');if(!dialog.open)dialog.showModal();revokeZoom();zoomPage=n;
  $('tag-zoom-title').textContent=pageLabel(n)+' / '+total;$('tag-zoom-img').alt=previewLabel(n);$('tag-zoom-message').textContent=t('正在加载原页…');
  $('tag-zoom-prev').disabled=n===1;$('tag-zoom-next').disabled=n===total;
  const hit=recentZoom.get(n);
  if(hit)showZoom(hit.blob);else pumpZoom();
}
function pumpZoom(){
  if(zoomURL||zoomPending!==null||!zoomPage||!ready||!$('tag-zoom-dialog').open)return;zoomPending=zoomSerial;
  worker.postMessage({type:'tag-zoom',page:zoomPage,requestId:zoomSerial});
}
function finishZoom(m){
  if(m.requestId!==zoomPending)return;zoomPending=null;
  if(!ready||m.requestId!==zoomSerial||!$('tag-zoom-dialog').open||m.page!==zoomPage){pumpZoom();return}
  if(!m.bytes){$('tag-zoom-message').textContent=t('原页预览失败');return}
  showZoom(recentZoom.store(m.page,m.bytes));
}
function showZoom(blob){
  zoomURL=URL.createObjectURL(blob);$('tag-zoom-img').src=zoomURL;$('tag-zoom-message').textContent='';
}
function tagError(e){const msg=String(e?.message||e);tagNotice(msg);status(msg,true)}
function bindTags(){
  function changeFilter(mode,offset=0){
    // Selections may span groups within one filter, never hidden categories.
    selectedTags.clear();tagOffset=offset;$('tag-filter').value=mode;
    updateImageReview();
    tagNotice(mode==='image-text'?'核对文字层。若为误识别，请标为插图以保留原图，再处理整卷。':'单击选择，双击或按 Z 放大 · 页码回车跳转 · 缩略图 ← → 翻组，回车下一组');
  }
  function openTags(mode){
    try{
      readTags();
      TAG_BATCH=tagCapacity();
      const review=mode==='image-text';
      const n=review?summary.fullPageImageTextPages[0]:Math.max(1,Math.min(total,Number($('page').value)||1));
      changeFilter(mode,review?0:Math.floor((n-1)/TAG_BATCH));
      $('tag-jump-page').value=String(n);$('tag-dialog').showModal();
      refreshTagGrid();
    }catch(e){tagError(e)}
  }
  $('tag-open').onclick=()=>openTags('all');
  $('image-text-review').onclick=()=>openTags('image-text');
  $('tag-close').onclick=()=>$('tag-dialog').close();
  $('tag-dialog').addEventListener('close',()=>{if($('tag-dialog').open)return;updateImageReview();if($('tag-zoom-dialog').open)$('tag-zoom-dialog').close();clearThumbs();$('tag-grid').replaceChildren()});
  const zoomDialog=$('tag-zoom-dialog');
  $('tag-zoom-close').onclick=()=>zoomDialog.close();
  // Native dialog backdrops target the dialog itself. Require both ends
  // outside its bounds so an image drag or a click on padding stays inside.
  function onBackdrop(e){
    if(e.target!==zoomDialog)return false;
    const r=zoomDialog.getBoundingClientRect();
    return e.clientX<r.left||e.clientX>=r.right||e.clientY<r.top||e.clientY>=r.bottom;
  }
  let backdropDown=false;
  zoomDialog.addEventListener('pointerdown',e=>{backdropDown=e.button===0&&onBackdrop(e)});
  zoomDialog.addEventListener('pointercancel',()=>{backdropDown=false});
  zoomDialog.addEventListener('click',e=>{
    if(backdropDown&&onBackdrop(e))zoomDialog.close();
    backdropDown=false;
  });
  $('tag-zoom-dialog').addEventListener('close',()=>{if(!$('tag-zoom-dialog').open){revokeZoom();pumpThumbnails()}});
  $('tag-zoom-prev').onclick=()=>openTagZoom(zoomPage-1);$('tag-zoom-next').onclick=()=>openTagZoom(zoomPage+1);
  // Keep key handling local: native controls, IME confirmation and modified
  // shortcuts should never trigger a second action or change the selected pages.
  const plainKey=e=>!e.defaultPrevented&&!e.isComposing&&e.keyCode!==229&&
    !e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey;
  function confirmPage(input,button){
    input.addEventListener('keydown',e=>{
      if(e.key!=='Enter'||!plainKey(e))return;
      e.preventDefault();
      if(!e.repeat&&input.reportValidity())button.click();
    });
  }
  confirmPage($('page'),$('preview'));
  confirmPage($('tag-jump-page'),$('tag-jump'));
  function turnPage(e,zoom){
    if(!plainKey(e))return;
    if(!zoom&&e.key.toLowerCase()==='z'&&e.target.matches('.tag-thumb')){
      e.preventDefault();
      if(!e.repeat)openTagZoom(Number(e.target.closest('.tag-card').dataset.page));
      return;
    }
    const enter=e.key==='Enter';
    const step=e.key==='ArrowLeft'||e.key==='PageUp'?-1:
      enter||e.key==='ArrowRight'||e.key==='PageDown'?1:0;
    if(!step)return;
    if(zoom){
      if(enter&&e.target.closest('button'))return;
    }else if(!e.target.matches('#tag-title,#tag-dialog,#tag-grid,.tag-thumb'))return;
    e.preventDefault();
    if(enter&&e.repeat)return;
    if(zoom){openTagZoom(zoomPage+step);return}
    const button=$(step<0?'tag-prev':'tag-next');
    if(button.disabled)return;
    button.click();
    $('tag-grid').querySelector('.tag-thumb')?.focus();
  }
  $('tag-dialog').addEventListener('keydown',e=>turnPage(e,false));
  $('tag-zoom-dialog').addEventListener('keydown',e=>turnPage(e,true));
  $('tag-jump').onclick=()=>{const n=Number($('tag-jump-page').value);if(!Number.isInteger(n)||n<1||n>total){$('tag-jump-page').reportValidity();return}
    changeFilter('all',Math.floor((n-1)/TAG_BATCH));selectedTags.add(n);refreshTagGrid();$('tag-grid').querySelector('[data-page="'+n+'"] .tag-thumb')?.focus();};
  $('tag-filter').onchange=()=>{changeFilter($('tag-filter').value);refreshTagGrid()};
  $('tag-prev').onclick=()=>{tagOffset--;refreshTagGrid()};$('tag-next').onclick=()=>{tagOffset++;refreshTagGrid()};
  $('tag-select-all').onclick=()=>{selectedTags.clear();for(const n of tagWindow().visible)selectedTags.add(n);paintSelection()};
  $('tag-clear').onclick=()=>{selectedTags.clear();paintSelection()};
  $('tag-select-range').onclick=()=>{
    try{
      const ns=parseRanges($('tag-range').value,total),mode=$('tag-filter').value;
      if(!ns.size)throw Error('请输入页码范围');
      const candidates=mode==='image-text'?new Set(summary?.fullPageImageTextPages):null;
      for(const n of ns){
        if((candidates&&!candidates.has(n))||(mode==='body'&&pageTags.has(n))||(mode==='nonbody'&&!pageTags.has(n))){
          tagNotice('范围含筛选外的页面，未添加。请修改范围或切换到全部页面。');return;
        }
      }
      for(const n of ns)selectedTags.add(n);
      paintSelection();tagNotice('已加入选择：{n} 页',{n:ns.size});
    }catch(e){tagError(e)}
  };
  const apply=kind=>{try{assignTags([...selectedTags],kind);tagNotice('标签已应用到 {n} 页',{n:selectedTags.size});selectedTags.clear();refreshTagGrid()}catch(e){tagError(e)}};
  $('tag-apply').onclick=()=>apply($('tag-kind').value);
  for(const b of $('tag-quick').querySelectorAll('button'))b.onclick=()=>apply(b.dataset.kind);
  $('tag-current').onchange=()=>{try{assignTags([Math.max(1,Math.min(total,Math.trunc(Number($('page').value)||1)))],$('tag-current').value)}catch(e){tagError(e);updateTagSummary()}};
  $('page').addEventListener('input',updateTagSummary);
  for(const id of ['cover','skip','images'])$(id).addEventListener('change',()=>{if(ready)try{readTags();writeTags();updateTagSummary()}catch(e){status(e.message,true)}});
}


let lastPreview=null,lastStatus=null;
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
  if(c)lines.push(t('{level}置信度 · {score} 分 · P{from} → P{to}',{level:t(c.confidence==='medium'?'中':'低'),score:c.score,from:c.fromPage,to:c.toPage}),c.reasons.map(v=>t(v)).join('；'));
  if(b.quoteIssues?.length)lines.push(b.quoteIssues.map(x=>t(issueNames[x.code]||x.code)+' '+x.glyph+(x.expected?' / '+t('预期 {glyph}',{glyph:x.expected}):'')).join('；'));
  if(c&&fullBlocks[reviewIndex-1])lines.push(t('前段：{text}',{text:fullBlocks[reviewIndex-1].text.trim().slice(-160)}));
  lines.push(t('当前段：{text}',{text:b.text.trim().slice(0,160)}));
  if(b.evidence?.length)lines.push(t('原始物理列：{text}',{text:b.evidence.map(x=>'P'+x.page+' '+x.text).join('\n')}));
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
  if(!ready)$('reader-info').textContent=t('处理整卷后显示全文');
  else if(readerMode==='single')$('reader-info').textContent=t('单页物理列 · 第 {page} 页',{page:$('page').value});
  else $('reader-info').textContent=t(filtered?'待复核 {n} 段（含标题）':'全文 · {n} 段（含标题）',{n:filtered?fullBlocks.filter(pendingReview).length:fullBlocks.length.toLocaleString(getLanguage())});
  reviewDetail();
}
function clearReader(){
  fullBlocks=[];readerMode='single';readerRendered=false;readerAnchors=[];pageAnchors.clear();chapterTarget=null;reviewIndex=null;reviewUndo=false;
  $('review-only').checked=false;$('text').replaceChildren();$('text').scrollTop=0;
  fillReaderNav([]);
}
function reviewLabel(b){
  const c=b.boundaryReview,labels=[...(b.quoteIssues||[]).map(x=>t(issueNames[x.code]||x.code)),...(c?[t('{level}置信续段 {score} 分',{level:t(c.confidence==='medium'?'中':'低'),score:c.score})]:[])];
  return (b.segmentId||'P'+b.page)+' · '+labels.join(' / ')+' · '+b.text.trim().slice(0,34);
}
function fillReaderNav(blocks){
  const ch=$('chapter-nav'),qr=$('quote-nav'),chValue=ch.value,qValue=qr.value;
  ch.replaceChildren(new Option(t('章节跳转'),''));qr.replaceChildren(new Option(t('段落待复核'),''));
  for(const [i,b] of blocks.entries()){
    if(b.heading)ch.append(new Option(b.text.trim(),String(i)));
    if(pendingReview(b))qr.append(new Option(reviewLabel(b),String(i)));
  }
  ch.value=chValue;qr.value=qValue;if(ch.selectedIndex<0)ch.selectedIndex=0;if(qr.selectedIndex<0)qr.selectedIndex=0;
}
function loadReader(blocks){clearReader();fullBlocks=blocks;fillReaderNav(blocks)}
function scrollReader(node){if(node){const el=$('text');el.scrollTop+=node.getBoundingClientRect().top-el.getBoundingClientRect().top-12}}
function selectReview(i,navigate=true){
  if(!pendingReview(fullBlocks[i]))return;
  reviewIndex=i;$('quote-nav').value=String(i);scrollReader(readerAnchors[i]);readerControls();
  if(navigate){chapterTarget=i;showPage(fullBlocks[i].page)}
}
function flowLabel(b){return b.quoteFlow.map(q=>t('长对白 · P{from}–{to} · {n} 段 · 保留原段落',{from:q.fromPage,to:q.toPage,n:q.paragraphs})).join('；')}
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
      if(b.quoteFlow?.length){node.classList.add('quote-flow');node.dataset.block=i;node.title=flowLabel(b)}
      if(pendingReview(b)){
        node.classList.add(b.quoteIssues?.length?'quote-review':'review-candidate');
        node.title=t('点击查看续段与原始物理列证据');node.tabIndex=0;
        node.onclick=()=>selectReview(i);node.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();selectReview(i)}};
      }
      frag.append(node);readerAnchors[i]=node;
      if(Number.isInteger(first)&&first>=1&&first<=total)for(let p=first;p<=Math.min(total,Math.max(first,last));p++)if(!pageAnchors.has(p))pageAnchors.set(p,node);
    }
    flushGroup();
    if(!count)frag.append(document.createTextNode(t('没有待复核段落。')));
    el.replaceChildren(frag);el.scrollTop=0;readerRendered=true;
  }
  if(target!==null){
    let node=pageAnchors.get(target);
    if(!node){for(let p=target+1;p<=total&&!node;p++)node=pageAnchors.get(p);for(let p=target-1;p>=1&&!node;p--)node=pageAnchors.get(p)}
    scrollReader(node);
  }
  readerControls();
}
function singleText(m){return tagOf(m.page)!=='body'?t('本页标签：{tag}（不提取正文）',{tag:t(tagNames[tagOf(m.page)])}):!result?t('尚未处理整卷，请先处理以查看文字'):m.autoFiltered?t('本页已自动过滤为附页或前后书；可关闭过滤后重新处理。'):m.skipped?t('本页已排除，请重新处理整卷'):m.text||t('尚未提取本页文字');}
function renderSingle(m){
  lastPreview={page:m.page,autoFiltered:m.autoFiltered,skipped:m.skipped,text:m.text};
  readerMode='single';readerRendered=false;readerAnchors=[];pageAnchors.clear();reviewIndex=null;
  $('text').textContent=singleText(m);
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
function initStage(message){status(message);clearInitTimer();initTimer=setTimeout(()=>{if(!ready&&(busy||(worker&&!engineReady)))initFail(()=>t('初始化超时：{stage}。请检查网络或浏览器扩展后重新选择 PDF。',{stage:typeof message==='function'?message():systemMessage(message)}))},120000)}
function noBodyMessage(s){
  if(s.total>0&&s.taggedOrExcluded===s.total)return t('所有页面均已标记为非正文。请检查页码与标签，再处理整卷。可导出证据 JSON。');
  const e=s.emptyReasons||{},tips=[];
  if(e['below-threshold'])tips.push('有文字因字号阈值被滤除；可降低“最小字号”后重试。');
  if(e['image-no-text'])tips.push('检测到含图片但无可提取文字的页面；本工具不执行 OCR。若要提取图中文字，请先在本地 OCR。');
  if(e['filtered-matter'])tips.push('选区内有页被自动过滤为附页或前后书；可关闭“过滤前书/后书”后重新处理。');
  if(!tips.length)tips.push('请预览原页并检查筛选设置；空白、矢量线条或无可提取文字均可能出现此结果。');
  return [t('没有可导出的正文。'),...tips.map(v=>t(v)),t('可导出证据 JSON。')].join(getLanguage()==='en'?' ':'');
}
function emptyMetrics(s){
  const e=s.emptyReasons||{},labels={'image-no-text':'有图片但未检出文字','below-threshold':'文字低于字号阈值','filtered-matter':'过滤附页/注记','no-retained-text':'有文字但未保留为正文','no-detected-text':'未检出文字或位图',unknown:'未能判断'};
  return Object.entries(labels).filter(([k])=>e[k]).map(([k,v])=>t('{label} {n} 页',{label:t(v),n:e[k]})).join('；');
}
function status(s,error=false){lastStatus={s,error};$('status').textContent=typeof s==='function'?s():systemMessage(s);$('status').classList.toggle('error',error)}function ui(){for(const id of ['run','prev','next','preview','exclude'])$(id).disabled=!ready||busy;$('cancel').disabled=!worker&&!busy;for(const e of exports)e.disabled=!result||busy||(!summary?.characters&&(e.dataset.format||'epub')!=='json');for(const id of settingIds)$(id).disabled=busy;$('file').disabled=busy;$('page').max=total||1;updateTagSummary();tagControls();readerControls()}function reset(keepEngine=false){cancelNovelReader(pendingNovelRead);pendingNovelRead=null;$('reader-fallback').hidden=true;clearInitTimer();pendingBytes=null;if(!keepEngine){worker?.terminate();worker=null;engineReady=false}ready=busy=result=false;summary=null;lastPreview=null;total=0;clearReader();$('progress').value=0;$('metrics').textContent='';$('text').textContent='';if(previewURL)URL.revokeObjectURL(previewURL);previewURL=null;$('image').removeAttribute('src');resetTags();ui()}function showPage(n){if(!ready||busy)return;n=Math.max(1,Math.min(total,Math.trunc(Number(n)||1)));$('page').value=n;busy=true;ui();worker.postMessage({type:'preview',page:n})}function sendOpen(){if(!engineReady||!worker||!pendingBytes)return;const bytes=pendingBytes;pendingBytes=null;initStage('解析引擎就绪，正在打开 PDF…');worker.postMessage({type:'open',bytes},[bytes])}function setup(){if(worker)return;bootMessage='正在预加载解析引擎';initStage(bootMessage);const active=new Worker(new URL('./worker.mjs?ui=115',import.meta.url),{type:'module'});worker=active;active.onmessageerror=()=>{if(worker===active)initFail('Worker 消息解码失败，请重新选择 PDF。')};active.onerror=e=>{if(worker!==active)return;initFail(()=>t('浏览器解析引擎加载失败：Worker 启动异常。')+' '+(e.message||t('请检查当前网页是否完整加载、网络或浏览器扩展是否阻止脚本。'))+' ('+VERSION+')')};active.onmessage=({data:m})=>{if(worker!==active)return;switch(m.type){case'boot-stage':bootMessage=m.stage+'…';initStage(bootMessage);break;case'open-stage':initStage(m.message);break;case'init-error':initFail(()=>t('解析引擎初始化失败：{error}',{error:systemMessage(m.message)})+' ('+VERSION+')');break;case'engine-ready':if(m.version!==VERSION){reset();status('网页与解析引擎版本不一致，请打开新版网页。',true);break}engineReady=true;clearInitTimer();if(pendingBytes)sendOpen();else if(busy)initStage('引擎已就绪，正在读取 PDF…');else{status('解析引擎已就绪，请选择 PDF');ui()}break;case'opened':clearInitTimer();ready=true;busy=false;total=m.total;$('page').value=1;if(!$('author').value.trim()&&m.bookAuthor)$('author').value=m.bookAuthor;if(m.bookTitle&&$('title').value===file?.name.replace(/\.pdf$/i,''))$('title').value=m.bookTitle;if(m.bookCover){pageTags.set(1,'cover');writeTags()}status(()=>[t('已载入 {n} 页。',{n:m.total}),...(m.cffRepair?.mappings?[t('已恢复 {n} 条 CFF Unicode 映射。',{n:m.cffRepair.mappings})]:[]),...(m.webProfile?.legacy?[t('识别到旧版竖排 PDF 模板。')]:[]),t(m.bookCover?'已识别并标记原封面（可手动修改）。':'先标记封面、插图等页面，或直接处理整卷。')].join(getLanguage()==='en'?' ':''));ui();if(total>0)showPage(1);break;case'thumbnails':finishThumbnails(m);break;case'tag-zoom':finishZoom(m);break;case'preview':busy=false;if(previewURL)URL.revokeObjectURL(previewURL);previewURL=URL.createObjectURL(new Blob([m.bytes],{type:'image/jpeg'}));$('image').src=previewURL;if(readerMode==='full'&&result){renderFull(chapterTarget===null?m.page:null);if(chapterTarget!==null){scrollReader(readerAnchors[chapterTarget]);chapterTarget=null}}else renderSingle(m);ui();break;case'progress':$('progress').max=m.total;$('progress').value=m.done;status(()=>t('正在处理 {done} / {total} 页',{done:m.done,total:m.total}));break;case'review-discard-needed':{
  if(!requestedSettings){busy=false;status('重新处理请求已失效。',true);ui();break}
  if(confirm(t('当前有 {n} 项人工复核。按新设置重新处理会清除这些决定和撤销记录。确定要重新处理吗？选择取消会恢复原设置和复核结果。',{n:m.count})))
    worker.postMessage({type:'process',settings:requestedSettings,discardReviewed:true});
  else{restoreProcessedControls(m.settings);worker.postMessage({type:'resume-review'})}
  break;
}case'done':if(requestedSettings){appliedCoverOrigin=coverOrigin?{...coverOrigin}:null;requestedSettings=null}busy=false;result=true;summary=m.summary;const wasFiltered=$('review-only').checked;loadReader(m.blocks);reviewUndo=!!m.undoAvailable;if(m.reviewUpdate)$('review-only').checked=wasFiltered;if(fullBlocks.length){renderFull();if(m.reviewUpdate&&Number.isInteger(m.target)){scrollReader(readerAnchors[m.target]);if(pendingReview(fullBlocks[m.target]))selectReview(m.target,false)}}else $('text').textContent=noBodyMessage(summary);$('metrics').textContent=metricsText(summary);status(()=>m.summary.characters?t(m.reviewPreserved?'已保留人工复核与撤销记录。':'处理完成，字符保全通过。')+(m.summary.damage?' '+t('存在损坏字符，须复核。'):''):noBodyMessage(m.summary),!summary.characters||!!summary.damage);ui();break;case'exported':if(pendingNovelRead){const job=pendingNovelRead;const name=($('title').value.trim()||'NovlinaPDF').replace(/[\\/:*?"<>|]/g,'_')+'.epub';launchNovelReader(job,m.blob,name).then(out=>{if(pendingNovelRead!==job)return;if(!out.opened){const link=$('reader-fallback');link.href=out.url;link.hidden=false;status(t('书稿已准备好，请点击继续打开阅读。'))}else status(t('已在新标签页打开阅读。'))}).catch(e=>{cancelNovelReader(job);if(pendingNovelRead===job)status(t('打开阅读失败：{error}',{error:e.message}),true)}).finally(()=>{if(pendingNovelRead===job){pendingNovelRead=null;busy=false;ui()}});break;}busy=false;const a=document.createElement('a'),u=URL.createObjectURL(m.blob),ext=m.format==='raw'?'raw.txt':m.format==='chapters'?'单话TXT.zip':m.format;a.href=u;a.download=($('title').value.trim()||'NovlinaPDF').replace(/[\\/:*?"<>|]/g,'_')+'.'+ext;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),30000);status(()=>t('已生成 {format}',{format:m.format.toUpperCase()}));ui();break;case'error':cancelNovelReader(pendingNovelRead);pendingNovelRead=null;requestedSettings=null;busy=false;if(!ready){reset(engineReady);file=null;$('file').value=''}status(m.message,true);ui();break}}}async function open(f){if(!f||busy)return;reset(true);file=f;busy=true;ui();$('title').value=f.name.replace(/\.pdf$/i,'');$('author').value='';initStage(()=>t('正在读取 PDF（{mb} MB）…',{mb:(f.size/1048576).toFixed(1)}));try{const bytes=await f.arrayBuffer();if(file!==f||!busy)return;pendingBytes=bytes;if(!worker)setup();if(engineReady)sendOpen();else initStage(bootMessage)}catch(e){if(file===f)initFail(String(e))}}$('file').onchange=e=>open(e.target.files[0]);const drop=$('drop');drop.ondragover=e=>{e.preventDefault();if(!busy)drop.classList.add('drag')};drop.ondragleave=()=>drop.classList.remove('drag');drop.ondrop=e=>{e.preventDefault();drop.classList.remove('drag');if(!busy)open(e.dataTransfer.files[0])};$('cancel').onclick=()=>{reset();$('file').value='';file=null;status('已停止并释放解析引擎。请重新选择 PDF。')};$('preview').onclick=()=>showPage($('page').value);$('prev').onclick=()=>showPage(+$('page').value-1);$('next').onclick=()=>showPage(+$('page').value+1);function invalidate(){if(result){result=false;clearReader();$('text').textContent=t('设置已改变，请重新处理整卷。');status('设置已改变，请重新处理整卷。');ui()}}for(const id of settingIds)$(id).addEventListener('change',invalidate);$('exclude').onclick=()=>{try{readTags();const p=Math.max(1,Math.min(total,Math.trunc(Number($('page').value)||1))),k=tagOf(p);if(k!=='body'&&k!=='exclude'){status(()=>t('当前页已标记为{tag}，请通过当前页标签修改。',{tag:t(tagNames[k])}));return}assignTags([p],k==='body'?'exclude':'body')}catch(e){status(e.message,true)}};$('run').onclick=()=>{if(!ready||busy)return;result=false;clearReader();try{readTags();writeTags()}catch(e){status(e.message,true);ui();return}busy=true;status('正在提取文字层…');$('progress').max=total;$('progress').value=0;ui();requestedSettings={threshold:$('threshold').value,direction:$('direction').value,split:$('split').value,cover:$('cover').value,skip:$('skip').value,images:$('images').value,pageTags:Object.fromEntries(pageTags),indent:$('indent').checked,filterNotes:$('filter-notes').checked};worker.postMessage({type:'process',settings:requestedSettings})};for(const b of exports)b.onclick=()=>{if(!result||busy)return;const format=b.dataset.format||'epub';let allowDamage=false;if(summary.damage&&format!=='json'){allowDamage=confirm(t('文字层存在 {n} 个 U+FFFD，仍保留原样导出？',{n:summary.damage}));if(!allowDamage)return}if(b.dataset.reader){$('reader-fallback').hidden=true;pendingNovelRead=beginNovelReader()}busy=true;ui();status(()=>t('正在生成 {format}…',{format:format.toUpperCase()}));worker.postMessage({type:'export',format,title:$('title').value,author:$('author').value,vertical:$('vertical').checked,allowDamage})};bindLocale();bindTags();bindReader();ui();try{setup()}catch(e){initFail(String(e))}

function metricsText(s){
  const other=s.empty+s.autoFiltered;
  const notes=!s.noteFilterEnabled?t('禁用'):!s.noteFilterSupported?t('未识别模板，保留原文'):t('前书 {pre} 组 · 后书 {post} 组 · {pages} 页 / {chars} 字 · 边界未证实保留 {kept} 组',{pre:s.prefaceNotes||0,post:s.afterwordNotes||0,pages:s.notePages||0,chars:s.noteCharacters||0,kept:s.noteRetained||0});
  return [
    t('正文 {body} 页 · 标记或手动排除 {tag} 页 · 其余未提取正文 {other} 页',{body:s.body,tag:s.taggedOrExcluded,other})+(other?' ('+emptyMetrics(s)+')':''),
    ...(s.fullPageImageTextPages?.length?[t('整页图含文字层')+': '+s.fullPageImageTextPages.join(', ')]:[]),
    t('物理列 {raw} · 格式块 {formatted} · {chars} 字 · 小字号过滤 {small}',{raw:s.raw,formatted:s.formatted,chars:s.characters.toLocaleString(getLanguage()),small:s.small}),
    t('身份指纹冲突 {pages} 页 · 段来源 ID 缺失或冲突 {segments} 段；EPUB 会拒绝重复锚点',{pages:s.identityPageIssues||0,segments:s.identityIssues||0}),
    t('独立章节 {head} · 损坏字符 {damage} · CFF 恢复映射 {cff} · {seconds} 秒 · 复用 {reused} 页',{head:s.headings.length,damage:s.damage,cff:s.cffRepair?.mappings||0,seconds:s.seconds.toFixed(2),reused:s.reused||0}),
    t('无损续段修复 {n} 处 · 引号异常 {q} 段（标题 {head}）',{n:s.boundaryRepairs||0,q:s.quoteReview||0,head:s.headingQuoteReview||0}),
    t('疑似续段 {n} 处 · 待复核 {pending} 段 · 人工决定 {manual} 处',{n:s.boundaryReview||0,pending:s.reviewPending||0,manual:s.manualDecisions||0}),
    t('连续长对白 {n} 组 · 保留 {p} 段',{n:s.quoteFlows||0,p:s.quoteFlowParagraphs||0}),
    t('超长标题恢复 {n} 处 · {chars} 字',{n:s.overflowTitles||0,chars:s.overflowTitleChars||0}),
    t('旧版书名页眉过滤 {pages} 页 · {chars} 字',{pages:s.headerPages||0,chars:s.headerChars||0}),
    t('已核实页码过滤 {verified} 页 · 可疑页码保留 {suspect} 页',{verified:s.verifiedFooterPages||0,suspect:s.suspectFooterPages||0}),
    t('过滤7pt竖排小字 {ruby} 字 · 其他小字号 {small} 字',{ruby:s.rubySmall||0,small:s.otherSmall||0}),
    t('前书/后书过滤 {details}',{details:notes}),
    t('PDF 前后附页 {pages} 页 / {chars} 字',{pages:s.webMatterPages||0,chars:s.webMatterCharacters||0}),
    t('重复合并话包候选 {n} 组',{n:s.duplicateBundles?.length||0}),
    ...(s.duplicateBundles||[]).map(b=>'  '+t('第 {from}–{to} 页：{n} 话重复（可能含独有内容，保留供复核）',{from:b.fromPage,to:b.toPage,n:b.episodes})),
  ].join('\n');
}
function bindLocale(){
  bindStatic(document);
  const select=$('ui-language');if(!select)return;
  select.value=getLanguage();select.onchange=()=>{
    setLanguage(select.value);
    if(lastStatus)status(lastStatus.s,lastStatus.error);
    if(summary)$('metrics').textContent=metricsText(summary);
    // Do not rebuild the book, clear native text selection, reset scrolling
    // or dispatch a PDF job just to switch the UI language.
    const reader=$('text'),nav=$('quote-nav');
    $('chapter-nav').options[0].text=t('章节跳转');
    nav.options[0].text=t('段落待复核');
    for(const opt of Array.from(nav.options).slice(1))opt.text=reviewLabel(fullBlocks[opt.value]);
    if(readerMode==='full'&&result&&fullBlocks.length){
      for(const node of reader.querySelectorAll('.quote-flow,.quote-review,.review-candidate')){
        node.title=node.tabIndex===0?t('点击查看续段与原始物理列证据'):flowLabel(fullBlocks[node.dataset.block]);
      }
      if($('review-only').checked&&!reader.childElementCount)reader.textContent=t('没有待复核段落。');
    }else if(lastStatus?.s==='设置已改变，请重新处理整卷。'&&!result)reader.textContent=t(lastStatus.s);
    else if(lastPreview&&readerMode==='single'&&(!result||summary?.characters)){
      const content=singleText(lastPreview);
      if(reader.textContent!==content)reader.textContent=content;
    }else if(result&&!summary?.characters)reader.textContent=noBodyMessage(summary);
    if($('tag-dialog').open){
      tagNotice(tagNoticeKey,tagNoticeArgs);
      refreshTagGrid();
      if($('tag-zoom-dialog').open&&zoomPage){
        $('tag-zoom-title').textContent=pageLabel(zoomPage)+' / '+total;
        $('tag-zoom-img').alt=previewLabel(zoomPage);
        if(!zoomURL)$('tag-zoom-message').textContent=t(zoomPending!==null?'正在加载原页…':'原页预览失败');
      }
    }
    ui();
  };
}
