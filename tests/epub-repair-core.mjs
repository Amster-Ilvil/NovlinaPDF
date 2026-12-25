import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createServer} from 'node:http';
import {chromium} from 'playwright-core';
import {zip} from '../site/epub.mjs';
import {detectRepairMode,inspectKana,parseBackfillChecklist,parseGapList,readZip,resolveTitlePlaceholder} from '../site/epub-repair-core.mjs';

const M='application/epub+zip';
const xml='http://www.w3.org/1999/xhtml';
const container='<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>';
const wrap=(title,body)=>'<?xml version="1.0" encoding="UTF-8"?><html xmlns="'+xml+'"><head><title>'+title+'</title></head><body>'+body+'</body></html>';
const opf=({title='合成测试书稿',items,spine})=>'<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="book"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="book">urn:unit-test:backfill</dc:identifier><dc:title>'+title+'</dc:title></metadata><manifest>'+items+'</manifest><spine>'+spine+'</spine></package>';

assert.equal(inspectKana('普通中文译文'),null);
assert.equal(inspectKana('中文・间隔'),null);
assert.equal(inspectKana('这是一段足够长的中文译文です').level,'warning');
assert.equal(inspectKana('これは日本語の本文です').level,'problem');
assert.deepEqual(resolveTitlePlaceholder('第4话　〔标题缺口 E005-TITLE〕','第4话　校内写生'),{prefix:'第4话　',newTitle:'第4话　校内写生',replacement:'校内写生',orig:'第4话　〔标题缺口 E005-TITLE〕'});
assert.equal(resolveTitlePlaceholder('第4话　〔标题缺口 E005-TITLE〕','校内写生').newTitle,'第4话　校内写生');
assert.equal(resolveTitlePlaceholder('〔标题缺口 E005-TITLE〕','校内写生').replacement,'校内写生');

const tsv='\uFEFF分部\t第一话\tE001-P0002\t正文缺口\n分部\t第一话\tE001-TITLE\t标题缺口\n分部\t第一话\tE001-P0003\t旧译保留\n分部\t第一话\tE001-P0004\t普通漏段\n分部\t第一话\tE001-P0005\t排版丢段\n';
const parsed=parseBackfillChecklist(tsv);
assert.deepEqual(parsed.map(e=>[e.id,e.kind,e.fillable]),[['E001-P0002','正文缺口',true],['E001-TITLE','标题缺口',true],['E001-P0003','旧译保留',false],['E001-P0004','普通漏段',true],['E001-P0005','排版丢段',true]]);
assert.throws(()=>parseBackfillChecklist('第一话\tE001-P0002\t正文缺口\n第一话\tE001-P0002\t普通漏段'),/重复/);
assert.equal(detectRepairMode(null),'auto');
assert.equal(detectRepairMode(tsv),'checklist');
const legacy='二、缺口\n一\t第一话\tE001-P0002\t4\t普通漏段\n';
assert.equal(detectRepairMode(legacy),'legacy');
assert.deepEqual([...parseGapList(legacy)],[['E001-P0002',true]]);

const donorBilingual=wrap('第一話','<h1 xml:lang="ja">第一話　写生</h1><h1 xml:lang="zh-CN">第1话　写生</h1><p>已有甲。</p><p xml:lang="ja">日本語甲。</p><p>补回甲。<ruby>漢<rt>かん</rt></ruby><br/>第二行。</p><p lang="ja">日本語乙。</p><p>插入乙。</p><p xml:lang="ja">日本語丙。</p><p>保留丁。</p><p lang="ja">日本語丁。</p>');
const donorMono=wrap('仅中文','<h1>仅中文章</h1><p>单语甲。</p><p></p><p>单语乙。<br/>续行。</p>');
const targetBody=wrap('〔标题缺口 E001-TITLE〕','<h1>第1话　〔标题缺口 E001-TITLE〕</h1><p class="keep" id="E001-P0001">已有译文。</p><p class="blank" id="E001-P0002">〔译文缺口 E001-P0002〕</p><p class="keep" id="E001-P0004">保留丁。</p>');
const nav='<?xml version="1.0" encoding="UTF-8"?><html xmlns="'+xml+'" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>目次</title></head><body><nav epub:type="toc"><h1>目次</h1><ol><li><a href="chapter.xhtml">第1话　〔标题缺口 E001-TITLE〕</a></li></ol></nav></body></html>';
const ncx='<?xml version="1.0" encoding="UTF-8"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="urn:unit-test:backfill"/></head><docTitle><text>合成测试书稿</text></docTitle><navMap><navPoint id="np1" playOrder="1"><navLabel><text>第1话　〔标题缺口 E001-TITLE〕</text></navLabel><content src="chapter.xhtml"/></navPoint></navMap></ncx>';
const items='<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="chap" href="chapter.xhtml" media-type="application/xhtml+xml"/>';
const spine='<itemref idref="nav"/><itemref idref="chap"/>';
async function packEpub(chapter,extra=[]){
  return Buffer.from(await (await zip([
    ['mimetype',M],['META-INF/container.xml',container],
    ['OEBPS/content.opf',opf({items,spine})],
    ['OEBPS/nav.xhtml',nav],['OEBPS/toc.ncx',ncx],['OEBPS/chapter.xhtml',chapter],
    ...extra
  ])).arrayBuffer());
}

const coreRoot=path.resolve(process.env.NOVLINA_STATIC_ROOT||'dist');
const types={'.html':'text/html;charset=utf-8','.css':'text/css','.mjs':'text/javascript','.js':'text/javascript'};
const server=createServer(async(req,res)=>{
  try{
    const p=path.resolve(coreRoot,'.'+new URL(req.url,'http://localhost').pathname);
    if(!p.startsWith(coreRoot+path.sep)){res.writeHead(404).end();return;}
    const b=await fs.readFile(p);res.writeHead(200,{'content-type':types[path.extname(p)]||'application/octet-stream'}).end(b);
  }catch{res.writeHead(404).end();}
});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
const url='http://127.0.0.1:'+server.address().port;
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||process.env.CHROMIUM_PATH||await fs.access('/usr/bin/google-chrome').then(()=>'/usr/bin/google-chrome',()=>undefined),args:['--no-sandbox']});
  const page=await browser.newPage();
  await page.goto(url+'/epub-repair.html',{waitUntil:'networkidle'});
  const run=async(donor,target,list,mode)=>page.evaluate(async({donor,target,list,mode})=>{
    const core=await import('./epub-repair-core.mjs');
    const {zip}=await import('./epub.mjs').catch(()=>import('./epub-v050.js'));
    const plan=await core.prepareBackfill(Uint8Array.from(donor).buffer,Uint8Array.from(target).buffer,list,{mode});
    const exported=plan.items.length?await core.exportBackfill(plan,zip):null;
    const files={};
    if(exported){
      const bytes=new Uint8Array(await exported.epub.arrayBuffer());
      const zipRead=core.readZip(bytes.buffer);
      for(const name of zipRead.names)files[name]=new TextDecoder().decode(await zipRead.get(name));
      files.__first=zipRead.names[0];
      files.__mimeMethod=bytes[8]|bytes[9]<<8;
    }
    return {mode:plan.mode,items:plan.items.map(i=>({id:i.id,state:i.state,text:i.text,warning:i.warning||null})),skipped:plan.skipped,problems:plan.problems,warnings:plan.warnings,byState:plan.byState,files,report:exported?.report||null};
  },{donor:[...donor],target:[...target],list,mode});

  const donor=await packEpub(donorBilingual);
  const target=await packEpub(targetBody);
  const checklist='第一话\tE001-P0002\t正文缺口\n第一话\tE001-P0003\t普通漏段\n第一话\tE001-TITLE\t标题缺口\n第一话\tE001-P0004\t旧译保留\n';
  const listed=await run(donor,target,checklist,'checklist');
  assert.equal(listed.mode,'checklist');
  assert.deepEqual(listed.items.map(i=>[i.id,i.state]),[['E001-TITLE','title'],['E001-P0002','replace-placeholder'],['E001-P0003','insert']]);
  assert.equal(listed.items.find(i=>i.id==='E001-P0002').text,'补回甲。漢\n第二行。');
  assert.equal(listed.items.find(i=>i.id==='E001-P0003').text,'插入乙。');
  assert.equal(listed.items.find(i=>i.id==='E001-TITLE').text,'第1话　写生');
  assert.deepEqual(listed.skipped,[{id:'E001-P0004',reason:'not fillable: 旧译保留'}]);
  assert.equal(listed.warnings.length,0);
  assert.match(listed.files['OEBPS/chapter.xhtml'],/<p class="blank" id="E001-P0002">补回甲。漢<br\s*\/?>第二行。<\/p>/);
  assert.match(listed.files['OEBPS/chapter.xhtml'],/<p class="keep" id="E001-P0001">已有译文。<\/p>/);
  assert.match(listed.files['OEBPS/chapter.xhtml'],/id="E001-P0003"/);
  assert(listed.files['OEBPS/chapter.xhtml'].indexOf('E001-P0002')<listed.files['OEBPS/chapter.xhtml'].indexOf('E001-P0003'));
  assert(listed.files['OEBPS/chapter.xhtml'].indexOf('E001-P0003')<listed.files['OEBPS/chapter.xhtml'].indexOf('E001-P0004'));
  assert(!/id="E001-P0003"[^>]*class="blank"|class="blank"[^>]*id="E001-P0003"/.test(listed.files['OEBPS/chapter.xhtml']));
  assert.match(listed.files['OEBPS/chapter.xhtml'],/<h1>第1话　写生<\/h1>/);
  assert.match(listed.files['OEBPS/chapter.xhtml'],/<title>写生<\/title>/);
  assert.match(listed.files['OEBPS/nav.xhtml'],/第1话　写生/);
  assert.match(listed.files['OEBPS/toc.ncx'],/第1话　写生/);
  assert(!listed.files['OEBPS/chapter.xhtml'].includes('缺口'));
  assert(!listed.files['OEBPS/nav.xhtml'].includes('缺口'));
  assert.equal(listed.files.__first,'mimetype');
  assert.equal(listed.report.applied,3);
  assert.equal(listed.report.byState['replace-placeholder'],1);
  assert.equal(listed.report.byState.insert,1);
  assert.equal(listed.report.byState.title,1);

  const auto=await run(donor,target,null,'auto');
  assert.equal(auto.mode,'auto');
  assert.deepEqual(auto.items.map(i=>[i.id,i.state]).sort(),listed.items.map(i=>[i.id,i.state]).sort());
  assert.match(auto.files['OEBPS/chapter.xhtml'],/补回甲。漢<br\s*\/?>第二行。/);

  const kanaTarget=wrap('章','<h1>章</h1><p id="E001-P0001">〔正文缺口 E001-P0001〕</p><p id="E001-P0002">〔缺口 E001-P0002〕</p><p id="E001-P0003">〔译文缺口 E001-P0003〕</p>');
  const kanaDonor=wrap('章','<h1>章</h1><p>这是一段足够长的中文译文です。</p><p lang="ja">警告。</p><p>これは日本語の本文です。</p><p lang="ja">问题。</p><p>安全中文。</p><p lang="ja">安全。</p>');
  const kana=await run(await packEpub(kanaDonor),await packEpub(kanaTarget),null,'auto');
  assert.equal(kana.items.find(i=>i.id==='E001-P0001').warning,'donor Chinese text keeps a short Japanese fragment (kana)');
  assert.equal(kana.warnings[0].id,'E001-P0001');
  assert.equal(kana.problems.find(i=>i.id==='E001-P0002').reason,'donor text looks Japanese (kana)');
  assert(!kana.items.some(i=>i.id==='E001-P0002'));
  assert.match(kana.files['OEBPS/chapter.xhtml'],/这是一段足够长的中文译文です。/);
  assert.match(kana.files['OEBPS/chapter.xhtml'],/〔缺口 E001-P0002〕/);
  assert.match(kana.files['OEBPS/chapter.xhtml'],/安全中文。/);

  const mono=await run(await packEpub(donorMono),await packEpub(wrap('仅中文章','<h1>仅中文章</h1><p id="E001-P0001">〔译文缺口 E001-P0001〕</p>')),null,'auto');
  assert.equal(mono.items.find(i=>i.id==='E001-P0001').text,'单语甲。');
  assert.equal(mono.items.find(i=>i.id==='E001-P0002').state,'insert');
  assert.equal(mono.items.find(i=>i.id==='E001-P0002').text,'单语乙。\n续行。');
  assert.match(mono.files['OEBPS/chapter.xhtml'],/单语乙。<br\s*\/?>续行。/);

  const mismatch=Buffer.from(await (await zip([
    ['mimetype',M],['META-INF/container.xml',container],
    ['OEBPS/content.opf',opf({items:items+'<item id="extra" href="extra.xhtml" media-type="application/xhtml+xml"/>',spine:spine+'<itemref idref="extra"/>'})],
    ['OEBPS/nav.xhtml',nav],['OEBPS/toc.ncx',ncx],['OEBPS/chapter.xhtml',donorBilingual],
    ['OEBPS/extra.xhtml',wrap('二','<h1>二</h1><p>多余。</p><p lang="ja">余分。</p>')]
  ])).arrayBuffer());
  await assert.rejects(()=>run(mismatch,target,null,'auto'),/章节数不一致/);

  const packed=readZip((await packEpub(targetBody)).buffer);
  assert.equal(packed.names[0],'mimetype');
  console.log('PASS: bilingual pairing, ruby/br, checklist vs auto, placeholder/title/nav/ncx, insertion order, kana warning/problem, monolingual fallback.');
}finally{
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
}
