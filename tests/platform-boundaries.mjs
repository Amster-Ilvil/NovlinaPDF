// All title, author and story strings here are artificial; the only source
// boilerplate is the public platform notice that the parser must match exactly.
import assert from 'node:assert/strict';
import test from 'node:test';
import {filterChapterNotes,readWebCover} from '../site/core.mjs';
const settings={webProfile:true,enabled:true}, block=text=>({text}), P=(page,...texts)=>({page,blocks:texts.map(block)});
const official='注意事項このＰＤＦファイルは小説サイト「小説家になろう」で掲載中の小説を、「ＰＤＦ小説ネット」の変換システムが自動的にＰＤＦ化したものです。この小説の著作権は作者にあり、作者または「小説家になろう」および「ＰＤＦ小説ネット」を運営するウメ研究所に無断でこのＰＤＦファイルおよび小説を引用を超える範囲で転載、改変、再配布、販売することを一切禁止します。小説の紹介や個人用途での印刷および個人用途での保存はご自由にどうぞ。';
const notice=P(2,'注意事項',official.slice(4,70),official.slice(70),'【小説名】','仮題甲','仮題乙','【Ｎコード】','Ｎ１２３４ＡＢ','【作者名】','仮名','【あらすじ】','残す要旨。');
const titled=n=>({page:n,blocks:[{text:'試験話',heading:true,titleBold:true},block('新しい節。')]});
const run=ps=>filterChapterNotes(ps,settings);
test('Old notice: only delete full page at immediately verified independent chapter',()=>{
  const res=run([notice,titled(3)]);
  assert.deepEqual(res.pages[0].blocks,[]);assert.equal(res.records[0].reason,'verified-pdfnovels-notice');
  const prose=P(3,'見出しのない本文。'),r=run([notice,prose,titled(4)]);
  assert.deepEqual(r.pages[0].blocks,notice.blocks.slice(-1));
  assert.equal(r.pages[1],prose);assert.equal(r.records[0].reason,'verified-pdfnovels-notice-prefix');
});
test('Reject altered template, extra novel prose, incorrect ID, chapter-like metadata, wrong physical page and unsupported documents',()=>{
  const change=(i,b)=>({...notice,blocks:notice.blocks.map((x,k)=>i===k?b:x)});
  for(const q of [change(1,block(notice.blocks[1].text+'作中にある一文。')),change(7,block('N1234')),change(4,{text:'章',heading:true}),{...notice,page:8}]){
    assert.equal(run([q,titled(q.page+1)]).pages[0],q);
  }
  for(const opt of [{enabled:false,webProfile:true},{enabled:true,webProfile:false}])assert.equal(filterChapterNotes([notice],opt).pages[0],notice);
  const markedSamePage={...notice,blocks:[...notice.blocks,{text:'独立章',heading:true,titleBold:true}]};
  assert.deepEqual(run([markedSamePage,titled(3)]).pages[0].blocks,markedSamePage.blocks.slice(-2));
});
const names=['仮題甲','仮題乙','仮名'];
const wrapped={...P(1,...names,'タテ書き小説ネット Byヒナプロジェクト','https://pdfnovels.net/'),width:841.89,height:595.28};
for(const [i,y,h] of [[0,229.6,20],[1,258,20],[2,354.3,12]])
  Object.assign(wrapped.blocks[i],{orientation:'horizontal',box:[361,y,481,y+h]});
test('Two centred title rows combine without losing the true author; arbitrary third metadata line is not a cover',()=>{
  assert.deepEqual(readWebCover(wrapped),{title:'仮題甲仮題乙',author:'仮名'});
  assert.deepEqual(run([wrapped]).pages[0].blocks,wrapped.blocks.slice(0,3));
  for(const indices of [[1,0],[1,1],[1,3]]){
    const q=structuredClone(wrapped);q.blocks[indices[0]].box[indices[1]]+=15;assert.equal(readWebCover(q),null);
  }
  assert.equal(readWebCover({...wrapped,page:2}),null);
});
test('R18 Night Lantern imprint needs its exact age line, imprint and host together',()=>{
  const rows=['仮題甲','仮名','！18禁要素を含みます。本作品は18歳未満の方が閲覧してはいけません！','タテ書き小説ネット[R18指定] Byナイトランタン','https://pdfnovels.net/'];
  assert.deepEqual(readWebCover(P(1,...rows)),{title:'仮題甲',author:'仮名'});
  for(const i of [2,3,4])assert.equal(readWebCover(P(1,...rows.map((s,j)=>j===i?s+'他':s))),null);
});
test('A two-line publisher title needs independent metadata corroboration, not just any caption',()=>{
  const tail={...P(10,'ＰＤＦ小説ネット発足にあたって','ＰＤＦ小説ネット（仮）','この小説の詳細については以下のＵＲＬをご覧ください。','https://ncode.syosetu.com/n1234ab/','仮題甲','仮題乙','2020年1月2日03時04分発行'),webColophonTitle:'仮題甲仮題乙'};
  assert.deepEqual(run([notice,tail]).pages.at(-1).blocks,[]);
  assert.deepEqual(run([wrapped,tail]).pages.at(-1).blocks,[]);
  for(const title of ['別の作品','仮題甲注釈']){const q={...tail,webColophonTitle:title};assert.equal(run([notice,q]).pages.at(-1),q)}
  assert.equal(run([tail]).pages[0],tail);
  const imageOnly={page:1,skipped:true,blocks:[]};
  const fromOpen=readWebCover(wrapped);
  const check=opts=>filterChapterNotes([imageOnly,tail],{...settings,...opts}).pages[1];
  assert.deepEqual(check({verifiedCoverTitle:fromOpen.title}).blocks,[]);
  assert.equal(check({title:fromOpen.title,fileName:fromOpen.title}),tail);
  assert.equal(check({verifiedCoverTitle:fromOpen.title.slice(0,-1)}),tail);
  const foreign={...tail,blocks:tail.blocks.map((b,i)=>i===3?block('https://example.invalid/n1234ab/'):b)};
  assert.equal(filterChapterNotes([imageOnly,foreign],{...settings,verifiedCoverTitle:fromOpen.title}).pages[1],foreign);
});
