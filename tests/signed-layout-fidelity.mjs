// Neutral, invented typesetting fixtures. No book data or PDF needed.
import assert from 'node:assert/strict';
import {extractPage,formatDocument,compact} from '../site/core.mjs';
const W=841.89,H=595.28;
const v=(s,x=741.35,y=111.36,extra={})=>({s,x,y,w:1,size:14,...extra});
const h=(s,x,y,size=12)=>({s,x,y,w:0,size});
function mock(rows,hidden=[]){
  return {getBounds:()=>[0,0,W,H],toStructuredText(options){return {destroy(){},walk(cb){
    for(const r of [...rows,...(options.includes('clip=no')?hidden:[])]){
      cb.beginLine([],r.w,r.w?[0,1]:[1,0]);let i=0;
      for(const c of r.s){const x=r.x+(r.w?0:i*r.size),y=r.y+(r.w?i*r.size:0);
        cb.onChar(c,[x,y],{isBold:()=>!!r.bold,destroy(){}},r.size,[x,y-r.size*.75,x+r.size*.55,y-r.size*.75,x,y+r.size*.55,x+r.size*.55,y+r.size*.55]);i++;}
    }
  }};}};
}
const legacy={legacy:true,title:'試験'.repeat(17)},settings={webProfile:legacy};
const hdr=h(legacy.title,99.21,68.03),foot=h('5',414.96,538.58);
const sparse=[hdr,foot,v('終局',741.35),v('本文。',695.99)];
const fixed=extractPage(mock(sparse),6,settings);
assert.equal(fixed.orientation,'vertical');assert.deepEqual(fixed.blocks.map(b=>b.text),['終局','本文。']);
assert.equal(extractPage(mock(sparse),6,{...settings,direction:'horizontal'}).orientation,'horizontal');
assert.equal(extractPage(mock([...sparse,h('ABC',550,200)]),6,settings).orientation,'horizontal');
assert.equal(extractPage(mock(sparse),6,{webProfile:false}).orientation,'horizontal');
const overprint=h('5',413.60,540.27,15.4);
const footerPage=(second,expected=6)=>extractPage(mock([foot,second,v('通常の本文。',600)]),expected,{webProfile:true});
assert.equal(footerPage(overprint).verifiedPageNumber,'5');assert.equal(footerPage(overprint).footer,2);
for(const [second,n] of [[{...overprint,s:'6'},6],[{...overprint,x:425},6],[overprint,9]]){
  const p=footerPage(second,n);assert.equal(p.verifiedPageNumber,null);assert.equal(p.footer,0);
}
// Only a full first bold column, adjacent second bold column at the same
// start and clearly separated following body are folded. Preserve raw blocks.
const wraps=[v('見'.repeat(29),735.68,125.33,{bold:true}),v('別章',718.67,125.33,{bold:true}),v('通常の本文。',633.63)];
const dual=extractPage(mock(wraps),11,{webProfile:true}),physical=structuredClone(dual.blocks),formatted=formatDocument([dual],{webProfile:true,indent:false});
assert.equal(formatted.filter(x=>x.heading).length,1);
assert.equal(formatted[0].text,physical[0].text+physical[1].text);assert.deepEqual(formatted[0].source,[0,1]);
assert.deepEqual(dual.blocks,physical);assert.equal(formatted[1].text,physical[2].text);
for(const rows of [[{...wraps[0],s:'見'},wraps[1],wraps[2]],[wraps[0],{...wraps[1],bold:false},wraps[2]],[wraps[0],wraps[1],{...wraps[2],x:695.99}]]){
  const p=extractPage(mock(rows),11,{webProfile:true}),f=formatDocument([p],{webProfile:true});assert.ok(!f.some(b=>b.heading&&b.source.length>1));
}
const title=v('題'.repeat(33),741.35,125.33,{bold:true}),suffix=v('前編',741.35,601.33,{bold:true}),body=v('本文。',673.31);
const got=extractPage(mock([title,suffix,body]),10,{webProfile:true});
assert.equal(compact(got.blocks[0].text),title.s+suffix.s);assert.equal(got.blocks[0].overflowTitle.addedChars,2);
const hidden=extractPage(mock([title,body],[suffix]),10,{webProfile:true});
assert.equal(compact(hidden.blocks[0].text),title.s);assert.equal(hidden.blocks[0].overflowTitle,undefined);
console.log('PASS: signed native vertical sparse text, guarded overprinted folios, wrapped chapter boundaries, clipped-edge title and hidden-content control.');

// A full-width space painted in the last physical cell of a vertical
// column is inside the paragraph when the next column continues it.
const dialogue='「'+'あ'.repeat(27)+'！';
const chapter=v('第一話',741.35,125.33,{bold:true});
const column=v(dialogue,673.31), cell=v('　',673.31,517.36);
const nextColumn=v('次です」',650.63);
const paragraph=(extra=[],next=nextColumn,indent=true)=>{
  const p=extractPage(mock([chapter,column,...extra,next]),12,{webProfile:true});
  const before=structuredClone(p.blocks),f=formatDocument([p],{webProfile:true,indent});
  assert.deepEqual(p.blocks,before);
  return f.slice(1).map(b=>b.text);
};
assert.deepEqual(paragraph([cell]),[dialogue+'　'+nextColumn.s]);
assert.deepEqual(paragraph([cell],nextColumn,false),[dialogue+'　'+nextColumn.s]);
for(const invalid of [[],[cell,cell],[{...cell,x:695.99}],[{...cell,y:531.36}],[{...cell,size:7}],[{...cell,s:' '}]])
  assert.deepEqual(paragraph(invalid),[dialogue+nextColumn.s]);
assert.deepEqual(paragraph([cell],v('別の段落。',627.95)),[dialogue,'別の段落。']);
// Quartz prints one horizontal singleton per character, one cell higher.
const quartzRows=[chapter,column,cell,nextColumn].flatMap(r=>
  Array.from(r.s,(c,i)=>h(c,r.x,r.y+14*i-14,14)));
const quartz=extractPage(mock(quartzRows),12,{webProfile:true});
assert.ok(quartz.quartzGrid);
assert.equal(formatDocument([quartz],{webProfile:true})[1].text,dialogue+'　'+nextColumn.s);
assert.ok(!extractPage(mock(quartzRows),12,{}).blocks.some(b=>b.joinSpace));
const left=extractPage(mock([chapter,{...column,x:83.71},{...cell,x:83.71}]),12,{webProfile:true});
const right=extractPage(mock([{...nextColumn,x:741.35}]),13,{webProfile:true});
assert.equal(formatDocument([left,right],{webProfile:true})[1].text,dialogue+'　'+nextColumn.s);
const newChapter=extractPage(mock([chapter,v('本文。',673.31)]),13,{webProfile:true});
assert.deepEqual(formatDocument([left,newChapter],{webProfile:true}).map(b=>b.text),[chapter.s,dialogue,chapter.s,'本文。']);
console.log('PASS: signed vertical final-cell spacing in joined paragraphs only');
