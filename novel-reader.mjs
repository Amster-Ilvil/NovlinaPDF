import {openNovelBook,renderNovelChapter,consumeNovelHandoff} from './novel-reader-core.mjs';
import {createReaderFontStore} from './novel-fonts.mjs';
const $=s=>document.getElementById(s);
const scroll=$('reading-scroll'),content=$('chapter-content'),sidebar=$('sidebar'),settings=$('settings');
const defaults=Object.freeze({theme:'paper',size:'md',spacing:'normal',width:'standard',face:'serif'});
const choices={theme:['paper','light','dark'],size:['sm','md','lg','xl'],spacing:['compact','normal','loose'],width:['standard','wide'],face:['serif','sans','mono']};
const mobileQuery=matchMedia('(max-width: 680px), (max-width: 900px) and (pointer: coarse)');
const mobile=()=>mobileQuery.matches;
const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
const SETTINGS='novlinapdf.reader.settings.v1',PREFIX='novlinapdf.reader.position.v1.';
let preferences={...defaults},book=null,chapter=0,bookmarks=[],generation=0,searchGeneration=0,storage=true,historyDisabled=false,savingTimer=null,statusTimer=null,dragDepth=0,restoring=false,selectedFont=null,fontStore=null,fontBusy=false,immersive=false,fullscreenFallback=false,fullscreenJob=null,fullscreenWasActive=false,widthOverride=null,widthDrag=null,widthUiFrame=0;
function get(key){try{return JSON.parse(localStorage.getItem(key)||'null')}catch{storage=false;return null}}
function put(key,value){try{localStorage.setItem(key,JSON.stringify(value));return true}catch{storage=false;return false}}
function showStatus(message,error=false,keep=false){
  clearTimeout(statusTimer);const el=$('status');el.textContent=message;el.classList.toggle('error',error);el.hidden=false;
  if(!keep)statusTimer=setTimeout(()=>{el.hidden=true},5500);
}
function loadPreferences(){
  const saved=get(SETTINGS)||{};
  for(const [k,v] of Object.entries(defaults))preferences[k]=choices[k].includes(saved[k])?saved[k]:v;
  // Existing v1 modes were fixed/limited widths. Keep their geometry as a
  // width override while mapping them to the two public preset choices.
  if(saved.widthVersion===2){
    const custom=saved.widthOverride;
    if(custom?.kind==='legacy-wide')widthOverride={kind:'legacy-wide'};
    else if(custom?.kind==='px'&&Number.isFinite(custom.value)&&custom.value>=320&&custom.value<=8192)widthOverride={kind:'px',value:Math.round(custom.value)};
  }else{
    if(saved.width==='narrow')widthOverride={kind:'px',value:476};
    if(saved.width==='normal')widthOverride={kind:'px',value:630};
    if(saved.width==='wide'){preferences.width='wide';widthOverride={kind:'legacy-wide'}}
    if(saved.width==='full')preferences.width='wide';
  }
  selectedFont=typeof saved.customFont==='string'&&/^[a-f0-9]{64}$/.test(saved.customFont)?saved.customFont:null;
  applyPreferences(false);
}
function applyPreferences(save=true){
  const pos=book?position():null;
  for(const [k,v] of Object.entries(preferences)){
    document.body.dataset[k]=v;
    for(const btn of document.querySelectorAll('[data-'+k+'-value]'))btn.setAttribute('aria-pressed',String(btn.dataset[k+'Value']===v));
  }
  const custom=selectedFont&&fontStore?.get(selectedFont);
  if(fontStore){fontStore.apply(custom?selectedFont:null,$('reading-paper'));}
  $('font-face').value=custom?'custom:'+selectedFont:preferences.face;
  applyWidthStyle();
  if(save)savePreferences();
  if(pos)requestAnimationFrame(()=>restorePosition(pos));
}
function savePreferences(){if(!put(SETTINGS,{...preferences,customFont:selectedFont,widthVersion:2,widthOverride}))showStatus('浏览器未允许保存排版设置，本次调整仍会生效。')}
function setPreference(k,v){if(!choices[k]?.includes(v))return;if(k==='width')widthOverride=null;preferences[k]=v;applyPreferences()}
function widthBounds(){
 const max=Math.max(1,Math.min(8192,Math.floor(scroll.clientWidth)));return {min:Math.min(420,max),max};
}
const paper=$('reading-paper'),widthHandles=[$('width-handle-left'),$('width-handle-right')];
function currentPaperWidth(){return Math.round(paper.getBoundingClientRect().width)}
function scheduleWidthUI(){if(!widthUiFrame)widthUiFrame=requestAnimationFrame(()=>{widthUiFrame=0;syncWidthUI()})}
function syncWidthUI(){
 if(!book)return;
 const width=currentPaperWidth(),bounds=widthBounds();if(!width)return;
 const label=widthOverride?'自定义'+(widthOverride.kind==='legacy-wide'?'（旧版）':''):preferences.width==='wide'?'宽版':'标准';
 const format=width.toLocaleString('zh-CN')+' px';
 $('width-status').textContent=label+' · '+format;
 $('reset-width').hidden=!widthOverride;
 for(const h of widthHandles){
  h.setAttribute('aria-valuemin',String(bounds.min));h.setAttribute('aria-valuemax',String(bounds.max));h.setAttribute('aria-valuenow',String(clamp(width,bounds.min,bounds.max)));h.setAttribute('aria-valuetext',label+'，'+format);
  const disabled=bounds.min===bounds.max;h.setAttribute('aria-disabled',String(disabled));h.tabIndex=disabled?-1:0;
 }
}
function applyWidthStyle(){
 if(widthOverride){
  paper.dataset.widthOverride=widthOverride.kind;
  if(widthOverride.kind==='px')paper.style.setProperty('--user-measure',widthOverride.value+'px');else paper.style.removeProperty('--user-measure');
 }else{delete paper.dataset.widthOverride;paper.style.removeProperty('--user-measure')}
 scheduleWidthUI();
}
function setCustomWidth(value){
 const {min,max}=widthBounds();widthOverride={kind:'px',value:Math.round(clamp(value,min,max))};applyWidthStyle();
}
function restoreWidthPosition(pos){if(pos?.fraction===0){scroll.scrollTop=0;updateProgress()}else restorePosition(pos)}
function resetWidth(){
 if(!widthOverride)return;
 const pos=position();widthOverride=null;applyWidthStyle();savePreferences();
 requestAnimationFrame(()=>restoreWidthPosition(pos));
}
$('reset-width').addEventListener('click',resetWidth);
function dragMove(e){
 const d=widthDrag;if(!d||e.pointerId!==d.id)return;
 const delta=(e.clientX-d.startX)*(d.side==='right'?2:-2);
 if(!d.moved&&Math.abs(delta)<6)return;
 d.moved=true;d.next=d.startWidth+delta;document.body.classList.add('width-dragging');
 if(!d.frame)d.frame=requestAnimationFrame(()=>{d.frame=0;if(widthDrag===d)setCustomWidth(d.next)});
}
function dragEnd(e,cancel=false){
 const d=widthDrag;if(!d||e.pointerId!==d.id)return;
 widthDrag=null;if(d.frame)cancelAnimationFrame(d.frame);
 document.body.classList.remove('width-dragging');
 if(d.moved){
  if(cancel){widthOverride=d.previous;applyWidthStyle()}else{setCustomWidth(d.next);savePreferences()}
  requestAnimationFrame(()=>{restoreWidthPosition(d.position);restoring=false;save()});
 }else restoring=false;
 if(d.handle.hasPointerCapture?.(d.id))try{d.handle.releasePointerCapture(d.id)}catch{}
}
for(const h of widthHandles){
 h.addEventListener('pointerdown',e=>{
  if(e.pointerType==='touch'||!e.isPrimary||e.button!==0||!book||widthDrag||h.getAttribute('aria-disabled')==='true')return;
  e.preventDefault();h.focus({preventScroll:true});restoring=true;clearTimeout(savingTimer);
  widthDrag={id:e.pointerId,side:h.dataset.side,handle:h,startX:e.clientX,startWidth:currentPaperWidth(),moved:false,next:0,frame:0,previous:widthOverride,position:position()};
  try{h.setPointerCapture(e.pointerId)}catch{widthDrag=null;restoring=false}
 });
 h.addEventListener('pointermove',dragMove);
 h.addEventListener('pointerup',e=>dragEnd(e));
 h.addEventListener('pointercancel',e=>dragEnd(e,true));
 h.addEventListener('lostpointercapture',e=>dragEnd(e,true));
 h.addEventListener('dblclick',e=>{e.preventDefault();resetWidth()});
 h.addEventListener('keydown',e=>{
  if(!['ArrowLeft','ArrowRight','Home','End','Enter','Escape'].includes(e.key))return;
  if(e.key==='Escape'&&!widthDrag)return;
  e.preventDefault();e.stopPropagation();
  if(e.key==='Escape'){dragEnd({pointerId:widthDrag.id},true);return}
  if(e.key==='Enter'){resetWidth();return}
  const {min,max}=widthBounds(),pos=position(),direction=(e.key==='ArrowRight'?1:-1)*(h.dataset.side==='right'?1:-1);
  const value=e.key==='Home'?min:e.key==='End'?max:currentPaperWidth()+direction*(e.shiftKey?80:20);
  setCustomWidth(value);savePreferences();requestAnimationFrame(()=>restoreWidthPosition(pos));
 });
}
if(typeof ResizeObserver==='function'){const widthObserver=new ResizeObserver(scheduleWidthUI);widthObserver.observe(scroll);widthObserver.observe(paper)}else window.addEventListener('resize',scheduleWidthUI);

for(const k of ['theme','size','spacing','width'])for(const btn of document.querySelectorAll('[data-'+k+'-value]'))btn.addEventListener('click',()=>setPreference(k,btn.dataset[k+'Value']));
$('font-face').addEventListener('change',e=>{
 const value=e.target.value;
 if(value.startsWith('custom:')){const id=value.slice(7);if(fontStore?.get(id)){selectedFont=id;applyPreferences();renderFonts()}}
 else if(choices.face.includes(value)){selectedFont=null;setPreference('face',value);renderFonts()}
});
$('reset-settings').addEventListener('click',()=>{preferences={...defaults};selectedFont=null;widthOverride=null;applyPreferences();renderFonts()});
function fontMessage(message,error=false){
 const el=$('font-message');el.hidden=!message;el.textContent=message||'';el.dataset.kind=error?'error':'info';
}
function formatFontSize(n){if(!Number.isFinite(n))return '';return n>=1024**2?(n/1024**2).toFixed(1)+' MiB':Math.ceil(n/1024)+' KiB'}
function renderFonts(){
 const list=$('font-list'),select=$('font-face'),frag=document.createDocumentFragment();
 for(const opt of Array.from(select.options).filter(x=>x.value.startsWith('custom:')))opt.remove();
 for(const f of fontStore?.fonts||[]){
  const option=document.createElement('option');option.value='custom:'+f.id;option.textContent=f.name+'（本地）';select.append(option);
  const row=document.createElement('div');row.className='font-row';row.setAttribute('role','listitem');
  const info=document.createElement('div');info.className='font-info';const title=document.createElement('strong');title.textContent=f.name;
  const note=document.createElement('small');note.textContent=[formatFontSize(f.bytes),f.persistent?'已保存在本机':'仅本次会话'].filter(Boolean).join(' · ');info.append(title,note);
  const choose=button(selectedFont===f.id?'已使用':'使用',()=>{selectedFont=f.id;applyPreferences();renderFonts()},'btn secondary');
  choose.disabled=fontBusy||selectedFont===f.id;choose.classList.toggle('selected',selectedFont===f.id);
  const remove=button('移除',async()=>{
    fontBusy=true;renderFonts();
    try{await fontStore.remove(f.id);if(selectedFont===f.id){selectedFont=null;applyPreferences()}fontMessage('已移除 '+f.name+'。')}
    catch(e){fontMessage('移除失败：'+e.message,true)}
    finally{fontBusy=false;renderFonts()}
  },'text-btn');remove.disabled=fontBusy;remove.setAttribute('aria-label','移除字体 '+f.name);row.append(info,choose,remove);frag.append(row);
 }
 if(!fontStore?.fonts?.length){const empty=document.createElement('p');empty.className='font-note';empty.textContent='暂未导入字体。';frag.append(empty)}
 list.replaceChildren(frag);
 $('font-file').disabled=!fontStore||fontBusy;
 $('font-import-label').classList.toggle('disabled',!fontStore||fontBusy);
 const chosen=selectedFont&&fontStore?.get(selectedFont);select.value=chosen?'custom:'+selectedFont:preferences.face;
 if(fontStore)$('font-storage').textContent=fontStore.persistent?'本机字体库可在重开浏览器后继续使用。':'浏览器存储不可用；导入字体仅本次阅读有效。';
}
async function initFonts(){
 try{fontStore=await createReaderFontStore();if(selectedFont&&!fontStore.get(selectedFont)){selectedFont=null;applyPreferences()}else applyPreferences(false);renderFonts();if(fontStore.warnings?.length)fontMessage(fontStore.warnings.join('；'),true)}
 catch(e){$('font-storage').textContent='本地字体不可用，仍可使用默认字体。';fontMessage(e.message,true);renderFonts()}
}
$('font-file').addEventListener('change',async e=>{
 const files=Array.from(e.target.files||[]);if(!files.length||!fontStore||fontBusy)return;
 fontBusy=true;renderFonts();fontMessage('正在验证并加载本地字体…');
 try{
  const result=await fontStore.importFiles(files);
  if(result.added.length||result.duplicates.length){selectedFont=(result.added[0]||result.duplicates[0]).id;applyPreferences()}
  const report=[];if(result.added.length)report.push('已导入 '+result.added.length+' 个字体');if(result.duplicates.length)report.push('已存在 '+result.duplicates.length+' 个字体');if(result.errors.length)report.push(result.errors.map(e=>e.name+'：'+e.message).join('；'));fontMessage(report.join('。')||'未导入字体。',Boolean(result.errors.length));
 }catch(e){fontMessage('导入失败：'+e.message,true)}
 finally{fontBusy=false;e.target.value='';renderFonts()}
});
function updatePanels(){
 const open=!sidebar.hidden&&(!mobile()||sidebar.classList.contains('open'));
 $('toggle-sidebar').setAttribute('aria-expanded',String(open));
 $('toggle-settings').setAttribute('aria-expanded',String(!settings.hidden));
 $('mobile-scrim').hidden=!(book&&mobile()&&!immersive&&(open||!settings.hidden));
}
function updateMobileLayout(){
 const host=mobile()?$('mobile-actions'):document.querySelector('.top-actions');
 for(const id of ['toggle-sidebar','toggle-settings','immersive-toggle','fullscreen-toggle']){
  const el=$(id);if(el.parentElement!==host){if(mobile())host.append(el);else host.insertBefore(el,$('book-file'))}
 }
 if(!mobile())sidebar.classList.remove('open');
 updatePanels();refreshFullscreen()
}
function closeMobileSidebar(focus=false){
 if(mobile()){sidebar.classList.remove('open');updatePanels();if(focus)$('toggle-sidebar').focus()}
}
function toggleSidebar(){
 if(!book||immersive)return;
 if(mobile()){settings.hidden=true;sidebar.hidden=false;sidebar.classList.toggle('open');}
 else sidebar.hidden=!sidebar.hidden;
 updatePanels()
}
$('toggle-sidebar').addEventListener('click',toggleSidebar);
window.addEventListener('resize',updateMobileLayout);
mobileQuery.addEventListener('change',updateMobileLayout);
function toggleSettings(open){
 if(!book||immersive)return;
 if(open&&mobile())closeMobileSidebar();settings.hidden=!open;updatePanels();
 if(!open&&mobile())$('toggle-settings').focus();
}
$('toggle-settings').addEventListener('click',()=>toggleSettings(settings.hidden));
$('close-settings').addEventListener('click',()=>toggleSettings(false));
$('mobile-scrim').addEventListener('click',()=>{if(!settings.hidden)toggleSettings(false);else closeMobileSidebar(true)});
function setImmersive(on){
 if(!book||immersive===on)return;
 const pos=position();
 if(on){sidebar.classList.remove('open');settings.hidden=true}
 if(!on)fullscreenFallback=false;
 immersive=on;document.body.classList.toggle('immersive',on);$('exit-immersive').hidden=!on;
 $('immersive-toggle').setAttribute('aria-pressed',String(on));updatePanels();refreshFullscreen();
 requestAnimationFrame(()=>{restorePosition(pos);if(on)scroll.focus({preventScroll:true});else $('immersive-toggle').focus({preventScroll:true})});
}
$('immersive-toggle').addEventListener('click',()=>setImmersive(!immersive));
$('exit-immersive').addEventListener('click',()=>{const wasNative=nativeFullscreen();setImmersive(false);if(wasNative)requestExitFullscreen()});
// Native fullscreen, prefixed WebKit fullscreen, and a guaranteed CSS-only
// fallback. No screen-orientation lock, popup or permission bypass.
function nativeFullscreen(){
 return Boolean(document.fullscreenElement||document.webkitFullscreenElement||document.webkitCurrentFullScreenElement||document.webkitIsFullScreen);
}
function refreshFullscreen(){
 const native=nativeFullscreen(),on=native||fullscreenFallback,button=$('fullscreen-toggle');
 button.disabled=!book||Boolean(fullscreenJob);button.setAttribute('aria-pressed',String(on));
 button.setAttribute('aria-label',on?'退出全屏阅读':'进入全屏阅读');
 $('fullscreen-label').textContent=native?'退出全屏':fullscreenFallback?'退出全屏':'全屏';
 $('exit-immersive').textContent=native?'退出全屏':'显示工具栏';
 $('exit-immersive').setAttribute('aria-label',native?'退出全屏阅读':'退出沉浸阅读');
 document.body.dataset.fullscreen=native?'native':fullscreenFallback?'fallback':'off';
}
function clearFullscreenJob(){
 if(fullscreenJob)clearTimeout(fullscreenJob.timer);fullscreenJob=null;
}
function nativeChange(){
 const active=nativeFullscreen(),wasActive=fullscreenWasActive;
 fullscreenWasActive=active;
 if(active){
  if(fullscreenJob?.kind==='enter')clearFullscreenJob();
  fullscreenFallback=false;
 }else if(wasActive||fullscreenJob?.kind==='exit'){
  clearFullscreenJob();
  if(immersive)setImmersive(false);
 }
 refreshFullscreen();
}
function fallbackFullscreen(job,reason){
 if(job&&job!==fullscreenJob)return;
 if(nativeFullscreen()){nativeChange();return}
 clearFullscreenJob();fullscreenFallback=true;setImmersive(true);refreshFullscreen();
 showStatus(reason+' 已切换为沉浸阅读，可轻触正文中部或使用“显示工具栏”退出。');
}
function fullscreenError(){
 const job=fullscreenJob;if(!job)return;
 if(job.kind==='enter')fallbackFullscreen(job,'浏览器未允许原生全屏。');
 else{clearFullscreenJob();refreshFullscreen();showStatus('无法使用浏览器全屏退出接口，请使用浏览器自带退出操作。',true)}
}
document.addEventListener('fullscreenchange',nativeChange);
document.addEventListener('webkitfullscreenchange',nativeChange);
document.addEventListener('fullscreenerror',fullscreenError);
document.addEventListener('webkitfullscreenerror',fullscreenError);
function trackFullscreen(job,result){
 // Modern APIs return a Promise; old WebKit returns undefined and signals
 // its event asynchronously. A bounded wait handles APIs that send neither.
 const finish=()=>{if(job!==fullscreenJob)return;if(job.kind==='enter'&&nativeFullscreen()||job.kind==='exit'&&!nativeFullscreen())nativeChange();};
 if(result&&typeof result.then==='function')Promise.resolve(result).then(finish,()=>{if(job===fullscreenJob)fullscreenError()});
 job.timer=setTimeout(()=>{if(job!==fullscreenJob)return;finish();if(job===fullscreenJob)fullscreenError()},1800);
}
function requestNativeFullscreen(){
 if(!book||fullscreenJob||nativeFullscreen()||immersive)return;
 const el=document.documentElement;
 const standard=typeof el.requestFullscreen==='function'&&document.fullscreenEnabled!==false;
 const webkit=typeof el.webkitRequestFullscreen==='function'?el.webkitRequestFullscreen:typeof el.webkitRequestFullScreen==='function'?el.webkitRequestFullScreen:null;
 const request=standard?el.requestFullscreen:document.webkitFullscreenEnabled!==false?webkit:null;
 if(!request){fallbackFullscreen(null,'当前浏览器不支持原生全屏。');return}
 const job={kind:'enter',timer:0};fullscreenJob=job;refreshFullscreen();
 try{trackFullscreen(job,request.call(el))}catch{fullscreenError()}
}
function requestExitFullscreen(){
 if(!nativeFullscreen()||fullscreenJob)return;
 const exit=typeof document.exitFullscreen==='function'?document.exitFullscreen:typeof document.webkitExitFullscreen==='function'?document.webkitExitFullscreen:typeof document.webkitCancelFullScreen==='function'?document.webkitCancelFullScreen:null;
 if(!exit){showStatus('请使用浏览器自带的退出全屏操作。',true);return}
 const job={kind:'exit',timer:0};fullscreenJob=job;refreshFullscreen();
 try{trackFullscreen(job,exit.call(document))}catch{fullscreenError()}
}
function toggleFullscreen(){if(!book||fullscreenJob)return;if(nativeFullscreen())requestExitFullscreen();else if(fullscreenFallback)setImmersive(false);else requestNativeFullscreen()}
$('fullscreen-toggle').addEventListener('click',toggleFullscreen);
let pointerStart=null;
scroll.addEventListener('pointerdown',e=>{if(!immersive||e.pointerType!=='touch'||!e.isPrimary)return;pointerStart={id:e.pointerId,x:e.clientX,y:e.clientY,t:performance.now()}},{passive:true});
scroll.addEventListener('pointercancel',()=>{pointerStart=null},{passive:true});
scroll.addEventListener('pointerup',e=>{
 const p=pointerStart;pointerStart=null;if(!immersive||!p||p.id!==e.pointerId||performance.now()-p.t>350||Math.hypot(e.clientX-p.x,e.clientY-p.y)>9||String(getSelection()?.toString()||'').length)return;
 const rect=scroll.getBoundingClientRect();if(e.clientX>rect.left+rect.width*.25&&e.clientX<rect.left+rect.width*.75&&e.clientY>rect.top+rect.height*.2&&e.clientY<rect.top+rect.height*.8)setImmersive(false);
},{passive:true});
function flipScreen(direction){
 if(!book)return;const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 scroll.scrollBy({top:direction*Math.max(80,scroll.clientHeight-48),behavior:reduced?'instant':'smooth'});
}
$('page-up').addEventListener('click',()=>flipScreen(-1));$('page-down').addEventListener('click',()=>flipScreen(1));
function activatePane(name){
  for(const tab of document.querySelectorAll('.tabs [role=tab]')){
    const active=tab.dataset.pane===name;
    tab.setAttribute('aria-selected',String(active));$('pane-'+tab.dataset.pane).hidden=!active;
  }
  if(name==='search')$('search-input').focus();
}
for(const tab of document.querySelectorAll('.tabs [role=tab]'))tab.addEventListener('click',()=>activatePane(tab.dataset.pane));
function button(label,action,cls='nav-item'){
  const el=document.createElement('button');el.type='button';el.className=cls;el.textContent=label;el.addEventListener('click',action);return el;
}
function save(){
  clearTimeout(savingTimer);
  if(!book||historyDisabled||restoring)return;
  put(PREFIX+book.id,{position:position(),bookmarks:bookmarks.slice(0,250)});
}
function scrollFraction(){const max=Math.max(0,scroll.scrollHeight-scroll.clientHeight);return max?clamp(scroll.scrollTop/max,0,1):0;}
function position(){
  let idx=0;const top=scroll.getBoundingClientRect().top;
  for(const [i,el] of Array.from(content.children).entries()){
    if(el.getBoundingClientRect().bottom>top+8){idx=i;break;}
    idx=i;
  }
  const node=content.children[idx];
  const local=node?clamp((top-node.getBoundingClientRect().top)/Math.max(1,node.getBoundingClientRect().height),0,1):0;
  return {chapter,block:idx,local,fraction:scrollFraction()};
}
function restorePosition(p){
  if(!p||!book)return;
  const el=content.children[Number.isInteger(p.block)?p.block:-1];
  if(el){const rect=el.getBoundingClientRect();scroll.scrollTop+=rect.top-scroll.getBoundingClientRect().top+clamp(Number(p.local)||0,0,1)*rect.height}
  else scroll.scrollTop=(scroll.scrollHeight-scroll.clientHeight)*clamp(Number(p.fraction)||0,0,1);
  updateProgress();
}
function updateProgress(){
  if(!book)return;
  const progress=clamp((chapter+scrollFraction())/book.chapters.length*100,0,100);
  $('reading-progress').value=String(Math.round(progress*10));$('progress-value').value=progress.toFixed(1)+'%';
  $('chapter-position').textContent=(chapter+1)+' / '+book.chapters.length+' 章';
}
scroll.addEventListener('scroll',()=>{
  if(!book)return;updateProgress();clearTimeout(savingTimer);if(!restoring)savingTimer=setTimeout(save,300);
},{passive:true});
window.addEventListener('pagehide',save);
function renderToc(){
  const nav=$('toc-list'),frag=document.createDocumentFragment();
  const entries=book.toc?.length?book.toc:book.chapters.map((c,i)=>({title:c.title,chapterIndex:i,anchor:null,depth:0}));
  $('toc-info').textContent='共 '+book.chapters.length+' 章';
  for(const entry of entries){
    const i=entry.chapterIndex;
    if(!Number.isInteger(i)||i<0||i>=book.chapters.length)continue;
    const item=button(entry.title||book.chapters[i].title,()=>{
      const block=entry.anchor?book.chapters[i].blocks.findIndex(b=>b.anchors?.includes(entry.anchor)):-1;
      goTo(i,{block:block>=0?block:null});closeMobileSidebar();
    });
    item.dataset.chapter=String(i);item.dataset.depth=String(clamp(Number(entry.depth)||0,0,3));frag.append(item);
  }
  nav.replaceChildren(frag);selectToc();
}
function selectToc(){
  for(const b of $('toc-list').querySelectorAll('[data-chapter]')){
    const active=Number(b.dataset.chapter)===chapter;
    b.classList.toggle('active',active);if(active)b.setAttribute('aria-current','location');else b.removeAttribute('aria-current');
  }
}
function goTo(index,{block=null,restore=null,highlight=false,fraction=null}={}){
  if(!book)return;
  chapter=clamp(Math.trunc(index),0,book.chapters.length-1);const ch=book.chapters[chapter];
  restoring=true;clearTimeout(savingTimer);
  renderNovelChapter(ch,content);
  $('chapter-name').textContent=ch.title||('第 '+(chapter+1)+' 章');
  $('prev').disabled=chapter===0;$('next').disabled=chapter===book.chapters.length-1;$('next-inline').disabled=$('next').disabled;
  $('chapter-position').textContent=(chapter+1)+' / '+book.chapters.length+' 章';
  selectToc();
  scroll.scrollTop=0;
  requestAnimationFrame(()=>{
    if(restore)restorePosition(restore);
    else if(block!==null&&content.children[block]){
      const el=content.children[block];scroll.scrollTop+=el.getBoundingClientRect().top-scroll.getBoundingClientRect().top;
      if(highlight)el.classList.add('search-target');
    }else if(fraction!==null)scroll.scrollTop=(scroll.scrollHeight-scroll.clientHeight)*clamp(fraction,0,1);
    restoring=false;updateProgress();save();
  });
}
$('prev').addEventListener('click',()=>goTo(chapter-1));$('next').addEventListener('click',()=>goTo(chapter+1));$('next-inline').addEventListener('click',()=>goTo(chapter+1));
$('reading-progress').addEventListener('change',e=>{
  if(!book)return;const raw=Number(e.target.value)/1000*book.chapters.length,i=Math.min(book.chapters.length-1,Math.floor(raw));goTo(i,{fraction:clamp(raw-i,0,1)});
});
document.addEventListener('keydown',e=>{
  if(!book||e.defaultPrevented||e.isComposing)return;
  if(e.key==='Escape'){if(nativeFullscreen()){if(immersive)setImmersive(false);requestExitFullscreen()}else if(immersive)setImmersive(false);else{if(!settings.hidden)toggleSettings(false);closeMobileSidebar()}return;}
  if(e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||/^(INPUT|SELECT|TEXTAREA|BUTTON|A)$/.test(e.target.tagName))return;
  if(e.key==='ArrowLeft'&&chapter>0){e.preventDefault();goTo(chapter-1)}
  if(e.key==='ArrowRight'&&chapter<book.chapters.length-1){e.preventDefault();goTo(chapter+1)}
  if(e.key.toLowerCase()==='f'){e.preventDefault();toggleFullscreen()}
  if(e.key==='PageDown'){e.preventDefault();flipScreen(1)}
  if(e.key==='PageUp'){e.preventDefault();flipScreen(-1)}
});
function renderBookmarks(){
  const frag=document.createDocumentFragment(),list=$('bookmark-list');
  if(!bookmarks.length){const p=document.createElement('p');p.className='pane-info';p.textContent='暂无书签。阅读时点击 ☆ 添加。';frag.append(p)}
  for(const [i,b] of bookmarks.entries()){
    const ch=book.chapters[b.chapter];if(!ch)continue;
    const row=document.createElement('div');row.className='bookmark-row';
    const link=button(ch.title+' · 第 '+(b.block+1)+' 段',()=>{goTo(b.chapter,{restore:b});closeMobileSidebar()});
    const remove=button('删除',()=>{bookmarks.splice(i,1);renderBookmarks();save()},'text-btn');remove.setAttribute('aria-label','删除该书签');
    row.append(link,remove);frag.append(row);
  }list.replaceChildren(frag)
}
function addBookmark(){
  if(!book)return;const p=position();
  if(bookmarks.some(b=>b.chapter===p.chapter&&b.block===p.block)){showStatus('当前位置已有书签。');return}
  if(bookmarks.length>=250){showStatus('书签已达 250 条，请先删除旧书签。',true);return}
  historyDisabled=false;bookmarks.unshift(p);renderBookmarks();save();showStatus(storage?'书签已添加。':'书签已添加，仅在本次阅读期间有效。')
}
$('add-bookmark').addEventListener('click',addBookmark);$('bookmark-current').addEventListener('click',addBookmark);
$('clear-history').addEventListener('click',()=>{
  if(!book)return;bookmarks=[];historyDisabled=true;clearTimeout(savingTimer);try{localStorage.removeItem(PREFIX+book.id)}catch{storage=false}renderBookmarks();showStatus('已清除当前书籍的进度和书签。再次添加书签或重新打开书籍可继续记录。')
});
$('search-form').addEventListener('submit',async e=>{
  e.preventDefault();if(!book)return;
  let query=$('search-input').value.trim().toLocaleLowerCase();if(!query){$('search-info').textContent='请输入关键词。';$('search-results').replaceChildren();return}
  const token=++searchGeneration,b=book,found=[];let scanned=0,limited=false;
  $('search-info').textContent='正在检索本书…';$('search-results').replaceChildren();
  outer:for(let ci=0;ci<b.chapters.length;ci++){
    const blocks=b.chapters[ci].blocks;
    for(let bi=0;bi<blocks.length;bi++){
      const text=String(blocks[bi].text||''),i=text.toLocaleLowerCase().indexOf(query);
      if(i>=0){found.push({ci,bi,snippet:text.slice(Math.max(0,i-20),i+query.length+30)});if(found.length>=200){limited=true;break outer}}
      if(++scanned%500===0){await new Promise(ok=>setTimeout(ok,0));if(token!==searchGeneration||b!==book)return}
    }
  }
  if(token!==searchGeneration||b!==book)return;
  const frag=document.createDocumentFragment();
  for(const r of found){
    const item=button(b.chapters[r.ci].title,()=>{goTo(r.ci,{block:r.bi,highlight:true});closeMobileSidebar()});
    const snippet=document.createElement('span');snippet.className='result-snippet';snippet.textContent=r.snippet;item.append(snippet);frag.append(item);
  }
  $('search-results').replaceChildren(frag);$('search-info').textContent=found.length?(limited?'显示前 200 条匹配。':'找到 '+found.length+' 处匹配。'):'未找到匹配。'
});
async function openBook(file){
  if(!file)return;
  const token=++generation;++searchGeneration;save();
  showStatus('正在本地解析 '+file.name+'…',false,true);
  try{
    const next=await openNovelBook(file);if(token!==generation)return;
    book=next;historyDisabled=false;const old=get(PREFIX+book.id)||{};
    bookmarks=Array.isArray(old.bookmarks)?old.bookmarks.filter(b=>Number.isInteger(b.chapter)&&b.chapter>=0&&b.chapter<book.chapters.length&&Number.isInteger(b.block)&&b.block>=0).slice(0,250):[];
    $('welcome').hidden=true;$('workspace').hidden=false;$('toggle-sidebar').disabled=false;$('toggle-settings').disabled=false;$('immersive-toggle').disabled=false;$('fullscreen-toggle').disabled=false;sidebar.hidden=false;$('top-book-title').textContent=book.title;$('book-title').textContent=book.title;
    $('book-meta').textContent=[book.author,book.format?.toUpperCase(),book.chapters.length+' 章'].filter(Boolean).join(' · ');
    $('search-input').value='';$('search-info').textContent='';$('search-results').replaceChildren();activatePane('toc');updateMobileLayout();
    renderToc();renderBookmarks();goTo(Number.isInteger(old.position?.chapter)?old.position.chapter:0,{restore:old.position||null});scheduleWidthUI();
    showStatus('已打开：'+book.title+(book.warnings?.length?'。'+book.warnings.join('；'):'')+(!storage?'。浏览器存储不可用，无法跨会话记录进度。':''));
  }catch(e){if(token===generation)showStatus('打开失败：'+e.message,true,true)}
  finally{if(token===generation)$('book-file').value=''}
}
$('book-file').addEventListener('change',e=>openBook(e.target.files?.[0]));
const drop=$('drop-zone');
drop.addEventListener('dragenter',e=>{e.preventDefault();dragDepth++;drop.classList.add('dragging')});
drop.addEventListener('dragover',e=>{e.preventDefault();if(e.dataTransfer)e.dataTransfer.dropEffect='copy'});
drop.addEventListener('dragleave',e=>{e.preventDefault();if(--dragDepth<=0){dragDepth=0;drop.classList.remove('dragging')}});
drop.addEventListener('drop',e=>{e.preventDefault();dragDepth=0;drop.classList.remove('dragging');const files=e.dataTransfer?.files;if(files?.length===1)openBook(files[0]);else showStatus('请每次选择一个 EPUB 或 TXT。',true)});
loadPreferences();renderFonts();updateMobileLayout();void initFonts();
const params=new URLSearchParams(location.search),handoff=params.get('handoff');
if(handoff){
  history.replaceState(null,'',location.pathname+location.hash);
  showStatus('正在接收工作台生成的书稿…',false,true);
  try{const file=await consumeNovelHandoff(handoff);if(!file)throw new Error('书稿交接已过期或使用过，请返回工具重新打开阅读。');await openBook(file)}catch(e){showStatus('接收失败：'+e.message,true,true)}
}
