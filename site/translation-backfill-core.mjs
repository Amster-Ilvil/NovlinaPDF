const MAX_SEGMENTS=250000;
const identityPattern=/^seg-[a-f0-9]{16}$/u;
const fingerprintPattern=/^segf-[a-f0-9]{16}$/u;

function translationFor(block,document){
  const values=[];
  if(typeof block.translation==='string'&&block.translation.trim())values.push(block.translation);
  const map=document.translations;
  if(map&&typeof map==='object'&&!Array.isArray(map))for(const key of [block.segmentIdentity,block.segmentFingerprint,block.segmentId,block.id]){
    if(key&&typeof map[key]==='string'&&map[key].trim())values.push(map[key]);
  }
  const unique=[...new Set(values)];
  return {translation:unique[0]??'',translationConflict:unique.length>1};
}

export function readTranslationDocument(document,label='JSON'){
  if(!document||typeof document!=='object'||Array.isArray(document))throw Error(`${label} 必须是 JSON 对象`);
  const path=Array.isArray(document.result?.formatted)?['result','formatted']:
    Array.isArray(document.segments)?['segments']:null;
  if(!path)throw Error(`${label} 不包含 result.formatted 或 segments 段落数组`);
  const blocks=path.length===2?document[path[0]][path[1]]:document[path[0]];
  if(blocks.length>MAX_SEGMENTS)throw Error(`${label} 段落数超过 ${MAX_SEGMENTS} 上限`);
  const rows=blocks.map((block,index)=>{
    const {translation,translationConflict}=translationFor(block,document);
    const id=typeof block.segmentId==='string'?block.segmentId:typeof block.id==='string'?block.id:'';
    const source=typeof block.text==='string'?block.text:typeof block.source==='string'?block.source:typeof block.original==='string'?block.original:'';
    const identityWarnings=Array.isArray(block.identityWarnings)?block.identityWarnings.filter(x=>typeof x==='string'):[];
    const stableId=!identityWarnings.length&&typeof block.segmentIdentity==='string'&&identityPattern.test(block.segmentIdentity)?block.segmentIdentity:'';
    const fingerprint=typeof block.segmentFingerprint==='string'&&fingerprintPattern.test(block.segmentFingerprint)?block.segmentFingerprint:'';
    const sourceIdentities=Array.isArray(block.sourceIdentities)?block.sourceIdentities.filter(x=>typeof x==='string'):[];
    const sourceFingerprints=Array.isArray(block.sourceFingerprints)?block.sourceFingerprints.filter(x=>typeof x==='string'):[];
    return {index,id,stableId,fingerprint,source,translation,translationConflict,heading:block.heading===true,
      page:Number.isSafeInteger(block.page)?block.page:null,sourceIdentities,sourceFingerprints,
      identityWarnings,block};
  });
  return {document,blocks,path,rows,kind:path[0]==='result'?'novlina':'segments'};
}

function groups(rows,key){
  const out=new Map();
  for(const row of rows){const value=row[key];if(!value)continue;const list=out.get(value)||[];list.push(row);out.set(value,list)}
  return out;
}
function sameSource(a,b){return a.source===b.source&&a.heading===b.heading}
function candidateIndexes(rows){return [...new Set(rows.map(x=>x.index))]}
function overlap(a,b,key){const left=new Set(a[key]);return b[key].some(x=>left.has(x))}

export function buildBackfillPlan(oldDocument,newDocument){
  const old=readTranslationDocument(oldDocument,'旧版 JSON'),next=readTranslationDocument(newDocument,'新版 JSON');
  if(old.kind!==next.kind)throw Error('旧版与新版 JSON 的段落结构类型不一致');
  const oldStable=groups(old.rows,'stableId'),newStable=groups(next.rows,'stableId');
  const oldFingerprint=groups(old.rows,'fingerprint'),newFingerprint=groups(next.rows,'fingerprint');
  const oldIds=groups(old.rows,'id'),newIds=groups(next.rows,'id');
  const oldText=groups(old.rows,'source'),newText=groups(next.rows,'source');
  const matchedOld=new Set(),entries=[];

  for(const row of next.rows){
    const entry={kind:'new',newIndex:row.index,id:row.id||row.stableId||`row-${row.index+1}`,stableId:row.stableId,
      source:row.source,heading:row.heading,page:row.page,newTranslation:row.translation,oldTranslation:'',status:'unmatched',reason:'no-exact-source-match',
      candidateOldIndexes:[],baseStatus:'unmatched'};
    if(!row.source||row.translationConflict){entry.status='invalid';entry.reason=row.translationConflict?'translation-storage-conflict':'missing-source-text';entry.baseStatus=entry.status;entries.push(entry);continue}

    let oldRow=null,matchKind='';
    const identityGroup=row.stableId?oldStable.get(row.stableId)||[]:[];
    const identityDuplicates=!!row.stableId&&((newStable.get(row.stableId)?.length||0)>1||identityGroup.length>1);
    if(identityDuplicates){
      entry.status='conflict';entry.reason='duplicate-stable-identity';entry.candidateOldIndexes=candidateIndexes(identityGroup);entry.baseStatus=entry.status;entries.push(entry);continue;
    }
    if(identityGroup.length===1){oldRow=identityGroup[0];matchKind='stable-identity'}

    if(!oldRow&&row.fingerprint){
      const group=oldFingerprint.get(row.fingerprint)||[];
      const duplicates=(newFingerprint.get(row.fingerprint)?.length||0)>1||group.length>1;
      if(duplicates){entry.status='conflict';entry.reason='duplicate-source-fingerprint';entry.candidateOldIndexes=candidateIndexes(group);entry.baseStatus=entry.status;entries.push(entry);continue}
      if(group.length===1){oldRow=group[0];matchKind='source-fingerprint'}
    }

    if(oldRow){
      entry.candidateOldIndexes=[oldRow.index];entry.oldIndex=oldRow.index;entry.oldId=oldRow.id;entry.oldTranslation=oldRow.translation;
      if(!sameSource(oldRow,row)){entry.status='conflict';entry.reason='identity-source-text-changed'}
      else if(oldRow.translationConflict){entry.status='conflict';entry.reason='translation-storage-conflict'}
      else if(row.translation){
        entry.status=!oldRow.translation||row.translation===oldRow.translation?'kept':'kept-conflict';
        entry.reason=entry.status==='kept'?'new-translation-preserved':'new-translation-differs-from-old';
        matchedOld.add(oldRow.index);
      }else if(oldRow.translation){
        entry.status='ready';entry.reason=matchKind;matchedOld.add(oldRow.index);
      }else{entry.status='no-old-translation';entry.reason='old-translation-empty';matchedOld.add(oldRow.index)}
      entry.baseStatus=entry.status;entries.push(entry);continue;
    }

    const idGroup=row.id?oldIds.get(row.id)||[]:[];
    if(idGroup.length){
      const same=idGroup.filter(candidate=>sameSource(candidate,row));
      if(idGroup.length>1||same.length>1){entry.status='conflict';entry.reason='duplicate-legacy-id';entry.candidateOldIndexes=candidateIndexes(idGroup)}
      else if(same.length===1){
        oldRow=same[0];entry.oldIndex=oldRow.index;entry.oldId=oldRow.id;entry.oldTranslation=oldRow.translation;
        entry.candidateOldIndexes=[oldRow.index];
        if(row.translation){entry.status=oldRow.translation&&row.translation!==oldRow.translation?'kept-conflict':'kept';entry.reason=entry.status==='kept-conflict'?'new-translation-differs-from-old':'new-translation-preserved';matchedOld.add(oldRow.index)}
        else if(oldRow.translation){entry.status='review';entry.reason='legacy-id-needs-confirmation'}
        else{entry.status='no-old-translation';entry.reason='old-translation-empty'}
      }else{entry.status='conflict';entry.reason='legacy-id-source-text-changed';entry.candidateOldIndexes=candidateIndexes(idGroup)}
    }else{
      const exactText=oldText.get(row.source)||[];
      const translated=exactText.filter(candidate=>candidate.translation);
      const sameHeading=translated.filter(candidate=>candidate.heading===row.heading);
      const structural=old.rows.filter(candidate=>overlap(candidate,row,'sourceIdentities')||overlap(candidate,row,'sourceFingerprints'));
      if(row.translation){entry.status='kept';entry.reason='new-translation-preserved'}
      else if(sameHeading.length){
        entry.status='review';entry.reason=sameHeading.length===1?'text-match-needs-confirmation':'repeated-source-text-ambiguous';
        entry.candidateOldIndexes=candidateIndexes(sameHeading);
      }else if(structural.length){
        entry.status='conflict';entry.reason='source-split-or-merge';entry.candidateOldIndexes=candidateIndexes(structural);
      }
    }
    if(row.translation&&entry.status==='unmatched'){entry.status='kept';entry.reason='new-translation-preserved'}
    entry.baseStatus=entry.status;entries.push(entry);
  }

  for(const row of old.rows){
    if(!row.translation||matchedOld.has(row.index))continue;
    const listed=entries.some(entry=>entry.kind==='new'&&entry.candidateOldIndexes.includes(row.index));
    entries.push({kind:'old',oldIndex:row.index,id:row.id||row.stableId||`old-row-${row.index+1}`,stableId:row.stableId,
      source:row.source,heading:row.heading,page:row.page,oldTranslation:row.translation,newTranslation:'',
      status:'old-only',reason:listed?'candidate-not-applied':'no-new-segment',candidateOldIndexes:[],baseStatus:'old-only'});
  }
  return {old,next,entries,matchedOld};
}

export function summarizeBackfill(plan){
  const counts={new:0,ready:0,applied:0,kept:0,conflicts:0,review:0,noOldTranslation:0,unmatched:0,oldOnly:0,invalid:0};
  for(const entry of plan.entries){
    if(entry.kind==='old'){counts.oldOnly++;continue}
    counts.new++;
    if(entry.status==='ready')counts.ready++;
    else if(entry.status==='applied')counts.applied++;
    else if(entry.status==='kept'||entry.status==='kept-conflict'){counts.kept++;if(entry.status==='kept-conflict')counts.conflicts++}
    else if(entry.status==='conflict')counts.conflicts++;
    else if(entry.status==='review')counts.review++;
    else if(entry.status==='no-old-translation')counts.noOldTranslation++;
    else if(entry.status==='unmatched')counts.unmatched++;
    else if(entry.status==='invalid')counts.invalid++;
  }
  return {oldSegments:plan.old.rows.length,newSegments:plan.next.rows.length,...counts};
}

function targetBlock(document,index){
  const rows=Array.isArray(document?.result?.formatted)?document.result.formatted:document?.segments;
  return Array.isArray(rows)?rows[index]:null;
}
export function applyBackfill(document,plan,newIndexes,manualMappings={}){
  const selected=new Set(newIndexes),patches=[],oldToNew=new Map();
  for(const entry of plan.entries)if(entry.kind==='new'&&Number.isInteger(entry.oldIndex)&&['ready','applied','kept','kept-conflict'].includes(entry.status))oldToNew.set(entry.oldIndex,entry.newIndex);
  for(const entry of plan.entries){
    if(entry.kind!=='new'||!selected.has(entry.newIndex))continue;
    let oldIndex=entry.status==='ready'?entry.oldIndex:manualMappings[entry.newIndex];
    if(!Number.isInteger(oldIndex)||!['ready','review'].includes(entry.status))continue;
    if(entry.status==='review'&&!entry.candidateOldIndexes.includes(oldIndex))continue;
    if(oldToNew.has(oldIndex)&&oldToNew.get(oldIndex)!==entry.newIndex)throw Error('同一旧译不能回填到多个新段');
    oldToNew.set(oldIndex,entry.newIndex);
    const oldRow=plan.old.rows[oldIndex],block=targetBlock(document,entry.newIndex);
    if(!oldRow||!oldRow.translation||!block)continue;
    const before=typeof block.translation==='string'?block.translation:'';
    if(before.trim())throw Error('目标段已有译文，拒绝覆盖');
    patches.push({newIndex:entry.newIndex,oldIndex,before,after:oldRow.translation,explicit:entry.status==='review',previousStatus:entry.status,
      previousOldIndex:entry.oldIndex,previousOldId:entry.oldId,previousOldTranslation:entry.oldTranslation});
  }
  for(const patch of patches){const block=targetBlock(document,patch.newIndex);block.translation=patch.after}
  for(const patch of patches){const entry=plan.entries.find(item=>item.kind==='new'&&item.newIndex===patch.newIndex);if(entry){entry.status='applied';entry.reason=patch.explicit?'manual-confirmation':'exact-identity';entry.oldIndex=patch.oldIndex;entry.oldId=plan.old.rows[patch.oldIndex].id;entry.oldTranslation=patch.after}}
  return patches;
}

export function applyTranslationPatches(document,patches,direction){
  for(const patch of patches){const block=targetBlock(document,patch.newIndex);if(!block)throw Error('撤销记录指向不存在的段落');block.translation=direction==='undo'?patch.before:patch.after}
  return document;
}

export function backfillReport(plan,document){
  const counts=summarizeBackfill(plan);
  const entries=plan.entries.map(({kind,id,stableId,status,reason,oldId,oldIndex,newIndex})=>({kind,id,stableId,status,reason,oldId,oldIndex,newIndex}));
  return {schemaVersion:1,generatedAt:new Date().toISOString(),oldVersion:plan.old.document.version??null,newVersion:plan.next.document.version??null,
    counts,entries,translationsStoredOnSegments:true,contentIncluded:false,outlinePreserved:Array.isArray(document?.result?.outline)};
}

export function bilingualText(document){
  const target=readTranslationDocument(document,'输出 JSON');
  const missing=target.rows.filter(row=>!row.heading&&!row.translation);
  if(missing.length)throw Error(`仍有 ${missing.length} 个正文段没有译文，未生成最终 TXT`);
  return target.rows.map(row=>{
    const source=row.heading?row.source.trim():row.source;
    return row.translation?[source,row.translation].join('\n'):source;
  }).join('\n\n');
}

export function translationExportInfo(document){
  const target=readTranslationDocument(document,'输出 JSON');
  return {kind:target.kind,rows:target.rows,hasNativeOutline:Array.isArray(document?.result?.outline),
    missingTranslations:target.rows.filter(row=>!row.heading&&!row.translation)};
}
