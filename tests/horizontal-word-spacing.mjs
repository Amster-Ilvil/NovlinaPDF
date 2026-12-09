import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import {extractPage,formatDocument} from '../site/core.mjs';

// Neutral, two ordinary PDF text objects: the first contains spaces; the
// second doesn't. Positioning is not evidence for inventing an extra space.
const stream='BT /F 12 Tf 45 200 Td (ALPHA BETA  TWO) Tj 0 -32 Td (NO-GAP) Tj ET';
const obj=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Count 1 /Kids [3 0 R] >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /Font << /F 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream'];
let pdf='%PDF-1.4\n';const offsets=[0];
for(const [i,o] of obj.entries()){offsets.push(pdf.length);pdf+=(i+1)+' 0 obj\n'+o+'\nendobj\n';}
const tail=pdf.length;pdf+='xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(v=>String(v).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n'+tail+'\n%%EOF\n';
const doc=mupdf.Document.openDocument(new TextEncoder().encode(pdf),'application/pdf'),p=doc.loadPage(0);
try{
 const st=p.toStructuredText('preserve-whitespace');let raw;try{raw=st.asText();}finally{st.destroy()}
 assert.match(raw,/ALPHA BETA  TWO/);
 const page=extractPage(p,1),paragraphs=formatDocument([page],{indent:false});
 assert.deepEqual(page.blocks.map(b=>b.text),['ALPHA BETA  TWO','NO-GAP']);
 assert.deepEqual(paragraphs.map(b=>b.text),['ALPHA BETA  TWO','NO-GAP']);
}finally{p.destroy();doc.destroy()}
console.log('PASS: MuPDF real text-layer word spaces and formatting; no invented gap');
