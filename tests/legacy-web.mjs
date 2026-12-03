import assert from 'node:assert/strict';
import {identifyWeb,extractPage,compact} from '../site/core.mjs';
function mock(rows,{bounds=[0,0,841.89,595.28]}={}){
 return {getBounds:()=>bounds,toStructuredText:()=>({destroy(){},walk(cb){for(const {text,x,y,size=12,w=0,bold=false} of rows){cb.beginLine([],w,w?[0,1]:[1,0]);for(const [i,c] of [...text].entries()){const xx=x+(w?0:i*size),yy=y+(w?i*size:0);cb.onChar(c,[xx,yy],{isBold:()=>bold,destroy(){}},size,[xx,yy,xx+size,yy,xx,yy+size,xx+size,yy+size])}}}})};
}
const cover=mock([{text:'試験小説',x:300,y:270,size:20},{text:'作者',x:400,y:300},{text:'ＰＤＦ小説ネット',x:300,y:500,size:8},{text:'Ｂyウメ研究所',x:300,y:510,size:8},{text:'http://pdfnovels.net/',x:300,y:520,size:8}]);
const profile=identifyWeb(cover);assert.deepEqual(profile,{legacy:true,title:'試験小説'});
const page=[{text:'試験小説',x:99.21,y:68.03},{text:'通常の本文。',x:741.35,y:111.36,size:14,w:1},{text:'2',x:391.18,y:538.58}];
let r=extractPage(mock(page),3,{webProfile:profile});assert.equal(r.header,4);assert.equal(r.footer,1);assert.equal(compact(r.blocks.map(b=>b.text).join('')),'通常の本文。');assert.ok(r.webGrid);
r=extractPage(mock(page.map((b,i)=>i===0?{...b,text:'別の見出し'}:b)),3,{webProfile:profile});assert.equal(r.header,0);
r=extractPage(mock(page.map((b,i)=>i===0?{...b,y:90}:b)),3,{webProfile:profile});assert.equal(r.header,0);
r=extractPage(mock(page),3,{webProfile:true});assert.equal(r.header,0);
r=extractPage(mock(page),1,{webProfile:profile});assert.equal(r.header,0);
const verticalNumber=extractPage(mock([{text:'8',x:415,y:538.58,w:1,size:14}]),4,{});assert.equal(verticalNumber.footer,0);assert.equal(verticalNumber.blocks[0].text,'8');
assert.equal(identifyWeb(mock([{text:'ＰＤＦ小説ネット http://pdfnovels.net/',x:100,y:500} ])),false);
console.log('PASS: legacy signature, exact running-title/coordinate guards, physical page number, native vertical numeric preservation');