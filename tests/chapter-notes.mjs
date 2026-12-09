import assert from 'node:assert/strict';
import {filterChapterNotes} from '../site/core.mjs';
const p=(page,text,heading=true,extra={})=>({page,webGrid:true,blocks:[{page,text,heading,titleBold:heading,orientation:'vertical',box:[741.35,111.36,755.35,200]},...(extra.full?[{page,text:'続く文章',orientation:'vertical',box:[83.71,111.36,97.71,531.4]}]:[])],...extra});
const opts={webProfile:true};const a=[p(1,'第一話（前書き）'),p(2,'第一話'),p(3,'第一話（後書き）'),p(4,'第二話'),p(5,'エピローグ'),p(6,'あとがき')];
let r=filterChapterNotes(a,opts);assert.deepEqual(r.pages.filter(x=>!x.skipped).map(x=>x.page),[2,4,5,6]);assert.equal(r.records.length,2);assert.equal(a[0].blocks.length,1);assert.equal(filterChapterNotes(a,{...opts,enabled:false}).pages,a);assert.equal(filterChapterNotes(a,{}).pages,a);
r=filterChapterNotes([p(1,'（前書き）'),p(2,'本編'),p(3,'（後書）')],opts);assert.equal(r.records.length,2);assert.deepEqual(r.pages.filter(x=>!x.skipped).map(x=>x.page),[2]);
r=filterChapterNotes([p(1,'第１話（前書）',true,{full:true}),p(2,'続き',false,{full:true}),p(3,'第1話')],opts);assert.equal(r.records[0].toPage,2);assert.equal(r.pages[2].blocks[0].text,'第1話');
r=filterChapterNotes([p(1,'第一話（後書き）',true,{full:true}),p(2,'不明な続き',false,{full:true}),p(3,'最後の本文',false)],opts);assert.equal(r.records[0].retained,true);assert.ok(r.pages.every(x=>!x.skipped));
r=filterChapterNotes([p(1,'前書きという語（後書き）',false),p(2,'番外編'),p(3,'（前書き）',true,{skipped:true})],opts);assert.equal(r.records.length,0);
console.log('PASS chapter note filters, cache preservation, disabled, generic, multi-page, uncertain and normal headings.');

// On a physically verified uninterrupted web grid neither an unnamed preface
// nor the presence of a later afterword proves the intervening story is a note.
const marker=(i,t)=>({...p(i,t),verifiedPageNumber:String(i-1)});
const novel=Array.from({length:11},(_,k)=>({...p(4+k,'架空の短編本文'+k+'。',false),verifiedPageNumber:String(k+3)}));
const short=[marker(3,'（前書き）'),...novel,marker(15,'（後書き）')];
const filtered=filterChapterNotes(short,opts);
assert.deepEqual(filtered.pages.slice(1,12),novel);
assert.equal(filtered.records.find(z=>z.kind==='preface')?.retained,true);
assert.ok(!filtered.pages[0].skipped&&filtered.pages[12].skipped);
assert.ok(short.every(p=>!p.skipped)); // source records/cached pages never mutated
console.log('PASS: unscoped preface cannot swallow eleven untitled story pages before an afterword');
