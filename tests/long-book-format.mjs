// No private PDF or book text. Exercise the actual post-extraction entry point.
import assert from 'node:assert/strict';
import {formatDocument} from '../site/core.mjs';
const pageCount=4096,columns=32;
const pages=Array.from({length:pageCount},(_,i)=>{
  const page=i+2;
  return {page,webGrid:true,blocks:Array.from({length:columns},(_,j)=>({
    page,part:'full',orientation:'vertical',box:[741.35-j*22.68,111.36,755.35-j*22.68,139.36],
    region:[0,0,841.89,595.28],text:j===0?'試験章'+page:'行'+page+'・'+j+'。',heading:j===0,leading:''
  }))};
});
// Non-web runs before and after verify global source offsets as well as content.
const part=(page,text)=>({page,webMixed:true,blocks:[{page,text,orientation:'horizontal'}]});
pages.unshift(part(1,'前。'));pages.push(part(pageCount+2,'後。'));
const out=formatDocument(pages,{webProfile:true,indent:false});
const raw=pages.flatMap(p=>p.blocks);
assert.equal(out.length,2+pageCount*columns);
for(const [i,b] of out.entries()){
  assert.equal(b.text,raw[i].text);assert.equal(b.page,raw[i].page);
  assert.equal(b.source.length,1);assert.equal(b.source[0],i);
  assert.equal(!!b.heading,!!raw[i].heading);
}
console.log('PASS: 131072-block web run, both mixed transitions, every source index, heading, page, and exact text');
