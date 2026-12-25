import {beginNovelReader,launchNovelReader,cancelNovelReader} from './novel-reader-launch.mjs';
let pendingNovelRead=null;
import {bindStatic,getLanguage,setLanguage,t} from './i18n.mjs';

const $=id=>document.getElementById(id),inputs=[$('old-json'),$('new-json')],exports=[...document.querySelectorAll('[data-export],[data-reader]')],PAGE_SIZE=50,MAX_FILE=32*1024*1024;
const language=$('ui-language');language.value=getLanguage();bindStatic(document);
let worker=null,busy=false,scanned=false,epoch=0,state=null,pageData=null,offset=0,selected=new Set(),manualMappings=new Map(),searchTimer=null;

function status(message){$('status').textContent=message}
function createWorker(){worker=new Worker(new URL('./translation-backfill-worker.mjs',import.meta.url),{type:'module'});worker.onmessage=({data})=>receive(data);worker.onerror=event=>{cancelNovelReader(pendingNovelRead);pendingNovelRead=null;busy=false;status(event.message||'回填 Worker 异常');updateUi()}}
function send(type,data={}){if(!worker)throw Error('回填引擎尚未启动');worker.postMessage({type,...data})}
function terminate(){cancelNovelReader(pendingNovelRead);pendingNovelRead=null;$('reader-fallback').hidden=true;worker?.terminate();worker=null}
function setBusy(value){busy=value;$('progress').hidden=!value;$('cancel').disabled=!value;updateUi()}
function updateUi(){
  $('compare').disabled=busy||inputs.some(input=>!input.files?.[0]);
  $('apply-all').disabled=busy||!scanned||!state?.counts.ready;
  $('apply-selected').disabled=busy||!scanned||!selected.size;
  $('undo').disabled=busy||!state?.undoAvailable;$('redo').disabled=busy||!state?.redoAvailable;
  for(const button of exports){const format=button.dataset.export||'epub';button.disabled=busy||!scanned||(format==='txt'&&!state?.canExportTxt)||(format==='epub'&&!state?.canExportEpub)}
  $('previous').disabled=busy||!pageData||offset<=0;
  $('next').disabled=busy||!pageData||offset+PAGE_SIZE>=pageData.total;
}
function summaryText(counts){
  return [t('自动匹配 {n} 段',{n:counts.ready+counts.applied}),t('新版译文保留 {n} 段',{n:counts.kept}),
    t('需确认 {n} 段 · 冲突 {c} 段 · 未匹配旧译 {o} 段',{n:counts.review,c:counts.conflicts,o:counts.oldOnly})].join(' · ');
}
function showState(next){state=next;$('summary').textContent=summaryText(next.counts);$('export-note').textContent=state.canExportEpub?
  t('仅在本机内存处理；关闭页面会清空工作状态。JSON 不含原页图像，回填 EPUB 不会恢复封面或插图。'):
  t('JSON 不含原页图像；EPUB 仅可在新版 JSON 提供目录与完整段身份且所有正文均有译文时生成。');updateUi()}
function compactText(value,max=110){const text=String(value||'');return text.length>max?text.slice(0,max)+'…':text}
function reasonLabel(reason){
  const dictionary={
    'new-translation-preserved':'已有译文，未覆盖',
    'new-translation-differs-from-old':'新旧译文不同，保留新版并列为冲突',
    'duplicate-stable-identity':'来源身份重复，禁止自动回填',
    'duplicate-source-fingerprint':'来源身份重复，禁止自动回填',
    'identity-source-text-changed':'原文已变化，禁止自动回填',
    'legacy-id-source-text-changed':'原文已变化，禁止自动回填',
    'legacy-id-needs-confirmation':'该对应关系需逐项确认',
    'text-match-needs-confirmation':'该对应关系需逐项确认',
    'repeated-source-text-ambiguous':'来源身份重复，禁止自动回填',
    'source-split-or-merge':'该对应关系需逐项确认',
    'old-translation-empty':'旧版没有译文',
    'no-exact-source-match':'旧版无可安全匹配段',
    'no-new-segment':'新版无对应段',
    'missing-source-text':'新版段缺少原文，禁止回填',
    'translation-storage-conflict':'译文存储位置存在冲突，禁止自动回填'
  };
  return dictionary[reason]?t(dictionary[reason]):String(reason||'');
}
function panel(title,value){const section=document.createElement('section'),heading=document.createElement('h3'),text=document.createElement('p');section.className='row-panel';heading.textContent=title;text.className='row-text';text.textContent=value||'—';section.append(heading,text);return section}
function renderRow(item){
  const row=document.createElement('article');row.className='row status-'+(item.status==='kept-conflict'?'conflict':item.status);
  const head=document.createElement('div');head.className='row-head';let rowCheckbox=null,rowApplyButton=null;
  const canSelect=item.kind==='new'&&(item.status==='ready'||item.status==='review');
  if(canSelect){const check=document.createElement('input');rowCheckbox=check;check.type='checkbox';check.checked=selected.has(item.newIndex);check.disabled=item.status==='review'&&!manualMappings.has(item.newIndex);check.setAttribute('aria-label',t('选择该段'));check.addEventListener('change',()=>{if(check.checked)selected.add(item.newIndex);else selected.delete(item.newIndex);updateUi()});head.append(check)}
  const id=document.createElement('strong');id.textContent=item.id||'—';head.append(id);
  if(item.stableId){const stable=document.createElement('span');stable.className='secondary-id';stable.textContent=item.stableId;head.append(stable)}
  const badge=document.createElement('span');badge.className='status-pill';badge.textContent=reasonLabel(item.reason)||t(item.status==='ready'?'待回填':item.status==='applied'?'已回填':item.status==='kept'?'保留新版':item.status==='old-only'?'旧版独有':item.status==='review'?'需人工确认':item.status==='unmatched'||item.status==='no-old-translation'?'未匹配':'冲突或歧义');head.append(badge);row.append(head);
  if(item.page){const page=document.createElement('span');page.className='page-label';page.textContent='P'+String(item.page).padStart(4,'0');head.append(page)}
  const grid=document.createElement('div');grid.className='row-grid';grid.append(panel(t('原文'),item.source));
  if(item.kind==='old')grid.append(panel(t('旧版译文'),item.oldTranslation));
  else{
    grid.append(panel(t('新版译文'),item.newTranslation));
    if(item.oldTranslation)grid.append(panel(t('旧版译文'),item.oldTranslation));
    if(item.candidates.length&&item.status==='review'){
      const section=document.createElement('section'),heading=document.createElement('h3'),label=document.createElement('label'),select=document.createElement('select');
      section.className='row-panel mapping-panel';heading.textContent=t('候选旧译');label.textContent=t('选择需复核的旧段');select.setAttribute('aria-label',t('选择需复核的旧段'));
      const empty=document.createElement('option');empty.value='';empty.textContent='—';select.append(empty);
      for(const candidate of item.candidates){const option=document.createElement('option');option.value=String(candidate.index);option.textContent=compactText(`${candidate.id} · ${candidate.translation}`,100);select.append(option)}
      if(item.candidateCount>item.candidates.length){const option=document.createElement('option');option.disabled=true;option.textContent=t('候选超过显示上限；请先导出报告并拆分复核');select.append(option)}
      const current=manualMappings.get(item.newIndex);if(current!==undefined)select.value=String(current);
      select.addEventListener('change',()=>{if(select.value)manualMappings.set(item.newIndex,Number(select.value));else manualMappings.delete(item.newIndex);if(rowCheckbox)rowCheckbox.disabled=!select.value;if(rowApplyButton)rowApplyButton.disabled=!select.value;updateUi()});label.append(select);section.append(heading,label);grid.append(section);
    }
  }
  row.append(grid);
  const actions=document.createElement('div');actions.className='row-actions';
  if(item.kind==='new'&&(item.status==='ready'||item.status==='review')){
    const apply=document.createElement('button');rowApplyButton=apply;apply.textContent=t('逐段应用');apply.disabled=item.status==='review'&&!manualMappings.has(item.newIndex);
    apply.addEventListener('click',()=>applyIndexes([item.newIndex]));actions.append(apply);
  }
  if(item.reason&&item.status!=='ready'){const note=document.createElement('span');note.className='reason';note.textContent=reasonLabel(item.reason);actions.append(note)}
  if(actions.childNodes.length)row.append(actions);
  return row;
}
function renderPage(data){
  pageData=data;const rows=$('rows'),fragment=document.createDocumentFragment();rows.replaceChildren();
  for(const item of data.rows)fragment.append(renderRow(item));
  if(!data.rows.length){const empty=document.createElement('p');empty.textContent=t('没有符合条件的段落。');fragment.append(empty)}
  rows.append(fragment);
  const pageCount=Math.max(1,Math.ceil(data.total/PAGE_SIZE)),page=Math.floor(data.offset/PAGE_SIZE)+1;
  $('page-info').textContent=t('共 {n} 项 · 第 {page}/{pages} 页',{n:data.total,page,pages:pageCount});
  updateUi();
}
function requestPage(nextOffset=offset){offset=Math.max(0,nextOffset);send('page',{offset,limit:PAGE_SIZE,filter:$('filter').value,search:$('search').value})}
function updateDownload(url,name){const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
function receive(message){
  if(message.type==='progress'){
    const value=message.stage==='reading'?0.3:message.stage==='matching'?0.7:0.9;$('progress').value=value;
    status(t(message.stage==='reading'?'正在读取本地 JSON…':message.stage==='matching'?'正在匹配来源…':'正在生成文件…'));return;
  }
  if(message.type==='ready'){
    setBusy(false);scanned=true;$('workbench').hidden=false;$('outputs').hidden=false;offset=0;selected.clear();manualMappings.clear();showState(message.state);renderPage(message.page);status(t('比较完成'));return;
  }
  if(message.type==='page'){renderPage(message.page);return}
  if(message.type==='changed'){
    setBusy(false);selected.clear();showState(message.state);status(t('已回填 {n} 段',{n:message.patchCount}));requestPage(offset);return;
  }
  if(message.type==='download'){
    if(pendingNovelRead){const job=pendingNovelRead;launchNovelReader(job,message.blob,message.name).then(out=>{if(pendingNovelRead!==job)return;if(!out.opened){$('reader-fallback').href=out.url;$('reader-fallback').hidden=false;status(t('书稿已准备好，请点击继续打开阅读。'))}else status(t('已在新标签页打开阅读。'))}).catch(e=>{cancelNovelReader(job);if(pendingNovelRead===job)status(t('打开阅读失败：{error}',{error:e.message}))}).finally(()=>{if(pendingNovelRead===job){pendingNovelRead=null;setBusy(false);showState(message.state)}});return;}
    setBusy(false);updateDownload(URL.createObjectURL(message.blob),message.name);showState(message.state);status(t('文件已生成'));return;
  }
  if(message.type==='error'){cancelNovelReader(pendingNovelRead);pendingNovelRead=null;setBusy(false);status(message.message);updateUi()}
}
async function compare(){
  const files=inputs.map(input=>input.files?.[0]);
  if(files.some(file=>!file)){status(t('请选择两份 JSON。'));return}
  if(files.some(file=>file.size>MAX_FILE)){status(t('文件过大：每份 JSON 上限 32 MiB。'));return}
  const token=++epoch;terminate();createWorker();scanned=false;state=null;selected.clear();manualMappings.clear();$('workbench').hidden=true;$('outputs').hidden=true;setBusy(true);status(t('正在读取本地 JSON…'));
  try{
    const [oldBytes,newBytes]=await Promise.all(files.map(file=>file.arrayBuffer()));
    if(token!==epoch)return;
    worker.postMessage({type:'scan',oldBytes,newBytes},[oldBytes,newBytes]);
  }catch(error){if(token===epoch){setBusy(false);status(String(error?.message||error))}}
}
function applyIndexes(indices){
  const manualMappingsObject=Object.fromEntries([...manualMappings].filter(([index])=>indices.includes(index)));
  send('apply',{indices,manualMappings:manualMappingsObject});setBusy(true);status(t('正在匹配来源…'));
}

language.addEventListener('change',()=>{setLanguage(language.value);if(pageData)renderPage(pageData);if(state)showState(state)});
inputs.forEach(input=>input.addEventListener('change',()=>{terminate();scanned=false;state=null;pageData=null;$('workbench').hidden=true;$('outputs').hidden=true;updateUi()}));
$('compare').addEventListener('click',()=>compare());
$('cancel').addEventListener('click',()=>{epoch++;terminate();setBusy(false);scanned=false;state=null;$('workbench').hidden=true;$('outputs').hidden=true;status(t('已取消；所选文件仍保留，可重新比较。'));updateUi()});
$('reset').addEventListener('click',()=>{epoch++;terminate();setBusy(false);scanned=false;state=null;pageData=null;selected.clear();manualMappings.clear();for(const input of inputs)input.value='';$('workbench').hidden=true;$('outputs').hidden=true;$('progress').value=0;status(t('文件、预览和处理结果已清空。'));updateUi()});
$('apply-selected').addEventListener('click',()=>applyIndexes([...selected]));
$('apply-all').addEventListener('click',()=>{send('apply-all');setBusy(true);status(t('正在匹配来源…'))});
$('undo').addEventListener('click',()=>{send('undo');setBusy(true)});$('redo').addEventListener('click',()=>{send('redo');setBusy(true)});
$('previous').addEventListener('click',()=>requestPage(offset-PAGE_SIZE));$('next').addEventListener('click',()=>requestPage(offset+PAGE_SIZE));
$('filter').addEventListener('change',()=>{selected.clear();requestPage(0)});
$('search').addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{selected.clear();requestPage(0)},220)});
for(const button of exports)button.addEventListener('click',()=>{if(button.dataset.reader){$('reader-fallback').hidden=true;pendingNovelRead=beginNovelReader()}setBusy(true);status(t('正在生成文件…'));send('export',{format:button.dataset.export||'epub'})});
document.addEventListener('keydown',event=>{
  if(!(event.ctrlKey||event.metaKey)||event.altKey)return;
  if(event.target.closest('input,textarea,select,[contenteditable="true"]'))return;
  if(event.key==='Enter'&&selected.size){event.preventDefault();applyIndexes([...selected])}
  else if(event.key.toLowerCase()==='z'&&event.shiftKey&&state?.redoAvailable){event.preventDefault();send('redo');setBusy(true)}
  else if(event.key.toLowerCase()==='z'&&!event.shiftKey&&state?.undoAvailable){event.preventDefault();send('undo');setBusy(true)}
  else if(event.key.toLowerCase()==='y'&&state?.redoAvailable){event.preventDefault();send('redo');setBusy(true)}
});
updateUi();
