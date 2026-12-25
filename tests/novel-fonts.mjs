import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createServer} from 'node:http';
import {chromium} from 'playwright-core';

const root=path.resolve(process.env.NOVLINA_STATIC_ROOT||'site');
const ttfPath=process.env.NOVLINA_FONT_TEST_TTF||'/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
const otfPath=process.env.NOVLINA_FONT_TEST_OTF||'/usr/share/fonts/opentype/urw-base35/NimbusRoman-Regular.otf';
const woffPath=process.env.NOVLINA_FONT_TEST_WOFF; // optional test fixture; not shipped with application
const woff2Path=process.env.NOVLINA_FONT_TEST_WOFF2;
let ttf=null,otf=null;
try{ttf=await fs.readFile(ttfPath)}catch(e){if(process.env.NOVLINA_FONT_TEST_TTF)throw e;console.log('SKIP font core fixture: set NOVLINA_FONT_TEST_TTF to a local TTF');process.exit(0)}
try{otf=await fs.readFile(otfPath)}catch(e){if(process.env.NOVLINA_FONT_TEST_OTF)throw e;console.log('SKIP optional default OTF fixture; set NOVLINA_FONT_TEST_OTF for coverage')}
const fixtures=[['测试字体"><img onerror=window.pwned=1>.ttf',ttf]];
if(otf)fixtures.push(['第二字体.otf',otf]);
if(woffPath)fixtures.push(['压缩字体.woff',await fs.readFile(woffPath)]);
if(woff2Path)fixtures.push(['压缩字体2.woff2',await fs.readFile(woff2Path)]);
const server=createServer(async(req,res)=>{
  try{
    if(req.url==='/'){
      res.writeHead(200,{'content-type':'text/html;charset=utf-8','content-security-policy':"default-src 'none'; script-src 'self'; style-src 'self'; font-src 'none'; connect-src 'none'; img-src 'none'; object-src 'none'"});
      res.end('<!doctype html><title>字体安全测试</title><link rel="stylesheet" href="/style.css"><main id="reading">Font test ABC 中文</main><div id="names"></div>');return;
    }
    if(req.url==='/style.css'){res.writeHead(200,{'content-type':'text/css'}).end(':root{--reading-font:monospace}#reading{font:20px var(--reading-font)}');return;}
    const p=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
    if(!p.startsWith(root+path.sep)){res.writeHead(404).end();return;}
    const bytes=await fs.readFile(p);res.writeHead(200,{'content-type':'text/javascript'}).end(bytes);
  }catch{res.writeHead(404).end();}
});
await new Promise((ok,err)=>{server.once('error',err);server.listen(0,'127.0.0.1',ok);});
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
  const context=await browser.newContext(),page=await context.newPage(),external=[];
  // No network font loads or filename-triggered requests permitted.
  await page.route('**/*',route=>{if(route.request().url().startsWith('http://127.0.0.1:'))return route.continue();external.push(route.request().url());return route.abort();});
  const url='http://127.0.0.1:'+server.address().port;
  await page.goto(url);
  const result=await page.evaluate(async fixtures=>{
    const {createReaderFontStore}=await import('/novel-fonts.mjs');
    const store=await createReaderFontStore();window.store=store;
    const files=fixtures.map(([name,bytes])=>new File([Uint8Array.from(bytes)],name));
    const el=document.querySelector('#reading'),canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
    ctx.font='20px monospace';const before=ctx.measureText('WWW iii mW').width;
    const imported=await store.importFiles(files);
    const a=store.fonts[0];
    if(a)store.apply(a.id,el);
    const computed=getComputedStyle(el).fontFamily;
    if(a)ctx.font='20px '+a.family+', monospace';
    const after=ctx.measureText('WWW iii mW').width;
    const label=document.createElement('span');label.textContent=a?.name||'';document.querySelector('#names').append(label);
    const dupe=await store.importFiles([new File([await files[0].arrayBuffer()],'同内容另一个名字.ttf')]);
    return {imported,fonts:store.fonts,persistent:store.persistent,computed,after,before,dupe,labels:label.textContent,children:label.children.length,pwned:window.pwned||null,active:a&&[...document.fonts].some(f=>f.family===a.family&&f.status==='loaded')};
  },fixtures.map(([name,bytes])=>[name,[...bytes]]));
  assert.equal(result.imported.errors.length,0,JSON.stringify(result));assert.equal(result.fonts.length,fixtures.length);assert.equal(result.imported.added.length,fixtures.length);
  assert.equal(result.persistent,true);assert.equal(result.fonts.every(f=>f.persistent),true);assert.equal(result.active,true);
  assert.match(result.computed,/NovlinaFont_[0-9a-f]{64}/u);assert.notEqual(result.after,result.before);
  assert.equal(result.dupe.duplicates.length,1);assert.equal(result.dupe.added.length,0);assert.equal(result.labels,fixtures[0][0]);assert.equal(result.children,0);assert.equal(result.pwned,null);
  const corrupted=Buffer.from(fixtures[0][1]);const tableCount=corrupted.readUInt16BE(4);
  for(let i=0;i<tableCount;i++){const at=12+16*i;if(corrupted.subarray(at,at+4).toString()==='head')corrupted.write('xxxx',at);}
  const broken=await page.evaluate(async({corrupted,ttf})=>{
    const {FONT_LIMITS}=await import('/novel-fonts.mjs');
    const s=window.store;
    const wrong=new File([Uint8Array.from(ttf)],'伪装.woff2');
    const bad=new File([new Uint8Array(24)],'坏.ttf');
    const damaged=new File([Uint8Array.from(corrupted)],'缺失头表.ttf');
    const oversized={name:'超限.ttf',size:FONT_LIMITS.fileBytes+1,arrayBuffer(){throw Error('must not read oversized file');}};
    const r=await s.importFiles([wrong,bad,damaged,oversized]);
    const defaultOK=s.apply(null,document.querySelector('#reading'));
    return {r,defaultOK,family:getComputedStyle(document.querySelector('#reading')).fontFamily,fonts:s.fonts.length};
  },{corrupted:[...corrupted],ttf:[...fixtures[0][1]]});
  assert.equal(broken.r.added.length,0);assert.equal(broken.r.errors.length,4);assert.match(broken.r.errors[0].message,/魔数/);
  assert.match(broken.r.errors[2].message,/浏览器拒绝/);assert.match(broken.r.errors[3].message,/32 MiB/);
  assert.equal(broken.defaultOK,true);assert.equal(broken.family,'monospace');
  assert.equal(broken.fonts,fixtures.length);
  await page.close();
  const reopened=await context.newPage();await reopened.goto(url);
  const restored=await reopened.evaluate(async firstId=>{
    const {createReaderFontStore}=await import('/novel-fonts.mjs');
    const s=await createReaderFontStore();window.store=s;
    const count=s.fonts.length,first=s.get(firstId),el=document.querySelector('#reading');s.apply(firstId,el);
    const before=getComputedStyle(el).fontFamily;
    await s.remove(firstId);
    return {count,first,before,after:getComputedStyle(el).fontFamily,remaining:s.fonts.length,faceRemoved:![...document.fonts].some(f=>f.family===first.family)};
  },result.fonts[0].id);
  assert.equal(restored.count,fixtures.length);assert.equal(restored.first.id,result.fonts[0].id);assert.match(restored.before,/NovlinaFont/);assert.equal(restored.after,'monospace');assert.equal(restored.remaining,fixtures.length-1);assert.equal(restored.faceRemoved,true);
  await reopened.reload();const remaining=await reopened.evaluate(async()=>{const {createReaderFontStore}=await import('/novel-fonts.mjs');return (await createReaderFontStore()).fonts.length;});assert.equal(remaining,fixtures.length-1);
  const isolated=await browser.newContext(),fallbackPage=await isolated.newPage();await fallbackPage.goto(url);
  const fallback=await fallbackPage.evaluate(async bytes=>{
    indexedDB.open=()=>{throw Error('storage disabled');};
    const {createReaderFontStore}=await import('/novel-fonts.mjs');const s=await createReaderFontStore();
    const r=await s.importFiles([new File([Uint8Array.from(bytes)],'会话字体.ttf')]);
    return {warnings:s.warnings,persistent:s.persistent,added:r.added,errors:r.errors};
  },[...fixtures[0][1]]);
  assert.equal(fallback.persistent,false);assert.match(fallback.warnings.join(' '),/当前页面/);assert.equal(fallback.added.length,1);assert.equal(fallback.added[0].persistent,false);assert.equal(fallback.errors.length,0);
  await isolated.close();
  assert.equal(external.length,0);
  console.log('PASS: real Chromium with strict CSP, actual FontFace '+fixtures.map(([n])=>n.split('.').at(-1)).join('/')+' load and measurable glyph metrics, SHA256 duplicate detection, hostile file-name displayed only as text, fake extension/truncated/corrupt native font/oversize rejection, default fallback, persistence across page reopen, native face and storage deletion, storage-disabled session fallback, zero external requests.');
}finally{await browser?.close();await new Promise(ok=>server.close(ok));}

