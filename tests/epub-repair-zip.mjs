import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createServer} from 'node:http';
import {deflateRawSync} from 'node:zlib';
import {chromium} from 'playwright-core';

// Real ZIP files, including DEFLATE, CRCs and local/central file headers.
const crcTable=Uint32Array.from({length:256},(_,i)=>{for(let j=0;j<8;j++)i=(i>>>1)^((i&1)?0xedb88320:0);return i>>>0});
function crc(a){let n=-1;for(const c of a)n=crcTable[(n^c)&255]^(n>>>8);return (n^-1)>>>0;}
function zip(entries,{compress=true}={}){
  const locals=[],centrals=[];let off=0;
  for(const [name,data,options={}] of entries){
    const n=Buffer.from(name),b=Buffer.from(data),method=compress&&b.length?8:0,p=method?deflateRawSync(b):b,c=crc(b);
    const l=Buffer.alloc(30),d=Buffer.alloc(46);
    const size=options.size??b.length,checksum=options.crc??c;
    l.writeUInt32LE(0x04034b50);l.writeUInt16LE(20,4);l.writeUInt16LE(0x800,6);l.writeUInt16LE(method,8);l.writeUInt32LE(checksum,14);l.writeUInt32LE(p.length,18);l.writeUInt32LE(size,22);l.writeUInt16LE(n.length,26);
    d.writeUInt32LE(0x02014b50);d.writeUInt16LE(0x314,4);d.writeUInt16LE(20,6);d.writeUInt16LE(0x800,8);d.writeUInt16LE(method,10);d.writeUInt32LE(checksum,16);d.writeUInt32LE(p.length,20);d.writeUInt32LE(size,24);d.writeUInt16LE(n.length,28);d.writeUInt32LE(options.attrs??0,38);d.writeUInt32LE(off,42);
    locals.push(l,n,p);centrals.push(d,n);off+=l.length+n.length+p.length;
  }
  const cd=Buffer.concat(centrals),end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(cd.length,12);end.writeUInt32LE(off,16);
  return Buffer.concat([...locals,cd,end]);
}
const epub=(body,title)=>zip([
  ['mimetype','application/epub+zip'],
  ['META-INF/container.xml','<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>'],
  ['OEBPS/content.opf','<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="book"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="book">urn:zip-test</dc:identifier><dc:title>合成测试</dc:title></metadata><manifest><item id="c1" href="episode1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>'],
  ['OEBPS/episode1.xhtml','<html xmlns="http://www.w3.org/1999/xhtml"><head><title>'+title+'</title></head><body><h1>'+title+'</h1>'+body+'</body></html>']
],{compress:false});
const donor=epub('<p lang="zh">一段中文。</p><p lang="ja">これは本文です。</p><p lang="zh">第二段中文。</p><p lang="ja">二つ目の文です。</p>','第1话　春天');
const target=epub('<p id="E001-P0001">一段中文。</p><p id="E001-P0002">【缺口：E001-P0002】</p>','第1话　〔标题缺口 E001-TITLE〕');
const donorZh=epub('<p>一段中文。</p><p>第二段中文。</p>','第1话　春天');
const jp=epub('<p>これは日本語です。</p><p>これも日本語です。</p>','春の日');
const list='正文缺口\n第一话\tE001-P0002\t正文缺口\n第一话\tE001-TITLE\t标题缺口\n';
const root=path.resolve(process.env.NOVLINA_STATIC_ROOT||'site');
const server=createServer(async(req,res)=>{
  try{
    if(req.url==='/'){res.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><title>ZIP tests</title>');return;}
    const p=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
    if(!p.startsWith(root+path.sep)){res.writeHead(404).end();return;}
    res.writeHead(200,{'Content-Type':'text/javascript'}).end(await fs.readFile(p));
  }catch{res.writeHead(404).end();}
});
await new Promise((ok,err)=>{server.once('error',err);server.listen(0,'127.0.0.1',ok);});
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
  const page=await browser.newPage();await page.goto('http://127.0.0.1:'+server.address().port);
  const scan=bytes=>page.evaluate(async bytes=>{
    const {scanRepairZip}=await import('/epub-repair-zip.mjs');
    try{
      const r=await scanRepairZip(new File([Uint8Array.from(bytes)],'测试.zip'));
      return {entries:r.entries.map(e=>({path:e.path,kind:e.kind,hints:e.roleHints})),suggestions:Object.fromEntries(Object.entries(r.suggestions).map(([k,v])=>[k,v?.path??null])),conflicts:Object.fromEntries(Object.entries(r.conflicts).map(([k,v])=>[k,v.map(e=>e.path)])),warnings:r.warnings};
    }catch(e){return {error:e.message};}
  },[...bytes]);
  const archive=zip([['小说資料/',''],['小说資料/原始中日.epub',donor],['小说資料/純中文.epub',target],['小说資料/缺口清单.txt',list],['小说資料/术语.json','{"春":"春"}'],['小说資料/正文.txt','普通正文'],['__MACOSX/._原始中日.epub','ignore'],['.DS_Store','ignore']]);
  const result=await scan(archive);
  assert.equal(result.entries.length,3,JSON.stringify(result));assert.equal(result.suggestions.donor,'小说資料/原始中日.epub');assert.equal(result.suggestions.target,'小说資料/純中文.epub');assert.equal(result.suggestions.gapList,'小说資料/缺口清单.txt');
  const flow=await page.evaluate(async bytes=>{
    const {scanRepairZip}=await import('/epub-repair-zip.mjs');
    const {prepareBackfill}=await import('/epub-repair-core.mjs');
    const r=await scanRepairZip(new File([Uint8Array.from(bytes)],'测试.zip'));
    const p=await prepareBackfill(await r.suggestions.donor.file.arrayBuffer(),await r.suggestions.target.file.arrayBuffer(),await r.suggestions.gapList.file.text(),{mode:'checklist'});
    return p.items.map(i=>[i.id,i.state,i.text]);
  },[...archive]);
  assert.deepEqual(flow.map(x=>x.slice(0,2)),[['E001-TITLE','title'],['E001-P0002','replace-placeholder']]);assert.match(flow[0][2],/春天/);assert.equal(flow[1][2],'第二段中文。');
  const generic=await scan(zip([['A.epub',donor],['B.epub',target]]));assert.equal(generic.suggestions.donor,'A.epub');assert.equal(generic.suggestions.target,'B.epub');
  const ambiguity=await scan(zip([['A.epub',donorZh],['B.epub',target]]));assert.equal(ambiguity.suggestions.donor,null);assert.equal(ambiguity.suggestions.target,null);assert.equal(ambiguity.conflicts.donor.length,2);
  const duplicates=await scan(zip([['甲/原件.epub',donor],['乙/原件.epub',donor],['纯中文.epub',target]]));assert.equal(duplicates.suggestions.donor,null);assert.equal(duplicates.conflicts.donor.length,2);assert.equal(duplicates.suggestions.target,'纯中文.epub');
  const japanese=await scan(zip([['純日本語.epub',jp],['纯中文.epub',target]]));assert.equal(japanese.suggestions.donor,null);assert.match(japanese.warnings.join(' '),/纯日文/);
  const bad=await scan(zip([['坏.epub','not epub'],['纯中文.epub',target]]));assert.match(bad.warnings.join(' '),/坏.epub/);
  const missing=await scan(zip([['说明.txt','unrelated']]));assert.match(missing.warnings.join(' '),/未识别到/);
  assert.match((await scan(zip([['../escape.txt','a']]))).error,/不安全/);
  assert.match((await scan(zip([['a\\b.txt','a']]))).error,/不安全/);
  assert.match((await scan(zip([['X.txt','a'],['x.txt','b']]))).error,/重复路径/);
  assert.match((await scan(zip([['a','x'],['a/b.txt','x']]))).error,/路径冲突/);
  assert.match((await scan(zip([['link.txt','x',{attrs:0xa0000000}]]))).error,/符号链接/);
  assert.match((await scan(zip([['x.txt','123456',{size:1}]]))).error,/实际解压/);
  assert.match((await scan(zip([['x.txt','a',{size:100*1024*1024}]]))).error,/大小/);
  assert.match((await scan(zip([['x.txt','a',{crc:1234}]]))).error,/校验失败/);
  assert.match((await scan(zip([['a.txt','a',{size:96*1024*1024}],['b.txt','b',{size:96*1024*1024}],['c.txt','c',{size:1}]]))).error,/总量/);
  const tooBigList=await scan(zip([['缺口清单.txt',Buffer.alloc(2*1024*1024+1,97)],['A.epub',donor],['B.epub',target]]));assert.match(tooBigList.warnings.join(' '),/超过 2 MiB/);
  assert.match((await scan(archive.subarray(0,-4))).error,/损坏/);
  console.log('PASS: ZIP import real Chromium; DEFLATE and stored, nested CJK paths, Mac metadata, EPUB/title+body backfill, optional and ambiguous roles, malformed and traversal/duplicate/symlink/size/CRC rejection.');
}finally{await browser?.close();await new Promise(ok=>server.close(ok));}

