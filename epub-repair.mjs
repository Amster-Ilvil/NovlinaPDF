import {prepareRepair,exportRepair} from './epub-repair-core.mjs';
import {zip} from './epub-v050.js';

const $=id=>document.getElementById(id);
const fileInputs=['donor','target','gap-list'].map($);
const status=$('status'), scan=$('scan'), preview=$('preview'), rows=$('rows'), make=$('prepare');
const epub=$('epub-download'), txt=$('txt-download');
const urls=[];
let epoch=0, current=null, busy=false;
const chosen=new Set();
const messages={excluded:'未标为普通漏段，未纳入回填',existing:'已有译文，已保留',unavailable:'无可定位的旧译，保留缺口'};

function discardDownloads(){
  for(const u of urls.splice(0))URL.revokeObjectURL(u);
  for(const a of [epub,txt]){a.hidden=true;a.removeAttribute('href');a.removeAttribute('download');}
}
function clear({inputs=false}={}){
  epoch++;current=null;chosen.clear();busy=false;
  make.disabled=true;scan.disabled=false;preview.hidden=true;rows.replaceChildren();
  discardDownloads();
  if(inputs)for(const f of fileInputs)f.value='';
  status.textContent=inputs?'文件、预览和下载已清空。':'文件已更改，请重新核对。';
}
function render(plan){
  const frag=document.createDocumentFragment();
  for(const r of plan.rows){
    const box=document.createElement('div');box.className='row';
    if(r.state==='candidate'){
      const label=document.createElement('label'), check=document.createElement('input');
      check.type='checkbox';check.autocomplete='off';
      label.append(check,document.createTextNode(' '+r.id+' · 回填该段'));
      check.addEventListener('change',()=>{
        discardDownloads();
        if(check.checked)chosen.add(r.id);else chosen.delete(r.id);
        make.disabled=busy||!chosen.size;
      });
      const content=document.createElement('p');content.textContent=r.text;
      box.append(label,content);
    }else{
      box.classList.add('muted');box.textContent=r.id+' · '+messages[r.state];
    }
    frag.append(box);
  }
  rows.replaceChildren(frag);
  preview.hidden=false;
  const n=plan.rows.filter(r=>r.state==='candidate').length;
  status.textContent='核对完成：可选 '+n+' 段，其余 '+(plan.rows.length-n)+' 段未纳入。';
}
scan.addEventListener('click',async()=>{
  clear();const token=epoch;
  const [a,b,c]=fileInputs.map(n=>n.files?.[0]);
  if(!a||!b||!c){status.textContent='请先分别选择两份 EPUB 和缺口清单。';return;}
  if(a.size>96*1024**2||b.size>96*1024**2||c.size>2*1024**2){
    status.textContent='文件过大。两份 EPUB 每份限 96 MiB，清单限 2 MiB。';return;
  }
  busy=true; scan.disabled=true;status.textContent='正在本地核对……';
  try{
    const [donor,target,raw]=await Promise.all([a.arrayBuffer(),b.arrayBuffer(),c.arrayBuffer()]);
    const plan=await prepareRepair(donor,target,new TextDecoder('utf-8',{fatal:true}).decode(raw));
    if(token!==epoch)return;
    current=plan;render(plan);
  }catch(e){if(token===epoch)status.textContent='未核对：'+e.message;}
  finally{if(token===epoch){busy=false;scan.disabled=false;}}
});
make.addEventListener('click',async()=>{
  if(!current||busy||!chosen.size)return;
  const token=epoch, selection=new Set(chosen), plan=current;
  busy=true;make.disabled=true;scan.disabled=true;discardDownloads();
  rows.querySelectorAll('input').forEach(x=>x.disabled=true);
  status.textContent='正在生成新副本……';
  try{
    const result=await exportRepair(plan,selection,zip);
    if(token!==epoch)return;
    for(const [el,file,suffix] of [[epub,result.epub,'.epub'],[txt,result.txt,'.txt']]){
      const u=URL.createObjectURL(file);urls.push(u);el.href=u;el.download=result.base+suffix;el.hidden=false;
    }
    status.textContent='已生成 '+selection.size+' 段的回填副本。可分别下载 EPUB 和 TXT。';
  }catch(e){if(token===epoch)status.textContent='未生成：'+e.message;}
  finally{if(token===epoch){busy=false;scan.disabled=false;make.disabled=!chosen.size;rows.querySelectorAll('input').forEach(x=>x.disabled=false);}}
});
for(const f of fileInputs)f.addEventListener('change',()=>clear());
$('reset').addEventListener('click',()=>clear({inputs:true}));
addEventListener('pagehide',()=>clear({inputs:true}));
