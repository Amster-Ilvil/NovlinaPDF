import assert from 'node:assert/strict';import fs from 'node:fs';import {inflateRawSync} from 'node:zlib';import http from 'node:http';import path from 'node:path';import {chromium} from 'playwright-core';import * as mupdf from 'mupdf';import {extractPage,formatBlocks,formatDocument,tracks,splitY,parseRanges,compact,reviewFormattedBoundaries,scanJapaneseQuotes,applyBoundaryReview,reviewProcessingKey} from '../site/core.mjs';import {makeEpub} from '../site/epub.mjs';
function pdf(streams){const objs=['<< /Type /Catalog /Pages 2 0 R >>','', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];const ids=[];for(const s of streams){const n=objs.length+1;ids.push(n);objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 420] /Resources << /Font << /F1 3 0 R >> >> /Contents '+(n+1)+' 0 R >>','<< /Length '+Buffer.byteLength(s)+' >>\nstream\n'+s+'\nendstream')}objs[1]='<< /Type /Pages /Count '+ids.length+' /Kids ['+ids.map(i=>i+' 0 R').join(' ')+'] >>';let str='%PDF-1.4\n',off=[0];for(let i=0;i<objs.length;i++){off.push(Buffer.byteLength(str));str+=(i+1)+' 0 obj\n'+objs[i]+'\nendobj\n'}const x=Buffer.byteLength(str);str+='xref\n0 '+off.length+'\n0000000000 65535 f \n'+off.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+off.length+' /Root 1 0 R >>\nstartxref\n'+x+'\n%%EOF\n';return Buffer.from(str)}
const letter=(c,x,y)=>`BT /F1 12 Tf 1 0 0 1 ${x} ${y} Tm (${c}) Tj ET\n`;const vert=Array.from('ABCD').map((c,i)=>letter(c,240,370-i*18)).join('')+Array.from('EFGH').map((c,i)=>letter(c,220,370-i*18)).join('');const book=pdf(['0.7 g 20 20 260 380 re f BT /F1 12 Tf 25 370 Td (COVER EXCLUDED) Tj ET','BT /F1 12 Tf 25 370 Td (Sample body) Tj 0 -20 Td (Second line) Tj ET',vert,'0.5 g 20 20 260 380 re f BT /F1 12 Tf 25 370 Td (ILLUSTRATION EXCLUDED) Tj ET']);const doc=mupdf.Document.openDocument(new Uint8Array(book),'application/pdf');let p=doc.loadPage(1);let r=extractPage(p,2);p.destroy();assert.equal(r.orientation,'horizontal');assert.equal(compact(r.blocks.map(x=>x.text).join('')),'SamplebodySecondline');p=doc.loadPage(2);r=extractPage(p,3,{direction:'vertical'});p.destroy();assert.deepEqual(r.blocks.map(x=>x.text),['ABCD','EFGH']);doc.destroy();assert.deepEqual([...parseRanges('1,3-4',4)],[1,3,4]);assert.throws(()=>parseRanges('5',4));const cells=[];for(const y0 of [20,240])for(let col=0;col<4;col++)for(let row=0;row<12;row++)cells.push({x:100+20*col,y:y0+10*row,x0:100+20*col,x1:110+20*col,y0:y0+10*row,y1:y0+10*row+8,size:10});assert.ok(splitY(cells,300,400,'auto')!==null);assert.equal(splitY(cells,300,400,'off'),null);
const tiny='BT /F1 5 Tf 25 300 Td (small letters) Tj ET';
const raster='q 270 0 0 350 15 35 cm BI /W 1 /H 1 /CS /DeviceGray /BPC 8 /F /ASCIIHexDecode ID 88> EI Q';
const plate=raster+' ',fullRaster=plate.replace('270 0 0 350 15 35','300 0 0 420 0 0');
const hiddenText=letter('Hidden sample',40,200).replace('BT ','BT 3 Tr ');
const out='qa-output';fs.mkdirSync(out,{recursive:true});const server=http.createServer((req,res)=>{const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname),rel=pathname==='/'?'index.html':pathname.slice(1),file=path.resolve(process.env.NOVLINA_STATIC_ROOT||'dist',rel);if(!file.startsWith(path.resolve(process.env.NOVLINA_STATIC_ROOT||'dist')+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end()}const ct={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.js':'text/javascript; charset=utf-8','.wasm':'application/wasm'}[path.extname(file)]||'application/octet-stream';res.setHeader('Content-Type',ct);fs.createReadStream(file).pipe(res)});await new Promise(r=>server.listen(0,'127.0.0.1',r));const url=process.env.NOVLINA_LIVE_URL||`http://127.0.0.1:${server.address().port}/`;const executablePath=process.env.CHROME_PATH||['/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(fs.existsSync);const browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});try{const page=await browser.newPage({viewport:{width:1440,height:1120},acceptDownloads:true});const errors=[],external=[],moduleRequests=[];page.on('pageerror',e=>{errors.push(String(e));console.log('PAGE ERROR',String(e))});page.on('console',m=>console.log('BROWSER',m.type(),m.text()));page.on('requestfailed',r=>console.log('FAILED REQUEST',r.url(),r.failure()));page.on('response',r=>console.log('RESPONSE',r.status(),r.url()));page.on('request',req=>{moduleRequests.push(new URL(req.url()).pathname);if(!req.url().startsWith(url)&&!req.url().startsWith('blob:'))external.push(req.url())});await page.goto(process.env.NOVLINA_LIVE_URL?new URL('index.html?revision='+encodeURIComponent(process.env.GITHUB_SHA||'live'),url).href:url);await page.locator('#file').setInputFiles({name:'synthetic.pdf',mimeType:'application/pdf',buffer:book});await page.waitForFunction(()=>!document.querySelector('#run').disabled||document.querySelector('#status').classList.contains('error')).catch(async e=>{console.log('STATUS',await page.locator('#status').innerText());throw e});assert.ok(await page.locator('#run').isEnabled(),await page.locator('#status').innerText());await page.locator('#tag-open').click();await page.waitForFunction(()=>document.querySelectorAll('#tag-grid img').length===4);// Reassigning a cover is not an explicit exclusion of the old page.
await page.locator('#tag-grid [data-page="2"] select').selectOption('cover');
await page.locator('#tag-grid [data-page="1"] select').selectOption('cover');
assert.equal(await page.locator('#tag-grid [data-page="2"] select').inputValue(),'body');
assert.equal(await page.locator('#skip').inputValue(),'');
// An existing illustration remains an illustration after provisional cover use.
await page.locator('#tag-grid [data-page="4"] select').selectOption('illustration');
await page.locator('#tag-grid [data-page="4"] select').selectOption('cover');
await page.locator('#tag-grid [data-page="1"] select').selectOption('cover');
assert.equal(await page.locator('#images').inputValue(),'4');
await page.locator('#tag-range').fill('4');await page.locator('#tag-select-range').click();await page.locator('#tag-kind').selectOption('illustration');await page.locator('#tag-apply').click();assert.equal(await page.locator('#cover').inputValue(),'1');assert.equal(await page.locator('#images').inputValue(),'4');await page.locator('#tag-close').click();await page.locator('#run').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('处理完成'));await page.locator('.metrics-details > summary').click();assert.match(await page.locator('#metrics').innerText(),/正文 2 页/);for(const fmt of ['json','txt','raw','epub','chapters']){const [d]=await Promise.all([page.waitForEvent('download'),page.locator(`[data-format=${fmt}]`).click()]);await d.saveAs(`${out}/test.${fmt}`)}assert.ok(fs.readFileSync(out+'/test.chapters').readUInt32LE(0)===0x04034b50);const j=JSON.parse(fs.readFileSync(out+'/test.json','utf8'));assert.equal(j.version,JSON.parse(fs.readFileSync(new URL('../package.json',import.meta.url),'utf8')).version);assert.equal(j.settings.pageTags['1'],'cover');assert.equal(j.settings.pageTags['4'],'illustration');assert.equal(j.result.summary.body,2);assert.equal(j.schemaVersion,2);assert.deepEqual(j.result.pages.map(p=>p.pageId),['P0001','P0002','P0003','P0004']);assert.ok(j.result.pages.filter(p=>!p.skipped).every(p=>/^page-[a-f0-9]{16}$/u.test(p.physicalPageIdentity)));assert.ok(Array.isArray(j.result.outline));assert.ok(j.result.formatted.every(b=>b.segmentId&&b.segmentIdentity&&b.sourceSegmentIds.length&&b.sourceIdentities.length===b.sourceSegmentIds.length&&b.sourceIdentities.every(Boolean)));assert.equal(j.result.summary.identityIssues,0);assert.ok(j.result.formatted.every(b=>b.pageId==='P'+String(b.page).padStart(4,'0')));assert.equal(new Set(j.result.formatted.map(b=>b.segmentId)).size,j.result.formatted.length);assert.equal(await page.locator('#text').textContent(),fs.readFileSync(out+'/test.txt','utf8'));assert.equal(await page.locator('#full').getAttribute('aria-pressed'),'true');assert.equal(j.result.summary.skipped,2);assert.equal(compact(j.result.pages.flatMap(p=>p.blocks).map(b=>b.text).join('')),'SamplebodySecondlineABCDEFGH');const bytes=fs.readFileSync(out+'/test.epub');let off=0;const entries={};while(bytes.readUInt32LE(off)===0x04034b50){const size=bytes.readUInt32LE(off+18),n=bytes.readUInt16LE(off+26),extra=bytes.readUInt16LE(off+28),name=bytes.subarray(off+30,off+30+n).toString(),start=off+30+n+extra;const method=bytes.readUInt16LE(off+8),data=bytes.subarray(start,start+size);entries[name]=method===8?inflateRawSync(data):data;assert.equal(entries[name].length,bytes.readUInt32LE(off+22));off=start+size}assert.equal(Object.keys(entries)[0],'mimetype');assert.equal(entries.mimetype.toString(),'application/epub+zip');assert.equal(Object.keys(entries).filter(n=>n.endsWith('.jpg')).length,2);assert.match(entries['EPUB/content.opf'].toString(),/page-progression-direction="rtl"/);const epubBody=Object.entries(entries).filter(([n])=>/^EPUB\/s\d+\.xhtml$/.test(n)).map(([,v])=>v.toString()).join('');const epubSegmentIds=[...epubBody.matchAll(/\bid="segment-(seg-[a-f0-9]{16})"/g)].map(m=>m[1]).sort();assert.deepEqual(epubSegmentIds,j.result.formatted.map(b=>b.segmentIdentity).sort());const unescapeXml=s=>s.replace(/<[^>]*>/g,'').replaceAll('&lt;','<').replaceAll('&gt;','>').replaceAll('&quot;','\"').replaceAll('&apos;',"'").replaceAll('&amp;','&');const epubParagraphs=[...epubBody.matchAll(/<(p|h1)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/g)].map(m=>unescapeXml(m[2]));const expectedParagraphs=j.result.formatted.map(b=>b.heading?b.text.trim():b.text);assert.deepEqual(epubParagraphs,expectedParagraphs);assert.deepEqual(fs.readFileSync(out+'/test.txt','utf8').split('\n\n'),expectedParagraphs);await page.locator('#run').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('处理完成'));assert.match(await page.locator('#metrics').innerText(),/复用 2 页/);await page.locator('#threshold').fill('9');await page.locator('#run').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('处理完成'));assert.match(await page.locator('#metrics').innerText(),/复用 0 页/);await page.locator('#page').fill('2');await page.locator('#preview').click();await page.waitForFunction(()=>!document.querySelector('#run').disabled||document.querySelector('#status').classList.contains('error')).catch(async e=>{console.log('STATUS',await page.locator('#status').innerText());throw e});assert.ok(await page.locator('#run').isEnabled(),await page.locator('#status').innerText());assert.match(await page.locator('#text').innerText(),/Sample/);assert.equal(await page.locator('#text').textContent(),fs.readFileSync(out+'/test.txt','utf8'));await page.locator('#single').click();await page.waitForFunction(()=>!document.querySelector('#run').disabled);assert.equal(await page.locator('#single').getAttribute('aria-pressed'),'true');assert.ok(!(await page.locator('#text').textContent()).includes('ABCD'));await page.locator('#full').click();assert.equal(await page.locator('#text').textContent(),fs.readFileSync(out+'/test.txt','utf8'));await page.screenshot({path:out+'/desktop.png',fullPage:true});await page.setViewportSize({width:390,height:844});const runBox=await page.locator('#run').boundingBox(),fileBox=await page.locator('#file').boundingBox();assert.ok(fileBox.y>=0&&runBox.y>fileBox.y&&runBox.y+runBox.height<844&&runBox.height>=44);assert.equal(await page.locator('.brand-version').innerText(),'v'+j.version);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));await page.screenshot({path:out+'/mobile.png',fullPage:true});await page.locator('#skip').fill('9999');await page.locator('#run').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('超出范围'));assert.ok(await page.locator('[data-format=epub]').isDisabled());await page.locator('#cancel').click();assert.ok(await page.locator('#run').isDisabled());await page.locator('#file').setInputFiles({name:'blank.pdf',mimeType:'application/pdf',buffer:pdf(['0.5 g 20 20 260 380 re f'])});await page.waitForFunction(()=>!document.querySelector('#run').disabled||document.querySelector('#status').classList.contains('error')).catch(async e=>{console.log('STATUS',await page.locator('#status').innerText());throw e});assert.ok(await page.locator('#run').isEnabled(),await page.locator('#status').innerText());await page.locator('#cover').fill('0');await page.locator('#images').fill('');await page.locator('#skip').fill('');await page.locator('#run').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('没有可导出的正文'));assert.ok(await page.locator('[data-format=epub]').isDisabled());
// No body does not necessarily mean that the PDF lacks a text layer.
const emptyEvidence=async()=>{const [d]=await Promise.all([page.waitForEvent('download'),page.locator('[data-format=json]').click()]);return JSON.parse(fs.readFileSync(await d.path())).result.summary};
assert.equal((await emptyEvidence()).emptyReasons['no-detected-text'],1); // a vector rectangle; not certified blank
const inspectZero=async(streams,skip='')=>{
  await page.locator('#file').setInputFiles({name:'diagnostic.pdf',mimeType:'application/pdf',buffer:pdf(streams)});
  await page.locator('#run:enabled').waitFor();await page.locator('#cover').fill('0');await page.locator('#skip').fill(skip);await page.locator('#run').click();
  await page.locator('[data-format=json]:enabled').waitFor();const msg=await page.locator('#status').textContent();
  for(const fmt of ['epub','chapters','txt','raw'])assert.ok(await page.locator('[data-format='+fmt+']').isDisabled());
  return [msg,await emptyEvidence()];
};
let [msg,diag]=await inspectZero([tiny,raster,'']);
assert.match(msg,/字号阈值/);assert.match(msg,/本工具不执行 OCR/);assert.deepEqual(diag.emptyReasons,{'below-threshold':1,'image-no-text':1,'no-detected-text':1});
[msg,diag]=await inspectZero([letter('Visible letters',50,250)],'1');assert.match(msg,/所有页面均已标记为非正文/);assert.deepEqual(diag.emptyReasons,{});
console.log('PASS: real PDF/no-body diagnostics separate raster, blank or vector, threshold and exclusion; evidence only for zero text.');
// Full-page scans with hidden OCR can be accurate or noisy. Surface the
// overlap in a single review window, without dropping any text by default.
const mixedBook=pdf([fullRaster+hiddenText,plate+letter('Small image',30,310),fullRaster,fullRaster+tiny,fullRaster+letter('Visible sample',40,205)]);
await page.locator('#file').setInputFiles({name:'mixed.pdf',mimeType:'application/pdf',buffer:mixedBook});
await page.locator('#run:enabled').click();await page.locator('[data-format=json]:enabled').waitFor();
const mixedSummary=await emptyEvidence(),imageReview=page.locator('#image-text-review');
assert.deepEqual(mixedSummary.fullPageImageTextPages,[1,5]);
assert.deepEqual(mixedSummary.emptyReasons,{'image-no-text':1,'below-threshold':1});
assert.equal(mixedSummary.skipped,0);assert.match(await page.locator('#text').textContent(),/Hidden sample/);
assert.match(await page.locator('#text').textContent(),/Visible sample/);
for(const [lang,expected] of [['en',/Text retained/],['ja',/保持しました/],['zh-CN',/已保留文字/]]){
  await page.locator('#ui-language').selectOption(lang);assert.ok(await imageReview.isVisible());
  assert.match(await imageReview.textContent(),expected);assert.match(await imageReview.textContent(),/1, 5/);
}
await imageReview.click();await page.locator('#tag-grid img').nth(1).waitFor();
assert.deepEqual(await page.locator('#tag-grid .tag-card').evaluateAll(items=>items.map(x=>x.dataset.page)),['1','5']);
assert.equal(await page.locator('#tag-grid input:checked').count(),0);
await page.locator('#tag-select-all').click();await page.locator('#tag-quick [data-kind="illustration"]').click();
await page.locator('#tag-close').click();await page.locator('#run:enabled').click();await page.locator('[data-format=json]:enabled').waitFor();
const taggedSummary=await emptyEvidence();
assert.deepEqual(taggedSummary.fullPageImageTextPages,[]);assert.equal(taggedSummary.skipped,2);
assert.ok(await imageReview.isHidden());assert.equal((await page.locator('#text').textContent()).trim(),'Small image');
console.log('PASS: image + text overlap reported in three languages, one-click filtered review, no exclusion without explicit tagging');
// Non-candidates from another filter must never become illustrations by
// accident. Checkbox selections may span groups; "select this group" is exact.
const many=pdf(Array.from({length:27},(_,i)=>(i%2?plate:fullRaster)+letter('Item '+(i+1),40,200)));
await page.locator('#file').setInputFiles({name:'groups.pdf',mimeType:'application/pdf',buffer:many});
await page.locator('#run:enabled').click();await imageReview.waitFor();
await page.locator('#tag-open').click();await page.locator('#tag-grid [data-page="2"] input').check();
const filter=page.locator('#tag-filter'),chooseBody=page.locator('#tag-quick [data-kind="body"]');
await filter.selectOption('image-text');assert.ok(await chooseBody.isDisabled());
await page.locator('#tag-range').fill('1-3');await page.locator('#tag-select-range').click();
assert.ok(await chooseBody.isDisabled());assert.match(await page.locator('#tag-message').textContent(),/未添加/);
await page.locator('#tag-grid [data-page="1"] input').check();await page.locator('#tag-next').click();
await page.locator('#tag-grid [data-page="27"] input').check();
assert.match(await page.locator('#tag-count').textContent(),/已选 2 页/);
await page.locator('#tag-prev').click();assert.ok(await page.locator('#tag-grid [data-page="1"] input').isChecked());
await page.locator('#tag-select-all').click();assert.match(await page.locator('#tag-count').textContent(),/已选 12 页/);
await page.locator('#tag-quick [data-kind="illustration"]').click();
await page.locator('#tag-next').click();assert.equal(await page.locator('#tag-grid .tag-card').count(),2);
await page.locator('#tag-close').click();assert.equal(await page.locator('#images').inputValue(),'1,3,5,7,9,11,13,15,17,19,21,23');
await page.locator('#run:enabled').click();await imageReview.waitFor();
const remaining=await emptyEvidence();assert.deepEqual(remaining.fullPageImageTextPages,[25,27]);
assert.equal(remaining.body,15);assert.equal(remaining.reused,15);assert.match(await page.locator('#text').textContent(),/Item 2\s/);
await page.locator('#threshold').fill('13');await page.locator('#threshold').blur();
assert.ok(await imageReview.isHidden());assert.equal(await page.locator('#metrics').textContent(),'');
await page.locator('#tag-open').click();assert.ok(await filter.locator('[value="image-text"]').isDisabled());
await filter.selectOption('body');await page.locator('#tag-grid [data-page="2"] input').check();
await page.locator('#tag-grid [data-page="2"] select').selectOption('illustration');assert.ok(await chooseBody.isDisabled());
await page.locator('#tag-close').click();await page.locator('#threshold').fill('8');
console.log('PASS: mixed filters, exact group selection, cross-group checkboxes, cached rerun and invalid settings state');
// A neutral, real two-page PDF produces one deliberately uncertain boundary.
const two=pdf([letter('Left fragment',50,250),letter('Right fragment',50,250)]);
const loadReviewFile=async name=>{await page.locator('#file').setInputFiles({name,mimeType:'application/pdf',buffer:two});await page.locator('#run:enabled').waitFor()};
const processReview=async()=>{await page.locator('#run').click();await page.locator('[data-format=json]:enabled').waitFor()};
const evidence=async()=>{const [dl]=await Promise.all([page.waitForEvent('download'),page.locator('[data-format=json]').click()]);return JSON.parse(fs.readFileSync(await dl.path())).result};
const choose=async kind=>{await page.locator('#quote-nav').selectOption('1');await page.locator('#review-'+kind+':enabled').click();await page.locator('#review-undo:enabled').waitFor()};
await loadReviewFile('review-A.pdf');await processReview();const firstResult=await evidence();assert.ok(firstResult.formatted[1].boundaryReview);assert.match(await page.locator('#quote-nav option[value="1"]').textContent(),new RegExp('^'+firstResult.formatted[1].segmentId+' ·'));
await choose('keep');const kept=await evidence();assert.equal(kept.summary.manualDecisions,1);
await page.locator('#title').fill('Edited title');await processReview();assert.deepEqual((await evidence()).formatted,kept.formatted);
await page.locator('#review-undo').click();await page.locator('[data-format=json]:enabled').waitFor();assert.deepEqual((await evidence()).formatted,firstResult.formatted);
await choose('merge');const merged=await evidence();assert.equal(merged.formatted.length,1);
const originalThreshold=await page.locator('#threshold').inputValue();
await page.locator('#threshold').fill('11');
let prompts=0;page.once('dialog',d=>{prompts++;return d.dismiss()});await processReview();
assert.equal(prompts,1);assert.equal(await page.locator('#threshold').inputValue(),originalThreshold);
assert.equal(await page.locator('#title').inputValue(),'Edited title');assert.ok(await page.locator('#review-undo').isEnabled());
assert.deepEqual((await evidence()).formatted,merged.formatted);
await page.locator('#threshold').fill('11');page.once('dialog',d=>{prompts++;return d.accept()});await processReview();
assert.equal(prompts,2);assert.equal((await evidence()).summary.manualDecisions,0);
await choose('keep');await loadReviewFile('review-B.pdf');await processReview();
assert.equal((await evidence()).summary.manualDecisions,0);assert.ok(await page.locator('#review-undo').isDisabled());
console.log('PASS: real browser retains manual decisions/undo, asks before destructive reprocessing, restores cancelled settings, isolates a new document');
assert.deepEqual(errors,[]);assert.deepEqual(external,[]);assert.ok(moduleRequests.some(p=>p.endsWith('/cff-repair.mjs')),'CFF repair module not requested');assert.ok(moduleRequests.some(p=>p.endsWith('/type2-outline.mjs')),'Type2 outline module not requested');for(const n of ['app','worker','core','epub'])assert.ok(moduleRequests.some(p=>p.endsWith('/'+n+'-v050.js')),n+' versioned module not requested');assert.ok(!moduleRequests.some(p=>/\/(app|worker|core|epub)\.mjs$/.test(p)),'unversioned module requested');console.log('PASS: actual WASM, vertical and horizontal geometry, 2-up detector, file preview, processing, 5 exports, EPUB image+nav+RTL, invalid input, cancel, empty PDF, responsive layout, no external requests.')}finally{await browser.close();server.close()}

const wb=(text,x,y,end,heading=false,leading='')=>({page:1,part:'full',orientation:'vertical',text,box:[x,y,x+14,end],region:[0,0,841.89,595.28],damage:[],heading,leading});
const ws=[wb('００１',735.68,111.36,153.36,true),wb('「用語」は本文　です。',718.67,111.36,531.4),wb('次の文が続',695.99,111.36,531.4),wb('きます。',673.31,111.36,181.36),wb('独立段落。',627.95,111.36,181.36)];
const wf=formatDocument([{page:1,webGrid:true,blocks:ws}],{webProfile:true});
assert.equal(wf.filter(x=>x.heading).length,1);assert.equal(wf[1].text,'「用語」は本文　です。');assert.equal(wf[2].text,'次の文が続きます。');assert.equal(wf[3].text,'独立段落。');assert.equal(compact(wf.map(x=>x.text).join('')),compact(ws.map(x=>x.text).join('')));
console.log('PASS: web profile heading, quoted term, original space, physical continuation, blank column');

const mockPage=(title,bold=true,tx=735.68,ty=125.33)=>({getBounds:()=>[0,0,841.89,595.28],toStructuredText:()=>({destroy(){},walk(cb){for(const [s,x,y] of [[title,tx,ty],['通常の本文。',650.64,111.36]]){cb.beginLine([],1,[0,1]);for(const [i,c] of [...s].entries()){const z=y+i*14;cb.onChar(c,[x,z],{isBold:()=>x===tx&&bold,destroy(){}},14,[x,z,x+14,z,x,z+14,x+14,z+14])}}}})});
const custom=extractPage(mockPage('星の物語'),1,{webProfile:true});assert.ok(custom.webGrid);assert.equal(custom.blocks[0].heading,true);assert.equal(custom.blocks[0].text,'星の物語');
const notice=extractPage(mockPage('注意事項'),1,{webProfile:true});assert.ok(!notice.webGrid);assert.ok(!notice.blocks[0].heading);
const db=[wb('任意の題名',735.68,125.33,181.36,true),wb('文が続く―――',650.64,111.36,531.4),wb('―次の文。',627.96,111.36,181.36),wb('空白列の後。',582.60,111.36,181.36)];
const df=formatDocument([{page:1,webGrid:true,blocks:db}],{webProfile:true});assert.equal(df.length,3);assert.equal(df[1].text,'文が続く――――次の文。');assert.equal(df[2].text,'空白列の後。');
console.log('PASS: arbitrary geometric title, metadata exclusion, repeated-dash continuation and blank-column boundary');

const gridTitle=extractPage(mockPage('任意の題名',true,741.35,195.33),4,{webProfile:true});
assert.ok(gridTitle.webGrid);assert.equal(gridTitle.blocks[0].heading,true);
const ordinary=extractPage(mockPage('普通の文章。',false,741.35,125.36),4,{webProfile:true});
assert.ok(ordinary.webGrid);assert.ok(!ordinary.blocks[0].heading);
const separator=extractPage(mockPage('◆◆◆',true,741.35,125.33),4,{webProfile:true});
assert.ok(!separator.blocks[0].heading);
const notes=extractPage(mockPage('〜４〜（後書き）',true,741.35,125.33),4,{webProfile:true});
assert.equal(notes.blocks[0].heading,true);
console.log('PASS: font-based heading recognition, alternate grid position, indented title, ordinary paragraph and separator rejection, author notes');

// Boundary regressions from selectable-PDF formatting: preserve glyph order.
const Q=(t,p,i)=>({page:p,endPage:p,source:[i],text:t,heading:false});
const R=(t,p)=>({page:p,part:'full',orientation:'vertical',text:t,box:[100,110,114,530],region:[0,0,842,595],damage:[]});
const verifyPair=(a,b,p2=2)=>{const x=R(a,1),y=R(b,p2),pages=p2===1?[{page:1,blocks:[x,y]}]:[{page:1,blocks:[x]},{page:p2,blocks:[y]}];return reviewFormattedBoundaries(pages,[Q(a,1,0),Q(b,p2,1)])};
for(const [a,b] of [
  ['「『配色』には四つの分類がある。すなわち、『赤』『青』『黄』『緑』。','『赤』は見本の最初の色だ」'],
  ['「この箱を棚にしまったのなら、','『整理係』に連絡する必要はない」'],
  ['『試作品』の札を手に取る。周辺で「これは？」「箱……。','『見本』か？」などという声があがる。'],
  ['「確認したいんだけど、君、','『係』を替わったんだって？」'],
  ['「私と','　は予定が根本から違うんですよ！」'],
  ['「未完の台詞','」'],
  ['『外側の引用','「内側」まで含む』']
]){
  const out=verifyPair(a,b);assert.equal(out.length,1);assert.equal(compact(out[0].text),compact(a+b));assert.equal(out[0].endPage,2);assert.equal(out[0].boundaryRepairs[0].code,'balanced_quote_join');assert.ok(!out[0].quoteIssues);
}
assert.equal(verifyPair('「未完','「別の台詞」').length,2);
assert.ok(verifyPair('「未完','「別の台詞」')[0].quoteIssues);
assert.equal(verifyPair('「未完','続き」',3).length,2);
assert.equal(verifyPair('「完結」','「新しい話」').length,2);
assert.equal(verifyPair('『未完','誤った閉じ」').length,2);
assert.equal(scanJapaneseQuotes('「『入れ子』」').issues.length,0);
assert.equal(scanJapaneseQuotes('」').issues[0].code,'orphan_closer');
assert.equal(scanJapaneseQuotes('「』').issues[0].code,'mismatched_closer');
assert.equal(verifyPair('「同じページ','続き」',1).length,1);
console.log('PASS: lossless cross-page quote repair, nested dialogue, orphan/mismatch review, structural guards');

// Continuation review: multi-fragment closure, hard boundaries, reversible decisions.
const RP=(text,page,source)=>({page,endPage:page,source:[source],text,heading:false});
const rawP=(text,page)=>({...R(text,page),box:[100,110,114,300]});
const makeReview=(texts,pnums=texts.map((_,i)=>i+1))=>{
  const pages=[...new Set(pnums)].map(page=>({page,blocks:texts.flatMap((t,i)=>pnums[i]===page?[rawP(t,page)]:[])}));
  return {pages,formatted:texts.map((t,i)=>RP(t,pnums[i],i))};
};
const three=makeReview(['「物語は','まだ続く','最後の言葉」']);
const closed=reviewFormattedBoundaries(three.pages,three.formatted);
assert.equal(closed.length,1);assert.equal(closed[0].text,'「物語はまだ続く最後の言葉」');assert.equal(closed[0].endPage,3);assert.equal(closed[0].boundaryRepairs.length,2);
const uncertain=makeReview(['彼は森の奥へ','進んだ。']);
const pending=reviewFormattedBoundaries(uncertain.pages,uncertain.formatted);
assert.equal(pending.length,2);assert.ok(pending[1].boundaryReview);assert.equal(pending[1].boundaryReview.confidence,'low');
const manual=applyBoundaryReview(uncertain.pages,pending,1,'merge');
assert.equal(manual.length,1);assert.equal(manual[0].text,'彼は森の奥へ進んだ。');assert.equal(manual[0].boundaryRepairs[0].code,'manual_boundary_join');
assert.equal(pending.length,2);assert.ok(pending[1].boundaryReview);
const keep=applyBoundaryReview(uncertain.pages,pending,1,'keep');assert.equal(keep.length,2);assert.ok(!keep[1].boundaryReview);assert.equal(keep[1].reviewDecision.kind,'keep');
for(const test of [
  makeReview(['前段は終わった。','新しい段落。']),
  makeReview(['「未完','「別の話」','続き」']),
  makeReview(['「未完','続き」'],[1,3]),
  makeReview(['「未完','誤った閉じ』']),
]){
  const out=reviewFormattedBoundaries(test.pages,test.formatted);assert.equal(out.length,test.formatted.length);
  assert.equal(compact(out.map(b=>b.text).join('')),compact(test.formatted.map(b=>b.text).join('')));
}
const headingGuard=makeReview(['「未完','第一章','続き」']);headingGuard.formatted[1].heading=true;assert.equal(reviewFormattedBoundaries(headingGuard.pages,headingGuard.formatted).length,3);
console.log('PASS: three-fragment closure, conservative scored review, manual merge/keep, structural and new-speaker guards');

// Explicit illustration tags require a single verified pure image.
const imageLeft=R('「未完の台詞',1),imageRight=R('続き」',3),filler1=R('次の文章。',3),filler2=R('別の文章。',3);
const imagePages=[{page:1,blocks:[imageLeft]},{page:2,skipped:true,pureIllustration:true,blocks:[]},{page:3,blocks:[imageRight,filler1,filler2]}];
const imageFmt=[Q(imageLeft.text,1,0),Q(imageRight.text,3,1),Q(filler1.text,3,2),Q(filler2.text,3,3)];
const bridged=reviewFormattedBoundaries(imagePages,imageFmt);assert.equal(bridged.length,3);assert.equal(bridged[0].text,'「未完の台詞続き」');assert.equal(bridged[0].boundaryRepairs[0].code,'illustration_quote_join');assert.deepEqual(bridged[0].imageBreaks,[{page:2,offset:imageLeft.text.length}]);assert.ok(!bridged[0].quoteIssues);
assert.equal(reviewFormattedBoundaries(imagePages.map(p=>p.page===2?{...p,pureIllustration:false}:p),imageFmt).length,4);
assert.equal(reviewFormattedBoundaries(imagePages,imageFmt.map((b,i)=>i===1?{...b,text:'「新しい話」'}:b)).length,4);
const gapImagePages=[imagePages[0],imagePages[1],{page:3,skipped:true,pureIllustration:true,blocks:[]},{page:4,blocks:[{...imageRight,page:4},{...filler1,page:4},{...filler2,page:4}]}];
assert.equal(reviewFormattedBoundaries(gapImagePages,imageFmt.map(b=>b.page===3?{...b,page:4,endPage:4}:b)).length,4);
const anchorBlob=await makeEpub(bridged,{images:[{page:2,cover:false,bytes:new Uint8Array([255,216,255,217])}],compress:false});
const anchorBytes=Buffer.from(await anchorBlob.arrayBuffer());assert.ok(anchorBytes.includes(Buffer.from('<p>「未完の台詞<span class="illustration"><img src="image-0.jpg" alt="插图"/></span>続き」</p>')));
console.log('PASS: single pure-image bridge, blocked non-illustrations and multiple gaps, exact EPUB inline anchor');

// An untagged full-page raster between vertical writing regions is not a
// missing text page. Keep the physical source and the next paragraph intact.
{
  const inspect=stream=>{
    const d=mupdf.Document.openDocument(new Uint8Array(pdf(['',stream,''])),'application/pdf');
    const p=d.loadPage(1);
    try{return extractPage(p,2)}finally{p.destroy();d.destroy()}
  };
  const art=inspect(fullRaster);
  assert.equal(art.fullPageImageOnly,true);
  assert.equal(art.noBodyReason,'image-no-text');
  assert.ok(!art.skipped);
  const L='「この地図を先生にも見て貰',R1='おうか？」',next='窓の外は雨だった。';
  const lower=(text,x)=>({...R(text,1),part:'bottom',box:[x,317, x+11,533],region:[0,300,420,595]});
  const upper=(text,x,y=81)=>({...R(text,3),part:'top',box:[x,y,x+11,297],region:[0,0,420,300]});
  const bridge=(mid=art,first=upper(R1,351),tail=lower(L,63))=>formatDocument([
    {page:1,blocks:[lower('昨日の記録。',99),lower('今日の記録。',81),tail]},
    mid,
    {page:3,blocks:[first,upper(next,333,91),upper('明日は晴れ。',315),upper('また後で。',297)]}
  ]);
  const auto=bridge();
  assert.equal(auto[2].text,L+R1);
  assert.deepEqual(auto[2].source,[2,3]);
  assert.deepEqual(auto[2].imageBreaks,[{page:2,offset:L.length}]);
  assert.equal(auto[3].text.trim(),next);
  const noImages=Buffer.from(await (await makeEpub(auto,{compress:false})).arrayBuffer());
  assert.ok(noImages.includes(Buffer.from('<p>'+L+R1+'</p>')));
  assert.ok(!noImages.includes(Buffer.from('<img ')));
  const tagged=bridge({page:2,blocks:[],skipped:true,pureIllustration:true});
  assert.deepEqual(tagged,auto);
  for(const page of [inspect(''),inspect(plate),inspect(fullRaster+tiny),inspect(fullRaster+hiddenText),
      {page:2,blocks:[],noBodyReason:'image-no-text'},{...art,skipped:true}]){
    if(!page.skipped)assert.ok(!page.fullPageImageOnly);
    assert.ok(!bridge(page).some(b=>b.imageBreaks));
  }
  for(const first of [upper(R1,351,91),{...upper(R1,351),leading:'　'},upper('　'+R1,351),
      upper('「別の台詞」',351),upper('おうか？』',351),upper('おうか？',351),
      {...upper(R1,351),part:'bottom'},{...upper(R1,351),heading:true}]){
    assert.ok(!bridge(art,first).some(b=>b.imageBreaks));
  }
  assert.ok(!bridge(art,upper(R1,351),{...lower(L,63),part:'top'}).some(b=>b.imageBreaks));
  assert.ok(!bridge(art,upper(R1,351),lower('「もう読みました」',63)).some(b=>b.imageBreaks));
  console.log('PASS: verified raster-only gaps allow exact dialogue closure; glyphs, indentation, new speakers and real gaps block it');
}


const config={threshold:'8',direction:'auto',split:'auto',cover:2,pageTags:{2:'cover',4:'illustration',6:'exclude'},indent:true,filterNotes:true};
const key=(s=config,skip=[2,4,6],images=[4])=>reviewProcessingKey(s,new Set(skip),new Set(images));
assert.equal(key(),key({...config,threshold:8,title:'A',author:'B',vertical:false,pageTags:{6:'exclude',2:'cover',4:'illustration'}},[6,4,2]));
for(const ov of [{threshold:9},{direction:'vertical'},{split:'off'},{cover:1},{indent:false},{filterNotes:false},{pageTags:{...config.pageTags,4:'titlepage'}}])assert.notEqual(key(),key({...config,...ov}));
assert.notEqual(key(),key(config,[2,4,6,7]));assert.notEqual(key(),key(config,[2,4,6],[6]));
console.log('PASS: extraction identity covers every page/tag, threshold, layout and filter setting; equivalent ranges and EPUB metadata are not changes');
