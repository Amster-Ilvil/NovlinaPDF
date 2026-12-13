import assert from 'node:assert/strict';
import {filterChapterNotes,readWebCover,pageExtractionOutcomes} from '../site/core.mjs';

const blocks=(...texts)=>texts.map(text=>({text}));
const heading=text=>({text,heading:true,titleBold:true});
const cover={page:1,blocks:blocks('王人','神田哲也（鉄骨）','タテ書き小説ネット Byヒナプロジェクト','http://pdfnovels.net/')};
const notice={page:2,blocks:blocks('注意事項','このＰＤＦファイルは「小説家になろう」で掲載中の小説を「タテ書き小説ネット」のシステムが自動的にＰＤＦ化させたものです。この小説の著作権は小説の作者にあります。そのため、作者または「小説家になろう」および「タテ書き小説ネット」を運営するヒナプロジェクトに無断でこのＰＤＦファイル及び小説を、引用の範囲を超える形で転載、改変、再配布、販売することを一切禁止致します。小説の紹介や個人用途での印刷および保存はご自由にどうぞ。','【小説タイトル】','王人','【Ｎコード】','Ｎ４５６２Ｏ','【作者名】','神田哲也（鉄骨）','【あらすじ】','あらすじの一部')};
const noticeEnd={page:3,blocks:blocks('あらすじの続き')};
const note={page:4,blocks:[heading('登場人物紹介（ネタバレあり）（前書き）'),...blocks('作者のコメント。')]};
const story={page:5,blocks:[heading('登場人物紹介（ネタバレあり）'),...blocks('http://ncode.syosetu.com/n4562o/','本文は続く。')]};
const afterword={page:6,blocks:[heading('登場人物紹介（ネタバレあり）（後書き）'),...blocks('作者のコメント。')]};
// Public imprint only; neutral case variants change individual sentences.
const imprintBody='ＰＤＦ小説ネット（現、タテ書き小説ネット）は２００７年、ルビ対応の縦書き小説をインターネット上で配布するという目的の基、小説家になろうの子サイトとして誕生しました。ケータイ小説が流行し、最近では横書きの書籍も誕生しており、既存書籍の電子出版など一部を除きインターネット関連＝横書きという考えが定着しようとしています。そんな中、誰もが簡単にＰＤＦ形式の小説を作成、公開できるようにしたのがこのＰＤＦ小説ネットです。インターネット発の縦書き小説を思う存分、堪能してください。';
const colophon={page:7,blocks:blocks(
  'ＰＤＦ小説ネット発足にあたって',imprintBody,
  'この小説の詳細については以下のＵＲＬをご覧ください。','http://ncode.syosetu.com/n4562o/','王人','2020年1月2日03時04分発行'
)};
const pages=[cover,notice,noticeEnd,note,story,afterword,colophon];
const settings={enabled:true,webProfile:true};
const result=filterChapterNotes(pages,settings);
assert.deepEqual(readWebCover(cover),{title:'王人',author:'神田哲也（鉄骨）'});
assert.deepEqual(result.pages[0].blocks,cover.blocks.slice(0,2));
assert.deepEqual(result.pages.filter(p=>p.webMatterFiltered).map(p=>p.page),[1,2,7]);
assert.deepEqual(result.pages[1].blocks,notice.blocks.slice(-1));
assert.equal(result.pages[2],noticeEnd); // adjacency to a later title cannot identify this text
assert.deepEqual(result.pages.filter(p=>p.noteFiltered).map(p=>p.page),[4,6]);
assert.equal(result.pages[4],story);
assert.equal(filterChapterNotes(pages,{...settings,enabled:false}).pages,pages);
assert.equal(filterChapterNotes(pages,{...settings,webProfile:false}).pages,pages);

const noNotice={...notice,blocks:blocks('注意事項','架空の物語。')};
assert.equal(filterChapterNotes([cover,noNotice,noticeEnd,note,story],settings).pages[1],noNotice);
const noBoundary=[cover,notice,noticeEnd];
assert.deepEqual(filterChapterNotes(noBoundary,settings).pages[1].blocks,notice.blocks.slice(-1));
assert.equal(filterChapterNotes([cover,notice,noticeEnd,note,story],settings).pages.at(-1),story);
const quotedHeading={...colophon,blocks:[...colophon.blocks.slice(0,4),...blocks('そして物語は続いた。')]};
assert.equal(filterChapterNotes([cover,notice,noticeEnd,note,story,afterword,quotedHeading],settings).pages.at(-1),quotedHeading);
console.log('PASS: PDFNovels wrappers and author notes, cover author, safe fallbacks, story URL retained');

// A note may continue onto a new page at a new paragraph, not a full
// previous column. Only the signed grid and page sequence plus a matching
// episode boundary justify removing that entire continuation.
const grid=(page,blocks)=>({page,blocks,webGrid:true,verifiedPageNumber:String(page-1),small:0});
const vertical=(text,x=718.67)=>({text,titleBold:false,heading:false,orientation:'vertical',box:[x,125.36,x+14,405.36]});
const title=text=>({...vertical(text,741.35),heading:true,titleBold:true});
const multi=[grid(3,[title('第一話'),vertical('物語。')]),
  grid(4,[title('第一話（後書き）'),vertical('作者コメント。')]),
  grid(5,[vertical('別の段落から始まるコメント。')]),
  grid(6,[title('第二話（前書き）'),vertical('次話コメント。')]),
  grid(7,[vertical('コメント続き。')]),
  grid(8,[title('第二話'),vertical('物語。')])];
const mr=filterChapterNotes(multi,settings);
assert.deepEqual(mr.pages.filter(p=>p.noteFiltered).map(p=>p.page),[4,5,6,7]);
assert.deepEqual(mr.records.filter(r=>r.kind==='afterword'||r.kind==='preface').map(r=>[r.fromPage,r.toPage]),[[4,5],[6,7]]);
// Unproven page number or independent title: do not discard ambiguous prose.
const wrongNumber=multi.map(p=>p.page===5?{...p,verifiedPageNumber:'999'}:p);
assert.equal(filterChapterNotes(wrongNumber,settings).pages[2],wrongNumber[2]);
const wrongTitle=multi.map(p=>p.page===8?{...p,blocks:[title('第三話'),vertical('物語。')]}:p);
assert.equal(filterChapterNotes(wrongTitle,settings).pages[4],wrongTitle[4]);
const quartz=multi.map(p=>({...p,blocks:p.blocks.map(b=>b.heading?{...b,titleBold:false,headingEvidence:'quartz-title-grid'}:b)}));
assert.deepEqual(filterChapterNotes(quartz,settings).pages.filter(p=>p.noteFiltered).map(p=>p.page),[4,5,6,7]);
console.log('PASS: multi-page notes with paragraph breaks, signed page sequence, Quartz title evidence, safe fallback');
const {findRepeatedBundles}=await import('../site/core.mjs');
const q=(text,page,heading=false)=>({text,page,heading});
const body1='一'.repeat(80),body2='二'.repeat(80);
const bundles=[q('第１章第１話〜第２話（削除予定）',1,true),q('独自序章'+body1+'第二話'+body2,1),q('第１話　試験',10,true),q(body1,10),q('第２話　試験',11,true),q(body2,11)];
assert.deepEqual(findRepeatedBundles(bundles),[{title:bundles[0].text,fromPage:1,toPage:9,episodes:2,individualFromPage:10}]);
assert.deepEqual(findRepeatedBundles(bundles.map((b,i)=>i===5?{...b,text:'差異'+body2}:b)),[]);
console.log('PASS: verifiable repeated compilation warning, distinct text never marked');

// Five fixed rows are an independent template, not a generic “R18” filter.
const ratedRows=['架空の試験本','架空の筆名','！18禁要素を含みます。本作品は18歳未満の方が閲覧してはいけません！','タテ書き小説ネット［Ｘ指定］ By ヒナプロジェクト','https://pdfnovels.net/'];
const rated=(rows=ratedRows,page=1)=>({page,blocks:blocks(...rows)});
assert.deepEqual(readWebCover(rated()),{title:ratedRows[0],author:ratedRows[1]});
assert.deepEqual(filterChapterNotes([rated()],settings).pages[0].blocks.map(b=>b.text),ratedRows.slice(0,2));
for(const sample of [rated(ratedRows,2),rated(ratedRows.slice(1)),rated([...ratedRows,'本文。']),rated(ratedRows.map((t,i)=>i===2?'18禁の登場人物のセリフ。':t)),rated(ratedRows.map((t,i)=>i===3?'タテ書き小説ネット By ヒナプロジェクト':t)),rated(ratedRows.map((t,i)=>i===4?'http://example.invalid/':t))]){
 assert.equal(readWebCover(sample),null);assert.deepEqual(filterChapterNotes([sample],settings).pages[0].blocks,sample.blocks);
}
console.log('PASS: exact five-line publisher cover, preserved author/title, reject changed notice, host, service and physical page.');

const ratedTail={...colophon,blocks:colophon.blocks.map(b=>({...b,text:b.text.replace('ncode.syosetu.com','novel18.syosetu.com')}))};
assert.ok(ratedTail.blocks.some(b=>b.text.includes('novel18.syosetu.com')));
assert.equal(filterChapterNotes([cover,story,ratedTail],settings).pages.at(-1).blocks.length,0);
for(const domain of ['novel18.syosetu.com.example.invalid','novel17.syosetu.com']){
 const foreign={...ratedTail,blocks:ratedTail.blocks.map(b=>({...b,text:b.text.replace('novel18.syosetu.com',domain)}))};
 assert.deepEqual(filterChapterNotes([cover,story,foreign],settings).pages.at(-1).blocks,foreign.blocks);
}
console.log('PASS: exact last-page publisher footer accepts official alternate host, rejects lookalikes.');

const splitImprint=rated(['架空の記録','人工著者','ＰＤＦ小説ネット','Ｂyウメ研究所','http://pdfnovels.net/']);
assert.deepEqual(readWebCover(splitImprint),{title:'架空の記録',author:'人工著者'});
const wrongImprint=rated(['架空の記録','人工著者','ＰＤＦ小説ネット','Ｂy別の団体','http://pdfnovels.net/']);assert.equal(readWebCover(wrongImprint),null);
const legacyTail={...colophon,blocks:colophon.blocks.map((b,i)=>i===1?{...b,text:imprintBody.replace('（現、タテ書き小説ネット）','')}:i===4?{...b,text:splitImprint.blocks[0].text}:b)};
assert.equal(filterChapterNotes([splitImprint,story,legacyTail],settings).pages.at(-1).blocks.length,0);
const differentIntro={...legacyTail,blocks:legacyTail.blocks.map((b,i)=>i===1?{...b,text:'ＰＤＦ小説ネットは２００７年、架空の小説の舞台だった。'}:b)};
assert.deepEqual(filterChapterNotes([splitImprint,story,differentIntro],settings).pages.at(-1).blocks,differentIntro.blocks);
console.log('PASS: separate publisher/byline cover and alternate verified colophon opening; arbitrary intro and byline retained');

// Every character before the detail label must belong to one of two
// verified public imprints, and all rows after it must be accounted for.
for(const [i,change] of [[1,s=>s.replace('誕生しました。','誕生しました。架空の物語。')],[1,s=>s.slice(0,-1)],[3,s=>s.replace('n4562o','n1234ab')],[4,s=>s+'次の文章。']]){
 const altered={...colophon,blocks:colophon.blocks.map((b,j)=>j===i?{...b,text:change(b.text)}:b)};
 assert.equal(filterChapterNotes([cover,notice,altered],settings).pages.at(-1),altered);
}
for(const at of [1,2,3,4,5]){
 const inserted={...colophon,blocks:colophon.blocks.toSpliced(at,0,{text:'追加の中立な文。'})};
 assert.equal(filterChapterNotes([cover,notice,inserted],settings).pages.at(-1),inserted);
}
assert.equal(filterChapterNotes([colophon],settings).pages[0],colophon);
console.log('PASS: preserve inserted or replaced imprint/body text, wrong title and N-code, and uncorroborated bibliography');

// An excerpt retaining only the signed last page must not look like a
// whole-book manual exclusion. Turning the template filter off recovers it.
{
 const tagged=p=>({...p,blocks:[],skipped:true});
 const excerpt=pages.map((p,i)=>i===pages.length-1?p:tagged(p));
 const on=filterChapterNotes(excerpt,{...settings,verifiedCoverTitle:readWebCover(cover).title}).pages;
 assert.ok(on.at(-1).webMatterFiltered);
 assert.deepEqual(pageExtractionOutcomes(on),{taggedOrExcluded:6,autoFiltered:1,emptyReasons:{'filtered-matter':1}});
 assert.deepEqual(pageExtractionOutcomes(excerpt),{taggedOrExcluded:6,autoFiltered:0,emptyReasons:{}});
 assert.deepEqual(pageExtractionOutcomes(excerpt.map(tagged)),{taggedOrExcluded:7,autoFiltered:0,emptyReasons:{}});
 assert.deepEqual(pageExtractionOutcomes([{blocks:blocks('kept'),webMatterFiltered:true},
  {blocks:[],skipped:true,noteFiltered:true},{blocks:[],noBodyReason:'image-no-text'}]),
  {taggedOrExcluded:0,autoFiltered:1,emptyReasons:{'filtered-matter':1,'image-no-text':1}});
 console.log('PASS: signed last-page excerpt distinguishes eligible filtered matter, explicit exclusions, partial notices and image pages');
}

// Original bibliographic punctuation is never rewritten. An old fixed notice
// can use the wave dash where both independent sources use the tilde.
{
 const title='Sample~One【Arc~Two】',wave=title.replaceAll('~','〜'),author='Example Author',ncode='N4562O';
 const c={...cover,blocks:blocks(title,author,'ＰＤＦ小説ネット','Ｂyウメ研究所','http://pdfnovels.net/')};
 const p={page:2,blocks:blocks('注意事項このpdfファイルは小説サイト「小説家になろう」で掲載中の小説を、「pdf小説ネット」の変換システムが自動的にpdf化したものです。この小説の著作権は作者にあり、作者または「小説家になろう」および「pdf小説ネット」を運営するウメ研究所に無断でこのpdfファイルおよび小説を引用を超える範囲で転載、改変、再配布、販売することを一切禁止します。小説の紹介や個人用途での印刷および個人用途での保存はご自由にどうぞ。', '【小説名】',wave,'【Ｎコード】',ncode,'【作者名】',author,'【あらすじ】','first〜part','second~part','third','fourth')};
 const next={page:3,blocks:[heading('A genuine chapter'),...blocks('body')]};
 const last={...colophon,blocks:colophon.blocks.map((b,i)=>i===4?{text:title}:b)};
 const read=(front=c,metadata=p,back=last)=>filterChapterNotes([front,metadata,next,back],settings).pages;
 const fixed=read();assert.deepEqual(fixed[1].blocks,p.blocks.slice(8));assert.deepEqual(fixed[2],next);
 assert.deepEqual(fixed[0].blocks,c.blocks.slice(0,2));assert.equal(p.blocks[2].text,wave);
 const mod=(src,i,value)=>({...src,blocks:src.blocks.map((b,j)=>j===i?{text:value}:b)});
 for(const [front,meta,back] of [[c,mod(p,2,'Sample〜One【Arc〜Ten】'),last],[c,mod(p,2,'Sample〜〜One【ArcTwo】'),last],
  [c,mod(p,6,'Other'),last],[c,mod(p,4,'N1234Z'),last],[c,mod(p,0,'unverified notice'),last],
  [c,p,mod(last,4,wave)],[c,p,{...last,blocks:[],skipped:true}],[{...c,blocks:[],skipped:true},p,last]]){
  assert.deepEqual(read(front,meta,back)[1].blocks,meta.blocks);
 }
 console.log('PASS: signed same-position wave variant requires cover/author/colophon/code; preserves all synopsis paragraphs and original glyphs');
}

// A short story has no printed chapter title. Both its short, explicit
// preface and the story itself start three columns in from the right.
const sized=p=>({...p,width:841.89,height:595.28});
const leadNotice=sized(grid(2,notice.blocks));
const bare=sized(grid(3,[title('（前書き）'),vertical('読者の皆さんへ。',673.31)]));
const untitled=sized(grid(4,[vertical('物語の始まり。',673.31),vertical('次の段落。',650.64)]));
const shortSettings={...settings,verifiedCoverTitle:cover.blocks[0].text};
const tinyWork=[leadNotice,bare,untitled];
const isShort=filterChapterNotes(tinyWork,shortSettings);
assert.deepEqual(isShort.pages.filter(p=>p.skipped).map(p=>p.page),[2,3]);
assert.deepEqual(isShort.pages[2].blocks,untitled.blocks);
assert.ok(isShort.pages[2].webBodyStart);
assert.ok(!untitled.webBodyStart&&!bare.skipped);
assert.equal(isShort.records[0].toPage,3);
const keepBare=(changes={},opts=shortSettings)=>{
  const source=tinyWork.map((p,i)=>({...p,...changes[i]}));
  const out=filterChapterNotes(source,opts).pages;
  assert.deepEqual(out[1].blocks,source[1].blocks);
  assert.deepEqual(out[2].blocks,source[2].blocks);
  assert.ok(!out[2].webBodyStart);
};
keepBare({0:{blocks:noNotice.blocks}});
keepBare({1:{verifiedPageNumber:null}});
keepBare({1:{blocks:[...bare.blocks,vertical('続き',83.71)]}});
keepBare({2:{verifiedPageNumber:'9'}});
keepBare({2:{skipped:true}});
keepBare({2:{blocks:[vertical('続き',741.35),vertical('同じ段落。',718.67)]}});
keepBare({2:{blocks:[vertical('別の段落。',673.31),vertical('遠くの段落。',605.28)]}});
keepBare({},{...shortSettings,verifiedCoverTitle:'別の本'});
keepBare({},{...shortSettings,enabled:false});
console.log('PASS: verified bare preface removes one page only, never untitled story or ambiguous continuation');

// P2 can be tagged before processing. Never use a tag as positive proof;
// only a separately verified notice may support the same P3/P4 boundary.
{
 const excluded={page:2,skipped:true,blocks:[]};
 const input=[excluded,bare,untitled];
 let probes=0;
 const opts={...shortSettings,readSkippedNotice:()=>{probes++;return leadNotice}};
 const result=filterChapterNotes(input,opts);
 assert.equal(probes,1);
 assert.equal(result.pages[0],excluded);
 assert.deepEqual(result.pages[0].blocks,[]);
 assert.deepEqual(result.pages.slice(1),isShort.pages.slice(1));
 assert.deepEqual(result.records,[isShort.records[0]]);
 assert.equal(result.records[0].fromPage,3);
 for(const proof of [null,excluded,{...leadNotice,page:1},{...leadNotice,verifiedPageNumber:null},
   {...leadNotice,webGrid:false},{...leadNotice,blocks:noNotice.blocks}]){
   keepBare({0:excluded},{...shortSettings,readSkippedNotice:()=>proof});
 }
 keepBare({0:excluded});
 keepBare({0:excluded},{...opts,verifiedCoverTitle:'別の本'});
 assert.equal(probes,2);
 keepBare({0:excluded,1:{verifiedPageNumber:null}},opts);
 keepBare({0:excluded,2:{skipped:true}},opts);
 keepBare({0:excluded,2:{blocks:[vertical('続き',741.35),vertical('同じ段落。',718.67)]}},opts);
 keepBare({0:excluded},{...opts,enabled:false});
 filterChapterNotes(tinyWork,opts);
 assert.equal(probes,2);
 console.log('PASS: manually excluded P2 provides signed notice evidence only, with no output or relaxed boundaries');
}
