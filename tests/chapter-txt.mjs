import assert from 'node:assert/strict';
import {inflateRawSync} from 'node:zlib';
import {makeChapterTxtZip} from '../site/epub.mjs';
const blocks=[{text:'未标记的开头'},{heading:true,text:'第１話／中文?'},{text:'　本文。'},{text:'次の段落。'},{heading:true,text:'第１話／中文?'},{text:'第二话。'},{heading:true,text:'長'.repeat(150)},{text:'結末。'}];
const archive=await makeChapterTxtZip(blocks);assert.equal(archive.type,'application/zip');
const b=Buffer.from(await archive.arrayBuffer()),files=[];let p=0;
while(b.readUInt32LE(p)===0x04034b50){const len=b.readUInt32LE(p+18),n=b.readUInt16LE(p+26),x=b.readUInt16LE(p+28),start=p+30+n+x,name=b.subarray(p+30,p+30+n).toString(),payload=b.subarray(start,start+len),data=b.readUInt16LE(p+8)===8?inflateRawSync(payload):payload;assert.ok(Buffer.byteLength(name)<255);files.push([name,data.toString()]);p=start+len}
assert.equal(files.length,4);
assert.equal(files[0][1],'正文\n\n未标记的开头\n');
assert.equal(files[1][1],'第１話／中文?\n\n　本文。\n次の段落。\n');
assert.equal(files[2][1],'第１話／中文?\n\n第二话。\n');
assert.notEqual(files[1][0],files[2][0]);
assert.equal(files[3][1],'長'.repeat(150)+'\n\n結末。\n');
assert.throws(()=>makeChapterTxtZip([]));
console.log('PASS: UTF-8 chapter ZIP, identical body, duplicate names, safe long names, pre-heading text');
