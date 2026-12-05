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
