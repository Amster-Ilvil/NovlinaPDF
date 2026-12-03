// Explicit, bounded loading for the pinned MuPDF binary. No PDF data is cached.
const SIZE=9800525;
const SHA='202c1dc9703cc003d4c14050db2bac937a9151dd79e719ae0cf1741080fbf19e';
const CACHE='novlinapdf-engine-'+SHA;
const URL_WASM=new URL('./vendor/mupdf-wasm.wasm?v='+SHA,import.meta.url).href;
const MB=n=>(n/1048576).toFixed(2);
function bounded(p,ms){let t;return Promise.race([p,new Promise((_,reject)=>{t=setTimeout(()=>reject(Error('缓存响应超时')),ms)})]).finally(()=>clearTimeout(t))}
async function verify(buffer){
  if(buffer.byteLength!==SIZE)throw Error('WASM 长度错误：'+buffer.byteLength+' / '+SIZE);
  const bytes=new Uint8Array(buffer);
  if(bytes[0]!==0||bytes[1]!==97||bytes[2]!==115||bytes[3]!==109)throw Error('响应不是 WASM 文件');
  if(!globalThis.crypto?.subtle)throw Error('无法校验 WASM，请使用 HTTPS 或 localhost');
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer)),b=>b.toString(16).padStart(2,'0')).join('');
  if(hash!==SHA)throw Error('WASM SHA-256 校验失败');
  return bytes;
}
async function download(report,attempt,{idleMs=15000,totalMs=180000}={}){
  const controller=new AbortController();let idle,reason='';
  const abort=why=>{reason=why;controller.abort()};
  const touch=()=>{clearTimeout(idle);idle=setTimeout(()=>abort('15 秒未收到下载数据'),idleMs)};
  const deadline=setTimeout(()=>abort('WASM 下载超过总时限'),totalMs);
  touch();
  try{
    report('下载 MuPDF WASM（'+attempt+'/2）· 0 / '+MB(SIZE)+' MiB');
    const response=await fetch(URL_WASM,{signal:controller.signal,credentials:'same-origin',cache:attempt===1?'force-cache':'reload'});
    if(!response.ok)throw Error('HTTP '+response.status);
    const bytes=new Uint8Array(SIZE);let offset=0,last=0;
    if(response.body){
      const reader=response.body.getReader();
      try{while(true){const {done,value}=await reader.read();if(done)break;touch();if(offset+value.length>SIZE)throw Error('WASM 响应长度超过预期');bytes.set(value,offset);offset+=value.length;const now=performance.now();if(now-last>=200){report('下载 MuPDF WASM（'+attempt+'/2）· '+MB(offset)+' / '+MB(SIZE)+' MiB · '+Math.floor(offset/SIZE*100)+'%');last=now}}}finally{reader.releaseLock()}
    }else{const b=new Uint8Array(await response.arrayBuffer());if(b.length>SIZE)throw Error('WASM 响应长度超过预期');bytes.set(b);offset=b.length}
    if(offset!==SIZE)throw Error('WASM 下载不完整：'+offset+' / '+SIZE);
    report('校验 MuPDF WASM · '+MB(SIZE)+' MiB');
    return await verify(bytes.buffer);
  }catch(e){throw Error(reason||String(e?.message||e))}finally{clearTimeout(idle);clearTimeout(deadline);controller.abort()}
}
// The generated JavaScript assets contain base64 only. Read them as data,
// not executable code, so downloads remain abortable and measurable.
async function downloadEmbedded(report,{idleMs=15000,totalMs=180000}={}){
  const controller=new AbortController();let idle,reason='',offset=0;
  const total=13067368,partSize=3266844,bytes=new Uint8Array(SIZE);
  const abort=why=>{reason=why;controller.abort()};
  const touch=()=>{clearTimeout(idle);idle=setTimeout(()=>abort('内嵌引擎下载停滞'),idleMs)};
  const deadline=setTimeout(()=>abort('内嵌引擎下载超过总时限'),totalMs);
  try{
    for(let i=0;i<4;i++){
      const length=Math.min(partSize,total-i*partSize)+19,asset=new Uint8Array(length);let pos=0,last=0;
      report('预加载内嵌 MuPDF（'+(i+1)+'/4）· '+Math.floor(i*partSize/total*100)+'%');touch();
      const url=new URL('./vendor/mupdf-embedded-'+(i+1)+'.js?v='+SHA,import.meta.url).href;
      const response=await fetch(url,{signal:controller.signal,credentials:'same-origin',cache:'force-cache'});
      if(!response.ok)throw Error('HTTP '+response.status);
      const add=value=>{touch();if(pos+value.length>length)throw Error('内嵌资源长度错误');asset.set(value,pos);pos+=value.length;const now=performance.now();if(now-last>=200){report('预加载内嵌 MuPDF（'+(i+1)+'/4）· '+Math.min(100,Math.floor((i*partSize+Math.max(0,pos-16))/total*100))+'%');last=now}};
      if(response.body){const reader=response.body.getReader();try{while(true){const {done,value}=await reader.read();if(done)break;add(value)}}finally{reader.releaseLock()}}else add(new Uint8Array(await response.arrayBuffer()));
      if(pos!==length)throw Error('内嵌资源不完整');
      const text=new TextDecoder('utf-8',{fatal:true}).decode(asset);
      if(!text.startsWith('export default "')||!text.endsWith('";\n'))throw Error('内嵌资源格式错误');
      const raw=atob(text.slice(16,-3));if(offset+raw.length>SIZE)throw Error('内嵌二进制长度错误');
      for(let j=0;j<raw.length;j++)bytes[offset+j]=raw.charCodeAt(j);offset+=raw.length;
    }
    if(offset!==SIZE)throw Error('内嵌二进制不完整');report('校验内嵌 MuPDF WASM');return await verify(bytes.buffer);
  }catch(e){throw Error(reason||String(e?.message||e))}finally{clearTimeout(idle);clearTimeout(deadline);controller.abort()}
}
export async function prepareMuPDF(report=()=>{},options={}){
  let cache=null;
  report('检查本地 WASM 缓存');
  try{
    if(globalThis.caches){cache=await bounded(caches.open(CACHE),2000);const hit=await bounded(cache.match(URL_WASM),2000);if(hit){try{const bytes=await verify(await bounded(hit.arrayBuffer(),5000));report('本地 WASM 缓存命中 · '+MB(SIZE)+' MiB');return bytes}catch{await bounded(cache.delete(URL_WASM),1000).catch(()=>{})}}}
  }catch{cache=null}
  let bytes;
  if(options.embedded!==false)try{bytes=await downloadEmbedded(report,options)}catch(e){report('内嵌资源加载失败：'+e.message+'；切换独立 WASM 备用路径')}
  for(let attempt=1;!bytes&&attempt<=2;attempt++){
    try{bytes=await download(report,attempt,options);break}catch(e){if(attempt===2)throw Error('MuPDF WASM 下载失败（已重试）：'+e.message);report('首次下载失败：'+e.message+'；重新请求')}
  }
  if(cache)try{await bounded(cache.put(URL_WASM,new Response(bytes,{headers:{'Content-Type':'application/wasm'}})),2000)}catch{}
  return bytes;
}
