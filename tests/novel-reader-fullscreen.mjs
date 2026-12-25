import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createServer} from 'node:http';
import {chromium} from 'playwright-core';
const root=path.resolve(process.env.NOVLINA_STATIC_ROOT||'dist'),out=path.resolve(process.env.QA_OUT||'qa-output/fullscreen');
await fs.mkdir(out,{recursive:true});
const server=createServer(async(req,res)=>{
 try{const local=new URL(req.url,'http://localhost').pathname,p=path.resolve(root,'.'+local);
 if(!p.startsWith(root+path.sep)){res.writeHead(404).end();return}
 const mime={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8'}[path.extname(p)]||'application/octet-stream';
 const bytes=await fs.readFile(p);res.writeHead(200,{'Content-Type':mime}).end(bytes);
 }catch{res.writeHead(404).end()}
});
await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});
const origin='http://127.0.0.1:'+server.address().port;
const text='第一话 全屏阅读\n'+Array.from({length:34},(_,i)=>'清晨在山间，书页随着微风轻轻翻动。测试段落 '+(i+1)+'。').join('\n\n')+'\n\n第二话 夜色\n星光闪耀，阅读仍然继续。';
const input={name:'全屏测试.txt',mimeType:'text/plain',buffer:Buffer.from(text)};
let browser;
try{
 browser=await chromium.launch({executablePath:process.env.CHROME_PATH||process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 const errors=[],external=[];
 function watch(ctx){ctx.on('page',p=>p.on('pageerror',e=>errors.push(String(e))));ctx.on('request',r=>{if(!r.url().startsWith(origin)&&!r.url().startsWith('blob:'))external.push(r.url())})}
 const launch=async(ctx)=>{const page=await ctx.newPage();await page.goto(origin+'/novel-reader.html');await page.locator('#book-file').setInputFiles(input);await page.locator('#workspace').waitFor({state:'visible'});return page};
 const state=(p,v)=>p.waitForFunction(v=>document.body.dataset.fullscreen===v,v);
 const native=p=>p.evaluate(()=>document.fullscreenElement===document.documentElement);
 const desktop=await browser.newContext({viewport:{width:1280,height:900}});watch(desktop);
 let page=await launch(desktop);
 await page.locator('#fullscreen-toggle').click();await state(page,'native');assert.equal(await native(page),true);assert.equal(await page.locator('#fullscreen-toggle').getAttribute('aria-pressed'),'true');assert.ok(await page.locator('.reader-foot').isVisible());
 await page.screenshot({path:path.join(out,'desktop-native-fullscreen.png')});
 await page.locator('#immersive-toggle').click();assert.ok(await page.locator('#exit-immersive').isVisible());assert.equal(await page.locator('.reader-foot').isVisible(),false);assert.equal(await native(page),true);
 await page.locator('#exit-immersive').click();await state(page,'off');assert.equal(await native(page),false);assert.ok(await page.locator('.reader-foot').isVisible());
 await page.locator('#reading-scroll').focus();await page.keyboard.press('f');await state(page,'native');assert.equal(await native(page),true);await page.keyboard.press('Escape');await state(page,'off');assert.equal(await native(page),false);
 await page.locator('#fullscreen-toggle').click();await state(page,'native');await page.evaluate(()=>document.exitFullscreen());await state(page,'off');assert.equal(await page.locator('#fullscreen-toggle').getAttribute('aria-pressed'),'false');
 await page.locator('#fullscreen-toggle').click();await state(page,'native');await page.locator('#fullscreen-toggle').click();await state(page,'off');
 await page.locator('#next').click();assert.match(await page.locator('#chapter-content').innerText(),/星光闪耀/);await desktop.close();
 // Actual Chromium fullscreen with a touch/mobile emulated device.
 const mobile=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});watch(mobile);
 page=await launch(mobile);assert.equal(await page.locator('#mobile-actions #fullscreen-toggle').count(),1);
 const control=await page.locator('#fullscreen-toggle').boundingBox();assert.ok(control.width>=42&&control.height>=43);
 await page.locator('#fullscreen-toggle').tap();await state(page,'native');assert.equal(await native(page),true);
 await page.screenshot({path:path.join(out,'mobile-native-fullscreen.png')});await page.locator('#fullscreen-toggle').tap();await state(page,'off');
 await page.setViewportSize({width:844,height:390});assert.equal(await page.locator('#mobile-actions #fullscreen-toggle').count(),1);
 await page.locator('#fullscreen-toggle').tap();await state(page,'native');await page.locator('#fullscreen-toggle').tap();await state(page,'off');await mobile.close();
 // Explicitly unavailable API: fallback must be reachable, recover, and never claim native fullscreen.
 const unsupported=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});watch(unsupported);
 await unsupported.addInitScript(()=>{Object.defineProperty(Element.prototype,'requestFullscreen',{value:undefined});Object.defineProperty(Element.prototype,'webkitRequestFullscreen',{value:undefined});Object.defineProperty(document,'fullscreenEnabled',{value:false});Object.defineProperty(document,'webkitFullscreenEnabled',{value:false})});
 page=await launch(unsupported);await page.locator('#fullscreen-toggle').tap();await state(page,'fallback');assert.equal(await native(page),false);assert.equal(await page.locator('.reader-foot').isVisible(),false);assert.ok(await page.locator('#exit-immersive').isVisible());
 await page.waitForTimeout(5700);await page.screenshot({path:path.join(out,'mobile-unsupported-fallback.png')});let area=await page.locator('#reading-scroll').boundingBox();await page.touchscreen.tap(area.x+area.width/2,area.y+area.height/2);await state(page,'off');assert.ok(await page.locator('.reader-foot').isVisible());
 await page.locator('#fullscreen-toggle').tap();await state(page,'fallback');await page.locator('#exit-immersive').tap();await state(page,'off');await unsupported.close();
 // Rejecting, throwing, and silent APIs exercise bounded fallback and recovery.
 for(const mode of ['reject','throw','silent']){
  const ctx=await browser.newContext();watch(ctx);await ctx.addInitScript(mode=>{Object.defineProperty(Element.prototype,'requestFullscreen',{value:function(){if(mode==='reject')return Promise.reject(new DOMException('denied','NotAllowedError'));if(mode==='throw')throw new DOMException('denied','NotAllowedError');return undefined}});Object.defineProperty(document,'fullscreenEnabled',{value:true});Object.defineProperty(Element.prototype,'webkitRequestFullscreen',{value:undefined})},mode);
  page=await launch(ctx);await page.locator('#fullscreen-toggle').click();await state(page,'fallback');assert.equal(await native(page),false);await page.keyboard.press('Escape');await state(page,'off');assert.ok(await page.locator('#fullscreen-toggle').isEnabled());await ctx.close();
 }
 // Chromium native API behind a simulated older WebKit (void-return) surface:
 // verifies our prefixed route and event-driven exit, not an actual Safari engine.
 const vendor=await browser.newContext();watch(vendor);
 await vendor.addInitScript(()=>{const enter=Element.prototype.requestFullscreen,exit=Document.prototype.exitFullscreen;Object.defineProperty(Element.prototype,'requestFullscreen',{value:undefined});Object.defineProperty(Element.prototype,'webkitRequestFullscreen',{value:function(){window.vendorEnter=true;void enter.call(this)}});Object.defineProperty(document,'fullscreenEnabled',{value:false});Object.defineProperty(document,'webkitFullscreenEnabled',{value:true});Object.defineProperty(Document.prototype,'exitFullscreen',{value:undefined});Object.defineProperty(Document.prototype,'webkitExitFullscreen',{value:function(){window.vendorExit=true;void exit.call(this)}})});
 page=await launch(vendor);await page.locator('#fullscreen-toggle').click();await state(page,'native');assert.equal(await native(page),true);assert.equal(await page.evaluate(()=>window.vendorEnter),true);await page.locator('#fullscreen-toggle').click();await state(page,'off');assert.equal(await page.evaluate(()=>window.vendorExit),true);await vendor.close();
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log('PASS: actual Chromium fullscreen desktop and touch/mobile, F/Escape, explicit and browser-driven exit, immersion coexistence, landscape, no API/denied/throw/silent fallback, simulated prefixed void WebKit route, no external requests or page errors.');
}finally{await browser?.close();await new Promise(ok=>server.close(ok))}
