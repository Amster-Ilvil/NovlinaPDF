import {openNovelBook,renderNovelChapter,consumeNovelHandoff} from './novel-reader-core.mjs';
const $=s=>document.getElementById(s);
const scroll=$('reading-scroll'),content=$('chapter-content'),sidebar=$('sidebar'),settings=$('settings');
const defaults=Object.freeze({theme:'paper',size:'md',spacing:'normal',width:'normal',face:'serif'});
const choices={theme:['paper','light','dark'],size:['sm','md','lg','xl'],spacing:['compact','normal','loose'],width:['narrow','normal','wide'],face:['serif','sans','mono']};
const mobile=()=>matchMedia('(max-width: 680px)').matches;
const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
const SETTINGS='novlinapdf.reader.settings.v1',PREFIX='novlinapdf.reader.position.v1.';
let preferences={...defaults},book=null,chapter=0,bookmarks=[],generation=0,searchGeneration=0,storage=true,historyDisabled=false,savingTimer=null,statusTimer=null,dragDepth=0,restoring=false;
function get(key){try{return JSON.parse(localStorage.getItem(key)||'null')}catch{storage=false;return null}}
function put(key,value){try{localStorage.setItem(key,JSON.stringify(value));return true}catch{storage=false;return false}}
function showStatus(message,error=false,keep=false){
  clearTimeout(statusTimer);const el=$('status');el.textContent=message;el.classList.toggle('error',error);el.hidden=false;
  if(!keep)statusTimer=setTimeout(()=>{el.hidden=true},5500);
}
function loadPreferences(){
  const saved=get(SETTINGS)||{};
  for(const [k,v] of Object.entries(defaults))preferences[k]=choices[k].includes(saved[k])?saved[k]:v;
  applyPreferences(false);
}
function applyPreferences(save=true){
  const pos=book?position():null;
  for(const [k,v] of Object.entries(preferences)){
    document.body.dataset[k]=v;
    for(const btn of document.querySelectorAll('[data-'+k+'-value]'))btn.setAttribute('aria-pressed',String(btn.dataset[k+'Value']===v));
  }
  $('font-face').value=preferences.face;
  if(save&&!put(SETTINGS,preferences))showStatus('浏览器未允许保存排版设置，本次调整仍会生效。');
  if(pos)requestAnimationFrame(()=>restorePosition(pos));
}
function setPreference(k,v){if(!choices[k]?.includes(v))return;preferences[k]=v;applyPreferences()}
for(const k of ['theme','size','spacing','width'])for(const btn of document.querySelectorAll('[data-'+k+'-value]'))btn.addEventListener('click',()=>setPreference(k,btn.dataset[k+'Value']));
$('font-face').addEventListener('change',e=>setPreference('face',e.target.value));
$('reset-settings').addEventListener('click',()=>{preferences={...defaults};applyPreferences()});
function updateSidebar(){
  const open=!sidebar.hidden&&(!mobile()||sidebar.classList.contains('open'));
  $('toggle-sidebar').setAttribute('aria-expanded',String(open));
}
$('toggle-sidebar').addEventListener('click',()=>{
  if(!book)return;
  if(mobile()){sidebar.hidden=false;sidebar.classList.toggle('open');}
  else sidebar.hidden=!sidebar.hidden;
  updateSidebar()
});
window.addEventListener('resize',updateSidebar);
function closeMobileSidebar(){if(mobile()){sidebar.classList.remove('open');updateSidebar()}}
function toggleSettings(open){
  if(!book)return;settings.hidden=!open;$('toggle-settings').setAttribute('aria-expanded',String(open));
}
$('toggle-settings').addEventListener('click',()=>toggleSettings(settings.hidden));
$('close-settings').addEventListener('click',()=>toggleSettings(false));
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
  if(!book||e.defaultPrevented||e.isComposing||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||/^(INPUT|SELECT|TEXTAREA|BUTTON|A)$/.test(e.target.tagName))return;
  if(e.key==='ArrowLeft'&&chapter>0){e.preventDefault();goTo(chapter-1)}
  if(e.key==='ArrowRight'&&chapter<book.chapters.length-1){e.preventDefault();goTo(chapter+1)}
  if(e.key==='Escape'){toggleSettings(false);closeMobileSidebar()}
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
    $('welcome').hidden=true;$('workspace').hidden=false;$('toggle-sidebar').disabled=false;$('toggle-settings').disabled=false;sidebar.hidden=false;$('top-book-title').textContent=book.title;$('book-title').textContent=book.title;
    $('book-meta').textContent=[book.author,book.format?.toUpperCase(),book.chapters.length+' 章'].filter(Boolean).join(' · ');
    $('search-input').value='';$('search-info').textContent='';$('search-results').replaceChildren();activatePane('toc');updateSidebar();
    renderToc();renderBookmarks();goTo(Number.isInteger(old.position?.chapter)?old.position.chapter:0,{restore:old.position||null});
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
loadPreferences();
const params=new URLSearchParams(location.search),handoff=params.get('handoff');
if(handoff){
  history.replaceState(null,'',location.pathname+location.hash);
  showStatus('正在接收工作台生成的书稿…',false,true);
  try{const file=await consumeNovelHandoff(handoff);if(!file)throw new Error('书稿交接已过期或使用过，请返回工具重新打开阅读。');await openBook(file)}catch(e){showStatus('接收失败：'+e.message,true,true)}
}
