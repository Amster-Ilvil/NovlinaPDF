import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';
const pkg=JSON.parse(fs.readFileSync('node_modules/mupdf/package.json','utf8'));if(pkg.version!=='1.26.4')throw Error('Unexpected MuPDF version');const dest='dist';fs.rmSync(dest,{recursive:true,force:true});fs.cpSync('site',dest,{recursive:true});for(const n of ['app','worker','core','epub']){let s=fs.readFileSync(dest+'/'+n+'.mjs','utf8');if(n==='app')s=s.replaceAll('./core.mjs','./core-v050.js').replaceAll('./worker.mjs','./worker-v050.js');if(n==='worker')s=s.replaceAll('./core.mjs','./core-v050.js').replaceAll('./epub.mjs','./epub-v050.js');fs.writeFileSync(dest+'/'+n+'-v050.js',s);fs.unlinkSync(dest+'/'+n+'.mjs')}fs.mkdirSync(dest+'/vendor',{recursive:true});for(const n of ['mupdf.js','mupdf-wasm.js','mupdf-wasm.wasm'])fs.copyFileSync('node_modules/mupdf/dist/'+n,dest+'/vendor/'+n);
// Pinned MuPDF.js 1.26.4 returns a complete Unicode scalar from WASM,
// but the upstream structured-text walker truncates it to 16 bits. Patch
// only this call in the distributed JS bridge, never WASM or node_modules.
// Fail loudly when upgrading the dependency instead of applying a loose edit.
const bridge=dest+'/vendor/mupdf.js',upstream=fs.readFileSync(bridge,'utf8');
const anchor='let ch_rune = String.fromCharCode(libmupdf._wasm_stext_char_get_c(ch));';
if(upstream.split(anchor).length!==2)throw Error('Pinned MuPDF structured-text rune bridge changed; review before building');
const runePatch=[
  '// NovlinaPDF modification: preserve the full Unicode scalar returned by MuPDF.',
  'const code = libmupdf._wasm_stext_char_get_c(ch);',
  'let ch_rune = code >= 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : "\uFFFD";'
].join('\n\t\t\t\t\t\t\t');
fs.writeFileSync(bridge,upstream.replace(anchor,runePatch));
const embedded=fs.readFileSync(dest+'/vendor/mupdf-wasm.wasm').toString('base64');if(embedded.length!==13067368)throw Error('Unexpected WASM length');for(let i=0;i<4;i++)fs.writeFileSync(dest+'/vendor/mupdf-embedded-'+(i+1)+'.js','export default "'+embedded.slice(i*3266844,(i+1)*3266844)+'";\n');fs.copyFileSync('node_modules/mupdf/LICENSE',dest+'/vendor/LICENSE');fs.copyFileSync('LICENSE',dest+'/LICENSE');fs.writeFileSync(dest+'/.nojekyll','');fs.writeFileSync(dest+'/source.html','<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>Source and license</title><p>NovlinaPDF: AGPL-3.0-or-later. <a href="https://github.com/Amster-Ilvil/NovlinaPDF">Application source</a> · <a href="https://github.com/ArtifexSoftware/mupdf/tree/1.26.4">MuPDF 1.26.4 source</a> · <a href="LICENSE">License</a>.</p></html>');const walk=p=>fs.readdirSync(p,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(p,e.name)):[path.join(p,e.name)]);const manifest=Object.fromEntries(walk(dest).map(f=>[f.slice(dest.length+1),createHash('sha256').update(fs.readFileSync(f)).digest('hex')]));fs.writeFileSync(dest+'/SHA256.json',JSON.stringify(manifest,null,2));console.log('Build complete',Object.keys(manifest).length,'files');
