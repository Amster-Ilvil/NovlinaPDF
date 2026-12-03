import assert from 'node:assert/strict';
import {filterChapterNotes} from '../site/core.mjs';
const opts={webProfile:true},base='題'.repeat(29),suffix='続く題名';
const col=(page,text,x,y1,bold=true)=>({page,text,titleBold:bold,orientation:'vertical',box:[x,125.33,x+14,y1]});
const page=(n,tail,extra={})=>({page:n,width:841.89,height:595.28,blocks:[col(n,base,735.68,531.33),col(n,tail,718.67,125.33+14*[...tail].length),col(n,'本文。',610.95,167.33,false)],...extra});
const a=page(4,suffix+'（前書き）'),b=page(5,suffix);const snapshot=JSON.stringify([a,b]);let r=filterChapterNotes([a,b],opts);
assert.equal(r.records.length,1);assert.equal(r.records[0].reason,'verified-wrapped-title-pair');assert.equal(r.records[0].characters,[...a.blocks.map(x=>x.text).join('')].length);assert.ok(r.pages[0].noteFiltered);assert.equal(r.pages[1],b);assert.equal(JSON.stringify([a,b]),snapshot);
for(const [x,y,o] of [[a,page(5,'別の題名'),opts],[a,page(6,suffix),opts],[a,b,{webProfile:false}],[a,b,{...opts,enabled:false}],[page(4,suffix+'（後書き）'),b,opts],[page(4,suffix),b,opts],[{...a,blocks:[a.blocks[0],{...a.blocks[1],titleBold:false},a.blocks[2]]},b,opts],[{...a,blocks:[a.blocks[0],a.blocks[1],{...a.blocks[2],heading:true}]},b,opts],[{...a,blocks:[{...a.blocks[0],box:[735.68,125.33,749.68,420]},...a.blocks.slice(1)]},b,opts],[a,{...b,skipped:true},opts]]){const k=filterChapterNotes([x,y],o);assert.equal(k.records.length,0);assert.equal(k.pages[0],x);assert.equal(k.pages[1],y)}
console.log('PASS 36 assertions');
