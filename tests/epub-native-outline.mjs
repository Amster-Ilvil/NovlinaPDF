import assert from 'node:assert/strict';
import test from 'node:test';
import * as mupdf from 'mupdf';
import {makeEpub,localPageOutline} from '../site/epub.mjs';

// Blank synthetic PDF with an actual linked outline and native Fit destinations.
function pdf(){
 const obj=['<< /Type /Catalog /Outlines 7 0 R /Pages 2 0 R >>',
   '<< /Type /Pages /Count 4 /Kids [3 0 R 4 0 R 5 0 R 6 0 R] >>',
   ...Array(4).fill('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 500] >>'),
   '<< /Type /Outlines /First 8 0 R /Last 11 0 R /Count 4 >>'];
 for(let i=0;i<4;i++)obj.push('<< /Title (Marker '+(i+1)+') /Parent 7 0 R /Dest ['+(3+i)+' 0 R /Fit] '+(i?'/Prev '+(7+i)+' 0 R ':'')+(i<3?'/Next '+(9+i)+' 0 R ':'')+'>>');
 let s='%PDF-1.4\n';const offsets=[];
 obj.forEach((o,i)=>{offsets.push(s.length);s+=(i+1)+' 0 obj\n'+o+'\nendobj\n'});
 const at=s.length;s+='xref\n0 '+(obj.length+1)+'\n0000000000 65535 f \n'+offsets.map(x=>String(x).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Root 1 0 R /Size '+(obj.length+1)+' >>\nstartxref\n'+at+'\n%%EOF\n';
 return mupdf.Document.openDocument(Buffer.from(s),'application/pdf');
}
async function book(blocks,opts){
 const z=Buffer.from(await (await makeEpub(blocks,{compress:false,...opts})).arrayBuffer()),e=new Map();
 for(let p=0;z.readUInt32LE(p)===0x04034b50;){const n=z.readUInt16LE(p+26),s=z.readUInt32LE(p+18),k=z.toString('utf8',p+30,p+30+n),start=p+30+n+z.readUInt16LE(p+28);e.set(k,z.toString('utf8',start,start+s));p=start+s;}
 const read=k=>e.get('EPUB/'+k);
 const items=[...read('nav.xhtml').matchAll(/<li><a href="([^"]+)">([^<]*)<\/a>/g)].map(m=>[m[2],m[1]]);
 assert.deepEqual([...read('toc.ncx').matchAll(/<navLabel><text>([^<]*)<\/text><\/navLabel><content src="([^"]+)"/g)].map(m=>[m[1],m[2]]),items);
 for(const [,href] of items){const [file,id]=href.split('#');assert.ok(read(file));if(id)assert.equal(read(file).split('id="'+id+'"').length,2);}
 return {items,read};
}
test('Real PDF fit outline round-trips into EPUB NAV and NCX without invented body headings',async()=>{
 const d=pdf();let outline;try{outline=localPageOutline(d)}finally{d.destroy()}
 assert.deepEqual(outline.map(x=>x.page),[1,2,3,4]);
 const blocks=[{page:2,text:'front'},{page:3,heading:true,text:'Marker 3'},{page:4,text:'tail'}];
 const without=await book(blocks,{outline}),withCover=await book(blocks,{outline,images:[{page:1,cover:true,bytes:Uint8Array.of(0)}]});
 assert.deepEqual(without.items.map(x=>x[0]),['正文','Marker 2','Marker 3','Marker 4']);
 assert.deepEqual(withCover.items.map(x=>x[0]),['Marker 1','正文','Marker 2','Marker 3','Marker 4']);
 assert.equal(without.items[1][1],'s0.xhtml#source-page-2');
 assert.equal(without.items.at(-1)[1],'s1.xhtml#source-page-4');
 assert.doesNotMatch(without.read('s1.xhtml'),/<h1>Marker 4/);
 assert.match(without.read('s1.xhtml'),/<p id="source-page-4">tail<\/p>/);
});
test('Unsupported, external, coordinate, ambiguous, contradictory and unordered destinations do not become guessed entries',()=>{
 const x=(p,title='Book')=>({page:p-1,uri:'#page='+p+'&view=Fit',title});
 const read=src=>localPageOutline({countPages:()=>9,loadOutline:()=>src});
 assert.deepEqual(read([x(1),{...x(2),uri:'https://example.invalid/'},{...x(3),uri:'#page=3&zoom=100,0,300'},{...x(4),page:1},x(5),x(5,'Other'),x(7,'\u0001'),x(10)]),[{page:1,title:'Book'}]);
 assert.deepEqual(read([x(5),x(3)]),[]);assert.deepEqual(read([{...x(1),down:[x(2)]}]),[]);
 assert.deepEqual(localPageOutline({loadOutline:()=>{throw Error('unreadable')}}),[]);
});
test('Skipped pages and a physical page already spanned by a preceding paragraph never borrow another target',async()=>{
 const out=await book([{page:1,endPage:2,text:'joined'},{page:2,text:'later'},{page:4,text:'end'}],
   {outline:[{page:2,title:'in paragraph'},{page:3,title:'absent'},{page:4,title:'local & valid'}]});
 assert.deepEqual(out.items.map(x=>x[0]),['正文','local &amp; valid']);
 assert.doesNotMatch(out.read('s0.xhtml'),/source-page-[23]/);
});
test('Noncontiguous and tail-only excerpts preserve original page IDs, not positions in the excerpt',async()=>{
 const d=pdf();let outline;try{outline=localPageOutline(d)}finally{d.destroy()}
 for (const pages of [[2,4],[3,4],[4]]){
   const parts=pages.map(page=>({page,text:'neutral excerpt '+page}));
   const out=await book(parts,{outline});
   assert.deepEqual(out.items,[['正文','s0.xhtml'],...pages.map(p=>['Marker '+p,'s0.xhtml#source-page-'+p])]);
   for(const p of pages)assert.match(out.read('s0.xhtml'),new RegExp('<p id="source-page-'+p+'">neutral excerpt '+p+'</p>'));
 }
});
