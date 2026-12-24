import assert from 'node:assert/strict';
import * as mupdf from 'mupdf';
import {attachStableSegmentIds,extractPage} from '../site/core.mjs';

function pdf(streams){
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  const pages=[];
  for(const stream of streams){
    const id=objects.length+1;pages.push(id);
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 420] /Resources << /Font << /F1 3 0 R >> >> /Contents '+(id+1)+' 0 R >>',
      '<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'\nendstream');
  }
  objects[1]='<< /Type /Pages /Count '+pages.length+' /Kids ['+pages.map(n=>n+' 0 R').join(' ')+'] >>';
  let source='%PDF-1.4\n';const offsets=[0];
  for(let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(source));source+=(i+1)+' 0 obj\n'+objects[i]+'\nendobj\n'}
  const xref=Buffer.byteLength(source);source+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('');
  source+='trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
  return Buffer.from(source);
}
function textLine(text,size,y){return `BT /F1 ${size} Tf 24 ${y} Td (${text}) Tj ET\n`}
function extract(doc,index,page,threshold=8){
  const handle=doc.loadPage(index);
  try{return extractPage(handle,page,{threshold,direction:'horizontal',split:'off'})}
  finally{handle.destroy()}
}
function format(page){
  const formatted=page.blocks.map((block,index)=>({page:page.page,endPage:page.page,text:block.text,heading:false,source:[index]}));
  attachStableSegmentIds([page],formatted);return formatted;
}

const doc=mupdf.Document.openDocument(new Uint8Array(pdf([
  textLine('Tiny prefatory line',5,390)+textLine('Stable body paragraph',12,340),
  textLine('Second physical page',12,340)
])),'application/pdf');
try{
  const filtered=extract(doc,0,1,8),complete=extract(doc,0,1,4);
  assert.equal(filtered.physicalPageIdentity,complete.physicalPageIdentity,'page identity includes below-threshold text and geometry');
  const filteredBody=filtered.blocks.find(block=>block.text.includes('Stable body paragraph'));
  const completeBody=complete.blocks.find(block=>block.text.includes('Stable body paragraph'));
  assert.ok(filteredBody&&completeBody);
  assert.notEqual(filteredBody.segmentId,completeBody.segmentId,'legacy ordinal label exposes the re-numbering');
  assert.equal(filteredBody.sourceIdentity,completeBody.sourceIdentity,'unchanged source block keeps its content/geometry identity');
  const filteredFormatted=format(filtered),completeFormatted=format(complete);
  const filteredFormattedBody=filteredFormatted.find(block=>block.text.includes('Stable body paragraph'));
  const completeFormattedBody=completeFormatted.find(block=>block.text.includes('Stable body paragraph'));
  assert.equal(filteredFormattedBody.segmentIdentity,completeFormattedBody.segmentIdentity,'formatted identity survives threshold filtering and insertion before it');

  const reordered=extract(doc,0,7,8),reorderedFormatted=format(reordered);
  assert.notEqual(filtered.pageId,reordered.pageId,'display page number follows the current physical position');
  assert.equal(filtered.physicalPageIdentity,reordered.physicalPageIdentity,'page identity survives page reorder');
  assert.equal(filteredFormatted[0].segmentIdentity,reorderedFormatted[0].segmentIdentity,'formatted identity survives page reordering');

  const firstPage=extract(doc,0,1,8),secondPage=extract(doc,1,2,8);
  const merged={page:1,endPage:2,text:firstPage.blocks[0].text+secondPage.blocks[0].text,source:[0,1]};
  attachStableSegmentIds([firstPage,secondPage],[merged]);
  assert.deepEqual(merged.sourceIdentities,[firstPage.blocks[0].sourceIdentity,secondPage.blocks[0].sourceIdentity]);
  assert.equal(merged.sourcePageIdentities.length,2,'cross-page provenance retains both page identities');
  assert.ok(merged.segmentIdentity,'cross-page segment has a stable identity when both sources are unique');

  const duplicatedPage={...firstPage,page:2,pageId:'P0002',blocks:firstPage.blocks.map(block=>({...block,page:2,pageId:'P0002',segmentId:'P0002-S0001'}))};
  const duplicateParagraph={page:1,text:firstPage.blocks[0].text,source:[0]};
  const duplicatePages=[firstPage,duplicatedPage];
  attachStableSegmentIds(duplicatePages,[duplicateParagraph]);
  assert.equal(duplicatePages[0].physicalPageIdentityAmbiguous,true);
  assert.equal(duplicatePages[1].physicalPageIdentityAmbiguous,true);
  assert.equal(duplicateParagraph.segmentIdentity,null,'duplicate physical pages cannot be auto-mapped');
  assert.ok(duplicateParagraph.identityWarnings.includes('duplicate-page-identity'));

  const missing={page:1,text:'not sourced',source:[999]};
  attachStableSegmentIds([extract(doc,0,1,8)],[missing]);
  assert.equal(missing.segmentIdentity,null,'missing raw source index is not assigned a stable identity');
  assert.ok(missing.identityWarnings.includes('missing-source-identity'));
  console.log('PASS: content identities survive threshold/reorder, preserve cross-page provenance, and refuse duplicate or missing sources');
}finally{doc.destroy()}
