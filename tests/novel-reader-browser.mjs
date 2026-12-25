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
const out=path.resolve(process.env.QA_OUT||'qa-output');
await fs.mkdir(out,{recursive:true});
const server=createServer(async(req,res)=>{
  try{
    const pathname=new URL(req.url,'http://localhost').pathname,p=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
    if(!p.startsWith(root+path.sep)){res.writeHead(404).end();return;}
    const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.wasm':'application/wasm'}[path.extname(p)]||'application/octet-stream';
    const bytes=await fs.readFile(p);res.writeHead(200,{'Content-Type':mime}).end(bytes);
  }catch{res.writeHead(404).end();}
});
await new Promise((ok,err)=>{server.once('error',err);server.listen(0,'127.0.0.1',ok);});
const pdf=streams=>{const objs=['<< /Type /Catalog /Pages 2 0 R >>','','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'],ids=[];for(const s of streams){const n=objs.length+1;ids.push(n);objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 420] /Resources << /Font << /F1 3 0 R >> >> /Contents '+(n+1)+' 0 R >>','<< /Length '+Buffer.byteLength(s)+' >>\nstream\n'+s+'\nendstream')}objs[1]='<< /Type /Pages /Count '+ids.length+' /Kids ['+ids.map(i=>i+' 0 R').join(' ')+'] >>';let str='%PDF-1.4\n',off=[0];for(let i=0;i<objs.length;i++){off.push(Buffer.byteLength(str));str+=(i+1)+' 0 obj\n'+objs[i]+'\nendobj\n'}const x=Buffer.byteLength(str);str+='xref\n0 '+off.length+'\n0000000000 65535 f \n'+off.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+off.length+' /Root 1 0 R >>\nstartxref\n'+x+'\n%%EOF\n';return Buffer.from(str)};
const simpleEpub=(body,title)=>zip([
 ['mimetype','application/epub+zip'],['META-INF/container.xml','<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>'],
 ['OEBPS/content.opf','<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="book"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="book">urn:test</dc:identifier><dc:title>回填测试</dc:title></metadata><manifest><item id="c1" href="episode1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c1"/></spine></package>'],
 ['OEBPS/episode1.xhtml',wrap('<h1>'+title+'</h1>'+body,title)]
],{compress:false});
const donor=simpleEpub('<p lang="zh">一段中文。</p><p lang="ja">これは本文です。</p><p lang="zh">第二段中文。</p><p lang="ja">二つ目の文です。</p>','第1话　春天');
const target=simpleEpub('<p id="E001-P0001">一段中文。</p><p id="E001-P0002">【缺口：E001-P0002】</p>','第1话　〔标题缺口 E001-TITLE〕');
const checklist='正文缺口\n第一话\tE001-P0002\t正文缺口\n第一话\tE001-TITLE\t标题缺口\n';
const file=(name,buffer,mime='application/epub+zip')=>({name,mimeType:mime,buffer:Buffer.from(buffer)});
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
  const context=await browser.newContext({viewport:{width:1280,height:900},acceptDownloads:true});
  const errors=[],external=[];context.on('page',p=>p.on('pageerror',e=>errors.push(String(e))));
  const origin='http://127.0.0.1:'+server.address().port;context.on('request',r=>{if(!r.url().startsWith(origin)&&!r.url().startsWith('blob:')&&!r.url().startsWith('data:'))external.push(r.url())});
  const page=await context.newPage();
  await page.goto(origin+'/novel-reader.html');
  await page.screenshot({path:path.join(out,'reader-welcome.png')});
  await page.locator('#book-file').setInputFiles(file('测试.epub',epub()));
  await page.locator('#workspace').waitFor({state:'visible'});
  assert.match(await page.locator('#book-title').innerText(),/合成小说/);
  assert.equal(await page.locator('#toc-list button').count(),4);assert.match(await page.locator('#chapter-content').innerText(),/第一段中文/);
  assert.equal(await page.locator('#chapter-content script,#chapter-content img,#chapter-content svg,#chapter-content a[href]').count(),0);
  await page.locator('#toc-list button').nth(2).click();assert.match(await page.locator('#chapter-content').innerText(),/第二章文字/);
  await page.locator('#prev').click();assert.match(await page.locator('#chapter-content').innerText(),/第一段中文/);
  await page.locator('#tab-search').click();await page.locator('#search-input').fill('未收录目录');
  await page.locator('#search-form button').click();await page.locator('#search-results button').first().waitFor();
  await page.locator('#search-results button').first().click();assert.match(await page.locator('#chapter-content').innerText(),/未收录目录但是保留正文/);
  await page.locator('#bookmark-current').click();await page.locator('#tab-bookmarks').click();assert.equal(await page.locator('#bookmark-list .bookmark-row').count(),1);
  await page.locator('#toggle-settings').click();await page.locator('[data-theme-value="dark"]').click();assert.equal(await page.locator('body').getAttribute('data-theme'),'dark');
  await page.locator('[data-size-value="xl"]').click();assert.equal(await page.locator('body').getAttribute('data-size'),'xl');
  await page.locator('[data-spacing-value="loose"]').click();await page.locator('[data-width-value="wide"]').click();await page.locator('#font-face').selectOption('sans');
  await page.screenshot({path:path.join(out,'reader-dark.png')});
  await page.reload();await page.locator('#book-file').setInputFiles(file('另名.epub',epub()));await page.locator('#workspace').waitFor({state:'visible'});
  assert.match(await page.locator('#chapter-content').innerText(),/未收录目录但是保留正文/);assert.equal(await page.locator('body').getAttribute('data-theme'),'dark');await page.locator('#tab-bookmarks').click();assert.equal(await page.locator('#bookmark-list .bookmark-row').count(),1);
  await page.locator('#toggle-settings').click();await page.locator('#reset-settings').click();await page.locator('#close-settings').click();
  const novel='第一话 晴朗的早晨\n'+Array.from({length:38},(_,i)=>'微风穿过窗户，阳光落在桌面。第 '+(i+1)+' 段，清晨的街道传来脚步声。').join('\n\n')+'\n\n第二话 夜晚的星空\n最后的故事。';
  await page.locator('#book-file').setInputFiles(file('清晨与星空.txt',novel,'text/plain'));await page.waitForFunction(()=>document.getElementById('book-title').textContent==='清晨与星空');
  await page.locator('#reading-scroll').evaluate(el=>el.scrollTop=el.scrollHeight*0.35);await page.waitForTimeout(450);const saved=await page.locator('#reading-scroll').evaluate(el=>el.scrollTop);
  await page.screenshot({path:path.join(out,'reader-paper.png')});
  await page.reload();await page.locator('#book-file').setInputFiles(file('清晨与星空.txt',novel,'text/plain'));await page.locator('#workspace').waitFor({state:'visible'});
  await page.waitForFunction(()=>document.getElementById('reading-scroll').scrollTop>0);
  const restored=await page.locator('#reading-scroll').evaluate(el=>el.scrollTop);assert.ok(Math.abs(restored-saved)<100,'reading position restored');
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:path.join(out,'reader-mobile.png')});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.locator('#toggle-sidebar').click();assert.equal(await page.locator('#sidebar').isVisible(),true);await page.locator('#toc-list button').last().click();assert.equal(await page.locator('#sidebar').isVisible(),false);
  await page.setViewportSize({width:1280,height:900});
  // Real EPUB backfill output -> direct reader, while original output downloads remain available.
  await page.goto(origin+'/epub-repair.html');
  await page.locator('#donor').setInputFiles(file('对照.epub',donor));await page.locator('#target').setInputFiles(file('重译.epub',target));await page.locator('#gap-list').setInputFiles(file('缺口.txt',checklist,'text/plain'));
  await page.locator('#scan').click();await page.locator('#prepare:enabled').waitFor();await page.locator('#prepare').click();await page.locator('#epub-download').waitFor({state:'visible'});
  const [backfillTab]=await Promise.all([context.waitForEvent('page'),page.locator('#read-result').click()]);await backfillTab.locator('#workspace').waitFor({state:'visible'});
  assert.match(await backfillTab.locator('#chapter-content').innerText(),/春天/);assert.match(await backfillTab.locator('#chapter-content').innerText(),/第二段中文/);assert.ok(await page.locator('#epub-download').isVisible());
  await backfillTab.screenshot({path:path.join(out,'reader-from-backfill.png')});await backfillTab.close();
  const [dl]=await Promise.all([page.waitForEvent('download'),page.locator('#epub-download').click()]);assert.match(dl.suggestedFilename(),/\.epub$/);
  // Real PDF worker, not mocked result: extract then directly open generated EPUB.
  await page.goto(origin+'/index.html');
  await page.locator('#file').setInputFiles(file('extraction.pdf',pdf(['BT /F1 12 Tf 25 370 Td (Synthetic novel body) Tj 0 -20 Td (Second line) Tj ET','BT /F1 12 Tf 25 370 Td (Chapter continuation) Tj ET']),'application/pdf'));
  await page.locator('#run:enabled').waitFor({timeout:60000});await page.locator('#cover').fill('0');await page.locator('#run').click();await page.locator('[data-reader]:enabled').waitFor({timeout:60000});
  const [extractTab]=await Promise.all([context.waitForEvent('page'),page.locator('[data-reader]').click()]);await extractTab.locator('#workspace').waitFor({state:'visible',timeout:60000});
  assert.match(await extractTab.locator('#chapter-content').innerText(),/Synthetic novel body/);assert.equal(await page.locator('[data-format="epub"]').count(),1);assert.ok(await page.locator('[data-format="epub"]').isEnabled());
  await extractTab.screenshot({path:path.join(out,'reader-from-extraction.png')});await extractTab.close();
  // The source build also contains the JSON translation backfill workflow.
  if(await fs.access(path.join(root,'translation-backfill.html')).then(()=>true,()=>false)){
    const makeBlock=(index,text,translation,heading=false)=>{
      const suffix=String(index).padStart(16,'0'),segmentId='P0001-S'+String(index).padStart(4,'0');
      return {page:1,endPage:1,text,heading,segmentId,segmentIdentity:'seg-'+suffix,segmentFingerprint:'segf-'+suffix,sourceSegmentIds:[segmentId],sourceIdentities:['src-'+suffix],sourceFingerprints:['srcf-'+suffix],sourcePageIdentities:['page-'+'a'.repeat(16)],translation};
    };
    const oldRows=[makeBlock(1,'第一话','第一话译名',true),makeBlock(2,'日文正文一。','旧译一。')],newRows=[makeBlock(1,'第一话','第一话译名',true),makeBlock(2,'日文正文一。','')];
    const oldJson={schemaVersion:1,version:'1.1.5',result:{formatted:oldRows,outline:[{page:1,title:'第一话'}]}},newJson={schemaVersion:2,version:'1.1.6',metadata:{title:'JSON回填测试',author:'测试',vertical:false},settings:{},result:{formatted:newRows,outline:[{page:1,title:'第一话'}]}};
    await page.goto(origin+'/translation-backfill.html');await page.locator('#old-json').setInputFiles(file('old.json',JSON.stringify(oldJson),'application/json'));await page.locator('#new-json').setInputFiles(file('new.json',JSON.stringify(newJson),'application/json'));
    await page.locator('#compare').click();await page.locator('#apply-all:enabled').waitFor();await page.locator('#apply-all').click();await page.locator('[data-reader]:enabled').waitFor();
    const [jsonTab]=await Promise.all([context.waitForEvent('page'),page.locator('[data-reader]').click()]);await jsonTab.locator('#workspace').waitFor({state:'visible'});
    assert.match(await jsonTab.locator('#chapter-content').innerText(),/旧译一。/);assert.ok(await page.locator('[data-export=epub]').isEnabled());await jsonTab.screenshot({path:path.join(out,'reader-from-json-backfill.png')});await jsonTab.close();
    console.log('PASS: built JSON translation backfill -> actual generated EPUB -> reader; original export remains available.');
  }
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log('PASS: real browser external EPUB/TXT, TOC/anchor, search, bookmarks, scroll restore, paper/dark/settings, 390px, actual backfill EPUB handoff and download, actual PDF worker export handoff, existing workspaces preserved, zero external requests or page errors.');
}finally{await browser?.close();await new Promise(ok=>server.close(ok));}
