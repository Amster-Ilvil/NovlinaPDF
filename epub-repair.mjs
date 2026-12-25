import {prepareRepair,exportRepair,prepareBackfill,exportBackfill,detectRepairMode} from './epub-repair-core.mjs';
import {zip} from './epub-v050.js';

const $=id=>document.getElementById(id);
const fileInputs=['donor','target','gap-list'].map($);
const modeSelect=$('repair-mode');
const status=$('status'), scan=$('scan'), preview=$('preview'), rows=$('rows'), make=$('prepare'), summary=$('summary');
const epub=$('epub-download'), txt=$('txt-download');
const urls=[];
let epoch=0, current=null, busy=false;
const chosen=new Set();
const messages={excluded:'未标为普通漏段，未纳入回填',existing:'已有译文，已保留',unavailable:'无可定位的旧译，保留缺口'};
const stateLabel={'replace-placeholder':'替换正文占位','insert':'插入缺失段落',title:'回填标题'};

function discardDownloads(){
  for(const u of urls.splice(0))URL.revokeObjectURL(u);
  for(const a of [epub,txt]){a.hidden=true;a.removeAttribute('href');a.removeAttribute('download');}
}
function clear({inputs=false}={}){
  epoch++;current=null;chosen.clear();busy=false;
  make.disabled=true;scan.disabled=false;preview.hidden=true;rows.replaceChildren();summary.textContent='';
  discardDownloads();
  if(inputs){for(const f of fileInputs)f.value='';modeSelect.value='detect';}
  status.textContent=inputs?'文件、预览和下载已清空。':'文件已更改，请重新核对。';
}
function addRow(frag,className,text,detail){
  const box=document.createElement('div');box.className='row'+(className?' '+className:'');
  box.textContent=text;
  if(detail){const content=document.createElement('p');content.textContent=detail;box.append(content);}
  frag.append(box);
}
function renderLegacy(plan){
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
  summary.textContent='原模式核对：可选 '+n+' 段。';
  status.textContent='核对完成：可选 '+n+' 段，其余 '+(plan.rows.length-n)+' 段未纳入。';
  make.disabled=true;
}
function renderBackfill(plan){
  const frag=document.createDocumentFragment();
  const counts=Object.entries(plan.byState).map(([k,v])=>(stateLabel[k]||k)+' '+v).join('，')||'无';
  summary.textContent='模式 '+plan.mode+(plan.strategy?' · 对齐 '+plan.strategy:'')+' · 拟回填 '+plan.items.length+' 项（'+counts+'） · 跳过 '+plan.skipped.length+' · 警告 '+plan.warnings.length+' · 问题 '+plan.problems.length;
  for(const item of plan.problems)addRow(frag,'problem',item.id+' · 问题：'+item.reason,item.text);
  for(const item of plan.warnings)addRow(frag,'warning',item.id+' · 警告：译文含短日文片段',item.text);
  for(const item of plan.skipped)addRow(frag,'muted',item.id+' · 跳过：'+item.reason);
  const previewItems=plan.items.slice(0,200);
  for(const item of previewItems)addRow(frag,'',item.id+' · '+(stateLabel[item.state]||item.state)+(item.warning?' · 含假名警告':''),item.text);
  if(plan.items.length>previewItems.length)addRow(frag,'muted','其余 '+(plan.items.length-previewItems.length)+' 项已列入回填，预览从略。');
  rows.replaceChildren(frag);
  preview.hidden=false;
  make.disabled=busy||!plan.items.length;
  status.textContent='核对完成：拟回填 '+plan.items.length+' 项，跳过 '+plan.skipped.length+'，警告 '+plan.warnings.length+'，问题 '+plan.problems.length+'。';
}
async function readList(file){
  if(!file)return null;
  if(file.size>2*1024**2)failSize();
  return new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
}
function failSize(){throw new Error('文件过大。两份 EPUB 每份限 96 MiB，清单限 2 MiB。');}
scan.addEventListener('click',async()=>{
  clear();const token=epoch;
  const [a,b,c]=fileInputs.map(n=>n.files?.[0]);
  if(!a||!b){status.textContent='请先分别选择对照 EPUB 和重译 EPUB。';return;}
  if(a.size>96*1024**2||b.size>96*1024**2||(c&&c.size>2*1024**2)){
    status.textContent='文件过大。两份 EPUB 每份限 96 MiB，清单限 2 MiB。';return;
  }
  busy=true; scan.disabled=true;status.textContent='正在本地核对……';
  try{
    const [donor,target,list]=await Promise.all([a.arrayBuffer(),b.arrayBuffer(),readList(c)]);
    const selected=modeSelect.value;
    const mode=selected==='detect'?detectRepairMode(list):selected;
    if(mode==='legacy'){
      if(!list){status.textContent='普通漏段核对需要含「缺口」小节的清单。';return;}
      const plan=await prepareRepair(donor,target,list);
      if(token!==epoch)return;
      current={kind:'legacy',plan};renderLegacy(plan);
    }else{
      if(mode==='checklist'&&!list){status.textContent='清单模式需要缺口清单 TXT。';return;}
      const plan=await prepareBackfill(donor,target,mode==='auto'?null:list,{mode});
      if(token!==epoch)return;
      current={kind:'backfill',plan};renderBackfill(plan);
    }
  }catch(e){if(token===epoch)status.textContent='未核对：'+e.message;}
  finally{
    if(token===epoch){
      busy=false;scan.disabled=false;
      if(current?.kind==='backfill')make.disabled=!current.plan.items.length;
    }
  }
});
make.addEventListener('click',async()=>{
  if(!current||busy)return;
  if(current.kind==='legacy'&&!chosen.size)return;
  if(current.kind==='backfill'&&!current.plan.items.length)return;
  const token=epoch, selection=new Set(chosen), job=current;
  busy=true;make.disabled=true;scan.disabled=true;discardDownloads();
  rows.querySelectorAll('input').forEach(x=>x.disabled=true);
  status.textContent='正在生成新副本……';
  try{
    const result=job.kind==='legacy'?await exportRepair(job.plan,selection,zip):await exportBackfill(job.plan,zip);
    if(token!==epoch)return;
    for(const [el,file,suffix] of [[epub,result.epub,'.epub'],[txt,result.txt,'.txt']]){
      const u=URL.createObjectURL(file);urls.push(u);el.href=u;el.download=result.base+suffix;el.hidden=false;
    }
    if(job.kind==='legacy')status.textContent='已生成 '+selection.size+' 段的回填副本。可分别下载 EPUB 和 TXT。';
    else{
      const r=result.report, counts=Object.entries(r.byState).map(([k,v])=>(stateLabel[k]||k)+' '+v).join('，')||'无';
      status.textContent='已生成回填副本：应用 '+r.applied+' 项（'+counts+'），跳过 '+r.skipped.length+'，警告 '+r.warnings.length+'，问题 '+r.problems.length+'。可分别下载 EPUB 和 TXT。';
    }
  }catch(e){if(token===epoch)status.textContent='未生成：'+e.message;}
  finally{
    if(token===epoch){
      busy=false;scan.disabled=false;
      make.disabled=job.kind==='legacy'?!chosen.size:!job.plan.items.length;
      rows.querySelectorAll('input').forEach(x=>x.disabled=false);
    }
  }
});
for(const f of fileInputs)f.addEventListener('change',()=>clear());
modeSelect.addEventListener('change',()=>clear());
$('reset').addEventListener('click',()=>clear({inputs:true}));
addEventListener('pagehide',()=>clear({inputs:true}));
