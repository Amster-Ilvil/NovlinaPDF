import assert from 'node:assert/strict';
import fs from 'node:fs';
import {prepareMuPDF as prepare} from '../site/wasm-loader.mjs';
const prepareMuPDF=(report,options={})=>prepare(report,{...options,embedded:false});
const binary=fs.readFileSync(new URL('../vendor/mupdf-wasm.wasm',import.meta.url));
let count=0,storage=new Map(),messages=[],mode='normal';
Object.defineProperty(globalThis,'caches',{configurable:true,value:{open:async()=>({match:async k=>storage.get(k)?.clone(),put:async(k,r)=>{storage.set(k,r.clone())},delete:async k=>storage.delete(k)})}});
const originalFetch=globalThis.fetch;
globalThis.fetch=async (url,opts)=>{
  count++;
  assert.ok(url.includes('mupdf-wasm.wasm?v='));assert.equal(opts.credentials,'same-origin');
  if(mode==='retry'&&count===1)return new Response('',{status:503});
  if(mode==='truncated'||mode==='truncate-retry'&&count===1)return new Response(binary.subarray(0,5000));
  if(mode==='corrupt'){const copy=Uint8Array.from(binary);copy[100]^=1;return new Response(copy)}
  if(mode==='stall'&&count===1)return new Response(new ReadableStream({start(c){c.enqueue(binary.subarray(0,1024));opts.signal.addEventListener('abort',()=>c.error(Error('aborted')),{once:true})}}));
  return new Response(binary,{headers:{'Content-Type':'text/plain'}});
};
const report=s=>messages.push(s),reset=m=>{count=0;storage.clear();messages=[];mode=m};
try{
  reset('normal');const start=performance.now();const bytes=await prepareMuPDF(report);assert.equal(count,1);assert.deepEqual(Buffer.from(bytes),binary);assert.equal(storage.size,1);
  globalThis.$libmupdf_wasm_Module={wasmBinary:bytes};const mupdf=await import('../vendor/mupdf.js');delete globalThis.$libmupdf_wasm_Module;
  const fixture=process.argv[2];if(fixture){const doc=mupdf.Document.openDocument(new Uint8Array(fs.readFileSync(fixture)),'application/pdf');const n=doc.countPages();assert.ok(n>0);const p=doc.loadPage(0),st=p.toStructuredText();assert.ok(st.asText().length>0);st.destroy();p.destroy();doc.destroy();console.log('Actual WASM opened PDF, pages:',n)}
  console.log('Actual WASM loaded/compiled/initialized ms:',Math.round(performance.now()-start));
  const hit=await prepareMuPDF(report);assert.equal(count,1);assert.deepEqual(Buffer.from(hit),binary);assert.ok(messages.some(s=>s.includes('缓存命中')));
  for(const m of ['retry','truncate-retry','stall']){reset(m);const b=await prepareMuPDF(report,{idleMs:40,totalMs:2000});assert.equal(count,2);assert.deepEqual(Buffer.from(b),binary);assert.ok(messages.some(s=>s.includes('首次下载失败')));console.log('PASS',m)}
  for(const m of ['truncated','corrupt']){reset(m);await assert.rejects(prepareMuPDF(report),/已重试/);assert.equal(count,2);assert.equal(storage.size,0);console.log('PASS',m)}
  reset('normal');await prepareMuPDF(report);const key=[...storage.keys()][0];storage.set(key,new Response(binary.subarray(0,100)));await prepareMuPDF(report);assert.equal(count,2);assert.deepEqual(Buffer.from(await storage.get(key).arrayBuffer()),binary);console.log('PASS corrupted cache recovery');
  console.log('PASS real WASM, cache reuse, wrong MIME, 503, truncated body, stalled stream, integrity mismatch and cache repair');
}finally{globalThis.fetch=originalFetch;delete globalThis.caches}
