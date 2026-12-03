import assert from 'node:assert/strict';
import * as m from 'mupdf';
import {outlineKey} from '../site/type2-outline.mjs';
import {readStandaloneGlyphs,repairCffUnicode,parseCMap} from '../site/cff-repair.mjs';
const u=a=>Uint8Array.from(a), n=x=>{assert.ok(x>=-107&&x<=107);return x+139};
const flat=u([n(10),n(20),21,n(40),n(0),n(0),n(30),5,14]);
const alternate=u([n(10),n(20),21,n(40),n(30),6,14]);
const sub=u([n(40),n(0),n(0),n(30),5,11]);
const caller=u([n(10),n(20),21,n(-107),10,14]);
const globalCaller=u([n(10),n(20),21,n(-107),29,14]);
const hinted=u([n(5),n(10),1,19,128,...flat]);
const different=u([n(10),n(20),21,n(41),n(30),6,14]);
const key=outlineKey(flat);assert.ok(key);
assert.equal(outlineKey(alternate),key);assert.equal(outlineKey(caller,[sub]),key);assert.equal(outlineKey(globalCaller,[],[sub]),key);assert.equal(outlineKey(hinted),key);
assert.equal(outlineKey(u([n(10),n(20),21,n(-107),10,14]),[u([n(-107),29,11])],[sub]),key);
assert.equal(outlineKey(u([n(12),...flat]),[],[],0,-12),key);
assert.notEqual(outlineKey(different),key);assert.notEqual(outlineKey(flat,[],[],1),key);
assert.equal(outlineKey(caller),null);assert.equal(outlineKey(caller,[u([n(-107),10,11])]),null);
assert.equal(outlineKey(u([...flat,14])),null);assert.equal(outlineKey(u([n(0),n(0),21,12,23,14])),null);
assert.equal(outlineKey(u([n(0),n(0),21,14])),null);assert.equal(outlineKey(u([n(0),n(1),1,19])),null);
const curve=u([n(1),n(2),21,n(10),n(0),n(20),n(30),n(0),n(40),8,14]);
assert.equal(outlineKey(curve),outlineKey(u([n(1),n(2),21,n(10),n(20),n(30),n(40),31,14])));
const cv=u([n(1),n(2),21,n(0),n(10),n(20),n(30),n(40),n(5),8,14]);
assert.equal(outlineKey(cv),outlineKey(u([n(1),n(2),21,n(10),n(20),n(30),n(40),n(5),30,14])));
const budget={steps:1,exhausted:false};assert.equal(outlineKey(flat,[],[],0,0,budget),null);assert.ok(budget.exhausted);
assert.equal(outlineKey(u([n(10),n(20),21,255,0,40,0,0,n(0),n(0),n(30),5,14])),key);
console.log('PASS exact path/width/Type2 subroutine, hint, fixed-point, curve, budget and rejection assertions');
const e=new TextEncoder(), concat=(...a)=>u(a.flatMap(x=>Array.from(x)));
function idx(a){if(!a.length)return u([0,0]);let at=1,offs=[1];for(const b of a){at+=b.length;offs.push(at)}assert.ok(at<256);return concat(u([0,a.length,1,...offs]),...a)}
const long=(x,op)=>[29,(x>>>24)&255,(x>>>16)&255,(x>>>8)&255,x&255,op];
function cff(name,program,{local=[],global=[],dw=0}={}){
  const header=u([1,0,4,4]),names=idx([e.encode(name)]),strings=idx([e.encode('testGlyph')]),gs=idx(global),charset=u([0,1,135]),cs=idx([u([14]),program]);
  const priv=u([...long(dw,20),...(local.length?long(12,19):[])]);
  const top=(ch,chars,p)=>idx([u([...long(ch,15),...long(chars,17),...long(priv.length,18).slice(0,-1),...long(p,18)])]);
  const offset=header.length+names.length+top(0,0,0).length+strings.length+gs.length;
  return concat(header,names,top(offset,offset+charset.length,offset+charset.length+cs.length),strings,gs,charset,cs,priv,...(local.length?[idx(local)]:[]));
}
const a=cff('A',caller,{local:[sub]}),b=cff('B',globalCaller,{global:[sub]}),c=cff('C',alternate);
for(const f of [a,b,c]){const g=readStandaloneGlyphs(f,true);assert.ok(g);assert.equal(outlineKey(g.get('testGlyph'),g.local,g.global,g.defaultWidth,g.nominalWidth),key);assert.equal(readStandaloneGlyphs(f),null)}
const cm=s=>'begincmap\n1 begincodespacerange\n<00> <ff>\nendcodespacerange\n'+s+'\nendcmap';
function addFont(pdf,bytes,unicode){const ff=pdf.addStream(bytes,{Subtype:'Type1C'}),tu=pdf.addStream(e.encode(cm((unicode?2:1)+' beginbfchar\n<02> <0042>\n'+(unicode?'<01> <'+unicode+'>\n':'')+'endbfchar')),{});const f=pdf.addObject({Type:'Font',Subtype:'Type1',BaseFont:'Test',Encoding:{Differences:[1,'testGlyph']},FontDescriptor:{FontFile3:ff},ToUnicode:tu});ff.destroy();tu.destroy();const id=f.asIndirect();f.destroy();return id}
async function check(label,donors,expected){const d=new m.PDFDocument();try{const target=addFont(d,a,null);for(const [bytes,unicode] of donors)addFont(d,bytes,unicode);const r=await repairCffUnicode(d),entry=r.entries.find(x=>x.object===target)?.mappings.find(x=>x.code===1);assert.equal(entry?.unicode,expected);if(expected){assert.equal(entry.method,'document-consensus');assert.equal(entry.donors,2);const f=d.newIndirect(target),tu=f.get('ToUnicode'),buf=tu.readStream();try{assert.equal(parseCMap(new TextDecoder().decode(buf.asUint8Array())).get(1),expected)}finally{buf.destroy();tu.destroy();f.destroy()}}console.log('PASS '+label)}finally{d.destroy()}}
await check('actual WASM PDF: equivalent outlines with distinct local/global/inline programs',[[b,'3042'],[c,'3042']],'あ');
await check('actual WASM PDF: conflicting exact outlines rejected',[[b,'3042'],[c,'3044']],undefined);
await check('actual WASM PDF: changed shape not a donor',[[b,'3042'],[cff('D',different),'3042']],undefined);
await check('actual WASM PDF: changed advance width not a donor',[[b,'3042'],[cff('D',alternate,{dw:1}),'3042']],undefined);
