import {applyBackfill,applyTranslationPatches,backfillReport,bilingualText,buildBackfillPlan,summarizeBackfill,translationExportInfo} from './translation-backfill-core.mjs';
import {makeEpub} from './epub.mjs';

let plan=null,document=null,history=[],redo=[];
const send=(type,data={})=>postMessage({type,...data});
const pause=()=>new Promise(resolve=>setTimeout(resolve,0));
function state(){
  if(!plan||!document)return null;
  const info=translationExportInfo(document),counts=summarizeBackfill(plan);
  return {counts,outlineAvailable:info.hasNativeOutline,missingTranslations:info.missingTranslations.length,
    canExportTxt:info.missingTranslations.length===0,canExportEpub:plan.next.kind==='novlina'&&info.hasNativeOutline&&info.missingTranslations.length===0,
    undoAvailable:history.length>0,redoAvailable:redo.length>0};
}
function view(entry){
  const candidates=entry.candidateOldIndexes.slice(0,12).map(index=>{
    const row=plan.old.rows[index];return {index,id:row.id||row.stableId||`old-row-${index+1}`,source:row.source,translation:row.translation,page:row.page};
  });
  return {kind:entry.kind,newIndex:entry.newIndex,oldIndex:entry.oldIndex,id:entry.id,stableId:entry.stableId,
    status:entry.status,reason:entry.reason,source:entry.source,heading:entry.heading,page:entry.page,
    oldId:entry.oldId,oldTranslation:entry.oldTranslation,newTranslation:entry.newTranslation,
    candidates,candidateCount:entry.candidateOldIndexes.length};
}
function page({offset=0,limit=50,filter='all',search=''}={}){
  if(!plan)throw Error('请先导入两份 JSON');
  const q=String(search).trim().toLocaleLowerCase();
  const statuses={ready:new Set(['ready']),kept:new Set(['kept','kept-conflict','applied']),conflict:new Set(['conflict','kept-conflict']),
    review:new Set(['review']),unmatched:new Set(['unmatched','no-old-translation','old-only']),old:new Set(['old-only']),applied:new Set(['applied'])};
  const allowed=statuses[filter];
  const rows=plan.entries.filter(entry=>{
    if(allowed&&!allowed.has(entry.status))return false;
    if(!q)return true;
    const candidateText=entry.candidateOldIndexes.map(i=>plan.old.rows[i]?.translation||'').join('\n');
    return [entry.id,entry.stableId,entry.source,entry.oldTranslation,entry.newTranslation,candidateText].some(value=>String(value||'').toLocaleLowerCase().includes(q));
  });
  const start=Math.max(0,Math.trunc(offset)),size=Math.max(1,Math.min(100,Math.trunc(limit)||50));
  return {total:rows.length,offset:start,limit:size,rows:rows.slice(start,start+size).map(view)};
}

async function scan(oldBytes,newBytes){
  send('progress',{stage:'reading'});await pause();
  const decoder=new TextDecoder('utf-8',{fatal:true});
  const oldJson=JSON.parse(decoder.decode(oldBytes)),newJson=JSON.parse(decoder.decode(newBytes));
  send('progress',{stage:'matching'});await pause();
  plan=buildBackfillPlan(oldJson,newJson);
  document=structuredClone(plan.next.document);history=[];redo=[];
  send('ready',{state:state(),page:page()});
}

function saveDownload(format){
  const filename=(document.metadata?.title||document.settings?.title||'NovlinaPDF').replace(/[\\/:*?"<>|]/gu,'_');
  if(format==='json'){
    const output=structuredClone(document),summary=state().counts;
    output.translationBackfill={schemaVersion:1,sourceVersion:plan.old.document.version??null,applied:summary.applied,
      preserved:summary.kept,conflicts:summary.conflicts,unmatchedOld:summary.oldOnly};
    return {name:filename+'-backfilled.json',blob:new Blob([JSON.stringify(output,null,2)],{type:'application/json'})};
  }
  if(format==='report')return {name:filename+'-backfill-report.json',blob:new Blob([JSON.stringify(backfillReport(plan,document),null,2)],{type:'application/json'})};
  if(format==='txt')return {name:filename+'-bilingual.txt',blob:new Blob([bilingualText(document)],{type:'text/plain;charset=utf-8'})};
  if(format==='epub'){
    const info=translationExportInfo(document);
    if(plan.next.kind!=='novlina'||!info.hasNativeOutline)throw Error('新版 JSON 缺少原文目录元数据；请用当前版本重新导出证据 JSON');
    if(info.missingTranslations.length)throw Error(`仍有 ${info.missingTranslations.length} 个正文段没有译文，未生成最终 EPUB`);
    const metadata=document.metadata||{},settings=document.settings||{};
    return makeEpub(document.result.formatted,{title:metadata.title||settings.title||'NovlinaPDF',author:metadata.author||settings.author||'',vertical:metadata.vertical!==false,
      outline:document.result.outline,includeTranslations:true,requireSegmentIdentities:true}).then(blob=>({name:filename+'-bilingual.epub',blob}));
  }
  throw Error('未知导出类型');
}

self.onmessage=async({data:m})=>{
  try{
    if(m.type==='scan'){
      await scan(m.oldBytes,m.newBytes);return;
    }
    if(!plan||!document)throw Error('请先导入两份 JSON');
    if(m.type==='page')send('page',{page:page(m)});
    else if(m.type==='apply'||m.type==='apply-all'){
      const indices=m.type==='apply-all'?plan.entries.filter(entry=>entry.kind==='new'&&entry.status==='ready').map(entry=>entry.newIndex):m.indices||[];
      const patches=applyBackfill(document,plan,indices,m.manualMappings||{});
      if(patches.length){history.push(patches);if(history.length>50)history.shift();redo=[];send('changed',{state:state(),patchCount:patches.length})}
      else send('changed',{state:state(),patchCount:0});
    }else if(m.type==='undo'){
      if(!history.length)throw Error('没有可撤销的回填操作');
      const patches=history.pop();applyTranslationPatches(document,patches,'undo');
      for(const patch of patches){const entry=plan.entries.find(x=>x.kind==='new'&&x.newIndex===patch.newIndex);if(entry){entry.status=patch.previousStatus;entry.oldIndex=patch.previousOldIndex;entry.oldId=patch.previousOldId;entry.oldTranslation=patch.previousOldTranslation;entry.newTranslation=patch.before}}
      redo.push(patches);send('changed',{state:state(),patchCount:patches.length});
    }else if(m.type==='redo'){
      if(!redo.length)throw Error('没有可重做的回填操作');
      const patches=redo.pop();applyTranslationPatches(document,patches,'redo');
      for(const patch of patches){const entry=plan.entries.find(x=>x.kind==='new'&&x.newIndex===patch.newIndex);if(entry){entry.status='applied';entry.oldIndex=patch.oldIndex;entry.oldId=plan.old.rows[patch.oldIndex]?.id;entry.oldTranslation=patch.after;entry.newTranslation=patch.after}}
      history.push(patches);send('changed',{state:state(),patchCount:patches.length});
    }else if(m.type==='export'){
      send('progress',{stage:'export'});const result=await saveDownload(m.format);send('download',{format:m.format,...result,state:state()});
    }else throw Error('未知工作台操作');
  }catch(error){send('error',{message:String(error?.message||error)})}
};
