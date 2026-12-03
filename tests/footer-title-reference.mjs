import assert from 'node:assert/strict';
import {extractPage,formatDocument,compact} from '../site/core.mjs';
function mock(rows){
 return {getBounds:()=>[0,0,841.89,595.28],toStructuredText(){return {destroy(){},walk(cb){
  for(const [t,x,y,size,w,bold] of rows){cb.beginLine([],w,w?[0,1]:[1,0]);for(const [i,c] of [...t].entries()){const xx=x+(w?0:i*size),yy=y+(w?i*size:0);cb.onChar(c,[xx,yy],{destroy(){},isBold:()=>bold},size,[xx,yy,xx+size,yy,xx,yy+size,xx+size,yy+size])}}
 }}}}
}
const body=['本文。',673.31,111.36,14,1,false];
const footerRow=['55',391.18,538.58,12,0,false];
const ruby=['ほん',688,111.36,7,1,false];
const small=['注',300,300,6,0,false];
const page=extractPage(mock([body,footerRow,ruby,small]),56,{webProfile:true});
assert.equal(page.verifiedPageNumber,'55');assert.equal(page.footer,2);assert.equal(page.rubySmall,2);assert.equal(page.otherSmall,1);
assert.equal(compact(page.blocks.map(x=>x.text).join('')),'本文。');
const wrong=extractPage(mock([body,['54',391.18,538.58,12,0,false]]),56,{webProfile:true});
assert.equal(wrong.footer,0);assert.equal(wrong.suspectPageNumber,'54');assert.ok(wrong.blocks.map(x=>x.text).join('').includes('54'));
const mixed=extractPage(mock([['日付2026',340,538.58,12,0,false]]),4,{direction:'horizontal'});
assert.equal(mixed.footer,0);assert.equal(mixed.blocks.map(x=>x.text).join(''),'日付2026');
const numeric=extractPage(mock([['2026',390,500,14,1,false]]),56,{webProfile:true});
assert.equal(numeric.footer,0);assert.equal(numeric.blocks.map(x=>x.text).join(''),'2026');
const title='５．Ｄａｙ　２－１';
const nonGrid=extractPage(mock([[title,735.68,125.33,14,1,true],['本文。',666.12,111.36,14,1,false],footerRow]),56,{webProfile:true});
assert.ok(!nonGrid.webGrid);assert.equal(nonGrid.blocks[0].heading,true);assert.equal(nonGrid.blocks[0].text,title);
const formatted=formatDocument([nonGrid],{webProfile:true});assert.equal(formatted[0].heading,true);assert.equal(formatted[0].text,title);assert.equal(compact(formatted.map(b=>b.text).join('')),compact(title+'本文。'));
console.log('PASS: whole-row footer safety, exact page sequence, 7pt counts, mismatched number preservation and off-grid title with numeric suffix.');
