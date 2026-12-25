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
const root=path.resolve(process.env.NOVLINA_STATIC_ROOT||'.');
const out=path.resolve(process.env.QA_OUT||'qa-output');
await fs.mkdir(out,{recursive:true});
const server=createServer(async(req,res)=>{
  try{
    const pathname=new URL(req.url,'http://localhost').pathname,p=path.resolve(root,'.'+pathname);
    if(!p.startsWith(root+path.sep)){res.writeHead(404).end();return;}
    const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8'}[path.extname(p)]||'application/octet-stream';
    res.writeHead(200,{'Content-Type':mime}).end(await fs.readFile(p));
  }catch{res.writeHead(404).end();}
});
await new Promise((ok,err)=>{server.once('error',err);server.listen(0,'127.0.0.1',ok);});
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
  const page=await browser.newPage({viewport:{width:1280,height:1000},acceptDownloads:true});
  const errors=[],external=[];page.on('pageerror',e=>errors.push(String(e)));
  page.on('request',r=>{if(!r.url().startsWith('http://127.0.0.1:')&&!r.url().startsWith('blob:'))external.push(r.url())});
  const origin='http://127.0.0.1:'+server.address().port;
  const open=()=>page.goto(origin+'/epub-repair.html');
  const upload=async(id,name,buffer,mime='application/epub+zip')=>page.locator('#'+id).setInputFiles({name,mimeType:mime,buffer:Buffer.from(buffer)});
  const archive=zip([['小说/原始中日.epub',donor],['小说/純中文.epub',target],['小说/缺口清单.txt',list],['小说/术语.json','{"春":"春"}'],['小说/正文.txt','普通正文'],['__MACOSX/._原始中日.epub','ignore']]);
  const zipUpload=(name,buffer)=>upload('zip-file',name,buffer,'application/zip');
  const waitMatch=(n)=>page.waitForFunction(n=>document.getElementById('zip-feedback').textContent.includes(n),n);
  await open();await page.screenshot({path:path.join(out,'epub-repair-desktop.png'),fullPage:true});
  await zipUpload('合成资料.zip',archive);await waitMatch('自动匹配 3 个');
  assert.match(await page.locator('#donor-name').innerText(),/原始中日.epub/);
  assert.match(await page.locator('#target-name').innerText(),/純中文.epub/);
  assert.match(await page.locator('#gap-list-name').innerText(),/缺口清单.txt/);
  await page.screenshot({path:path.join(out,'epub-repair-imported.png'),fullPage:true});
  await page.locator('#scan').click();await page.waitForFunction(()=>document.querySelector('#summary').textContent.includes('拟回填 2 项'));
  assert.match(await page.locator('#rows').innerText(),/第二段中文。/);
  assert.match(await page.locator('#rows').innerText(),/春天/);
  await page.locator('#prepare').click();await page.locator('#epub-download').waitFor({state:'visible'});
  const [epubDownload]=await Promise.all([page.waitForEvent('download'),page.locator('#epub-download').click()]);
  const epubPath=path.join(out,'repaired.epub');await epubDownload.saveAs(epubPath);
  const [txtDownload]=await Promise.all([page.waitForEvent('download'),page.locator('#txt-download').click()]);
  const txtPath=path.join(out,'repaired.txt');await txtDownload.saveAs(txtPath);
  const result=await page.evaluate(async bytes=>{
    const {readZip}=await import('/epub-repair-core.mjs');const z=readZip(Uint8Array.from(bytes).buffer);
    const xml=new TextDecoder().decode(await z.get('OEBPS/episode1.xhtml'));return xml;
  },[...await fs.readFile(epubPath)]);
  const finalTxt=await fs.readFile(txtPath,'utf8');
  assert.match(result,/春天/);assert.match(result,/一段中文。/);assert.match(result,/第二段中文。/);
  assert.doesNotMatch(result,/标题缺口|缺口：/);assert.match(finalTxt,/第二段中文。/);assert.match(finalTxt,/春天/);
  await page.screenshot({path:path.join(out,'epub-repair-result.png'),fullPage:true});
  await page.locator('#reset').click();assert.equal(await page.locator('#preview').isVisible(),false);
  await upload('donor','手选中日.epub',donor);await zipUpload('重复导入.zip',archive);await waitMatch('已保留 1 个');
  assert.match(await page.locator('#donor-name').innerText(),/手选中日/);assert.match(await page.locator('#target-name').innerText(),/純中文/);
  await zipUpload('坏.zip',Buffer.from('invalid'));await waitMatch('ZIP 未导入');assert.match(await page.locator('#donor-name').innerText(),/手选中日/);
  await page.locator('#reset').click();await zipUpload('歧义.zip',zip([['A.epub',donorZh],['B.epub',target]]));await waitMatch('尚缺');
  await page.locator('#zip-select-donor').selectOption('A.epub');await page.locator('#zip-select-target').selectOption('B.epub');
  assert.match(await page.locator('#file-count').innerText(),/2 \/ 2/);
  await page.locator('#reset').click();
  // Original single-file import and export keep working without ZIP.
  await upload('donor','对照.epub',donor);await upload('target','重译.epub',target);await upload('gap-list','缺口.txt',list,'text/plain');
  await page.locator('#scan').click();await page.waitForFunction(()=>document.querySelector('#summary').textContent.includes('拟回填 2 项'));
  await page.locator('#prepare').click();await page.locator('#epub-download').waitFor({state:'visible'});
  await page.locator('#reset').click();
  // Multi-file drop rejected; one valid zip works.
  await page.locator('#zip-zone').evaluate((el,raw)=>{const d=new DataTransfer();for(const i of [1,2])d.items.add(new File([Uint8Array.from(raw)],i+'.zip'));el.dispatchEvent(new DragEvent('drop',{dataTransfer:d,bubbles:true,cancelable:true}));},[...archive]);
  await waitMatch('每次拖放一个');
  await page.locator('#zip-zone').evaluate((el,raw)=>{const d=new DataTransfer();d.items.add(new File([Uint8Array.from(raw)],'拖放.zip'));el.dispatchEvent(new DragEvent('drop',{dataTransfer:d,bubbles:true,cancelable:true}));},[...archive]);
  await waitMatch('自动匹配 3 个');
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:path.join(out,'epub-repair-mobile.png'),fullPage:true});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'mobile page does not overflow');
  await page.emulateMedia({colorScheme:'dark'});await page.screenshot({path:path.join(out,'epub-repair-dark.png'),fullPage:true});
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log('PASS: actual browser ZIP import, title + body recovery and downloaded EPUB/TXT content, manual non-overwrite, corrupt ZIP preservation, ambiguity manual mapping, single-file input, drop, mobile no horizontal overflow, dark theme, no external requests or page errors.');
}finally{await browser?.close();await new Promise(ok=>server.close(ok));}
