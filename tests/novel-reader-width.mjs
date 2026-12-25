import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createServer} from 'node:http';
import {chromium} from 'playwright-core';
const root=path.resolve(process.env.NOVLINA_STATIC_ROOT||'dist');
const baseline=process.env.NOVLINA_WIDTH_BASELINE?path.resolve(process.env.NOVLINA_WIDTH_BASELINE):null;
const out=path.resolve(process.env.QA_OUT||'qa-output/reader-width');await fs.mkdir(out,{recursive:true});
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://localhost');const before=url.pathname.startsWith('/before/');
  const folder=before?baseline:root;if(!folder){res.writeHead(404).end();return}
  const rel=url.pathname.replace(/^\/(?:before|after)\//,'');const p=path.resolve(folder,rel);
  if(!p.startsWith(folder+path.sep)){res.writeHead(404).end();return}
  const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.js':'text/javascript; charset=utf-8'}[path.extname(p)]||'application/octet-stream';
  const bytes=await fs.readFile(p);res.writeHead(200,{'Content-Type':mime}).end(bytes)
 }catch{res.writeHead(404).end()}
});
await new Promise((ok,err)=>{server.once('error',err);server.listen(0,'127.0.0.1',ok)});
const origin='http://127.0.0.1:'+server.address().port;
const paragraphs=[
 '清晨的光穿过山谷，落在窗边的木桌上。远处的海面泛着淡淡的银光，鸟群从森林的边缘飞起。旅人翻开旧日记，听见屋檐下的风铃再次响起，忽然想起那些已经走过的漫长小路。如今旅途尚未结束，而新的风景正等待他去发现。',
 '沿着石板路走到镇口，晨雾逐渐散去。面包店刚刚开门，空气里弥漫着温暖的麦香。街角的钟楼敲响，行人从相邻的巷子里走出来，互相道一声早安。旅人停下脚步，伸手接住落在肩头的树叶，露出了一个久违的微笑。',
 '离开镇子以后，道路开始向高处延伸。风从山脊越过，吹得衣角轻轻扬起，脚下的溪流顺着石缝奔向远方。越往前走，视野越开阔，眼前的世界仿佛也随之变得更宽广。',
 '他在山坡上坐下，看着云影慢慢越过原野。虽然只是普通的一天，却很适合停下来读几页书。每一行文字都清楚而舒展，让人不必频繁换行，也不会因为太长的句子而失去阅读节奏。'
];
const txt='第一话 山谷中的清晨\n\n'+Array.from({length:18},(_,i)=>paragraphs[i%paragraphs.length]).join('\n\n')+'\n\n'+('W'.repeat(900))+'\n\n第二话 夜色\n星光闪耀，阅读仍然继续。';
const input={name:'山谷中的清晨.txt',mimeType:'text/plain',buffer:Buffer.from(txt)};
let browser;
try{
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH||process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 const errors=[],external=[];
 function watch(ctx){ctx.on('page',p=>p.on('pageerror',e=>errors.push(String(e))));ctx.on('request',r=>{if(!r.url().startsWith(origin)&&!r.url().startsWith('blob:'))external.push(r.url())})}
 async function open(ctx,route='after'){const page=await ctx.newPage();await page.goto(origin+'/'+route+'/novel-reader.html');await page.locator('#book-file').setInputFiles(input);await page.locator('#workspace').waitFor({state:'visible'});return page}
 async function metrics(p){return p.evaluate(()=>{
  const paper=document.getElementById('reading-paper'),scroll=document.getElementById('reading-scroll'),content=document.getElementById('chapter-content');
  const style=getComputedStyle(paper),rect=paper.getBoundingClientRect(),shell=scroll.getBoundingClientRect();
  return {viewport:innerWidth,paper:Math.round(rect.width),text:Math.round(content.getBoundingClientRect().width),available:scroll.clientWidth,paddingLeft:parseFloat(style.paddingLeft),paddingRight:parseFloat(style.paddingRight),bodyOverflow:document.documentElement.scrollWidth>innerWidth+1,readerOverflow:scroll.scrollWidth>scroll.clientWidth+1,contentOverflow:content.scrollWidth>content.clientWidth+1,width:document.body.dataset.width}
 })}
 const after=await browser.newContext({viewport:{width:1440,height:960}});watch(after);const page=await open(after);
 assert.equal(await page.locator('body').getAttribute('data-width'),'auto');
 await page.waitForTimeout(5700);
 const sizes=[];
 for(const width of [1440,1920,2560]){
  await page.setViewportSize({width,height:1080});await page.waitForTimeout(100);const m=await metrics(page);sizes.push(m);
  assert.ok(!m.bodyOverflow&&!m.readerOverflow&&!m.contentOverflow,JSON.stringify(m));
  assert.ok(m.paper<=m.available+1);
  await page.screenshot({path:path.join(out,'after-auto-'+width+'.png')});
 }
 assert.ok(sizes[0].paper>=930&&sizes[1].paper>=1200&&sizes[2].paper>=1400,JSON.stringify(sizes));
 assert.ok(sizes[0].paper<sizes[1].paper&&sizes[1].paper<sizes[2].paper,JSON.stringify(sizes));
 // All width modes retain control, settings/TOC can coexist, full uses actual shell width.
 await page.setViewportSize({width:1920,height:1080});await page.locator('#toggle-settings').click();
 await page.locator('[data-width-value=narrow]').click();assert.ok((await metrics(page)).paper<=480);
 await page.locator('[data-width-value=normal]').click();assert.equal((await metrics(page)).paper,630);
 await page.locator('[data-width-value=wide]').click();await page.locator('#close-settings').click();const wide=await metrics(page);assert.ok(wide.paper>sizes[1].paper);await page.screenshot({path:path.join(out,'after-wide-1920.png')});
 await page.locator('#toggle-settings').click();await page.locator('[data-width-value=full]').click();const fullWithSettings=await metrics(page);assert.ok(fullWithSettings.paper>=fullWithSettings.available-1);await page.screenshot({path:path.join(out,'after-full-settings-1920.png')});
 await page.locator('#close-settings').click();const full=await metrics(page);assert.ok(full.paper>=full.available-1);assert.ok(full.paper>fullWithSettings.paper);
 await page.locator('#toggle-sidebar').click();const fullNoToc=await metrics(page);assert.ok(fullNoToc.paper>=fullNoToc.available-1);assert.ok(fullNoToc.paper>full.paper);assert.ok(!fullNoToc.bodyOverflow&&!fullNoToc.contentOverflow);
 await page.screenshot({path:path.join(out,'after-full-1920.png')});
 // Fullscreen and immersion do not reintroduce an artificially narrow column.
 await page.locator('#fullscreen-toggle').click();await page.waitForFunction(()=>document.body.dataset.fullscreen==='native');assert.ok((await metrics(page)).paper>1200);
 await page.locator('#fullscreen-toggle').click();await page.waitForFunction(()=>document.body.dataset.fullscreen==='off');
 await page.locator('#immersive-toggle').click();assert.ok((await metrics(page)).paper>1200);await page.locator('#exit-immersive').click();
 // Persist explicit width preferences, including pre-existing v1 normal selection.
 await page.locator('#toggle-settings').click();await page.locator('[data-width-value=narrow]').click();await page.reload();await page.locator('#book-file').setInputFiles(input);await page.locator('#workspace').waitFor({state:'visible'});assert.equal(await page.locator('body').getAttribute('data-width'),'narrow');
 await page.evaluate(()=>localStorage.setItem('novlinapdf.reader.settings.v1',JSON.stringify({width:'normal',size:'lg',theme:'dark',spacing:'loose',face:'sans'})));
 await page.reload();await page.locator('#book-file').setInputFiles(input);await page.locator('#workspace').waitFor({state:'visible'});assert.equal(await page.locator('body').getAttribute('data-width'),'normal');assert.equal(await page.locator('body').getAttribute('data-size'),'lg');assert.equal(await page.locator('body').getAttribute('data-theme'),'dark');
 await page.locator('#toggle-settings').click();await page.locator('#reset-settings').click();assert.equal(await page.locator('body').getAttribute('data-width'),'auto');await after.close();
 // Default phone safe padding and available width remain identical to old layout.
 const mobile=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});watch(mobile);const phone=await open(mobile);const mobileMetrics=await metrics(phone);
 assert.ok(mobileMetrics.paper<=390);assert.ok(mobileMetrics.paddingLeft>=14&&mobileMetrics.paddingRight>=14);assert.ok(!mobileMetrics.bodyOverflow&&!mobileMetrics.contentOverflow);
 await phone.waitForTimeout(5700);await phone.screenshot({path:path.join(out,'after-mobile-390.png')});await mobile.close();
 let oldSizes=null,oldMobile=null;
 if(baseline){
   const before=await browser.newContext({viewport:{width:1440,height:960}});watch(before);const old=await open(before,'before');await old.waitForTimeout(5700);oldSizes=[];
   for(const width of [1440,1920,2560]){await old.setViewportSize({width,height:1080});await old.waitForTimeout(100);const m=await metrics(old);oldSizes.push(m);assert.equal(m.paper,630);if(width===1920)await old.screenshot({path:path.join(out,'before-1920.png')})}
   await old.locator('#toggle-settings').click();await old.locator('[data-width-value=wide]').click();await old.locator('#close-settings').click();assert.equal((await metrics(old)).paper,840);await before.close();
   const oldCtx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});watch(oldCtx);const oldPhone=await open(oldCtx,'before');oldMobile=await metrics(oldPhone);
   assert.equal(oldMobile.paper,mobileMetrics.paper);assert.equal(oldMobile.paddingLeft,mobileMetrics.paddingLeft);assert.equal(oldMobile.paddingRight,mobileMetrics.paddingRight);await oldCtx.close();
 }
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 const result={old:oldSizes,auto:sizes,wide,fullWithSettings,full,fullNoToc,mobile:mobileMetrics,oldMobile};await fs.writeFile(path.join(out,'width-metrics.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
 console.log('PASS: actual Chromium 1440/1920/2560 responsive desktop widths, old comparison, narrow/standard/wide/full, actual fullscreen and immersion, preserved explicit preferences and baseline 390px phone margins, long text wraps without overflow.');
}finally{await browser?.close();await new Promise(ok=>server.close(ok))}
