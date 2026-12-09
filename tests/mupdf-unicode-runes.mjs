import assert from 'node:assert/strict';
import * as mupdf from '../vendor/mupdf.js';
import {extractPage,formatDocument} from '../site/core.mjs';

// A real, tiny PDF text layer using a ToUnicode CMap: the ASCII character
// codes for Helvetica glyphs are independent of the Unicode text mapping.
// This catches a vendor bridge bug which a mocked onChar cannot detect.
const cmap='/CIDInit /ProcSet findresource begin 12 dict begin begincmap '+
  '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def '+
  '/CMapName /Test def /CMapType 2 def '+
  '1 begincodespacerange <00> <FF> endcodespacerange '+
  '4 beginbfchar <41> <D842DFB7> <42> <D83DDE80> <43> <FFFD> <44> <65E5> endbfchar '+
  'endcmap CMapName currentdict /CMap defineresource pop end end';
const stream=s=>'<< /Length '+s.length+' >>\nstream\n'+s+'\nendstream';
const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /MediaBox [0 0 300 300] /Parent 2 0 R /Resources << /Font << /F 4 0 R >> >> /Contents 5 0 R >>',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /ToUnicode 6 0 R >>',
  stream('BT /F 14 Tf 1 0 0 1 20 220 Tm (ABCD) Tj ET'),stream(cmap)];
let pdf='%PDF-1.4\n';const offsets=[];
for(const [i,obj] of objects.entries()){offsets.push(pdf.length);pdf+=(i+1)+' 0 obj\n'+obj+'\nendobj\n';}
const pos=pdf.length;pdf+='xref\n0 7\n0000000000 65535 f \n'+offsets.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n'+pos+'\n%%EOF\n';
const doc=mupdf.Document.openDocument(new TextEncoder().encode(pdf),'application/pdf'),page=doc.loadPage(0);
try{
  const expected='𠮷🚀\uFFFD日',st=page.toStructuredText('preserve-whitespace'),seen=[];
  try{
    assert.equal(st.asText().trim(),expected);
    st.walk({onChar(c,_origin,font){seen.push(c);font.destroy();}});
    assert.equal(seen.join(''),expected,'distributed JS callback must not truncate non-BMP characters');
  }finally{st.destroy();}
  const p=extractPage(page,1);
  assert.equal(p.blocks[0].text,expected);
  assert.equal(p.blocks[0].damage.length,1);assert.equal(p.blocks[0].damage[0].index,4);
  assert.equal(formatDocument([p],{indent:false})[0].text,expected);
}finally{page.destroy();doc.destroy();}
console.log('PASS: distribution MuPDF + in-memory real PDF maps supplementary kanji/emoji, ordinary BMP and replacement damage correctly.');
