import assert from 'node:assert/strict';
import fs from 'node:fs';
import {prepareMuPDF} from '../site/wasm-loader.mjs';
const binary=fs.readFileSync(new URL('../vendor/mupdf-wasm.wasm',import.meta.url));
const originalFetch=globalThis.fetch;let calls=[],mode='normal',storage=new Map();
Object.defineProperty(globalThis,'caches',{configurable:true,value:{open:async()=>({match:async k=>storage.get(k)?.clone(),put:async(k,r)=>{storage.set(k,r.clone())},delete:async k=>storage.delete(k)})}});
globalThis.fetch=async(url,opts)=>{const n=new URL(url).pathname.split('/').pop();calls.push(n);if(n.includes('embedded')){if(mode==='404')return new Response('',{status:404});const body=fs.readFileSync(new URL('../vendor/'+n,import.meta.url));if(mode==='truncated'&&n.endsWith('-2.js'))return new Response(body.subarray(0,100));if(mode==='corrupt'&&n.endsWith('-2.js')){body[100]=body[100]===65?66:65;return new Response(body)}if(mode==='stall')return new Response(new ReadableStream({start(c){c.enqueue(body.subarray(0,100));opts.signal.addEventListener('abort',()=>c.error(Error('aborted')),{once:true})}}));return new Response(body)}return new Response(binary)};
const reset=m=>{calls=[];storage.clear();mode=m};const check=async(options={})=>assert.deepEqual(Buffer.from(await prepareMuPDF(()=>{},options)),binary);
try{reset('normal');await check();assert.equal(calls.length,4);assert.ok(calls.every(n=>n.includes('embedded')));await check();assert.equal(calls.length,4);console.log('PASS embedded cold load and cached repeat, no independent WASM request');for(const m of ['404','truncated','corrupt','stall']){reset(m);await check({idleMs:100,totalMs:5000});assert.equal(calls.at(-1),'mupdf-wasm.wasm');assert.equal(calls.filter(n=>n.endsWith('.wasm')).length,1);console.log('PASS embedded '+m+' fallback')}
reset('normal');await check({embedded:false});assert.deepEqual(calls,['mupdf-wasm.wasm']);console.log('PASS explicit fallback');
}finally{globalThis.fetch=originalFetch;delete globalThis.caches}
