import assert from 'node:assert/strict';
import {filterChapterNotes,readWebCover} from '../site/core.mjs';

const blocks=(...texts)=>texts.map(text=>({text}));
const heading=text=>({text,heading:true,titleBold:true});
const cover={page:1,blocks:blocks('王人','神田哲也（鉄骨）','タテ書き小説ネット Byヒナプロジェクト','http://pdfnovels.net/')};
const notice={page:2,blocks:blocks('注意事項','このＰＤＦファイルは縦書きに変換されています。','【小説タイトル】','王人','【Ｎコード】','Ｎ４５６２Ｏ','【作者名】','神田哲也（鉄骨）','【あらすじ】','あらすじの一部')};
const noticeEnd={page:3,blocks:blocks('あらすじの続き')};
const note={page:4,blocks:[heading('登場人物紹介（ネタバレあり）（前書き）'),...blocks('作者のコメント。')]};
const story={page:5,blocks:[heading('登場人物紹介（ネタバレあり）'),...blocks('http://ncode.syosetu.com/n4562o/','本文は続く。')]};
const afterword={page:6,blocks:[heading('登場人物紹介（ネタバレあり）（後書き）'),...blocks('作者のコメント。')]};
const colophon={page:7,blocks:blocks(
  'ＰＤＦ小説ネット発足にあたって','ＰＤＦ小説ネット（現、タテ書き小説ネット）は…',
  'この小説の詳細については以下のＵＲＬをご覧ください。','http://ncode.syosetu.com/n4562o/','王人','2020年1月2日03時04分発行'
)};
const pages=[cover,notice,noticeEnd,note,story,afterword,colophon];
const settings={enabled:true,webProfile:true};
const result=filterChapterNotes(pages,settings);
assert.deepEqual(readWebCover(cover),{title:'王人',author:'神田哲也（鉄骨）'});
assert.deepEqual(result.pages[0].blocks,cover.blocks.slice(0,2));
assert.deepEqual(result.pages.filter(p=>p.webMatterFiltered).map(p=>p.page),[1,2,3,7]);
assert.deepEqual(result.pages.filter(p=>p.noteFiltered).map(p=>p.page),[4,6]);
assert.equal(result.pages[4],story);
assert.equal(filterChapterNotes(pages,{...settings,enabled:false}).pages,pages);
assert.equal(filterChapterNotes(pages,{...settings,webProfile:false}).pages,pages);

const noNotice={...notice,blocks:blocks('注意事項','架空の物語。')};
assert.equal(filterChapterNotes([cover,noNotice,noticeEnd,note,story],settings).pages[1],noNotice);
const noBoundary=[cover,notice,noticeEnd];
assert.equal(filterChapterNotes(noBoundary,settings).pages[1],notice);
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
