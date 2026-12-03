import fs from 'node:fs';import {createHash} from 'node:crypto';
const m=JSON.parse(fs.readFileSync('SHA256.json','utf8'));const bytes=fs.readFileSync('vendor/mupdf-wasm.wasm');const hash=b=>createHash('sha256').update(b).digest('hex');
if(hash(bytes)!==m['vendor/mupdf-wasm.wasm']||bytes.length!==9800525)throw Error('Pinned WASM mismatch');
const encoded=bytes.toString('base64');if(encoded.length!==13067368)throw Error('Base64 length mismatch');
for(let i=0;i<4;i++){const path='vendor/mupdf-embedded-'+(i+1)+'.js',text='export default "'+encoded.slice(i*3266844,(i+1)*3266844)+'";\n';if(hash(text)!==m[path])throw Error('Embedded hash mismatch: '+path);fs.writeFileSync(path,text)}
for(const [p,sha] of Object.entries(m))if(hash(fs.readFileSync(p))!==sha)throw Error('Static asset mismatch: '+p);
console.log('All '+Object.keys(m).length+' static asset hashes verified');
