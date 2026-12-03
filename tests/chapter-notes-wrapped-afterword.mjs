import assert from 'node:assert/strict';import {filterChapterNotes as run} from '../site/core.mjs';
const opts={webProfile:true},base='題'.repeat(29),suffix='続く題名';
const col=(page,text,x,y1,bold=true,heading=false)=>({page,text,titleBold:bold,heading,orientation:'vertical',box:[x,125.33,x+14,y1]});
const dims={width:841.89,height:595.28};
const wrapped=(n,tail,extra={})=>({page:n,...dims,blocks:[col(n,base,735.68,531.33),col(n,tail,718.67,125.33+14*[...tail].length),col(n,'本文。',610.95,167.33,false)],...extra});
const simple=(n,text,heading=false)=>({page:n,...dims,blocks:[col(n,text,735.68,335.33,heading,heading)]});
const blank=n=>({page:n,...dims,blocks:[],small:0,verifiedPageNumber:String(n-1),footer:1});
const note=wrapped(3,suffix+'（後書き）'),live=wrapped(1,suffix),next=simple(4,'次章',true),body=simple(2,'本文');
let checks=0;const equal=(a,b)=>{assert.equal(a,b);checks++};
for(const middle of [body,blank(2)]){let input=[live,middle,note,next],snap=JSON.stringify(input),r=run(input,opts);equal(r.records.length,1);equal(r.records[0].reason,'verified-wrapped-afterword-pair');equal(r.pages[2].noteFiltered,true);equal(r.pages[0],live);equal(r.pages[1],middle);equal(r.pages[3],next);equal(JSON.stringify(input),snap);equal(run(input,{...opts,enabled:false}).pages,input)}
for(const [input,o] of [
[[wrapped(1,'違う題'),body,note,next],opts],[[live,simple(2,'別章',true),note,next],opts],[[live,{...blank(2),skipped:true},note,next],opts],[[live,{...blank(2),small:1},note,next],opts],[[live,{...blank(2),verifiedPageNumber:'99'},note,next],opts],[[live,body,note,simple(4,'次章')],opts],[[live,body,note,wrapped(4,suffix)],opts],[[live,body,note,{...next,page:5}],opts],[[live,body,note,next],{webProfile:false}],[[live,body,note,next],{...opts,enabled:false}],[[live,body,note,simple(4,'次章（後書き）',true)],opts],[[wrapped(1,suffix),blank(2),blank(3),wrapped(4,suffix+'（後書き）'),simple(5,'次章',true)],opts],[[live,body,{...note,blocks:[note.blocks[0],{...note.blocks[1],titleBold:false},note.blocks[2]]},next],opts]
]){let r=run(input,o);equal(r.records.filter(x=>x.reason==='verified-wrapped-afterword-pair').length,0);equal(r.pages.filter(p=>p.noteFiltered&&p.page===input.at(-2).page).length,0)}
console.log('PASS',checks,'assertions');