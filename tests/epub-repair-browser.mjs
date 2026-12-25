import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createServer} from 'node:http';
import {chromium} from 'playwright-core';
import {zip} from '../site/epub.mjs';
import {parseGapList,readZip} from '../site/epub-repair-core.mjs';

const core=path.resolve(process.env.NOVLINA_STATIC_ROOT||'dist');
const M='application/epub+zip';
const mockID='urn:unit-test:epub-synthetic';
const xml='http://www.w3.org/1999/xhtml';
const doc=s=>'<html xmlns="'+xml+'"><head><title>合成示例</title></head><body>'+s+'</body></html>';
const container='<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/b.opf"/></rootfiles></container>';
const opf=(id)=>'<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="book"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="book">'+id+'</dc:identifier><dc:title>合成测试书稿</dc:title></metadata><manifest><item id="one" href="PART.xhtml" media-type="application/xhtml+xml"/><item id="css" href="mock.css" media-type="text/css"/></manifest><spine><itemref idref="one"/></spine></package>';
const css='p { text-indent:2em }';
const old=doc('<p lang="zh">旧一。</p><p lang="ja">甲。</p><p lang="zh">补回 &lt;样例&gt;。<br/>第二行。</p><p lang="ja">乙。</p><p lang="zh">此条不应显示在预览里。</p><p lang="ja">丙。</p><p lang="zh">旧四。</p><p lang="ja">丁。</p>');
const current=doc('<h1>分部</h1><h2>第一话</h2><p class="special" id="E001-P0001"><em>已有一。</em></p><p id="E001-P0004">已有四。</p>');
const gaps='一、旧译保留\n应忽略\tE009-P0001\t普通漏段\n二、缺口\n分部\t话名\t段号\t行号\t原因\n一\t第一话\tE001-P0002\t4\t普通漏段\n一\t第一话\tE001-P0003\t5\t明确不应回填\n一\t第一话\tE001-P0004\t6\t导出漏段\n其他说明\n不属于缺口\tE001-P0050\t排版漏段';
assert.deepEqual([...parseGapList(gaps)],[['E001-P0002',true],['E001-P0003',false],['E001-P0004',true]]);
assert.throws(()=>parseGapList('任意列表\nE001-P0002\t普通漏段'),/缺口/);
assert.throws(()=>parseGapList('缺口\nE001-P0002\t普通漏段\nE001-P0002\t不应回填'),/重复/);

const fixture=async(name,xhtml,id=mockID)=>Buffer.from(await (await zip([
  ['mimetype',M],['META-INF/container.xml',container],['OEBPS/b.opf',opf(id).replace('PART',name)],
  ['OEBPS/'+name+'.xhtml',xhtml],['OEBPS/mock.css',css]
])).arrayBuffer());
const [source,target,wrong]=await Promise.all([fixture('episode1',old),fixture('E001',current),fixture('E001',current,'urn:unit-test:another-book')]);
const types={'.html':'text/html;charset=utf-8','.css':'text/css','.mjs':'text/javascript','.js':'text/javascript'};
const server=createServer(async(req,res)=>{
  try {
    const p=path.resolve(core,'.'+new URL(req.url,'http://localhost').pathname);
    if(!p.startsWith(core+path.sep)){res.writeHead(404).end();return;}
    const b=await fs.readFile(p);res.writeHead(200,{'content-type':types[path.extname(p)]||'application/octet-stream'}).end(b);
  } catch {res.writeHead(404).end();}
});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
const url='http://127.0.0.1:'+server.address().port;
let browser;const dir=await fs.mkdtemp(path.join(os.tmpdir(),'novlina-repair-test-'));
try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||process.env.CHROMIUM_PATH||await fs.access('/usr/bin/google-chrome').then(()=>'/usr/bin/google-chrome',()=>undefined),args:['--no-sandbox']});
  const context=await browser.newContext({acceptDownloads:true,viewport:{width:390,height:850}});
  const page=await context.newPage();const network=[], errors=[];
  page.on('request',r=>network.push(r.url()));page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url+'/epub-repair.html',{waitUntil:'networkidle'});
  const count=network.length;
  assert.match(await page.title(),/EPUB 漏段回填/);
  assert.match(await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content'),/connect-src 'none'/);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await context.setOffline(true);
  const put=(id,name,mimeType,buffer)=>page.locator('#'+id).setInputFiles({name,mimeType,buffer});
  await put('donor','synthetic-source.epub',M,source);
  await put('target','synthetic-wrong.epub',M,wrong);
  await put('gap-list','synthetic-gaps.txt','text/plain',Buffer.from(gaps));
  await page.locator('#scan').click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('书籍标识'));
  assert(await page.locator('#preview').isHidden());
  await put('target','synthetic-target.epub',M,target);
  await page.locator('#scan').click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('可选 1'));
  const rows=page.locator('#rows');
  assert.match(await rows.innerText(),/补回 <样例>/);
  assert(!((await rows.innerText()).includes('此条不应显示')));
  assert.match(await rows.innerText(),/已有译文/);
  assert.equal(await rows.locator('input').count(),1);
  assert(!(await rows.locator('input').isChecked()));
  assert(await page.locator('#prepare').isDisabled());
  await rows.locator('input').check();
  await page.locator('#prepare').click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('已生成 1'));
  async function download(id,name){
    const [d]=await Promise.all([page.waitForEvent('download'),page.locator('#'+id).click()]);
    assert.match(d.suggestedFilename(),/回填副本/);
    const where=path.join(dir,name);await d.saveAs(where);return fs.readFile(where);
  }
  const e=await download('epub-download','result.epub');
  const t=(await download('txt-download','result.txt')).toString('utf8');
  const a=readZip(e.buffer.slice(e.byteOffset,e.byteOffset+e.byteLength));
  assert.deepEqual(await a.get('OEBPS/mock.css'),new TextEncoder().encode(css));
  assert.deepEqual(await a.get('OEBPS/b.opf'),new TextEncoder().encode(opf(mockID).replace('PART','E001')));
  const written=new TextDecoder().decode(await a.get('OEBPS/E001.xhtml'));
  assert.match(written,/class="special" id="E001-P0001"><em>已有一。<\/em>/);
  assert(written.indexOf('E001-P0001')<written.indexOf('E001-P0002')&&written.indexOf('E001-P0002')<written.indexOf('E001-P0004'));
  assert(!written.includes('E001-P0003'));assert(!t.includes('此条不应显示'));assert.match(t,/已有一。\n补回 <样例>。\n第二行。\n已有四。/);
  assert.equal(network.length,count,'Unexpected network requests during file processing');
  assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);
  await page.locator('#reset').click();
  assert(await page.locator('#epub-download').isHidden());
  assert.equal(await page.locator('#donor').inputValue(),'');

  const navDoc='<html xmlns="'+xml+'" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>目次</title></head><body><nav epub:type="toc"><ol><li><a href="E001.xhtml">第1话　〔标题缺口 E001-TITLE〕</a></li></ol></nav></body></html>';
  const ncxDoc='<?xml version="1.0" encoding="UTF-8"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><docTitle><text>合成测试书稿</text></docTitle><navMap><navPoint id="np1" playOrder="1"><navLabel><text>第1话　〔标题缺口 E001-TITLE〕</text></navLabel><content src="E001.xhtml"/></navPoint></navMap></ncx>';
  const donorGeneral=doc('<h1 xml:lang="ja">第一話　写生</h1><h1 xml:lang="zh-CN">第1话　写生</h1><p lang="zh">已有一。</p><p lang="ja">甲。</p><p lang="zh">补回占位。</p><p lang="ja">乙。</p><p lang="zh">插入漏段。</p><p lang="ja">丙。</p><p lang="zh">这是一段足够长的中文译文です。</p><p lang="ja">丁。</p>');
  const targetGeneral='<html xmlns="'+xml+'"><head><title>〔标题缺口 E001-TITLE〕</title></head><body><h1>第1话　〔标题缺口 E001-TITLE〕</h1><p id="E001-P0001">已有一。</p><p id="E001-P0002">〔正文缺口 E001-P0002〕</p><p id="E001-P0004">〔译文缺口 E001-P0004〕</p></body></html>';
  const generalOpf=id=>'<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="book"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="book">'+id+'</dc:identifier><dc:title>合成测试书稿</dc:title></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="one" href="E001.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="nav"/><itemref idref="one"/></spine></package>';
  const packGeneral=async(chapter,id=mockID)=>Buffer.from(await (await zip([
    ['mimetype',M],['META-INF/container.xml',container],['OEBPS/b.opf',generalOpf(id)],
    ['OEBPS/nav.xhtml',navDoc],['OEBPS/toc.ncx',ncxDoc],['OEBPS/E001.xhtml',chapter]
  ])).arrayBuffer());
  const [donorAuto,targetAuto]=await Promise.all([packGeneral(donorGeneral),packGeneral(targetGeneral)]);
  await put('donor','general-source.epub',M,donorAuto);
  await put('target','general-target.epub',M,targetAuto);
  await page.locator('#scan').click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('拟回填'));
  assert.match(await page.locator('#summary').innerText(),/模式 auto/);
  assert.match(await page.locator('#rows').innerText(),/补回占位/);
  assert.match(await page.locator('#rows').innerText(),/插入漏段/);
  assert.match(await page.locator('#rows').innerText(),/警告/);
  assert(!(await page.locator('#prepare').isDisabled()));
  await page.locator('#prepare').click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('已生成回填副本'));
  assert.match(await page.locator('#status').innerText(),/替换正文占位/);
  assert.match(await page.locator('#status').innerText(),/插入缺失段落/);
  assert.match(await page.locator('#status').innerText(),/回填标题/);
  const autoEpub=await download('epub-download','auto.epub');
  const autoZip=readZip(autoEpub.buffer.slice(autoEpub.byteOffset,autoEpub.byteOffset+autoEpub.byteLength));
  const autoChapter=new TextDecoder().decode(await autoZip.get('OEBPS/E001.xhtml'));
  const autoNav=new TextDecoder().decode(await autoZip.get('OEBPS/nav.xhtml'));
  const autoNcx=new TextDecoder().decode(await autoZip.get('OEBPS/toc.ncx'));
  assert.match(autoChapter,/补回占位。/);
  assert.match(autoChapter,/id="E001-P0003"/);
  assert.match(autoChapter,/插入漏段。/);
  assert.match(autoChapter,/这是一段足够长的中文译文です。/);
  assert.match(autoChapter,/<h1>第1话　写生<\/h1>/);
  assert.match(autoNav,/第1话　写生/);
  assert.match(autoNcx,/第1话　写生/);
  assert(!autoChapter.includes('缺口'));

  await page.locator('#reset').click();
  const checklistGeneral='第一话\tE001-P0002\t正文缺口\n第一话\tE001-P0003\t排版漏段\n第一话\tE001-TITLE\t标题缺口\n第一话\tE001-P0001\t旧译保留\n';
  await put('donor','general-source.epub',M,donorAuto);
  await put('target','general-target.epub',M,targetAuto);
  await put('gap-list','Dirty_旧译保留及缺口清单.txt','text/plain',Buffer.from(checklistGeneral));
  await page.locator('#scan').click();
  await page.waitForFunction(()=>document.querySelector('#summary').textContent.includes('模式 checklist'));
  assert.match(await page.locator('#rows').innerText(),/旧译保留/);
  await page.locator('#prepare').click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('已生成回填副本'));
  const listEpub=await download('epub-download','checklist.epub');
  const listZip=readZip(listEpub.buffer.slice(listEpub.byteOffset,listEpub.byteOffset+listEpub.byteLength));
  const listChapter=new TextDecoder().decode(await listZip.get('OEBPS/E001.xhtml'));
  assert.match(listChapter,/补回占位。/);
  assert.match(listChapter,/插入漏段。/);
  assert.match(listChapter,/〔译文缺口 E001-P0004〕/);
  await page.locator('#reset').click();
  const edgeDonor=doc('<h1>第1话　写生</h1><p>边缘甲。</p><p>边缘乙。</p><p>边缘丙。</p>');
  const edgeTarget='<html xmlns="'+xml+'"><head><title>【标题缺口：E1】</title></head><body><h1>第1话　【标题缺口：E1】</h1><p class="gap">【缺口：E001-P0001】</p><p id="E001-P0002"></p></body></html>';
  const edgeOpf='<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="book"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="book">'+mockID+'</dc:identifier><dc:title>合成测试书稿</dc:title></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="one" href="episode1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="nav"/><itemref idref="one"/></spine></package>';
  const edgeNav='<html xmlns="'+xml+'" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>目次</title></head><body><nav epub:type="toc"><ol><li><a href="episode1.xhtml">第1话　【标题缺口：E1】</a></li></ol></nav></body></html>';
  const packEdge=async chapter=>Buffer.from(await (await zip([
    ['mimetype',M],['META-INF/container.xml',container],['OEBPS/b.opf',edgeOpf],
    ['OEBPS/nav.xhtml',edgeNav],['OEBPS/episode1.xhtml',chapter]
  ])).arrayBuffer());
  await put('donor','edge-source.epub',M,await packEdge(edgeDonor));
  await put('target','edge-target.epub',M,await packEdge(edgeTarget));
  await page.locator('#repair-mode').selectOption('auto');
  await page.locator('#scan').click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('拟回填'));
  assert.match(await page.locator('#summary').innerText(),/对齐 exact_basename/);
  assert.match(await page.locator('#rows').innerText(),/边缘甲/);
  await page.locator('#prepare').click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('已生成回填副本'));
  const edgeEpub=await download('epub-download','edge.epub');
  const edgeZip=readZip(edgeEpub.buffer.slice(edgeEpub.byteOffset,edgeEpub.byteOffset+edgeEpub.byteLength));
  const edgeChapter=new TextDecoder().decode(await edgeZip.get('OEBPS/episode1.xhtml'));
  const edgeNavOut=new TextDecoder().decode(await edgeZip.get('OEBPS/nav.xhtml'));
  assert.match(edgeChapter,/边缘甲。/);
  assert.match(edgeChapter,/边缘乙。/);
  assert.match(edgeChapter,/id="E001-P0003"/);
  assert.match(edgeChapter,/边缘丙。/);
  assert.match(edgeChapter,/<h1>第1话　写生<\/h1>/);
  assert.match(edgeNavOut,/第1话　写生/);
  assert(!/class="[^"]*gap/.test(edgeChapter));
  assert(!edgeChapter.includes('缺口'));

  assert.equal(network.length,count,'Unexpected network requests during file processing');
  assert.deepEqual(errors,[]);
  console.log('PASS: EPUB repair offline at mobile width; identity, opt-in, exclusions, layout, paired exports, auto/checklist backfill, expanded placeholders, no requests or stored data.');
}finally{
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
  await fs.rm(dir,{recursive:true,force:true});
}
