import assert from 'node:assert/strict';
import {inflateRawSync} from 'node:zlib';
import {extractPage,formatDocument} from '../site/core.mjs';
import {makeChapterTxtZip,makeEpub} from '../site/epub.mjs';

async function entries(blob){
  const bytes=Buffer.from(await blob.arrayBuffer()),files=new Map();
  for(let p=0;bytes.readUInt32LE(p)===0x04034b50;){
    const size=bytes.readUInt32LE(p+18),nameLen=bytes.readUInt16LE(p+26);
    const start=p+30+nameLen+bytes.readUInt16LE(p+28),data=bytes.subarray(start,start+size);
    files.set(bytes.toString('utf8',p+30,p+30+nameLen),(bytes.readUInt16LE(p+8)===8?inflateRawSync(data):data).toString('utf8'));p=start+size;
  }
  return files;
}
// Only a complete structural line is a generic heading. Do not promote a
// reference in prose, a quoted title, a separator, or a bare number.
const headings=['第１回','第二幕','第3篇','第〇四編','第１回','第5章','第６話','第七節','第8巻','序章','終章','プロローグ','エピローグ'];
const body=['第１回を読んだ。','「第２幕」','第1回。','◆◇','０１２','あとがき','後書き','物語の第六編。','本文。'];
const rows=headings.flatMap((h,i)=>[h,body[i%body.length]]);
const raw=rows.map((text,i)=>({text,page:1,part:'full',orientation:'horizontal',box:[10,i*14,88,i*14+12],region:[0,0,400,600],damage:[]}));
const out=formatDocument([{page:1,blocks:raw}],{indent:false});
assert.deepEqual(out.filter(x=>x.heading).map(x=>x.text),headings);
assert.deepEqual(out.map(x=>x.text),rows);
for(const compress of [false,true]){
  const epub=await entries(await makeEpub(out,{compress})),zip=await entries(await makeChapterTxtZip(out,{compress}));
  assert.deepEqual([...epub.get('EPUB/nav.xhtml').matchAll(/<li><a href="[^"]+">([^<]*)<\/a><\/li>/g)].map(m=>m[1]),headings);
  assert.equal(zip.size,headings.length);
  for(const [i,h] of headings.entries()){
    assert.ok(zip.get(String(i+1).padStart(3,'0')+'_'+h+'.txt').includes(h+'\n\n'+body[i%body.length]));
    assert.match(epub.get('EPUB/s'+i+'.xhtml'),new RegExp('<h1>'+h+'</h1>'));
  }
}

// A supplementary ideograph occupies one source grid cell but two UTF-16
// code units. An occasional sideways character uses the mixed-grid path.
for(const mixed of [false,true]){
  const glyphs=['𠮷','　','A','　','𩸽','　','\uFFFD','文','\uFFFD'];
  const p={getBounds:()=>[0,0,841.89,595.28],toStructuredText:()=>({destroy(){},walk(cb){
    for(const [i,c] of glyphs.entries()){const w=mixed&&c==='A'?0:1,x=741.35,y=111.36+14*i;
      cb.beginLine([],w,w?[0,1]:[1,0]);cb.onChar(c,[x,y],{isBold:()=>false,destroy(){}},14,[x,y,x+14,y,x,y+14,x+14,y+14]);}
  }})};
  const page=extractPage(p,2,{webProfile:true}),block=page.blocks[0],expected=glyphs.join('');
  assert.equal(block.text,expected);
  assert.equal(Buffer.from(block.text).toString(),expected);
  assert.deepEqual(block.damage.map(d=>d.index),[...expected.matchAll(/\uFFFD/gu)].map(m=>m.index));
  const formatted=formatDocument([page],{webProfile:true,indent:false});
  assert.equal(formatted.map(b=>b.text).join(''),expected);
  const epub=await entries(await makeEpub(formatted)),zip=await entries(await makeChapterTxtZip(formatted));
  assert.ok(epub.get('EPUB/s0.xhtml').includes('<p>'+expected+'</p>'));assert.ok([...zip.values()][0].includes(expected));
}
console.log('PASS: exact ordinal heading boundaries in reader/EPUB/chapter TXT; duplicate titles, prose negatives; supplementary grid characters and damage coordinates before/after spaces.');

// Flattened Quartz titles have no bold flag. Only their proven title column
// may read the contiguous off-paper suffix; never recover adjacent prose.
{
  const title='東'.repeat(36),suffix='方（前書き）';
  const pdf=(start=111.33,gap=0)=>({getBounds:()=>[0,0,841.89,595.28],
    toStructuredText:opts=>({destroy(){},walk(cb){const emit=(c,x,y)=>{cb.beginLine([],0,[1,0]);cb.onChar(c,[x,y],{isBold:()=>false,destroy(){}},14,[x,y,x+14,y,x,y+14,x+14,y+14])};
      [...title+(opts.includes('clip=no')?suffix:'')].forEach((c,i)=>emit(c,741.35,start+14*i+(i>=36?gap:0)));
      for(const [i,c] of [...'物語が続く。'].entries())emit(c,673.31,97.36+14*i);
      if(opts.includes('clip=no'))emit('外',673.31,97.36+14*40);
    }})});
  const good=extractPage(pdf(),33,{webProfile:true});
  assert.equal(good.blocks[0].text,title+suffix);
  assert.equal(good.blocks[0].overflowTitle.source,'same-quartz-title-column-clip-no');
  assert.ok(!good.blocks.some(b=>b.text.includes('外')));
  assert.equal(extractPage(pdf(111.36),33,{webProfile:true}).blocks[0].overflowTitle,undefined);
  assert.equal(extractPage(pdf(111.33,70),33,{webProfile:true}).blocks[0].overflowTitle,undefined);
}
