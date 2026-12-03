import {outlineKey} from './type2-outline.mjs';
// Verified CFF1 Type2 glyph programs. No font files, text samples or book identifiers.
const GLYPHS = {
  "g7920": [
    "59d36e6311e9ed9c8ca1fb92933dd0a7ccdf3bf639fb2a3628953024f661d34c",
    "ぁ"
  ],
  "g7893": [
    "2c90e76795bd8b28c9bc6ad13ed813b2469f2a1c00962c86caaa8d08744a4a57",
    "ー"
  ],
  "g7925": [
    "d22fce4b67363357de3bf448097bd6e74cf1c6cb444934b1933b22953a713207",
    "っ"
  ],
  "g7926": [
    "7a5a7b033284b040a6e6c95d9ce93158d8b625ac494fafaa1bf08379f4b076b6",
    "ゃ"
  ],
  "g7928": [
    "c8911d3155d5595c49774aa36ddd5551358fbd7a6ccece900eef7c0ddfa0f0b4",
    "ょ"
  ],
  "g7935": [
    "cbbd4c35c5372662e3729669d4f0460b667bdd1235e96341d5faa85b91a965d0",
    "ッ"
  ],
  "g7931": [
    "46e58c43771ce65afda13034a986d5fe471ca698d4b56392e2daafbca57ba183",
    "ィ"
  ],
  "g7936": [
    "35f58214e7280e8b239ae84c8bceb9a848758213b11d67b72f00d3b0baf8aab1",
    "ャ"
  ],
  "g7938": [
    "d1f6a84866e2686ea201f34b2996af10d64caefde11b778e13529abb45acce95",
    "ョ"
  ],
  "g7933": [
    "059ebe7712a946bdc5e9cc2167ee34ec232fb4040cf34f38dbac4c90bddae065",
    "ェ"
  ],
  "g7923": [
    "92716a2e048309fa8fdad1560857d5e7bca06fb2ea8a0cdf3eb8a21ef38f258c",
    "ぇ"
  ],
  "g7921": [
    "ccf0ef66dbbd33c4db4dffcb32fea818edadf23d541e99b55bb4e8675f415c89",
    "ぃ"
  ],
  "g7937": [
    "5d5b647d7af0c3c2c73a46152e4b23125a39a4ea12d5736ec27f240effe028bb",
    "ュ"
  ],
  "g7927": [
    "68722243421a6782e7b66f23d71769c1151d699bba7bad75602ae1dc33cf07d3",
    "ゅ"
  ]
};
const decoder=new TextDecoder('ascii');
const encoder=new TextEncoder();
const hex=(n,w=2)=>n.toString(16).padStart(w,'0');
function streamBytes(obj){const b=obj.readStream();try{return b.asUint8Array().slice()}finally{b.destroy()}}
async function digest(bytes){return Array.from(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256',bytes)),n=>hex(n)).join('')}
// Strict non-CID CFF1 parser: opt-in subroutine and Private DICT support.
// Unknown matrices, CFF2, predefined charset, malformed tables are rejected.
export function readStandaloneGlyphs(b,allowSubrs=false){
  try{
    const need=(p,n)=>{if(!Number.isSafeInteger(p)||!Number.isSafeInteger(n)||p<0||n<0||p+n>b.length)throw Error('CFF bounds')};
    const u=(p,n)=>{need(p,n);let v=0;for(let i=0;i<n;i++)v=v*256+b[p+i];return v};
    function idx(p){const n=u(p,2);p+=2;if(!n)return {items:[],end:p};const w=u(p++,1);if(w<1||w>4)throw Error('CFF offset size');need(p,(n+1)*w);const base=p+(n+1)*w-1;let a=u(p,w);if(a!==1)throw Error('CFF first offset');const items=[];for(let i=1;i<=n;i++){const z=u(p+i*w,w);if(z<a)throw Error('CFF offset order');need(base+a,z-a);items.push(b.subarray(base+a,base+z));a=z}return {items,end:base+a}}
    function dict(a){let p=0,stack=[],out=new Map();while(p<a.length){const x=a[p++];let v;if(x<=21){let op=x===12?'12 '+a[p++]:String(x);if(out.has(op))throw Error('duplicate CFF operator');out.set(op,stack);stack=[];continue}if(x>=32&&x<=246)v=x-139;else if(x>=247&&x<=250){if(p>=a.length)throw Error('DICT');v=(x-247)*256+a[p++]+108}else if(x>=251&&x<=254){if(p>=a.length)throw Error('DICT');v=-(x-251)*256-a[p++]-108}else if(x===28||x===29){const n=x===28?2:4;if(p+n>a.length)throw Error('DICT');v=0;for(let i=0;i<n;i++)v=v*256+a[p++];if(v>=2**(8*n-1))v-=2**(8*n)}else if(x===30){let t='',done=false;while(p<a.length&&!done){let q=a[p++];for(const nib of [q>>4,q&15]){if(nib===15){done=true;break}const ch='0123456789.Ee?- '[nib];if(nib===13)throw Error('DICT real');t+=nib===12?'E-':ch}}if(!done)throw Error('DICT real');v=Number(t);if(!Number.isFinite(v))throw Error('DICT real')}else throw Error('DICT operator');stack.push(v);if(stack.length>48)throw Error('DICT stack')}if(stack.length)throw Error('DICT tail');return out}
    need(0,4);if(b[0]!==1||b[1]!==0||b[2]<4||b[3]<1||b[3]>4)return null;
    const names=idx(b[2]),tops=idx(names.end),strings=idx(tops.end),global=idx(strings.end);if(names.items.length!==1||tops.items.length!==1||(!allowSubrs&&global.items.length))return null;
    const top=dict(tops.items[0]);if(top.has('12 30')||top.has('12 36')||top.has('12 37')||(top.has('12 6')&&top.get('12 6')[0]!==2))return null;
    const matrix=top.get('12 7')||[0.001,0,0,0.001,0,0];if(matrix.length!==6||matrix.some(v=>!Number.isFinite(v))||matrix[0]<=0||matrix[3]<=0||matrix[1]!==0||matrix[2]!==0||matrix[4]!==0||matrix[5]!==0)return null;
    const priv=top.get('18');if(!priv||priv.length!==2||(!allowSubrs&&priv[0]!==0))return null;need(priv[1],priv[0]);
    const pd=dict(b.subarray(priv[1],priv[1]+priv[0]));const localOffset=pd.get('19');if(localOffset&&(localOffset.length!==1||!Number.isSafeInteger(localOffset[0])||localOffset[0]<priv[0]))return null;const local=localOffset?idx(priv[1]+localOffset[0]).items:[];const dw=pd.get('20')||[0],nw=pd.get('21')||[0];if(dw.length!==1||nw.length!==1)return null;
    const cs=top.get('17'),charset=top.get('15');if(cs?.length!==1||charset?.length!==1||charset[0]<=2)return null;
    const programs=idx(cs[0]).items;if(!programs.length)return null;let p=charset[0];const fmt=u(p++,1),sids=[0];if(fmt>2)return null;
    while(sids.length<programs.length){const sid=u(p,2);p+=2;let n=0;if(fmt){n=u(p,fmt);p+=fmt}if(sid+n>65535||sids.length+n+1>programs.length)return null;for(let j=0;j<=n;j++)sids.push(sid+j)}
    const out=new Map();for(let i=1;i<sids.length;i++){const sid=sids[i];if(sid<391)continue;const str=strings.items[sid-391];if(!str)return null;const name=decoder.decode(str);if(out.has(name))return null;out.set(name,programs[i])}out.matrix=matrix.join(',');out.standalone=!global.items.length&&!local.length&&priv[0]===0;out.local=local;out.global=global.items;out.defaultWidth=dw[0];out.nominalWidth=nw[0];return out;
  }catch{return null}
}
// Only handle the simple one-byte CMap syntax we have verified. Unknown syntax is left intact.
// Parse bounded one-byte CMaps; retain every existing mapping, including invalid ones.
// Only well-formed, single-scalar Unicode values may act as donor evidence.
function scalar(h){
  if(!/^(?:[0-9a-f]{4}|[0-9a-f]{8})$/i.test(h))return null;
  const u=parseInt(h.slice(0,4),16),v=h.length===8?parseInt(h.slice(4),16):0;
  let n;if(h.length===4&&!(u>=0xd800&&u<=0xdfff))n=u;
  else if(h.length===8&&u>=0xd800&&u<=0xdbff&&v>=0xdc00&&v<=0xdfff)n=0x10000+(u-0xd800)*1024+v-0xdc00;
  else return null;
  const c=String.fromCodePoint(n);return /[\p{L}\p{N}\p{P}\p{S}]/u.test(c)&&n!==0xfffd?c:null;
}
export function parseCMap(cmap){
  if(typeof cmap!=='string'||cmap.length>1024*1024)return null;
  const clean=cmap.replace(/%[^\r\n]*/g,'');
  if(!/1\s+begincodespacerange\s*<00>\s*<ff>\s*endcodespacerange/i.test(clean)||/\b(?:usecmap|beginnotdefrange|beginnotdefchar)\b/i.test(clean)||[...clean.matchAll(/\bbegincodespacerange\b/g)].length!==1||[...clean.matchAll(/\bendcmap\b/g)].length!==1)return null;
  const mapped=new Map(),groups=[...clean.matchAll(/(\d+)\s+begin(bfchar|bfrange)\s*([\s\S]*?)end\2\b/g)];
  if(groups.length!==[...clean.matchAll(/\bbegin(?:bfchar|bfrange)\b/g)].length||groups.length!==[...clean.matchAll(/\bend(?:bfchar|bfrange)\b/g)].length)return null;
  const src=x=>/^<[\da-f]{2}>$/i.test(x||'')?parseInt(x.slice(1,-1),16):null;
  const dst=x=>typeof x==='string'&&x.length<=514&&/^<(?:[\da-f]{4})+>$/i.test(x)?x.slice(1,-1):null;
  const add=(n,h)=>{if(mapped.has(n))throw Error('duplicate mapping');mapped.set(n,scalar(h))};
  try{for(const m of groups){
    const tokens=m[3].match(/<[^>]*>|\[|\]/g)||[];if(Number(m[1])>256||m[3].replace(/<[^>]*>|\[|\]|\s/g,''))return null;let pos=0;
    for(let i=0;i<Number(m[1]);i++){
      const first=src(tokens[pos++]);if(first===null)return null;
      if(m[2]==='bfchar'){const h=dst(tokens[pos++]);if(h===null)return null;add(first,h);continue}
      const last=src(tokens[pos++]);if(last===null||last<first)return null;
      const v=tokens[pos++];if(v==='['){for(let j=first;j<=last;j++){const h=dst(tokens[pos++]);if(h===null)return null;add(j,h)}if(tokens[pos++]!==']')return null;}
      else {const h=dst(v);if(h===null)return null;const base=BigInt('0x'+h),max=1n<<BigInt(h.length*4);for(let j=first;j<=last;j++){const z=base+BigInt(j-first);if(z>=max)return null;add(j,z.toString(16).padStart(h.length,'0'))}}
    }if(pos!==tokens.length)return null;
  }}catch{return null}return mapped.size?mapped:null;
}
const REFERENCE_MATRIX='0.000488281,0,0,0.000488281,0,0';
const utf16hex=c=>Array.from({length:c.length},(_,i)=>hex(c.charCodeAt(i),4)).join('');
// Independent per-document evidence: two distinct embedded font streams must
// agree on the same name, matrix and complete standalone drawing program.
export function chooseEvidence({known,observations=new Map()}){
  const values=new Set(observations.values());
  if(values.size>1||values.has(null))return null;
  if(known)return values.size&&!values.has(known)?null:{unicode:known,method:'verified-glyph',donors:observations.size};
  return observations.size>=2&&values.size===1?{unicode:[...values][0],method:'document-consensus',donors:observations.size}:null;
}
function differences(obj){const map=new Map();let code=-1;const a=obj.get('Encoding','Differences');try{if(!a.isArray()||a.length>512)return map;for(let i=0;i<a.length;i++){const x=a.get(i);try{if(x.isInteger()){code=x.asNumber();if(code<0||code>255)return new Map()}else if(x.isName()&&code>=0&&code<=255&&!map.has(code))map.set(code++,x.asName());else return new Map()}finally{if(!x.isNull())x.destroy()}}return map}finally{if(!a.isNull())a.destroy()}}
export async function repairCffUnicode(doc,onProgress=()=>{}){
  const report={method:'verified-cff-glyph-and-document-consensus',fonts:0,mappings:0,unknownFonts:0,skipped:0,entries:[],verified:0,consensus:0};const pdf=doc.asPDF();if(!pdf||!globalThis.crypto?.subtle)return report;
  const limit=pdf.countObjects(),fonts=[],wanted=new Set(),observed=new Map(),cache=new Map();let scannedBytes=0;const budget={steps:4_000_000,exhausted:false};let keyBytes=0;
  const identities=new WeakMap();const identity=(glyphs,g)=>{let keys=identities.get(glyphs);if(!keys){keys=new Map();identities.set(glyphs,keys)}if(keys.has(g))return keys.get(g);const b=glyphs.get(g);if(!b)return null;const o=outlineKey(b,glyphs.local,glyphs.global,glyphs.defaultWidth,glyphs.nominalWidth,budget);const k=o?'outline|'+JSON.stringify([glyphs.matrix,g,o]):glyphs.standalone&&Object.hasOwn(GLYPHS,g)&&b.length<=65536?'raw|'+JSON.stringify([glyphs.matrix,g,Array.from(b,n=>hex(n)).join('')]):null;if(k){keyBytes+=k.length*2;if(keyBytes>32*1024*1024)budget.exhausted=true}keys.set(g,k);return k};
  // Snapshot original maps before any writes; never learn from our own repairs.
  for(let id=1;id<limit;id++){
    if(id===1||id%256===0){onProgress({stage:'scan',done:id,total:limit});await new Promise(r=>setTimeout(r,0))}
    let font,ff,tu,sub;
    try{
      font=pdf.newIndirect(id);if(!font.isDictionary())continue;
      sub=font.get('Subtype');if(!sub.isName()||sub.asName()!=='Type1')continue;
      ff=font.get('FontDescriptor','FontFile3');tu=font.get('ToUnicode');if(!ff.isStream()||!tu.isStream())continue;
      const cmap=decoder.decode(streamBytes(tu)),mapped=parseCMap(cmap);if(!mapped)continue;
      const diff=differences(font);if(!diff.size)continue;
      const bytes=streamBytes(ff);scannedBytes+=bytes.length;if(bytes.length>16*1024*1024||scannedBytes>64*1024*1024){report.skipped++;report.budgetExceeded=true;return report}
      const fingerprint=await digest(bytes);let glyphs=cache.get(fingerprint);if(glyphs===undefined){glyphs=readStandaloneGlyphs(bytes,true);cache.set(fingerprint,glyphs)}
      const missing=[...diff].filter(([n])=>!mapped.has(n));if(!glyphs){if(missing.length)report.unknownFonts++;continue}
      fonts.push({id,cmap,mapped,diff,missing,glyphs,fingerprint});
      for(const [,g] of missing){const k=identity(glyphs,g);if(k)wanted.add(k);if(budget.exhausted){report.budgetExceeded=true;return report}}
    }catch{report.skipped++}finally{for(const obj of [sub,tu,ff,font])if(obj&&!obj.isNull())obj.destroy()}
  }
  onProgress({stage:'evidence',done:limit,total:limit});
  for(const f of fonts){for(const [n,g] of f.diff){if(!f.mapped.has(n))continue;const k=identity(f.glyphs,g);if(budget.exhausted){report.budgetExceeded=true;return report}if(!k||!wanted.has(k))continue;let ev=observed.get(k);if(!ev){ev=new Map();observed.set(k,ev)}const v=f.mapped.get(n);if(ev.has(f.fingerprint)&&ev.get(f.fingerprint)!==v)ev.set(f.fingerprint,null);else ev.set(f.fingerprint,v)}}
  onProgress({stage:'repair',done:limit,total:limit});
  for(const f of fonts){if(!f.missing.length)continue;let font;
    try{const fixes=[];for(const [n,g] of f.missing){const k=identity(f.glyphs,g),program=f.glyphs.get(g);if(!k||!program)continue;const signature=Object.hasOwn(GLYPHS,g)?GLYPHS[g]:null;
        const known=signature&&f.glyphs.standalone&&f.glyphs.matrix===REFERENCE_MATRIX&&await digest(program)===signature[0]?signature[1]:null;
        if(k.startsWith('raw|')&&!known)continue;const result=chooseEvidence({known,observations:observed.get(k)});if(result)fixes.push({code:n,glyph:g,...result,match:k.startsWith('outline|')?'exact-outline-width':'exact-verified-program'});}
      if(fixes.length<f.missing.length)report.unknownFonts++;if(!fixes.length)continue;
      const append=fixes.length+' beginbfchar\n'+fixes.map(x=>`<${hex(x.code)}> <${utf16hex(x.unicode)}>`).join('\n')+'\nendbfchar\n';
      const patched=f.cmap.replace(/%[^\r\n]*/g,'').replace(/\bendcmap\b/,append+'endcmap');
      font=pdf.newIndirect(f.id);const replacement=pdf.addStream(encoder.encode(patched),{});try{font.put('ToUnicode',replacement)}finally{replacement.destroy()}
      report.fonts++;report.mappings+=fixes.length;report.verified+=fixes.filter(x=>x.method==='verified-glyph').length;report.consensus+=fixes.filter(x=>x.method==='document-consensus').length;report.entries.push({object:f.id,mappings:fixes});
    }catch{report.skipped++}finally{if(font&&!font.isNull())font.destroy()}
  }
  return report;
}
