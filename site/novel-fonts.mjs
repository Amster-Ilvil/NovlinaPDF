// Local-only custom fonts for NovlinaPDF's safe novel reader.
// User-supplied binary FontFace sources never reference external font URLs.
export const FONT_LIMITS=Object.freeze({fileBytes:32*1024*1024,totalBytes:96*1024*1024,decodedBytes:64*1024*1024,count:12});
const DB='novlinapdf-reader-fonts-v1', STORE='fonts', MIME_TYPES=new Set(['ttf','otf','woff','woff2']);
const fail=msg=>{throw new Error(msg);};
const safeName=name=>String(name||'未命名字体').replace(/[\u0000-\u001f\u007f]/gu,'�').slice(0,180);
const idOK=id=>typeof id==='string'&&/^[0-9a-f]{64}$/u.test(id);
const familyFor=id=>'NovlinaFont_'+id;
function validateBytes(buffer,name){
  if(!(buffer instanceof ArrayBuffer)||buffer.byteLength<12||buffer.byteLength>FONT_LIMITS.fileBytes)fail('字体为空、损坏或超过 32 MiB 上限。');
  const d=new DataView(buffer),size=buffer.byteLength,magic=d.getUint32(0,false),ext=name.split('.').at(-1)?.toLowerCase();
  if(!MIME_TYPES.has(ext))fail('只支持 TTF、OTF、WOFF、WOFF2 字体。');
  const sfnt=magic===0x00010000||magic===0x74727565,otf=magic===0x4f54544f,woff=magic===0x774f4646,woff2=magic===0x774f4632;
  if((ext==='ttf'&&!sfnt)||(ext==='otf'&&!sfnt&&!otf)||(ext==='woff'&&!woff)||(ext==='woff2'&&!woff2))fail('字体扩展名与文件魔数不符，拒绝伪装文件。');
  if(sfnt||otf){
    const count=d.getUint16(4,false),end=12+16*count;
    if(!count||count>256||end>size)fail('OpenType/TrueType 字体表目录无效。');
    const tags=new Set(),ranges=[];
    for(let i=0;i<count;i++){
      const p=12+16*i,tag=d.getUint32(p,false),off=d.getUint32(p+8,false),len=d.getUint32(p+12,false);
      if(tags.has(tag)||off<end||off>size||len>size-off)fail('字体表目录重复或越界。');
      tags.add(tag);if(len)ranges.push([off,off+len]);
    }
    ranges.sort((a,b)=>a[0]-b[0]);
    if(ranges.some((r,i)=>i&&r[0]<ranges[i-1][1]))fail('字体表区域重叠。');
    return otf?'otf':'ttf';
  }
  const header=woff?44:48;
  if(size<header||d.getUint32(8,false)!==size||d.getUint16(14,false)!==0)fail('WOFF 字体文件头或声明大小损坏。');
  const flavor=d.getUint32(4,false);
  if(![0x00010000,0x74727565,0x4f54544f].includes(flavor))fail('不支持字体集合或未知 WOFF 风格。');
  const count=d.getUint16(12,false),decoded=d.getUint32(16,false);
  if(!count||count>256||decoded<12+16*count||decoded>FONT_LIMITS.decodedBytes)fail('WOFF 展开声明超过安全上限或字体表无效。');
  if(woff){
    const end=44+20*count;
    if(end>size)fail('WOFF 字体表目录损坏。');
    const ranges=[],tags=new Set();let total=12+16*count;
    for(let i=0;i<count;i++){
      const p=44+20*i,tag=d.getUint32(p,false),off=d.getUint32(p+4,false),packed=d.getUint32(p+8,false),orig=d.getUint32(p+12,false);
      if(tags.has(tag)||off<end||off>size||packed>size-off||packed>orig)fail('WOFF 字体表重复或越界。');
      tags.add(tag);if(packed)ranges.push([off,off+packed]);total+=Math.ceil(orig/4)*4;
      if(total>FONT_LIMITS.decodedBytes)fail('WOFF 字体表展开总量超限。');
    }
    ranges.sort((a,b)=>a[0]-b[0]);
    if(ranges.some((r,i)=>i&&r[0]<ranges[i-1][1])||total!==decoded)fail('WOFF 字体表区域重叠或展开长度不符。');
  }else{
    const compressed=d.getUint32(20,false);
    if(!compressed||compressed>size-header)fail('WOFF2 压缩数据长度无效。');
    // WOFF2 variable-length table directories and Brotli decoding are verified
    // by the browser's OpenType sanitizer. The declared sfnt cap bounds output.
  }
  // Optional metadata/private sections must point entirely inside the file.
  const meta=woff?24:28;
  for(const [offPos,lenPos] of [[meta,meta+4],[meta+12,meta+16]]){
    const offset=d.getUint32(offPos,false),length=d.getUint32(lenPos,false);
    if((offset===0)!==(length===0)||offset>size||length>size-offset)fail('WOFF 元数据/私有数据指针越界。');
  }
  return woff?'woff':'woff2';
}
async function hash(buffer){
  if(!globalThis.crypto?.subtle)fail('当前浏览器环境不支持安全字体指纹。');
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',buffer));
  return [...bytes].map(x=>x.toString(16).padStart(2,'0')).join('');
}
async function makeFace(id,buffer){
  if(typeof FontFace!=='function'||!document.fonts)fail('当前浏览器不支持本地自定义字体。');
  let timeout;
  try{
    const face=new FontFace(familyFor(id),buffer,{style:'normal',weight:'normal',display:'swap'});
    await Promise.race([face.load(),new Promise((_,rej)=>{timeout=setTimeout(()=>rej(new Error('字体加载超时。')),15000);})]);
    if(face.status!=='loaded')fail('字体未成功加载。');
    document.fonts.add(face);return face;
  }catch(e){fail('浏览器拒绝加载字体，可能已损坏或格式不兼容。');}
  finally{clearTimeout(timeout);}
}
function openDB(){
  return new Promise((res,rej)=>{
    if(typeof indexedDB==='undefined'){rej(new Error('IndexedDB unavailable'));return;}
    let r;try{r=indexedDB.open(DB,1);}catch(e){rej(e);return;}
    let blocked=false;
    r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains(STORE))r.result.createObjectStore(STORE,{keyPath:'id'});};
    r.onsuccess=()=>{if(blocked){r.result.close();return;}res(r.result);};
    r.onerror=()=>rej(r.error||new Error('database unavailable'));
    r.onblocked=()=>{blocked=true;rej(new Error('database blocked'));};
  });
}
function waitTx(tx){return new Promise((res,rej)=>{tx.oncomplete=()=>res();tx.onabort=tx.onerror=()=>rej(tx.error||new Error('本地字体存储失败。'));});}
async function records(db){
  const tx=db.transaction(STORE,'readonly'), done=waitTx(tx),r=tx.objectStore(STORE).getAll();let result=[];
  r.onsuccess=()=>{result=r.result;};await done;return result;
}
async function persistRecord(db,record){
  const tx=db.transaction(STORE,'readwrite'),done=waitTx(tx),store=tx.objectStore(STORE),req=store.getAll();let issue=null;
  req.onsuccess=()=>{
    const rows=req.result;
    if(rows.some(r=>r.id===record.id))return;
    const bytes=rows.reduce((s,r)=>s+(r.buffer instanceof ArrayBuffer?r.buffer.byteLength:0),0);
    if(rows.length>=FONT_LIMITS.count||bytes+record.buffer.byteLength>FONT_LIMITS.totalBytes){issue=new Error('本机持久字体容量已满。');return;}
    store.add(record);
  };
  await done;if(issue)throw issue;
}
async function deleteRecord(db,id){
  const tx=db.transaction(STORE,'readwrite'),done=waitTx(tx);tx.objectStore(STORE).delete(id);await done;
}
export async function createReaderFontStore(){
  const assets=new Map(),warnings=[],applied=new Map();
  let db=null,queue=Promise.resolve();
  const warn=s=>{if(!warnings.includes(s))warnings.push(s);};
  const supported=typeof FontFace==='function'&&!!document.fonts&&!!globalThis.crypto?.subtle;
  if(!supported)warn('当前浏览器不支持本地自定义字体，仍可使用系统默认字体。');
  else {
    try{db=await openDB();db.onversionchange=()=>{db?.close();db=null;warn('本地字体存储已关闭，新导入字体仅在当前页面有效。');};}
    catch{warn('浏览器不允许本机字体存储，导入字体仅在当前页面有效。');}
    if(db){
      try{
        const existing=await records(db);
        for(const r of existing){
          try{
            if(!idOK(r.id)||!(r.buffer instanceof ArrayBuffer)||typeof r.name!=='string')fail('存储字体记录无效。');
            const format=validateBytes(r.buffer,r.name);
            if(await hash(r.buffer)!==r.id)fail('存储字体校验失败。');
            if(assets.size>=FONT_LIMITS.count||total()+r.buffer.byteLength>FONT_LIMITS.totalBytes)fail('存储字体数量或容量超限。');
            const face=await makeFace(r.id,r.buffer);
            assets.set(r.id,{id:r.id,name:safeName(r.name),family:familyFor(r.id),bytes:r.buffer.byteLength,persistent:true,format,face});
          }catch(e){warn('本地字体“'+safeName(r.name)+'”未恢复：'+e.message);}
        }
      }catch{db.close();db=null;warn('无法读取本地字体存储，后续导入仅在当前页面有效。');}
    }
  }
  function total(){return [...assets.values()].reduce((sum,f)=>sum+f.bytes,0);}
  function info(entry){if(!entry)return null;const {face,...visible}=entry;return Object.freeze(visible);}
  function enqueue(fn){const next=queue.then(fn);queue=next.catch(()=>{});return next;}
  return {
    get fonts(){return [...assets.values()].map(info);},
    get warnings(){return [...warnings];},
    get persistent(){return !!db;},
    get(id){return info(assets.get(id));},
    importFiles(files){return enqueue(async()=>{
      const added=[],duplicates=[],errors=[];
      for(const file of Array.from(files||[])){
        const name=safeName(file?.name);
        try{
          if(!supported)fail('当前浏览器不支持本地自定义字体。');
          if(!file||typeof file.arrayBuffer!=='function'||!Number.isFinite(file.size)||file.size<12||file.size>FONT_LIMITS.fileBytes)fail('字体为空或超过 32 MiB 上限。');
          // Use the actual filename for extension validation, then only the
          // sanitized label is saved/displayed. Filename never becomes CSS.
          const rawName=String(file.name||''),buffer=await file.arrayBuffer();
          if(buffer.byteLength!==file.size)fail('字体实际文件长度不符。');
          const format=validateBytes(buffer,rawName);
          const id=await hash(buffer),duplicate=assets.get(id);
          if(duplicate){duplicates.push(info(duplicate));continue;}
          if(assets.size>=FONT_LIMITS.count||total()+buffer.byteLength>FONT_LIMITS.totalBytes)fail('字体库最多 12 个文件、总计 96 MiB；请先移除旧字体。');
          const face=await makeFace(id,buffer);
          const ext=rawName.split('.').at(-1).toLowerCase();
          // Preserve extension even for long Unicode names so reload validation
          // uses the original type, not a truncated display label.
          const storedName=name.toLowerCase().endsWith('.'+ext)?name:name.slice(0,175)+'.'+ext;
          const entry={id,name:storedName,family:familyFor(id),bytes:buffer.byteLength,persistent:false,format,face};
          if(db){
            try{await persistRecord(db,{id,name:storedName,buffer});entry.persistent=true;}
            catch{warn('字体“'+storedName+'”已加载，但本机存储不可用/已满，关闭页面后不会保留。');}
          }
          assets.set(id,entry);added.push(info(entry));
        }catch(e){errors.push({name,message:e.message||'无法导入字体。'});}
      }
      return {added,duplicates,errors};
    });},
    remove(id){return enqueue(async()=>{
      if(!idOK(id))return;
      const entry=assets.get(id);if(!entry)return;
      if(entry.persistent){
        if(!db)fail('无法删除本机持久字体，请重新打开阅读页后再试。');
        try{await deleteRecord(db,id);}catch{fail('本机字体存储删除失败，未移除字体，请重试。');}
      }
      document.fonts.delete(entry.face);
      assets.delete(id);
      for(const [element,active] of applied)if(active===id){element.style.removeProperty('font-family');applied.delete(element);}
    });},
    apply(id,element){
      if(!element?.style)return false;
      if(id==null||id===''){element.style.removeProperty('font-family');applied.delete(element);return true;}
      const entry=assets.get(id);
      if(!entry||!idOK(id))return false;
      // Safe generated identifier only. Mutating CSSOM property does not use
      // style attribute text or a dynamic style sheet under the reader's CSP.
      element.style.fontFamily=entry.family+', var(--reading-font, serif)';
      applied.set(element,id);return true;
    }
  };
}

