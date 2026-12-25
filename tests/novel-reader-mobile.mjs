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
const root=path.resolve(process.env.NOVLINA_STATIC_ROOT||'dist');
const out=path.resolve(process.env.QA_OUT||'qa-output/mobile-reader');
await fs.mkdir(out,{recursive:true});
const server=createServer(async(req,res)=>{
 try{const pathname=new URL(req.url,'http://localhost').pathname,p=path.resolve(root,'.'+pathname);if(!p.startsWith(root+path.sep)){res.writeHead(404).end();return;}
 const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8'}[path.extname(p)]||'application/octet-stream';const data=await fs.readFile(p);res.writeHead(200,{'Content-Type':mime}).end(data)}catch{res.writeHead(404).end()}
});
await new Promise((ok,err)=>{server.once('error',err);server.listen(0,'127.0.0.1',ok)});
const file=(name,buffer,mime='application/epub+zip')=>({name,mimeType:mime,buffer:Buffer.from(buffer)});
const txt='第一话 海风与小镇\n'+Array.from({length:45},(_,i)=>'海风吹过白色的窗帘，远处的灯塔传来鸟鸣。'+(i+1)+'。The quiet harbor and the long walk home.').join('\n\n')+'\n\n第二话 灯塔\n灯塔里的故事测试。';
const preferred=process.env.NOVLINA_FONT_TEST_TTF||'/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
let font=null;try{font=await fs.readFile(preferred)}catch{console.log('SKIP imported font UI fixture (set NOVLINA_FONT_TEST_TTF to a local TTF)')}
let browser;
try{
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH||process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1,reducedMotion:'reduce'});
 const errors=[],external=[],origin='http://127.0.0.1:'+server.address().port;
 context.on('request',r=>{if(!r.url().startsWith(origin)&&!r.url().startsWith('blob:'))external.push(r.url())});
 context.on('page',p=>p.on('pageerror',e=>errors.push(String(e))));
 const page=await context.newPage();
 const open=()=>page.goto(origin+'/novel-reader.html');
 const uploadTxt=()=>page.locator('#book-file').setInputFiles(file('海边小说.txt',txt,'text/plain'));
 await open();await uploadTxt();await page.locator('#workspace').waitFor({state:'visible'});await page.waitForFunction(()=>document.getElementById('font-storage').textContent!=='正在准备本地字体…');
 assert.equal(await page.locator('#mobile-actions #toggle-sidebar').count(),1);assert.equal(await page.locator('#mobile-actions #toggle-settings').count(),1);assert.equal(await page.locator('#mobile-actions #immersive-toggle').count(),1);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 const footer=await page.locator('.reader-foot').boundingBox();assert.ok(footer.y+footer.height<=844.5);
 for(const id of ['toggle-sidebar','toggle-settings','immersive-toggle','page-up','page-down']){const box=await page.locator('#'+id).boundingBox();assert.ok(box.height>=43&&box.width>=40,id+' touch size')}
 // Mobile page controls move within a chapter; they do not silently jump across chapters.
 await page.locator('#page-down').tap();await page.waitForFunction(()=>document.getElementById('reading-scroll').scrollTop>100);
 const down=await page.locator('#reading-scroll').evaluate(el=>el.scrollTop);await page.locator('#page-up').tap();await page.waitForFunction(d=>document.getElementById('reading-scroll').scrollTop<d,down);
 await page.locator('#toggle-sidebar').tap();assert.equal(await page.locator('#sidebar').isVisible(),true);
 await page.locator('#toc-list button').last().tap();assert.equal(await page.locator('#sidebar').isVisible(),false);assert.match(await page.locator('#chapter-content').innerText(),/灯塔里的故事测试/);
 await page.locator('#prev').tap();assert.match(await page.locator('#chapter-content').innerText(),/海风吹过/);
 // Immersive mode has both visible exit and central quick-tap recovery.
 const beforeHeight=(await page.locator('#reading-scroll').boundingBox()).height;
 await page.locator('#immersive-toggle').tap();assert.equal(await page.locator('.reader-foot').isVisible(),false);assert.equal(await page.locator('#exit-immersive').isVisible(),true);
 const area=await page.locator('#reading-scroll').boundingBox();assert.ok(area.height>beforeHeight+100);
 await page.touchscreen.tap(area.x+area.width/2,area.y+area.height/2);await page.locator('.reader-foot').waitFor({state:'visible'});
 await page.locator('#immersive-toggle').tap();await page.locator('#exit-immersive').tap();assert.ok(await page.locator('.reader-foot').isVisible());
 await page.locator('#immersive-toggle').tap();await page.keyboard.press('Escape');assert.ok(await page.locator('.reader-foot').isVisible());
 await page.waitForTimeout(5600);await page.screenshot({path:path.join(out,'mobile-reading.png')});
 await page.locator('#immersive-toggle').tap();await page.screenshot({path:path.join(out,'mobile-immersive.png')});await page.locator('#exit-immersive').tap();
 await page.locator('#toggle-settings').tap();assert.ok(await page.locator('#settings').isVisible());assert.ok(await page.locator('#mobile-scrim').isVisible());
 if(font){
  await page.locator('#font-file').setInputFiles(file('测试字体.ttf',font,'font/ttf'));await page.waitForFunction(()=>document.querySelectorAll('#font-list .font-row').length===1);
  const family=await page.locator('#reading-paper').evaluate(el=>getComputedStyle(el).fontFamily);assert.match(family,/NovlinaFont_[0-9a-f]{64}/);
  assert.ok(await page.evaluate(()=>Array.from(document.fonts).some(f=>f.family.startsWith('NovlinaFont_')&&f.status==='loaded')));
  await page.locator('#font-file').setInputFiles(file('重复.ttf',font,'font/ttf'));await page.waitForFunction(()=>document.getElementById('font-message').textContent.includes('已存在'));
  assert.equal(await page.locator('#font-list .font-row').count(),1);
  await page.locator('#font-file').setInputFiles(file('损坏.ttf',Buffer.alloc(32),'font/ttf'));await page.waitForFunction(()=>document.getElementById('font-message').dataset.kind==='error');
  assert.equal(await page.locator('#font-list .font-row').count(),1);assert.match(await page.locator('#font-message').innerText(),/损坏/);
  await page.locator('[data-size-value="lg"]').tap();assert.equal(await page.locator('body').getAttribute('data-size'),'lg');
  assert.match(await page.locator('#reading-paper').evaluate(el=>getComputedStyle(el).fontFamily),/NovlinaFont_/);
  await page.reload();await uploadTxt();await page.locator('#workspace').waitFor({state:'visible'});await page.waitForFunction(()=>getComputedStyle(document.getElementById('reading-paper')).fontFamily.includes('NovlinaFont_'));
  await page.locator('#toggle-settings').tap();assert.equal(await page.locator('#font-list .font-row').count(),1);assert.match(await page.locator('#font-face').inputValue(),/^custom:/);
  await page.screenshot({path:path.join(out,'mobile-font-settings.png')});
  await page.locator('#font-list button[aria-label^="移除字体"]').tap();await page.waitForFunction(()=>document.querySelectorAll('#font-list .font-row').length===0);
  assert.doesNotMatch(await page.locator('#reading-paper').evaluate(el=>getComputedStyle(el).fontFamily),/NovlinaFont_/);
  await page.reload();await uploadTxt();await page.locator('#workspace').waitFor({state:'visible'});await page.waitForFunction(()=>document.getElementById('font-storage').textContent!=='正在准备本地字体…');
  await page.locator('#toggle-settings').tap();assert.equal(await page.locator('#font-list .font-row').count(),0);
 }
 await page.locator('#close-settings').tap();await page.setViewportSize({width:360,height:780});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.screenshot({path:path.join(out,'mobile-360.png')});
 await page.setViewportSize({width:844,height:390});await page.waitForFunction(()=>document.getElementById('toggle-settings').parentElement.id==='mobile-actions');
 assert.ok(await page.locator('.reader-foot').isVisible());assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 assert.ok((await page.locator('#reading-scroll').boundingBox()).height>=130);
 await page.screenshot({path:path.join(out,'mobile-landscape.png')});
 await page.locator('#book-file').setInputFiles(file('测试.epub',epub()));await page.waitForFunction(()=>document.getElementById('book-title').textContent==='合成小说');assert.match(await page.locator('#chapter-content').innerText(),/第一段中文/);
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log('PASS: real touch viewport 390/360px and horizontal 844x390; one-hand footer, page scroll, chapter/TOC navigation, immersive center tap/explicit exit/Escape, settings sheet, safe local imported font, reload and removal, external TXT and EPUB, no external requests or page errors.');
}finally{await browser?.close();await new Promise(ok=>server.close(ok))}
