import assert from 'node:assert/strict';
import {extractPage,formatDocument,compact} from '../site/core.mjs';
// A generated heading exceeds the paper edge; a normal extraction exposes only
// the prefix, while clip=no contains the original same-column suffix.
const prefix='Ｓａｍｐｌｅ０１「'+ '題'.repeat(25),suffix='続き」',full=prefix+suffix;
function mock({badPrefix=false,wrongFont=false,offColumn=false}={}){
  return {getBounds:()=>[0,0,841.89,595.28],toStructuredText(opts){const unclip=opts.includes('clip=no');return {destroy(){},walk(cb){
    const add=(text,x,y,bold)=>{cb.beginLine([],1,[0,1]);for(const [i,c] of [...text].entries()){const t=y+i*14;cb.onChar(c,[x,t],{isBold:()=>bold,destroy(){}},14,[x,t,x+14,t,x,t+14,x+14,t+14])}};
    add(unclip&&badPrefix?'誤'+prefix.slice(1):prefix,741.35,125.33,true);
    if(unclip)add(suffix,offColumn?718.67:741.35,125.33+prefix.length*14,!wrongFont);
    add('通常の本文。',673.31,111.36,false);
  }}}}
}
const p=extractPage(mock(),1,{webProfile:true});assert.ok(p.webGrid);assert.ok(p.blocks[0].heading);assert.equal(p.blocks[0].text,full);assert.equal(p.blocks[0].overflowTitle.addedChars,suffix.length);assert.equal(p.blocks[1].text,'通常の本文。');
for(const bad of [{badPrefix:true},{wrongFont:true},{offColumn:true}]){const q=extractPage(mock(bad),1,{webProfile:true});assert.equal(q.blocks[0].text,prefix);assert.ok(!q.blocks[0].overflowTitle)}
const q=extractPage(mock(),1,{webProfile:false});assert.ok(!q.blocks[0].overflowTitle);
const formatted=formatDocument([p],{webProfile:true});assert.equal(compact(formatted.map(b=>b.text).join('')),compact(full+'通常の本文。'));
console.log('PASS: complete clipped title, exact prefix, same bold column, ordinary content unchanged, generic mode guarded.');
