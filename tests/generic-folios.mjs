// The fixture is written from scratch: it contains no uploaded PDF objects.
import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import {extractPage,confirmGenericFolios,identifyWeb} from '../site/core.mjs';
function pdf(streams){
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'],kids=[];
  for(const s of streams){const id=objects.length+1;kids.push(id);objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 500] /Resources << /Font << /F1 3 0 R >> >> /Contents '+(id+1)+' 0 R >>','<< /Length '+s.length+' >>\nstream\n'+s+'\nendstream')}
  objects[1]='<< /Type /Pages /Count '+kids.length+' /Kids ['+kids.map(id=>id+' 0 R').join(' ')+'] >>';
  let out='%PDF-1.4\n';const locs=[0];
  objects.forEach((s,i)=>{locs.push(out.length);out+=(i+1)+' 0 obj\n'+s+'\nendobj\n'});
  const xref=out.length;out+='xref\n0 '+locs.length+'\n0000000000 65535 f \n'+locs.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+locs.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
  return Buffer.from(out);
}
const text=(s,x,y,size=11)=>'BT /F1 '+size+' Tf '+x+' '+y+' Td ('+s+') Tj ET\n';
const page=(n,{x=194,y=34,size=11,extra=''}={})=>text('Neutral sample body',72,400)+extra+text(n,x,y,size);
function extract(streams,opts={}){
  const d=mupdf.Document.openDocument(pdf(streams),'application/pdf');
  try{return streams.map((_,i)=>{const p=d.loadPage(i);try{if(!i)assert.equal(identifyWeb(p),false);return extractPage(p,i+1,opts)}finally{p.destroy()}})}finally{d.destroy()}
}
const rows=p=>p.blocks.map(b=>b.text);
const numbers=['1','2','3','2024','5'],initial=extract(numbers.map(n=>page(n))),first=confirmGenericFolios(initial);
assert.deepEqual(first.map(p=>p.verifiedPageNumber),['1','2','3',null,null]);assert.deepEqual(rows(first[3]),['Neutral sample body','2024']);
assert.ok(rows(first[4]).includes('5'));assert.ok(initial.every((p,i)=>rows(p).includes(numbers[i])));
// Cached pages are pristine, and manual exclusions cannot be used to manufacture a sequence.
const rerun=confirmGenericFolios(initial.map((p,i)=>i===1?{page:2,skipped:true,blocks:[]}:p));
assert.ok(rows(rerun[0]).includes('1')&&rows(rerun[2]).includes('3'));
for(const streams of [
  ['2024','2025','2026'].map(n=>page(n)),[page('1'),page('2',{x:160}),page('3')],
  [page('1'),page('2',{y:28}),page('3')],[page('1'),page('2',{size:13}),page('3')],
  [page('1'),page('2',{extra:text('Adjacent',165,44)}),page('3')],
  [page('1'),page('2',{extra:text('Not the footer',65,32)}),page('3')],
]){
 const ps=extract(streams);assert.ok(confirmGenericFolios(ps).every(p=>!p.verifiedPageNumber));
}
const offset=extract(['','',page('1'),page('2'),'',page('4')]);
assert.deepEqual(confirmGenericFolios(offset).map(p=>p.verifiedPageNumber),[null,null,'1','2',null,'4']);
const half=confirmGenericFolios(extract([page('2024',{y:268})],{split:'force'}));assert.ok(rows(half[0]).includes('2024'));
console.log('PASS: generic PDF retains standalone year and unverified digits, removes only corroborated isolated folio sequence, cached pages remain intact');

// One mixed-direction print cell, including reverse painting order; the
// surrounding lines and the original glyphs stay put.
function cell({reverse=false,x2=104.6,dy=-.046,ch='Ｎ',nativeMarks=false,other=false}={}){
  const z=9.213,mark=(c,x,y,w,width)=>({c,x,y,w,width});
  const group=[mark(ch,100,130,1,z),mark('!',101.3,130+dy,nativeMarks?1:0,3.3),mark('!',x2,130+dy,nativeMarks?1:0,3.3)];
  if(other)group.push(mark('?',102,130.01,0,3.3));
  const cells=[mark('隣',125,110,1,z),mark('前',100,120,1,z),...(reverse?group.reverse():group),mark('後',100,140,1,z)];
  return {getBounds:()=>[0,0,400,500],toStructuredText:()=>({destroy(){},walk(cb){for(const {c,x,y,w,width} of cells){
    cb.beginLine([],w,w?[0,1]:[1,0]);cb.onChar(c,[x,y],{isBold:()=>false,destroy(){}},z,[x,y-z,x+width,y-z,x,y,x+width,y]);
  }}})};
}
const grab=(fixture,webProfile=false)=>extractPage(fixture,4,{direction:'vertical',webProfile}).blocks.map(b=>b.text);
for(const reverse of [false,true])assert.deepEqual(grab(cell({reverse})),['隣','前Ｎ!!後']);
for(const data of [{ch:'森'},{dy:-.8},{nativeMarks:true},{other:true},{x2:112}])
  assert.deepEqual(grab(cell(data)),grab(cell(data),true));
assert.deepEqual(grab(cell(),true),['隣','前!!Ｎ後']); // generic rule never runs in the signed web profile
console.log('PASS: isolated mixed-direction Latin/exclamation cell, reverse draw order, coordinate, direction, extra glyph, adjacent column and web controls');
