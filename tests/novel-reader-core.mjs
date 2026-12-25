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

const C='<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/book.opf"/></rootfiles></container>';
const wrap=(body,title='同名章')=>'<html xmlns="http://www.w3.org/1999/xhtml"><head><title>'+title+'</title></head><body>'+body+'</body></html>';
const chapters=[
  ['OEBPS/ch/episode2.xhtml',wrap('<h2 id="top">同名章</h2><p>第一段中文<br/>第二行。</p><div id="section"><p>清晨<ruby>漢<rt>かん</rt></ruby>字。<a href="https://example.invalid">链接文字</a></p><p></p><p><img src="https://example.invalid/x.png" onerror="window.pwned=1" alt="示意图"/></p><script>window.pwned=1</script><style>body{background:url(https://example.invalid/z.png)}</style><svg xmlns="http://www.w3.org/2000/svg"><script>window.pwned=2</script><image href="https://example.invalid/y.png"/></svg><p onclick="window.pwned=3">末段。</p></div>')],
  ['OEBPS/ch/episode1.xhtml',wrap('<h2 id="top">同名章</h2><p>第二章文字。</p>')],
  ['OEBPS/ch/episode3.xhtml',wrap('<p>未收录目录但是保留正文。</p>','未收录目录')]
];
const manifest='<item id="a" href="ch/episode2.xhtml" media-type="application/xhtml+xml"/><item id="b" href="ch/episode1.xhtml" media-type="application/xhtml+xml"/><item id="c" href="ch/episode3.xhtml" media-type="application/xhtml+xml"/><item id="nav" href="nav/toc.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>';
const opf=(m=manifest,spine='<itemref idref="a"/><itemref idref="b"/><itemref idref="c"/>')=>'<package xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>合成小说</dc:title><dc:creator>测试作者</dc:creator></metadata><manifest>'+m+'</manifest><spine toc="ncx">'+spine+'</spine></package>';
const nav='<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="../ch/episode2.xhtml#top">同名章</a><ol><li><a href="../ch/episode2.xhtml#section">小节</a></li></ol></li><li><a href="../ch/episode1.xhtml#top">同名章</a></li><li><a href="https://example.invalid">坏链接</a></li></ol></nav></body></html>';
const ncx='<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><navMap><navPoint id="a"><navLabel><text>NCX 同名</text></navLabel><content src="ch/episode2.xhtml#top"/><navPoint id="b"><navLabel><text>NCX 小节</text></navLabel><content src="ch/episode1.xhtml#top"/></navPoint></navPoint></navMap></ncx>';
const epub=(m=opf(),extra=[],navContent=nav)=>zip([['mimetype','application/epub+zip'],['META-INF/container.xml',C],['OEBPS/book.opf',m],['OEBPS/nav/toc.xhtml',navContent],['OEBPS/toc.ncx',ncx],...chapters,...extra]);
const root=path.resolve(process.env.NOVLINA_STATIC_ROOT||'site');
const server=createServer(async(req,res)=>{
  try{
    if(req.url==='/'){res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'}).end('<!doctype html><title>小说阅读测试</title><main id="reader"></main>');return;}
    const p=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
    if(!p.startsWith(root+path.sep)){res.writeHead(404).end();return;}
    const data=await fs.readFile(p);res.writeHead(200,{'Content-Type':'text/javascript'}).end(data);
  }catch{res.writeHead(404).end();}
});
await new Promise((ok,err)=>{server.once('error',err);server.listen(0,'127.0.0.1',ok);});
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
  const context=await browser.newContext(),page=await context.newPage(),external=[];
  await page.route('https://example.invalid/**',route=>{external.push(route.request().url());return route.abort();});
  await page.goto('http://127.0.0.1:'+server.address().port);
  const read=(name,bytes)=>page.evaluate(async({name,bytes})=>{
    const {openNovelBook,renderNovelChapter}=await import('/novel-reader-core.mjs');
    try{
      const b=await openNovelBook(new File([Uint8Array.from(bytes)],name));
      renderNovelChapter(b.chapters[0],document.querySelector('#reader'));
      return {book:b,rendered:document.querySelector('#reader').textContent,blockCount:document.querySelector('#reader').children.length,ruby:document.querySelector('ruby')?.textContent||null,scriptCount:document.querySelectorAll('#reader script,#reader style,#reader img,#reader iframe,#reader svg,#reader a[href]').length,pwned:window.pwned||null};
    }catch(e){return {error:e.message};}
  },{name,bytes:[...bytes]});
  const bytes=epub(),first=await read('原始.epub',bytes);
  assert.ok(first.book,JSON.stringify(first));const b=first.book;
  assert.equal(b.title,'合成小说');assert.equal(b.author,'测试作者');
  assert.deepEqual(b.chapters.map(c=>c.source),['OEBPS/ch/episode2.xhtml','OEBPS/ch/episode1.xhtml','OEBPS/ch/episode3.xhtml']);
  assert.equal(b.chapters[0].title,b.chapters[1].title);
  assert.deepEqual(b.toc.map(t=>[t.title,t.chapterIndex,t.anchor,t.depth]),[['同名章',0,'top',0],['小节',0,'section',1],['同名章',1,'top',0],['未收录目录',2,null,0]]);
  assert.equal(b.chapters[0].blocks.filter(x=>x.type==='blank').length,1);
  assert.ok(first.rendered.includes('第一段中文\n第二行。'));assert.ok(first.rendered.includes('末段。'));assert.ok(first.rendered.includes('〔插图：示意图〕'));assert.equal(first.ruby,'漢かん');
  assert.equal(first.scriptCount,0);assert.equal(first.pwned,null);assert.equal(first.blockCount,b.chapters[0].blocks.length);assert.equal(external.length,0);
  const renamed=await read('改名.epub',bytes);assert.equal(renamed.book.id,b.id);
  const fallback=await read('NCX.epub',epub(opf(),[],'<html xmlns="http://www.w3.org/1999/xhtml"><body/></html>'));
  assert.deepEqual(fallback.book.toc.slice(0,2).map(t=>[t.title,t.chapterIndex,t.depth]),[['NCX 同名',0,0],['NCX 小节',1,1]]);
  assert.match((await read('加密.epub',epub(opf(),[['META-INF/encryption.xml','x']]))).error,/加密|DRM/);
  assert.match((await read('遍历.epub',epub(opf(),[['../evil','x']]))).error,/路径/);
  assert.match((await read('断档.epub',epub(opf(manifest,'<itemref idref="missing"/>')))).error,/引用/);
  assert.match((await read('外网.epub',epub(opf(manifest.replace('ch/episode2.xhtml','https://example.invalid/evil.xhtml'))))).error,/引用/);
  assert.match((await read('截断.epub',bytes.subarray(0,bytes.length-2))).error,/目录|损坏/);
  assert.match((await read('空.txt',Buffer.from(' \r\n'))).error,/正文/);
  assert.match((await read('坏.txt',Buffer.from([255,254,0,65]))).error,/UTF-8/);
  assert.match((await read('坏2.txt',Buffer.from([0,65]))).error,/二进制/);
  const utf=Buffer.from('\uFEFF序章\r\n第一段\r\n\r\n第１話同名\r\n原日文です。\r\n第１話同名\r\n第二段\r\n');
  const txt=await read('文件名.txt',utf);
  assert.equal(txt.book.title,'文件名');assert.deepEqual(txt.book.chapters.map(c=>c.title),['序章','第１話同名','第１話同名']);
  assert.equal(txt.book.chapters.flatMap(c=>c.blocks.map(b=>b.text)).join('\n'),utf.toString().replace(/^\uFEFF/u,'').replace(/\r\n/gu,'\n'));
  const large='第一段无标题\n'+('长文本甲乙丙丁'.repeat(1000)+'\n').repeat(40)+'尾部保留';
  const long=await read('长书.txt',Buffer.from(large));
  assert.ok(long.book.chapters.length>1);assert.equal(long.book.chapters.flatMap(c=>c.blocks.map(b=>b.text)).join('\n'),large);
  // Cross-page handoff transaction is same-origin, randomly identified and one-shot.
  const token=await page.evaluate(async bytes=>{
    const {saveNovelHandoff}=await import('/novel-reader-core.mjs');
    return saveNovelHandoff(new Blob([Uint8Array.from(bytes)],{type:'application/epub+zip'}),{name:'交接.epub'});
  },[...bytes]);
  assert.match(token,/^[0-9a-f]{32}$/u);
  const secondPage=await context.newPage();await secondPage.goto('http://127.0.0.1:'+server.address().port);
  const received=await secondPage.evaluate(async token=>{
    const {consumeNovelHandoff,openNovelBook}=await import('/novel-reader-core.mjs');
    const file=await consumeNovelHandoff(token);const book=await openNovelBook(file);
    try{await consumeNovelHandoff(token);return {error:'token reused'};}catch(e){return {name:file.name,id:book.id,reuse:e.message};}
  },token);
  assert.equal(received.name,'交接.epub');assert.equal(received.id,b.id);assert.match(received.reuse,/已读取|不存在/);
  await page.waitForTimeout(100);assert.equal(external.length,0);
  console.log('PASS: real Chromium, EPUB OPF/spine order, nav/NCX nesting, repeated titles, anchors, omitted nav entries, safe paragraphs/ruby, hostile archived markup and outside requests blocked, malformed/DRM/traversal/invalid UTF-8, TXT BOM/CRLF/duplicate titles/long paragraph preservation, stable fingerprint, same-origin one-shot handoff.');
}finally{await browser?.close();await new Promise(ok=>server.close(ok));}

