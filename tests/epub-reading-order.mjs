// Neutral synthetic blocks and byte sentinels; no document or image fixture is included.
import assert from 'node:assert/strict';
import test from 'node:test';
import {inflateRawSync} from 'node:zlib';
import {makeEpub} from '../site/epub.mjs';

async function inspect(blocks, options) {
  const book = await makeEpub(blocks, options);
  const bytes = Buffer.from(await book.arrayBuffer()), entries = new Map();
  let pos = 0;
  while (bytes.readUInt32LE(pos) === 0x04034b50) {
    const nameSize=bytes.readUInt16LE(pos+26), extra=bytes.readUInt16LE(pos+28);
    const method=bytes.readUInt16LE(pos+8), size=bytes.readUInt32LE(pos+18);
    const name=bytes.toString('utf8',pos+30,pos+30+nameSize), start=pos+30+nameSize+extra;
    let data=bytes.subarray(start,start+size);
    if (method===8) data=inflateRawSync(data); else assert.equal(method,0);
    assert.ok(!entries.has(name),'duplicate ZIP entry '+name);
    entries.set(name, data);
    if (!pos) {assert.equal(name,'mimetype');assert.equal(extra,0);assert.equal(method,0);assert.equal(data.toString(),'application/epub+zip');}
    pos=start+size;
  }
  assert.equal(bytes.readUInt32LE(pos),0x02014b50);
  const read=name=>entries.get('EPUB/'+name).toString('utf8');
  const opf=read('content.opf'), nav=read('nav.xhtml'), ncx=read('toc.ncx');
  const manifest=new Map([...opf.matchAll(/<item id="([^"]+)" href="([^"]+)"/g)].map(m=>[m[1],m[2]]));
  for (const path of manifest.values()) assert.ok(entries.has('EPUB/'+path),'missing manifest entry: '+path);
  const spine=[...opf.matchAll(/<itemref idref="([^"]+)"/g)].map(m=>manifest.get(m[1]));
  assert.ok(spine.every(Boolean));
  assert.deepEqual([...nav.matchAll(/<li><a href="([^"]+)"/g)].map(m=>m[1]),spine);
  assert.deepEqual([...ncx.matchAll(/<content src="([^"]+)"/g)].map(m=>m[1]),spine);
  const sections=spine.map(read);
  const images=sections.flatMap(s=>[...s.matchAll(/<img src="([^"]+)"/g)].map(m=>m[1]));
  for(const im of images) assert.ok(entries.has('EPUB/'+im),'unresolved image: '+im);
  return {entries,opf,ncx,sections,images,labels:sections.map(s=>s.match(/<title>(.*?)<\/title>/su)[1])};
}

const blocks=[
  {page:1,text:'lead'},
  {page:3,text:'Chapter A',heading:true},
  {page:4,text:'before'},
  {page:6,text:'leftright',imageBreaks:[{page:7,offset:4}]},
  {page:9,text:'Chapter B',heading:true},
  {page:10,text:'end'}
];
const im=(page,id,cover=false)=>({page,cover,bytes:Uint8Array.of(id)});

for (const compress of [false,true]) test('Cover goes first without splitting a chapter; illustration order and independent navigation stay intact (compress='+compress+')',async()=>{
  const b=await inspect(blocks,{compress,images:[im(7,70),im(5,50,true),im(2,20)]});
  assert.deepEqual(b.labels,['封面','正文','Chapter A','Chapter B']);
  assert.deepEqual(b.images.map(n=>b.entries.get('EPUB/'+n)[0]),[50,20,70]);
  assert.match(b.sections[1],/lead<\/p>[\s\S]*alt="插图"/);
  assert.match(b.sections[2],/before<\/p>[\s\S]*<p>left<span[^>]*><img [^>]*alt="插图"\/><\/span>right<\/p>/);
  assert.equal((b.opf.match(/properties="cover-image"/g)||[]).length,1);
  const coverHref=b.opf.match(/<item [^>]*href="([^"]+)" [^>]*properties="cover-image"\/>/)[1];
  assert.equal(coverHref,b.images[0]);
});
test('An untagged work has no fabricated cover; inline illustration stays embedded',async()=>{
  const b=await inspect(blocks,{images:[im(7,70)]});
  assert.deepEqual(b.labels,['正文','Chapter A','Chapter B']);assert.equal(b.images.length,1);
  assert.doesNotMatch(b.opf,/properties="cover-image"/);
});
test('Blank title remains a usable publication; empty optional creator omitted',async()=>{
  const b=await inspect([{page:1,text:'X'}],{title:' \t ',author:'   '});
  assert.match(b.opf,/<dc:title>无标题<\/dc:title>/);
  assert.match(b.ncx,/<docTitle><text>无标题<\/text><\/docTitle>/);
  assert.doesNotMatch(b.opf,/<dc:creator>/);
  const known=await inspect([{page:1,text:'Y'}],{title:'A < B',author:'C & D'});
  assert.match(known.opf,/<dc:title>A &lt; B<\/dc:title>/);
  assert.match(known.opf,/<dc:creator>C &amp; D<\/dc:creator>/);
});
test('Reject duplicate cover designation rather than writing conflicting metadata',async()=>{
  await assert.rejects(async()=>makeEpub(blocks,{images:[im(1,10,true),im(2,20,true)]}),/封面/);
});
