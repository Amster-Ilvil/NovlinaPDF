import assert from 'node:assert/strict';
import {applyBackfill,applyTranslationPatches,backfillReport,bilingualText,buildBackfillPlan,summarizeBackfill} from '../site/translation-backfill-core.mjs';

const block=(id,identity,fingerprint,text,translation='',extra={})=>({segmentId:id,segmentIdentity:identity,segmentFingerprint:fingerprint,text,translation,heading:false,sourceIdentities:[extra.sourceIdentity||'src-0000000000000001'],sourceFingerprints:[extra.sourceFingerprint||'srcf-0000000000000001'],page:1,...extra});
const document=(formatted,extra={})=>({schemaVersion:2,version:'1.1.6',metadata:{title:'Synthetic'},result:{formatted,outline:[{page:1,title:'第一话'}],...extra}});

const stableOld=document([block('P0001-S0001','seg-0000000000000001','segf-0000000000000001','原文一','旧译一')]);
const stableNew=document([block('P0004-S0007','seg-0000000000000001','segf-0000000000000001','原文一','',{page:4})]);
const plan=buildBackfillPlan(stableOld,stableNew);
assert.equal(plan.entries[0].status,'ready','stable segment identity matches after page reorder');
const output=structuredClone(stableNew),patches=applyBackfill(output,plan,[0]);
assert.equal(output.result.formatted[0].translation,'旧译一');
applyTranslationPatches(output,patches,'undo');assert.equal(output.result.formatted[0].translation,'');
applyTranslationPatches(output,patches,'redo');assert.equal(output.result.formatted[0].translation,'旧译一');
assert.equal(backfillReport(plan,output).contentIncluded,false,'report excludes book text');

const existingNew=document([block('P0001-S0001','seg-0000000000000001','segf-0000000000000001','原文一','新版译文')]);
const existingPlan=buildBackfillPlan(stableOld,existingNew);
assert.equal(existingPlan.entries[0].status,'kept-conflict');
assert.equal(existingNew.result.formatted[0].translation,'新版译文','new translation remains untouched');
assert.equal(summarizeBackfill(existingPlan).conflicts,1);
assert.equal(applyBackfill(existingNew,existingPlan,[0]).length,0);
assert.equal(existingNew.result.formatted[0].translation,'新版译文','applying a conflict never overwrites the current translation');

const changedSource=document([block('P0001-S0001','seg-0000000000000001','segf-0000000000000001','被替换的原文','')]);
const changedPlan=buildBackfillPlan(stableOld,changedSource);
assert.equal(changedPlan.entries[0].status,'conflict','same identity with changed source is never overwritten');

const legacyOld=document([block('P0001-S0001','','','原文一','旧译一')]);
const legacyNew=document([block('P0001-S0001','','','原文一','')]);
const legacyPlan=buildBackfillPlan(legacyOld,legacyNew);
assert.equal(legacyPlan.entries[0].status,'review','legacy ordinal match requires explicit review');
const legacyOut=structuredClone(legacyNew),manual=applyBackfill(legacyOut,legacyPlan,[0],{0:0});
assert.equal(manual.length,1);assert.equal(legacyOut.result.formatted[0].translation,'旧译一');

const insertedOld=document([block('P0001-S0001','seg-0000000000000001','segf-0000000000000001','旧段','旧段译文')]);
const insertedNew=document([
  block('P0001-S0001','seg-0000000000000002','segf-0000000000000002','新增段',''),
  block('P0001-S0002','seg-0000000000000003','segf-0000000000000001','旧段','')
]);
const insertedPlan=buildBackfillPlan(insertedOld,insertedNew);
assert.equal(insertedPlan.entries[0].status,'conflict','reused ordinal IDs with changed text are surfaced');
assert.equal(insertedPlan.entries[1].status,'ready','exact local fingerprint survives an inserted paragraph');

const duplicateOld=document([block('P0001-S0001','seg-0000000000000009','segf-0000000000000009','重复源','译文A'),block('P0002-S0001','seg-0000000000000009','segf-0000000000000009','重复源','译文B')]);
const duplicateNew=document([block('P0001-S0001','seg-0000000000000009','segf-0000000000000009','重复源','')]);
assert.equal(buildBackfillPlan(duplicateOld,duplicateNew).entries[0].status,'conflict','duplicate stable identities are rejected');

const splitOld=document([block('P0001-S0001','seg-0000000000000010','segf-0000000000000010','一整段原文','整段译文',{sourceIdentities:['src-a','src-b'],sourceFingerprints:['srcf-a','srcf-b']})]);
const splitNew=document([block('P0001-S0001','seg-0000000000000011','segf-0000000000000011','一整段','',{sourceIdentities:['src-a'],sourceFingerprints:['srcf-a']})]);
assert.equal(buildBackfillPlan(splitOld,splitNew).entries[0].status,'conflict','split/merge changes require review, not text guessing');

const bilingual=document([block('P0001-S0001','seg-0000000000000020','segf-0000000000000020','第一话','', {heading:true}),block('P0001-S0002','seg-0000000000000021','segf-0000000000000021','日文正文','中文译文')]);
assert.equal(bilingualText(bilingual),'第一话\n\n日文正文\n中文译文');
assert.throws(()=>bilingualText(document([block('P0001-S0001','seg-0000000000000030','segf-0000000000000030','未译正文','')])) ,/没有译文/);
console.log('PASS: stable/fingerprint matching, legacy review, duplicate/source-change conflicts, no overwrite, undo/redo and bilingual TXT safety');
