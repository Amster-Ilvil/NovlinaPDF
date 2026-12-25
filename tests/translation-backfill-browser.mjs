import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {inflateRawSync} from 'node:zlib';
import {chromium} from 'playwright-core';
import {bilingualText} from '../site/translation-backfill-core.mjs';

const out='qa-output';fs.mkdirSync(out,{recursive:true});
const server=http.createServer((req,res)=>{
  const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname),relative=pathname==='/'?'index.html':pathname.slice(1);
  const root=path.resolve('dist'),file=path.resolve(root,relative);
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end()}
  const contentType={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8'}[path.extname(file)]||'application/octet-stream';
  res.setHeader('Content-Type',contentType);fs.createReadStream(file).pipe(res);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/home/ubuntu/.local/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
const oldRows=[],newRows=[];
function makeBlock(index,text,translation='',{heading=false,legacy=false}={}){
  const suffix=String(index).padStart(16,'0'),segmentId=`P0001-S${String(index).padStart(4,'0')}`;
  return {page:1,endPage:1,text,heading,segmentId,segmentIdentity:legacy?'':`seg-${suffix}`,segmentFingerprint:legacy?'':`segf-${suffix}`,
    sourceSegmentIds:[segmentId],sourceIdentities:legacy?[]:[`src-${suffix}`],sourceFingerprints:legacy?[]:[`srcf-${suffix}`],sourcePageIdentities:[`page-${'a'.repeat(16)}`],translation};
}
oldRows.push(makeBlock(1,'第一话','第一话译名',{heading:true}));
newRows.push(makeBlock(1,'第一话','',{heading:true}));
oldRows.push(makeBlock(2,'日文正文一。','旧译一。'));newRows.push(makeBlock(2,'日文正文一。',''));
oldRows.push(makeBlock(3,'日文正文二。','旧版旧译二。'));newRows.push(makeBlock(3,'日文正文二。','新版已有译文二。'));
oldRows.push(makeBlock(4,'日文正文三。','旧译三。',{legacy:true}));newRows.push(makeBlock(4,'日文正文三。','',{legacy:false}));
newRows.push(makeBlock(5,'新增正文。','新增译文。'));
for(let i=0;i<120;i++)newRows.push(makeBlock(100+i,`长项目新增段${String(i+1).padStart(3,'0')}。`,`长项目译文${String(i+1).padStart(3,'0')}。`));
const oldJson={schemaVersion:1,version:'1.1.5',result:{formatted:oldRows,outline:[{page:1,title:'第一话'}]}};
const newJson={schemaVersion:2,version:'1.1.6',metadata:{title:'Synthetic Translation Fixture',author:'Test',vertical:false},settings:{},result:{formatted:newRows,outline:[{page:1,title:'第一话'}]}};
const oldBuffer=Buffer.from(JSON.stringify(oldJson)),newBuffer=Buffer.from(JSON.stringify(newJson));
const page=await browser.newPage({viewport:{width:1280,height:1000},acceptDownloads:true});
const errors=[],external=[];page.on('pageerror',e=>errors.push(String(e)));page.on('request',request=>{if(!request.url().startsWith(`http://127.0.0.1:${server.address().port}/`)&&!request.url().startsWith('blob:'))external.push(request.url())});
try{
  await page.goto(`http://127.0.0.1:${server.address().port}/translation-backfill.html`);
  await page.locator('#old-json').setInputFiles({name:'old.json',mimeType:'application/json',buffer:oldBuffer});
  await page.locator('#new-json').setInputFiles({name:'new.json',mimeType:'application/json',buffer:newBuffer});
  await page.locator('#compare').click();await page.waitForFunction(()=>document.querySelector('#summary').textContent.includes('自动匹配'));
  await page.screenshot({path:path.join(out,'translation-backfill-workbench.png')});
  assert.equal(await page.locator('#rows .row').count(),50,'only one page of results is rendered');
  assert.match(await page.locator('#page-info').innerText(),/第 1\/3 页/u);
  await page.locator('#next').click();assert.equal(await page.locator('#rows .row').count(),50);
  await page.locator('#search').fill('长项目新增段120');await page.waitForFunction(()=>document.querySelector('#rows .row').textContent.includes('长项目新增段120'));
  assert.equal(await page.locator('#rows .row').count(),1);
  await page.locator('#search').fill('');await page.locator('#filter').selectOption('ready');
  await page.waitForFunction(()=>document.querySelectorAll('#rows .row').length===2);
  assert.equal(await page.locator('#rows .row').count(),2);
  await page.locator('#apply-all').click();await page.waitForFunction(()=>document.querySelector('#undo').disabled===false);
  await page.locator('#undo').click();await page.waitForFunction(()=>document.querySelector('#redo').disabled===false);
  await page.locator('#redo').click();await page.waitForFunction(()=>document.querySelector('#undo').disabled===false);
  await page.locator('#filter').selectOption('review');assert.equal(await page.locator('#rows .row').count(),1);
  await page.locator('#rows .mapping-panel select').selectOption('3');
  await page.locator('#rows .row-actions button').click();await page.waitForFunction(()=>document.querySelector('#summary').textContent.includes('自动匹配 3 段'));
  await page.locator('#filter').selectOption('kept');
  assert.ok((await page.locator('#rows').innerText()).includes('新版已有译文二。'));

  await page.locator('#ui-language').selectOption('en');assert.match(await page.locator('h1').innerText(),/Paragraph translation backfill/);
  await page.locator('#ui-language').selectOption('ja');assert.match(await page.locator('h1').innerText(),/段落翻訳の補完/);
  await page.locator('#ui-language').selectOption('zh-CN');

  const [jsonDownload]=await Promise.all([page.waitForEvent('download'),page.locator('[data-export=json]').click()]);
  const jsonPath=path.join(out,'translation-backfill.json');await jsonDownload.saveAs(jsonPath);const updated=JSON.parse(fs.readFileSync(jsonPath,'utf8'));
  assert.deepEqual(updated.result.formatted.map(b=>b.text),newRows.map(b=>b.text),'source order and text remain byte-for-byte unchanged');
  assert.deepEqual(updated.result.outline,newJson.result.outline,'outline metadata is preserved');
  assert.equal(updated.result.formatted[1].translation,'旧译一。');assert.equal(updated.result.formatted[2].translation,'新版已有译文二。');
  assert.equal(updated.result.formatted[3].translation,'旧译三。');assert.equal(updated.result.formatted[4].translation,'新增译文。');
  assert.deepEqual(updated.result.formatted.slice(5).map(b=>b.translation),newRows.slice(5).map(b=>b.translation));

  const [reportDownload]=await Promise.all([page.waitForEvent('download'),page.locator('[data-export=report]').click()]);
  const reportPath=path.join(out,'translation-backfill-report.json');await reportDownload.saveAs(reportPath);const report=JSON.parse(fs.readFileSync(reportPath,'utf8'));
  assert.equal(report.contentIncluded,false);assert.ok(!JSON.stringify(report).includes('日文正文一。'));
  assert.equal(report.counts.applied,3);assert.equal(report.counts.conflicts,1);assert.equal(report.counts.oldOnly,1);

  const [txtDownload]=await Promise.all([page.waitForEvent('download'),page.locator('[data-export=txt]').click()]);
  const txtPath=path.join(out,'translation-backfill.txt');await txtDownload.saveAs(txtPath);
  assert.equal(fs.readFileSync(txtPath,'utf8'),bilingualText(updated));
  const [epubDownload]=await Promise.all([page.waitForEvent('download'),page.locator('[data-export=epub]').click()]);
  const epubPath=path.join(out,'translation-backfill.epub');await epubDownload.saveAs(epubPath);
  const bytes=fs.readFileSync(epubPath),files={};let offset=0;
  while(bytes.readUInt32LE(offset)===0x04034b50){const compressed=bytes.readUInt32LE(offset+18),nameLength=bytes.readUInt16LE(offset+26),extraLength=bytes.readUInt16LE(offset+28),name=bytes.subarray(offset+30,offset+30+nameLength).toString(),start=offset+30+nameLength+extraLength,method=bytes.readUInt16LE(offset+8),raw=bytes.subarray(start,start+compressed);files[name]=method===8?inflateRawSync(raw):raw;offset=start+compressed}
  assert.equal(Object.keys(files)[0],'mimetype');assert.equal(files.mimetype.toString(),'application/epub+zip');
  const xhtml=Object.entries(files).filter(([name])=>/^EPUB\/s\d+\.xhtml$/u.test(name)).map(([,value])=>value.toString()).join('');
  assert.equal((xhtml.match(/class="translation"/gu)||[]).length,updated.result.formatted.filter(b=>b.translation).length);
  assert.match(xhtml,/新版已有译文二。/u);assert.match(xhtml,/旧译三。/u);
  const anchors=[...xhtml.matchAll(/\bid="segment-(seg-[a-f0-9]{16})"/gu)].map(match=>match[1]);
  assert.deepEqual(anchors.sort(),updated.result.formatted.map(b=>b.segmentIdentity).sort());
  assert.match(files['EPUB/content.opf'].toString(),/<dc:language>zh-CN<\/dc:language>/u);

  await page.locator('#old-json').setInputFiles({name:'old.json',mimeType:'application/json',buffer:oldBuffer});
  await page.locator('#new-json').setInputFiles({name:'backfilled.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(updated))});
  await page.locator('#compare').click();await page.waitForFunction(()=>document.querySelector('#summary').textContent.includes('自动匹配'));
  await page.locator('#filter').selectOption('ready');assert.equal(await page.locator('#rows .row').count(),0,'reopening the exported JSON keeps translations and does not reapply them');
  const stored=await page.evaluate(()=>Array.from({length:localStorage.length},(_,i)=>[localStorage.key(i),localStorage.getItem(localStorage.key(i))]));
  assert.ok(stored.every(([key,value])=>key==='novlinapdf.ui.language'&&!/日文正文|旧译一/u.test(value||'')));
  await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  console.log('PASS: JSON reconciliation, safe/batch/manual apply, undo/redo, pagination/search/filter, three languages, save/reopen, privacy, bilingual TXT/EPUB and TOC/anchor parity');
}finally{await browser.close();server.close()}
