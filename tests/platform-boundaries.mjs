// All title, author and story strings here are artificial; the only source
// boilerplate is the public platform notice that the parser must match exactly.
import assert from 'node:assert/strict';
import test from 'node:test';
import {extractPage,filterChapterNotes,readWebCover} from '../site/core.mjs';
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
const fixedImprint='ＰＤＦ小説ネット発足にあたってＰＤＦ小説ネット（現、タテ書き小説ネット）は２００７年、ルビ対応の縦書き小説をインターネット上で配布するという目的の基、小説家になろうの子サイトとして誕生しました。ケータイ小説が流行し、最近では横書きの書籍も誕生しており、既存書籍の電子出版など一部を除きインターネット関連＝横書きという考えが定着しようとしています。そんな中、誰もが簡単にＰＤＦ形式の小説を作成、公開できるようにしたのがこのＰＤＦ小説ネットです。インターネット発の縦書き小説を思う存分、堪能してください。';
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
test('Exact R18 Hina imprint only on its measured five-line first-page cover',()=>{
  const rows=['架空の例','仮名','！18禁要素を含みます。本作品は18歳未満の方が閲覧してはいけません！','タテ書き小説ネット[R18指定] Byヒナプロジェクト','http://pdfnovels.net/'];
  const cover={...P(1,...rows),width:841.89,height:595.28};
  [[246.61,20],[354.33,12],[453.54,12],[489.88,10],[510.24,12]].forEach(([y,h],i)=>Object.assign(cover.blocks[i],{orientation:'horizontal',box:[391,y,451,y+h]}));
  assert.deepEqual(readWebCover(cover),{title:rows[0],author:rows[1]});
  assert.deepEqual(run([cover]).pages[0].blocks,cover.blocks.slice(0,2));
  for(const [i,value] of [[2,'架空の注意文。'],[3,'タテ書き小説ネット[R18指定] By別の出版社'],[3,'タテ書き小説ネット[R15指定] Byヒナプロジェクト'],[4,'http://example.invalid/']]){
    const n=structuredClone(cover);n.blocks[i].text=value;assert.equal(readWebCover(n),null);assert.equal(run([n]).pages[0],n);
  }
  for(const n of [{...cover,page:2},P(1,...rows),{...cover,blocks:[...cover.blocks,block('別の一行。')]}])assert.equal(readWebCover(n),null);
  const shifted=structuredClone(cover);shifted.blocks[3].box[1]+=5;assert.equal(readWebCover(shifted),null);
});
test('A two-line publisher title needs independent metadata corroboration, not just any caption',()=>{
  const tail={...P(10,fixedImprint,'この小説の詳細については以下のＵＲＬをご覧ください。','https://ncode.syosetu.com/n1234ab/','仮題甲','仮題乙','2020年1月2日03時04分発行'),webColophonTitle:'仮題甲仮題乙'};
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
  const foreign={...tail,blocks:tail.blocks.map((b,i)=>i===2?block('https://example.invalid/n1234ab/'):b)};
  assert.equal(filterChapterNotes([imageOnly,foreign],{...settings,verifiedCoverTitle:fromOpen.title}).pages[1],foreign);
});

test('One bracketed title must equal the verified printed cover; reserved tags and editable text are not proof',()=>{
  const val='【仮の本】';
  const make=name=>P(2,'注意事項',official.slice(4),'【小説名】',name,'【Ｎコード】','Ｎ１２３４ＡＢ','【作者名】','仮名','【あらすじ】','架空の紹介。');
  const cover=P(1,val,'仮名','ＰＤＦ小説ネット Byウメ研究所','http://pdfnovels.net/');
  const rows=[make(val),titled(3)],filter=(ps,opt={})=>filterChapterNotes(ps,{...settings,...opt});
  assert.ok(filter([cover,...rows]).pages[1].skipped);
  assert.ok(filter(rows,{verifiedCoverTitle:val}).pages[0].skipped);
  assert.equal(filter(rows,{title:val,fileName:val}).pages[0],rows[0]);
  assert.equal(filter(rows,{verifiedCoverTitle:'仮の本'}).pages[0],rows[0]);
  // A real-word prefix and one bracketed suffix can be a title, but the
  // two synopsis fragments stay if the following physical page has no heading.
  const suffix='仮本【青の部】',ordinary=P(3,'これは本文。'),source=make(suffix);
  source.blocks.push(block('二段目の要旨。'));
  const r=filter([source,ordinary],{verifiedCoverTitle:suffix});
  assert.deepEqual(r.pages[0].blocks,source.blocks.slice(-2));assert.equal(r.pages[1],ordinary);
  assert.equal(filter([source,ordinary],{verifiedCoverTitle:'仮本【赤の部】'}).pages[0],source);
  assert.equal(filter([source,ordinary],{title:suffix,fileName:suffix}).pages[0],source);
  for(const text of ['【作者名】','【小説名】','【別】追加','【仮【内】名】','仮【著】【二】','仮【作者名】']){
    const p=make(text);assert.equal(filter([p,titled(3)],{verifiedCoverTitle:text}).pages[0],p);
  }
  const noBreak=filter([make(val),P(3,'残す本文。')],{verifiedCoverTitle:val});
  assert.deepEqual(noBreak.pages[0].blocks,[block('架空の紹介。')]);assert.deepEqual(noBreak.pages[1].blocks,[block('残す本文。')]);
});

// Public imprint boilerplate; title, URL, issue date and coordinates below
// are a neutral generated control. The callback intentionally marks *all*
// glyphs horizontal, though the imprint is physically printed in columns.

const lengths=[15,29,31,30,30,30,31,30,24];
function quartzTail({raised=false,dateSize,boiler=fixedImprint,dy=0,url='https://novel18.syosetu.com/n1234ab/',folio='9',webTail=true}={}){
  let pos=0;const rows=lengths.map((len,i)=>{
    const s=boiler.slice(pos,pos+len);pos+=len;return [s,i===0?304.81:265.13-(i-1)*22.677,i===0?111.33:i===1?111.36:97.36,14,true];
  });
  rows.push(['この小説の詳細については以下のＵＲＬをご覧ください。',425.2,raised?433.70:450.71,12], [url,428.03,raised?445.50:462.51,11],
    ['架空の題',425.2,(raised?470.55:487.56)+dy,12],['2020年1月3日05時24分発行',425.2,raised?498.90:510.24,dateSize??(raised?14:12)],[folio,415,538.58,12]);
  const mock={getBounds:()=>[0,0,841.89,595.28],toStructuredText:()=>({destroy(){},walk(cb){
    for(const [s,x,y,z,column] of rows){cb.beginLine([],0,[1,0]);for(const [j,c] of [...s].entries()){
      const a=x+(column?0:j*z*.55),b=y+(column?j*14:0);
      cb.onChar(c,[a,b],{isBold:()=>false,destroy(){}},z,[a,b-z,a+z*.55,b-z,a,b,a+z*.55,b]);
    }}
  }})};
  return extractPage(mock,10,{webProfile:true,webTail});
}
test('Quartz reprint: restore nine columns plus four bibliographic rows, but removal requires an independently matching title',()=>{
  const p=quartzTail();assert.equal(p.verifiedPageNumber,'9');assert.equal(p.webMixed,true);
  assert.deepEqual(p.blocks.map(b=>b.orientation),[...Array(9).fill('vertical'),...Array(4).fill('horizontal')]);
  assert.equal(p.blocks.slice(0,9).map(b=>b.text).join(''),fixedImprint);
  assert.equal(p.blocks[11].text,'架空の題');
  const filter=opts=>filterChapterNotes([p],{...settings,...opts});
  assert.equal(filter({verifiedCoverTitle:'架空の題'}).pages[0].skipped,true);
  for(const opt of [{},{verifiedCoverTitle:'別の題'},{title:'架空の題'},{verifiedCoverTitle:'架空の題',enabled:false}])assert.equal(filter(opt).pages[0],p);
  for(const opt of [{boiler:fixedImprint.replace('発足','別名')},{boiler:fixedImprint.replace('電子出版','追加本文')},{dy:5},{url:'https://example.invalid/n1234ab/'},{folio:'8'},{webTail:false}])
    assert.equal(quartzTail(opt).webMixed,undefined);
});

test('Quartz raised bibliographic panel must have the matching date size, geometry and imprint',()=>{
  const p=quartzTail({raised:true});
  assert.equal(p.webMixed,true);
  assert.deepEqual(p.blocks.map(b=>b.text),quartzTail().blocks.map(b=>b.text));
  const opts={...settings,verifiedCoverTitle:'架空の題'};
  assert.equal(filterChapterNotes([p],opts).pages[0].webMatterFiltered,true);
  assert.equal(filterChapterNotes([p],settings).pages[0],p);
  assert.equal(filterChapterNotes([p,titled(11)],opts).pages[0],p);
  for(const opt of [{dateSize:12},{dy:17.01},{boiler:fixedImprint.replace('電子出版','追加本文')},{webTail:false}])
    assert.equal(quartzTail({raised:true,...opt}).webMixed,undefined);
  assert.equal(quartzTail({dateSize:14}).webMixed,undefined);
});
