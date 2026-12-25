import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createServer} from 'node:http';
import {chromium} from 'playwright-core';
import {zip} from '../site/epub.mjs';
import {alignChapters,detectDonorMode,detectRepairMode,inspectKana,isBodyPlaceholder,isTitlePlaceholder,parseBackfillChecklist,parseGapList,readZip,resolveTitlePlaceholder} from '../site/epub-repair-core.mjs';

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
assert.equal(resolveTitlePlaceholder('第5话　〔标题缺口〕','第5话 标题').newTitle,'第5话 标题');
assert.equal(resolveTitlePlaceholder('第5话　【标题缺口：E5】','校内写生').newTitle,'第5话　校内写生');
assert.equal(resolveTitlePlaceholder('妹妹交换日记番外篇　【标题缺口·2016】','妹妹交换日记番外篇　二〇一六年约定').newTitle,'妹妹交换日记番外篇　二〇一六年约定');
assert.equal(resolveTitlePlaceholder('番外篇【标题缺口】5 前篇【注意】','番外篇　交换日记秘密前篇注意').newTitle,'番外篇　交换日记秘密前篇注意');
assert.equal(resolveTitlePlaceholder('少女交换日记番外篇【妹妹交换日记～【标题缺口】前传～】','少女交换日记番外篇　妹妹交换日记前传完整题').newTitle,'少女交换日记番外篇　妹妹交换日记前传完整题');
assert.equal(resolveTitlePlaceholder('第10话 【标题缺口】','校内写生').newTitle,'第10话 校内写生');

const bodyShapes=['【缺口：E001-P0002】','【译文缺口：E001-P0002】','〔译文缺口 E001-P0002〕','〔缺口：E001-P0002〕','【原文此段未重译，详见缺口清单】','【译文缺口：V1-E004-P0002】','【原文段落缺口】','〔原文段落未译：E001-P0002〕','〔此段缺口，见缺口清单〕','【缺口：该段未重译】'];
for(const shape of bodyShapes)assert.equal(isBodyPlaceholder(shape),true,shape);
const titleShapes=['【标题缺口：E1】','〔标题缺口 E001-TITLE〕','〔标题缺口〕','【标题内容缺口】','（标题缺口）','（原题缺口）','【标题缺口】','〔原标题缺口〕','【缺口】','（【标题缺口】','【标题缺口：V1-E004-P0001】','【分段标题缺口：S1】','【分部标题缺口：S2】','妹妹交换日记番外篇　【标题缺口·2016】','【标题缺失：待补】','[标题缺口-note]','（标题缺口备注）','【缺失标题】','【未译标题】','【待补译标题】','[TITLE_GAP]','[MISSING_TITLE]'];
for(const shape of titleShapes)assert.equal(isTitlePlaceholder(shape),true,shape);
assert.equal(detectDonorMode(['中文一。','日本語ですよ。','中文二。','これも日本語。']).mode,'paired_zh_jp');
assert.equal(detectDonorMode(['日本語の文です。','中文译文一。','日本語の続きです。','中文译文二。']).mode,'paired_jp_zh');
assert.equal(detectDonorMode(['仅有中文甲。','仅有中文乙。']).mode,'zh_only');
assert.equal(detectDonorMode(['これは日本語ですよ。','これも日本語の本文だ。','さらに日本語です。']).mode,'jp_only');
assert.equal(alignChapters(['OEBPS/nav.xhtml','OEBPS/episode1.xhtml'],['OEBPS/nav.xhtml','OEBPS/episode1.xhtml']).strategy,'exact_basename');
assert.equal(alignChapters(['OEBPS/p-titlepage.xhtml','OEBPS/p-002.xhtml','OEBPS/p-003.xhtml'],['OEBPS/p-cover.xhtml','OEBPS/p-001.xhtml','OEBPS/p-002.xhtml','OEBPS/p-003.xhtml']).strategy,'exact_basename');
assert.equal(alignChapters(['OEBPS/alpha.xhtml','OEBPS/beta.xhtml'],['OEBPS/one.xhtml','OEBPS/two.xhtml']).strategy,'spine_1to1');
assert.equal(alignChapters(['OEBPS/episode1.xhtml','OEBPS/episode2.xhtml'],['OEBPS/ep1.xhtml','OEBPS/ep2.xhtml','OEBPS/note.xhtml']).strategy,'episode_num');
assert.equal(alignChapters(['OEBPS/alpha.xhtml','OEBPS/beta.xhtml'],['OEBPS/gamma.xhtml']).strategy,'mismatch');

const tsv='\uFEFF分部\t第一话\tE001-P0002\t正文缺口\n分部\t第一话\tE001-TITLE\t标题缺口\n分部\t第一话\tE001-P0003\t旧译保留\n分部\t第一话\tE001-P0004\t普通漏段\n分部\t第一话\tE001-P0005\t排版丢段\n';
const parsed=parseBackfillChecklist(tsv);
assert.deepEqual(parsed.map(e=>[e.id,e.kind,e.fillable]),[['E001-P0002','正文缺口',true],['E001-TITLE','标题缺口',true],['E001-P0003','旧译保留',false],['E001-P0004','普通漏段',true],['E001-P0005','排版丢段',true]]);
assert.throws(()=>parseBackfillChecklist('第一话\tE001-P0002\t正文缺口\n第一话\tE001-P0002\t普通漏段'),/重复/);
const headed='全书缺口汇总\n共 3 条\n分部\t话名\t稳定段号\t处理状态\n一部\t第四话\tV1-E004-P0002\t译文缺口\n一部\t第四话\tV1-E004-P0003\t未重译缺口\n一部\t第四话\tV1-E004-P0004\t原位完整保留旧译\n一部\t第四话\tE001-P0005\t缺口（插入位置）\n一部\t第四话\tE001-P0006\tgap\n一部\t第四话\tE001-P0007\t排除\n';
assert.deepEqual(parseBackfillChecklist(headed).map(e=>[e.id,e.kind,e.fillable]),[['V1-E004-P0002','译文缺口',true],['V1-E004-P0003','未重译缺口',true],['V1-E004-P0004','原位完整保留旧译',false],['E001-P0005','缺口（插入位置）',true],['E001-P0006','gap',true],['E001-P0007','排除',true]]);
assert.deepEqual(parseBackfillChecklist('第一话\tE001-P0002\n第一话\tE001-TITLE\t标题缺口\n').map(e=>[e.id,e.fillable]),[['E001-P0002',true],['E001-TITLE',true]]);
assert.equal(detectRepairMode(headed),'checklist');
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
  assert.match(listed.files['OEBPS/chapter.xhtml'],/<title>第1话　写生<\/title>/);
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
  const extraAligned=await run(mismatch,target,null,'auto');
  assert.equal(extraAligned.items.find(i=>i.id==='E001-P0002').text,'补回甲。漢\n第二行。');
  const mismatchTarget=Buffer.from(await (await zip([
    ['mimetype',M],['META-INF/container.xml',container],
    ['OEBPS/content.opf',opf({items:'<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="a" href="alpha.xhtml" media-type="application/xhtml+xml"/><item id="b" href="beta.xhtml" media-type="application/xhtml+xml"/>',spine:'<itemref idref="nav"/><itemref idref="a"/><itemref idref="b"/>'})],
    ['OEBPS/nav.xhtml',nav],['OEBPS/toc.ncx',ncx],
    ['OEBPS/alpha.xhtml',wrap('甲','<h1>甲</h1><p id="E001-P0001">〔译文缺口 E001-P0001〕</p>')],
    ['OEBPS/beta.xhtml',wrap('乙','<h1>乙</h1><p id="E002-P0001">〔译文缺口 E002-P0001〕</p>')]
  ])).arrayBuffer());
  const mismatchDonor=Buffer.from(await (await zip([
    ['mimetype',M],['META-INF/container.xml',container],
    ['OEBPS/content.opf',opf({items:'<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="g" href="gamma.xhtml" media-type="application/xhtml+xml"/>',spine:'<itemref idref="nav"/><itemref idref="g"/>'})],
    ['OEBPS/nav.xhtml',nav],['OEBPS/toc.ncx',ncx],
    ['OEBPS/gamma.xhtml',wrap('丙','<h1>丙</h1><p>只有一章。</p>')]
  ])).arrayBuffer());
  await assert.rejects(()=>run(mismatchDonor,mismatchTarget,null,'auto'),/chapter_count_mismatch|章节数不一致/);

  const packNamed=async(entries,chapterItems,spineItems)=>{
    const itemXml=chapterItems.map(([id,href])=>'<item id="'+id+'" href="'+href+'" media-type="application/xhtml+xml"/>').join('');
    const spineXml=spineItems.map(id=>'<itemref idref="'+id+'"/>').join('');
    return Buffer.from(await (await zip([
      ['mimetype',M],['META-INF/container.xml',container],
      ['OEBPS/content.opf',opf({items:'<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>'+itemXml,spine:'<itemref idref="nav"/>'+spineXml})],
      ['OEBPS/nav.xhtml',nav],['OEBPS/toc.ncx',ncx],
      ...entries
    ])).arrayBuffer());
  };

  const offDonor=await packNamed([['OEBPS/episode1.xhtml',wrap('第一话','<h1>第1话　微笑</h1><p>不该错位的第一段。</p><p>第一话第二段。</p>')]],[['chap','episode1.xhtml']],['chap']);
  const offTarget=await packNamed([['OEBPS/episode1.xhtml',wrap('【标题缺口：E2】','<h1>第2话　【标题缺口：E2】</h1><p id="E002-P0001">【缺口：E002-P0001】</p><p id="E002-P0002">第一话第二段。</p>')]],[['chap','episode1.xhtml']],['chap']);
  const off=await run(offDonor,offTarget,null,'auto');
  assert.equal(off.items.find(i=>i.id==='E002-P0001').text,'不该错位的第一段。');
  assert.match(off.files['OEBPS/episode1.xhtml'],/不该错位的第一段。/);
  assert.match(off.files['OEBPS/episode1.xhtml'],/第1话　微笑|第2话　第1话　微笑|第2话　微笑/);

  const commercialDonor=await packNamed([
    ['OEBPS/p-cover.xhtml',wrap('封面','<h1>封面</h1><p>封面。</p>')],
    ['OEBPS/p-001.xhtml',wrap('宣','<h1>宣传</h1><p>宣传。</p>')],
    ['OEBPS/p-002.xhtml',wrap('贵族','<h1 id="V1-E004-P0001">第四话　母女</h1><p>第四话　母女</p><p>商业第一段。</p><p>商业第二段。</p>')]
  ],[['c','p-cover.xhtml'],['a','p-001.xhtml'],['b','p-002.xhtml']],['c','a','b']);
  const commercialTarget=await packNamed([
    ['OEBPS/p-titlepage.xhtml',wrap('扉页','<h1>扉页</h1>')],
    ['OEBPS/p-002.xhtml',wrap('【标题缺口：V1-E004-P0001】','<h1 id="V1-E004-P0001">【标题缺口：V1-E004-P0001】</h1><p class="gap" id="V1-E004-P0002">【译文缺口：V1-E004-P0002】</p>')]
  ],[['t','p-titlepage.xhtml'],['b','p-002.xhtml']],['t','b']);
  const commercial=await run(commercialDonor,commercialTarget,null,'auto');
  assert.equal(commercial.items.find(i=>i.id==='V1-E004-P0002').text,'商业第一段。');
  assert.equal(commercial.items.find(i=>i.id==='V1-E004-P0003').state,'insert');
  assert(!commercial.items.some(i=>i.id==='V1-E004-P0001'));
  assert.match(commercial.files['OEBPS/p-002.xhtml'],/商业第一段。/);
  assert.match(commercial.files['OEBPS/p-002.xhtml'],/商业第二段。/);
  assert(!/class="[^"]*gap/.test(commercial.files['OEBPS/p-002.xhtml']));
  assert(!/<p\b[^>]*id="V1-E004-P0001"/u.test(commercial.files['OEBPS/p-002.xhtml']));

  const noIdTarget=await packEpub(wrap('无编号','<h1>无编号</h1><p class="gap">【缺口：E001-P0001】</p><p class="gap">【原文段落缺口】</p>'));
  const noIdDonor=await packEpub(wrap('无编号','<h1>无编号</h1><p>无编号甲。</p><p>无编号乙。</p>'));
  const noId=await run(noIdDonor,noIdTarget,null,'auto');
  assert.equal(noId.items.find(i=>i.id==='E001-P0001').text,'无编号甲。');
  assert.equal(noId.items.find(i=>i.state==='replace-placeholder'&&i.text==='无编号乙。').text,'无编号乙。');
  assert.match(noId.files['OEBPS/chapter.xhtml'],/无编号甲。/);
  assert.match(noId.files['OEBPS/chapter.xhtml'],/无编号乙。/);
  assert(!/class="[^"]*gap/.test(noId.files['OEBPS/chapter.xhtml']));

  const emptyTarget=await packEpub(wrap('空段','<h1>空段</h1><p id="E001-P0001"></p><p class="blank" id="E001-P0002"></p><p id="E001-P0003">　</p>'));
  const emptyDonor=await packEpub(wrap('空段','<h1>空段</h1><p>填空甲。</p><p>不应填空白。</p><p>填空丙。</p>'));
  const empty=await run(emptyDonor,emptyTarget,null,'auto');
  assert.equal(empty.items.find(i=>i.id==='E001-P0001').text,'填空甲。');
  assert.equal(empty.items.find(i=>i.id==='E001-P0003').text,'填空丙。');
  assert(!empty.items.some(i=>i.id==='E001-P0002'));
  assert.match(empty.files['OEBPS/chapter.xhtml'],/填空甲。/);
  assert.match(empty.files['OEBPS/chapter.xhtml'],/class="blank" id="E001-P0002"><\/p>|<p class="blank" id="E001-P0002"><\/p>|<p class="blank" id="E001-P0002"\/>/);

  const tailTarget=await packEpub(wrap('章末','<h1>章末</h1><p id="E001-P0001">已有首段。</p>'));
  const tailDonor=await packEpub(wrap('章末','<h1>章末</h1><p>已有首段。</p><p>章末补回乙。</p><p>章末补回丙。</p>'));
  const tail=await run(tailDonor,tailTarget,null,'auto');
  assert.deepEqual(tail.items.filter(i=>i.state==='insert').map(i=>i.id),['E001-P0002','E001-P0003']);
  assert.match(tail.files['OEBPS/chapter.xhtml'],/章末补回乙。/);
  assert.match(tail.files['OEBPS/chapter.xhtml'],/章末补回丙。/);

  const zeroTarget=await packNamed([
    ['OEBPS/E001.xhtml',wrap('前章','<h1>前章</h1><p id="E001-P0001">前章保留。</p>')],
    ['OEBPS/E046.xhtml',wrap('空章','<h1>空章标题</h1>')]
  ],[['one','E001.xhtml'],['chap','E046.xhtml']],['one','chap']);
  const zeroDonor=await packNamed([
    ['OEBPS/E001.xhtml',wrap('前章','<h1>前章</h1><p>前章保留。</p>')],
    ['OEBPS/E046.xhtml',wrap('空章','<h1>空章标题</h1><p>整章甲。</p><p>整章乙。</p>')]
  ],[['one','E001.xhtml'],['chap','E046.xhtml']],['one','chap']);
  const zero=await run(zeroDonor,zeroTarget,null,'auto');
  assert.equal(zero.items.filter(i=>i.state==='insert').length,2);
  assert.match(zero.files['OEBPS/E046.xhtml'],/整章甲。/);
  assert.match(zero.files['OEBPS/E046.xhtml'],/整章乙。/);
  assert(zero.files['OEBPS/E046.xhtml'].indexOf('空章标题')<zero.files['OEBPS/E046.xhtml'].indexOf('整章甲。'));

  const titleTarget=await packEpub(wrap('〔标题缺口〕','<h1>第5话　〔标题缺口〕</h1><p id="E001-P0001">正文保留。</p>'));
  const titleDonor=await packEpub(wrap('第5话 新题','<h1>第5话 新题</h1><p>正文保留。</p>'));
  const titled=await run(titleDonor,titleTarget,null,'auto');
  assert.equal(titled.items.find(i=>i.state==='title').text,'第5话 新题');
  assert.match(titled.files['OEBPS/chapter.xhtml'],/<h1>第5话 新题<\/h1>/);
  assert(!titled.files['OEBPS/chapter.xhtml'].includes('第5话　第5话'));
  assert.match(titled.files['OEBPS/nav.xhtml'],/第5话 新题/);
  assert.match(titled.files['OEBPS/toc.ncx'],/第5话 新题/);

  const jpzhDonor=await packEpub(wrap('交错','<h1>交错</h1><p>これは日本語ですよ。</p><p>日文在前的中文。</p><p>続きの日本語です。</p><p>第二段中文。</p>'));
  const jpzhTarget=await packEpub(wrap('交错','<h1>交错</h1><p id="E001-P0001">〔缺口：E001-P0001〕</p><p id="E001-P0002">〔缺口：E001-P0002〕</p>'));
  const jpzh=await run(jpzhDonor,jpzhTarget,null,'auto');
  assert.equal(jpzh.items.find(i=>i.id==='E001-P0001').text,'日文在前的中文。');
  assert.equal(jpzh.items.find(i=>i.id==='E001-P0002').text,'第二段中文。');
  assert(!jpzh.files['OEBPS/chapter.xhtml'].includes('これは日本語'));

  const mixedDonor=await packNamed([
    ['OEBPS/episode1.xhtml',wrap('一','<h1>第一话</h1><p>混合中文。</p><p>これは日本語です。</p>')],
    ['OEBPS/episode2.xhtml',wrap('二','<h1>第二话</h1><p>これは未翻訳の日本語です。</p><p>まだ日本語の本文です。</p><p>さらに日本語が続く。</p>')]
  ],[['a','episode1.xhtml'],['b','episode2.xhtml']],['a','b']);
  const mixedTarget=await packNamed([
    ['OEBPS/episode1.xhtml',wrap('一','<h1>第一话</h1><p id="E001-P0001">【缺口：E001-P0001】</p>')],
    ['OEBPS/episode2.xhtml',wrap('二','<h1>第二话</h1><p id="E002-P0001">【缺口：E002-P0001】</p>')]
  ],[['a','episode1.xhtml'],['b','episode2.xhtml']],['a','b']);
  const mixed=await run(mixedDonor,mixedTarget,null,'auto');
  assert.equal(mixed.items.find(i=>i.id==='E001-P0001').text,'混合中文。');
  assert.equal(mixed.problems.find(i=>i.id==='E002-P0001').reason,'donor_chapter_jp_only');
  assert.match(mixed.files['OEBPS/episode1.xhtml'],/混合中文。/);
  assert.match(mixed.files['OEBPS/episode2.xhtml'],/【缺口：E002-P0001】/);

  const listedVol=await run(commercialDonor,commercialTarget,'前言\n分部\t话名\t段号\t类型\n一\t第四话\tV1-E004-P0002\t译文缺口\n一\t第四话\tV1-E004-P0003\t缺口\n','checklist');
  assert.deepEqual(listedVol.items.map(i=>[i.id,i.state]),[['V1-E004-P0002','replace-placeholder'],['V1-E004-P0003','insert']]);

  const textOfTag=(src,tag)=>{
    const m=String(src).match(new RegExp('<'+tag+'\\b[^>]*>([\\s\\S]*?)</'+tag+'>','u'));
    return m?m[1].replace(/<[^>]+>/gu,'').trim():'';
  };
  const navLinkText=(src,href)=>{
    const m=String(src).match(new RegExp('<a\\b[^>]*href="'+href.replace('.','\\.')+'"[^>]*>([\\s\\S]*?)</a>','u'));
    return m?m[1].replace(/<[^>]+>/gu,'').trim():'';
  };
  const ncxText=(src,href)=>{
    const block=String(src).match(new RegExp('<navPoint\\b[\\s\\S]*?<content\\b[^>]*src="'+href.replace('.','\\.')+'"[\\s\\S]*?</navPoint>|<navPoint\\b[\\s\\S]*?<navLabel>[\\s\\S]*?</navLabel>[\\s\\S]*?<content\\b[^>]*src="'+href.replace('.','\\.')+'"[\\s\\S]*?</navPoint>','u'));
    const m=(block?block[0]:String(src)).match(/<navLabel>\s*<text>([\s\S]*?)<\/text>\s*<\/navLabel>/u);
    return m?m[1].trim():'';
  };
  const packTitleCase=async(href,chapterTitle,heading,donorTitle)=>{
    const chapter=wrap(chapterTitle,'<h1>'+heading+'</h1><p id="E024-P0001">正文保留。</p>');
    const donorChapter=wrap(donorTitle,'<h1>'+donorTitle+'</h1><p>正文保留。</p>');
    const navDoc='<?xml version="1.0" encoding="UTF-8"?><html xmlns="'+xml+'" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>目次</title></head><body><nav epub:type="toc"><h1>目次</h1><ol><li><a href="'+href+'">'+heading+'</a></li></ol></nav></body></html>';
    const ncxDoc='<?xml version="1.0" encoding="UTF-8"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="urn:unit-test:backfill"/></head><docTitle><text>合成测试书稿</text></docTitle><navMap><navPoint id="np1" playOrder="1"><navLabel><text>'+heading+'</text></navLabel><content src="'+href+'"/></navPoint></navMap></ncx>';
    const itemsXml='<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="chap" href="'+href+'" media-type="application/xhtml+xml"/>';
    const spineXml='<itemref idref="nav"/><itemref idref="chap"/>';
    const pack=async body=>Buffer.from(await (await zip([
      ['mimetype',M],['META-INF/container.xml',container],
      ['OEBPS/content.opf',opf({items:itemsXml,spine:spineXml})],
      ['OEBPS/nav.xhtml',navDoc],['OEBPS/toc.ncx',ncxDoc],['OEBPS/'+href,body]
    ])).arrayBuffer());
    return {donor:await pack(donorChapter),target:await pack(chapter)};
  };
  const assertCleanTitle=(result,href,expected,label)=>{
    const chapter=result.files['OEBPS/'+href];
    assert.equal(textOfTag(chapter,'title'),expected,label+' title');
    assert.equal(textOfTag(chapter,'h1'),expected,label+' h1');
    assert.equal(navLinkText(result.files['OEBPS/nav.xhtml'],href),expected,label+' nav');
    assert.equal(ncxText(result.files['OEBPS/toc.ncx'],href),expected,label+' ncx');
    assert.equal(textOfTag(chapter,'title'),textOfTag(chapter,'h1'),label+' title/h1');
    assert(!chapter.includes('标题缺口'),label+' leftover chapter');
    assert(!result.files['OEBPS/nav.xhtml'].includes('标题缺口'),label+' leftover nav');
    assert(!result.files['OEBPS/toc.ncx'].includes('标题缺口'),label+' leftover ncx');
  };

  const suffixTitle='妹妹交换日记番外篇　【标题缺口·2016】';
  const suffixDonor='妹妹交换日记番外篇　二〇一六年约定';
  const suffixPack=await packTitleCase('episode24.xhtml',suffixTitle,suffixTitle,suffixDonor);
  const suffixAuto=await run(suffixPack.donor,suffixPack.target,null,'auto');
  assert.equal(suffixAuto.items.find(i=>i.state==='title')?.id,'E024-TITLE');
  assertCleanTitle(suffixAuto,'episode24.xhtml',suffixDonor,'suffixed auto');
  const suffixListed=await run(suffixPack.donor,suffixPack.target,'番外\tE024-TITLE\t标题缺口\n','checklist');
  assert.equal(suffixListed.items.find(i=>i.id==='E024-TITLE')?.state,'title');
  assertCleanTitle(suffixListed,'episode24.xhtml',suffixDonor,'suffixed checklist');

  const partialTitle='番外篇【标题缺口】5 前篇【注意】';
  const partialDonor='番外篇　交换日记秘密前篇注意文';
  const partialPack=await packTitleCase('episode10.xhtml',partialTitle,partialTitle,partialDonor);
  const partialAuto=await run(partialPack.donor,partialPack.target,null,'auto');
  assertCleanTitle(partialAuto,'episode10.xhtml',partialDonor,'partial auto');
  assert.equal(textOfTag(partialAuto.files['OEBPS/episode10.xhtml'],'title').length,partialDonor.length);

  const nestedTitle='少女交换日记番外篇【妹妹交换日记～【标题缺口】前传～】';
  const nestedDonor='少女交换日记番外篇　妹妹交换日记前传完整题名';
  const nestedPack=await packTitleCase('episode29.xhtml',nestedTitle,nestedTitle,nestedDonor);
  const nestedAuto=await run(nestedPack.donor,nestedPack.target,null,'auto');
  assertCleanTitle(nestedAuto,'episode29.xhtml',nestedDonor,'nested auto');
  assert.equal(textOfTag(nestedAuto.files['OEBPS/episode29.xhtml'],'h1').length,nestedDonor.length);

  const packed=readZip((await packEpub(targetBody)).buffer);
  assert.equal(packed.names[0],'mimetype');
  console.log('PASS: bilingual pairing, ruby/br, checklist vs auto, placeholder/title/nav/ncx, insertion order, kana warning/problem, monolingual fallback, basename/commercial alignment, no-id/empty/gap placeholders, tail and empty-chapter insertion, title variants, suffixed/embedded titles, jp-zh and mixed donor modes.');
}finally{
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
}
