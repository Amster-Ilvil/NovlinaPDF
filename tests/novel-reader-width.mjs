import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createServer} from 'node:http';
import {chromium} from 'playwright-core';
const root=path.resolve(process.env.NOVLINA_STATIC_ROOT||'dist'),out=path.resolve(process.env.QA_OUT||'qa-output/reader-width');
await fs.mkdir(out,{recursive:true});
const server=createServer(async(req,res)=>{
 try{const url=new URL(req.url,'http://localhost'),p=path.resolve(root,'.'+url.pathname);if(!p.startsWith(root+path.sep)){res.writeHead(404).end();return}
 const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.js':'text/javascript'}[path.extname(p)]||'application/octet-stream';const bytes=await fs.readFile(p);res.writeHead(200,{'Content-Type':mime}).end(bytes)}catch{res.writeHead(404).end()}
});
await new Promise((ok,err)=>{server.once('error',err);server.listen(0,'127.0.0.1',ok)});
const origin='http://127.0.0.1:'+server.address().port,key='novlinapdf.reader.settings.v1';
const paragraphs=[
 '清晨的光穿过山谷，落在窗边的木桌上。远处的海面泛着淡淡的银光，鸟群从森林的边缘飞起。旅人翻开旧日记，听见屋檐下的风铃再次响起，忽然想起那些已经走过的漫长小路。如今旅途尚未结束，而新的风景正等待他去发现。',
 '沿着石板路走到镇口，晨雾逐渐散去。面包店刚刚开门，空气里弥漫着温暖的麦香。街角的钟楼敲响，行人从相邻的巷子里走出来，互相道一声早安。旅人停下脚步，伸手接住落在肩头的树叶，露出了一个久违的微笑。',
 '离开镇子以后，道路开始向高处延伸。风从山脊越过，吹得衣角轻轻扬起，脚下的溪流顺着石缝奔向远方。越往前走，视野越开阔，眼前的世界仿佛也随之变得更宽广。',
 '他在山坡上坐下，看着云影慢慢越过原野。虽然只是普通的一天，却很适合停下来读几页书。每一行文字都清楚而舒展，让人不必频繁换行，也不会因为太长的句子而失去阅读节奏。'
];
const txt='第一话 山谷中的清晨\n\n'+Array.from({length:28},(_,i)=>paragraphs[i%paragraphs.length]).join('\n\n')+'\n\n'+('W'.repeat(900))+'\n\n第二话 夜色\n星光闪耀，阅读仍然继续。';
const input={name:'山谷中的清晨.txt',mimeType:'text/plain',buffer:Buffer.from(txt)};
let browser;
try{
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH||process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 const errors=[],external=[];
 function watch(ctx){ctx.on('page',p=>p.on('pageerror',e=>errors.push(String(e))));ctx.on('request',r=>{if(!r.url().startsWith(origin)&&!r.url().startsWith('blob:'))external.push(r.url())})}
 async function open(ctx){const page=await ctx.newPage();await page.goto(origin+'/novel-reader.html');await page.locator('#book-file').setInputFiles(input);await page.locator('#workspace').waitFor({state:'visible'});return page}
 async function metrics(p){return p.evaluate(()=>{
  const paper=document.getElementById('reading-paper'),scroll=document.getElementById('reading-scroll'),content=document.getElementById('chapter-content');
  const style=getComputedStyle(paper),rect=paper.getBoundingClientRect(),shell=scroll.getBoundingClientRect();
  return {viewport:innerWidth,paper:Math.round(rect.width),text:Math.round(content.getBoundingClientRect().width),available:scroll.clientWidth,x:Math.round(rect.x),centerError:Math.abs((rect.left+rect.right)/2-(shell.left+scroll.clientWidth/2)),paddingLeft:parseFloat(style.paddingLeft),paddingRight:parseFloat(style.paddingRight),overflow:document.documentElement.scrollWidth>innerWidth+1||scroll.scrollWidth>scroll.clientWidth+1||content.scrollWidth>content.clientWidth+1,width:document.body.dataset.width,override:paper.dataset.widthOverride||null}
 })}
 async function preset(p,name){await p.locator('#toggle-settings').click();assert.equal(await p.locator('.width-options button').count(),2);await p.locator('[data-width-value="'+name+'"]').click();await p.locator('#close-settings').click();await p.waitForTimeout(80)}
 async function coordinate(p,side){const b=await p.locator('#width-handle-'+side).boundingBox(),scroll=await p.locator('#reading-scroll').boundingBox();return {x:b.x+b.width/2,y:Math.max(scroll.y+60,Math.min(scroll.y+scroll.height/2,b.y+b.height/2))}}
 async function drag(p,side,delta,{inspect=false}={}){
  const point=await coordinate(p,side);await p.mouse.move(point.x,point.y);await p.mouse.down();await p.mouse.move(point.x+delta,point.y,{steps:8});await p.waitForTimeout(80);
  if(inspect)assert.equal(await p.evaluate(()=>window.widthWrites),0,'no settings writes during drag');
  await p.mouse.up();await p.waitForTimeout(100);return metrics(p)
 }
 const ctx=await browser.newContext({viewport:{width:1440,height:960}});watch(ctx);const page=await open(ctx);
 assert.equal(await page.locator('body').getAttribute('data-width'),'standard');assert.equal(await page.locator('.width-options button').count(),2);await page.waitForTimeout(5700);
 const sizes=[];
 for(const width of [1440,1920,2560]){
  await page.setViewportSize({width,height:1080});await preset(page,'standard');const standard=await metrics(page);await page.screenshot({path:path.join(out,'standard-'+width+'.png')});
  await preset(page,'wide');const wide=await metrics(page);await page.screenshot({path:path.join(out,'wide-'+width+'.png')});
  assert.ok(wide.paper>=standard.paper+100,JSON.stringify({standard,wide}));assert.ok(wide.paper>=wide.available-1);assert.ok(!standard.overflow&&!wide.overflow);assert.ok(standard.centerError<2&&wide.centerError<2);
  sizes.push({standard,wide});
 }
 await page.setViewportSize({width:1920,height:1080});await preset(page,'standard');const start=await metrics(page);assert.equal(start.paper,1306);
 await page.evaluate(key=>{window.widthWrites=0;const orig=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k===key)window.widthWrites++;return orig.call(this,k,v)}},key);
 let custom=await drag(page,'right',100,{inspect:true});assert.ok(Math.abs(custom.paper-start.paper-200)<=4,JSON.stringify(custom));assert.ok(custom.centerError<2);assert.equal(await page.evaluate(()=>window.widthWrites),1);assert.equal(custom.override,'px');
 await page.screenshot({path:path.join(out,'custom-drag-1920.png')});
 const leftShrunk=await drag(page,'left',70);assert.ok(Math.abs(leftShrunk.paper-custom.paper+140)<=4);assert.ok(leftShrunk.centerError<2);
 const max=await drag(page,'left',-1000);assert.ok(max.paper>=max.available-1);const min=await drag(page,'right',-1000);assert.equal(min.paper,420);assert.ok(!min.overflow&&min.centerError<2);assert.equal(await page.locator('#width-handle-right').getAttribute('aria-valuenow'),'420');
 const pt=await coordinate(page,'right');await page.mouse.dblclick(pt.x,pt.y);await page.waitForTimeout(100);assert.equal((await metrics(page)).paper,start.paper);assert.equal((await metrics(page)).override,null);
 // Screen-reader slider metadata and keyboard navigation are scoped to the divider.
 const right=page.locator('#width-handle-right'),left=page.locator('#width-handle-left');
 assert.equal(await right.getAttribute('role'),'separator');assert.equal(await right.getAttribute('aria-orientation'),'vertical');
 await right.focus();await page.keyboard.press('ArrowRight');assert.ok(Math.abs((await metrics(page)).paper-start.paper-20)<=2);
 await page.keyboard.press('Shift+ArrowRight');assert.ok(Math.abs((await metrics(page)).paper-start.paper-100)<=2);
 await left.focus();await page.keyboard.press('ArrowRight');assert.ok(Math.abs((await metrics(page)).paper-start.paper-80)<=2);
 await page.keyboard.press('Home');assert.equal((await metrics(page)).paper,420);
 await page.keyboard.press('End');assert.ok((await metrics(page)).paper>1600);
 await page.keyboard.press('Enter');assert.equal((await metrics(page)).paper,start.paper);assert.match(await page.locator('#chapter-content').innerText(),/山谷中的清晨/);
 const saved=await drag(page,'right',-100);const wanted=saved.paper;assert.ok(wanted>1000&&wanted<1200);
 await page.setViewportSize({width:850,height:900});assert.ok((await metrics(page)).paper<wanted);assert.equal(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).widthOverride.value,key),wanted,'resize clamp must not overwrite saved desired width');
 await page.setViewportSize({width:1920,height:1080});assert.equal((await metrics(page)).paper,wanted);
 await page.reload();await page.locator('#book-file').setInputFiles(input);await page.locator('#workspace').waitFor({state:'visible'});assert.equal((await metrics(page)).paper,wanted);await page.waitForFunction(()=>document.getElementById('width-status').textContent.includes('自定义'));
 await page.locator('#toggle-settings').click();await page.screenshot({path:path.join(out,'custom-settings-1920.png')});await page.locator('#reset-width').click();await page.locator('#close-settings').click();assert.equal((await metrics(page)).paper,start.paper);
 // Legacy values keep their old geometry, but only standard/wide remain visible.
 const migrations=[];
 for(const [old,expected,presetName,override] of [['narrow',476,'standard','px'],['normal',630,'standard','px'],['auto',1306,'standard',null],['wide',1574,'wide','legacy-wide'],['full',1640,'wide',null]]){
  await page.evaluate(({key,old})=>localStorage.setItem(key,JSON.stringify({width:old,size:'lg',theme:'dark',spacing:'loose',face:'sans'})),{key,old});
  await page.reload();await page.locator('#book-file').setInputFiles(input);await page.locator('#workspace').waitFor({state:'visible'});const m=await metrics(page);
  assert.ok(Math.abs(m.paper-expected)<=1,JSON.stringify({old,m}));assert.equal(m.width,presetName);assert.equal(m.override,override);assert.equal(await page.locator('body').getAttribute('data-size'),'lg');assert.equal(await page.locator('body').getAttribute('data-theme'),'dark');migrations.push({old,...m});
 }
 // Native fullscreen permits desktop resizing; immersion hides non-reading controls.
 await preset(page,'standard');await page.locator('#fullscreen-toggle').click();await page.waitForFunction(()=>document.body.dataset.fullscreen==='native');assert.ok(await page.locator('#width-handle-right').isVisible());await page.locator('#fullscreen-toggle').click();await page.waitForFunction(()=>document.body.dataset.fullscreen==='off');
 await page.locator('#immersive-toggle').click();assert.equal(await page.locator('#width-handle-left').isVisible(),false);await page.locator('#exit-immersive').click();assert.ok(await page.locator('#width-handle-left').isVisible());
 await ctx.close();
 const phoneCtx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});watch(phoneCtx);const phone=await open(phoneCtx);const mobile=await metrics(phone);assert.equal(mobile.paper,390);assert.equal(mobile.paddingLeft,14.7);assert.equal(mobile.paddingRight,14.7);assert.ok(!mobile.overflow);assert.equal(await phone.locator('#width-handle-left').isVisible(),false);
 await phone.waitForTimeout(5700);await phone.screenshot({path:path.join(out,'mobile-390.png')});await phone.setViewportSize({width:844,height:390});assert.equal(await phone.locator('#width-handle-right').isVisible(),false);assert.ok(!(await metrics(phone)).overflow);await phoneCtx.close();
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 const result={sizes,custom:leftShrunk,min,max,saved,migrations,mobile};await fs.writeFile(path.join(out,'width-metrics.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
 console.log('PASS: two presets on 1440/1920/2560, real centered left/right drag and clamp, writes only at drag end, dblclick/keyboard/ARIA, reopen and resize retention, legacy migration, native fullscreen/immersion, 390px/landscape touch no handles and no overflow.');
}finally{await browser?.close();await new Promise(ok=>server.close(ok))}
