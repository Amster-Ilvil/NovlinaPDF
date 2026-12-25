import {beginNovelReader,launchNovelReader,cancelNovelReader} from './novel-reader-launch.mjs';
let novelOutput=null,novelJob=null;
import {prepareRepair,exportRepair,prepareBackfill,exportBackfill,detectRepairMode} from './epub-repair-core.mjs';
import {zip} from './epub-v050.js';
import {scanRepairZip} from './epub-repair-zip.mjs';

const $=id=>document.getElementById(id);
const roleIds=['donor','target','gap-list'];
const fileInputs=roleIds.map($);
const roles=['donor','target','gapList'];
const files={donor:null,target:null,gapList:null};
const zipInput=$('zip-file'),zipZone=$('zip-zone'),zipFeedback=$('zip-feedback'),zipOptions=$('zip-options');
let zipResult=null,zipName='',zipEpoch=0,zipBusy=false;
const modeSelect=$('repair-mode');
const status=$('status'), scan=$('scan'), preview=$('preview'), rows=$('rows'), make=$('prepare'), summary=$('summary');
const epub=$('epub-download'), txt=$('txt-download');
const urls=[];
let epoch=0, current=null, busy=false;
const chosen=new Set();
const messages={excluded:'未标为普通漏段，未纳入回填',existing:'已有译文，已保留',unavailable:'无可定位的旧译，保留缺口'};
const stateLabel={'replace-placeholder':'替换正文占位','insert':'插入缺失段落',title:'回填标题'};

function setStep(index){
  ['step-files','step-preview','step-output'].forEach((id,i)=>{
    const el=$(id);el.classList.toggle('done',i<index);
    if(i===index)el.setAttribute('aria-current','step');else el.removeAttribute('aria-current');
  });
}
function describeSize(n){
  return n<1024 ? n+' B' : n<1024**2 ? (n/1024).toFixed(1)+' KiB' : (n/1024**2).toFixed(1)+' MiB';
}
function updateFiles(){
  roles.forEach((role,i)=>{
    const id=roleIds[i],f=files[role];
    $(id+'-card').classList.toggle('ready',Boolean(f));
    $(id+'-state').textContent=f?'已导入':role==='gapList'?'可选':'待导入 · 必需';
    $(id+'-name').textContent=f?f.name+' · '+describeSize(f.size):'未选择文件';
    $(id+'-name').title=f?.name||'';
    $(id+'-remove').hidden=!f;
  });
  $('file-count').textContent=Number(Boolean(files.donor))+Number(Boolean(files.target))+' / 2 必需';
}
function feedback(kind,text){
  zipFeedback.hidden=false;zipFeedback.dataset.kind=kind;zipFeedback.textContent=text;
}
function candidateOptions(role){
  if(!zipResult)return [];
  return zipResult.entries.filter(e=>e.roleHints.includes(role)||zipResult.suggestions[role]===e);
}
function renderZipOptions(){
  zipOptions.replaceChildren();
  if(!zipResult){zipOptions.hidden=true;return;}
  const details=document.createElement('details');
  const summary=document.createElement('summary');summary.textContent='ZIP 文件匹配：查看 / 手动改选';details.append(summary);
  details.open=!files.donor||!files.target;
  const frag=document.createDocumentFragment();
  let count=0;
  for(const role of roles){
    const options=candidateOptions(role);
    if(!options.length)continue;
    const other=role==='donor'?'target':role==='target'?'donor':null;
    const label=document.createElement('label');
    label.textContent=({donor:'对照 EPUB',target:'重译 EPUB',gapList:'缺口清单'})[role]+' · ZIP 内改选';
    const select=document.createElement('select');select.id='zip-select-'+role;
    const blank=document.createElement('option');blank.value='';blank.textContent=files[role]?'保留当前文件':'请手动匹配';select.append(blank);
    for(const entry of options){
      const option=document.createElement('option');option.value=entry.path;
      option.textContent=entry.path+(zipResult.suggestions[role]===entry?'（推荐）':'');
      option.disabled=Boolean(other&&files[other]===entry.file);
      select.append(option);
      if(files[role]===entry.file)select.value=entry.path;
    }
    select.addEventListener('change',()=>{
      const entry=options.find(e=>e.path===select.value);
      if(!entry||other&&files[other]===entry.file)return;
      files[role]=entry.file;fileInputs[roles.indexOf(role)].value='';
      clear();updateFiles();renderZipOptions();
      feedback(files.donor&&files.target?'success':'warning',zipName+'：已手动匹配，'+(files.donor&&files.target?'必需文件齐全。':'仍缺必需文件。'));
    });
    label.append(select);frag.append(label);count++;
  }
  details.append(frag);zipOptions.append(details);zipOptions.hidden=!count;
}
async function importZip(file){
  if(!file)return;
  const ticket=++zipEpoch;zipBusy=true;clear();
  zipResult=null;zipName=file.name;zipOptions.replaceChildren();zipOptions.hidden=true;
  feedback('info','正在本地检查 '+file.name+'……');scan.disabled=true;
  try{
    const result=await scanRepairZip(file);
    if(ticket!==zipEpoch)return;
    zipResult=result;
    let matched=0,retained=0;
    for(const role of roles){
      const entry=result.suggestions[role];if(!entry)continue;
      if(files[role]){retained++;continue;}
      const other=role==='donor'?'target':role==='target'?'donor':null;
      if(other&&files[other]===entry.file)continue;
      files[role]=entry.file;matched++;
    }
    updateFiles();renderZipOptions();
    const missing=roles.slice(0,2).filter(r=>!files[r]).map(r=>r==='donor'?'对照 EPUB':'重译 EPUB');
    const warnings=result.warnings||[];
    const bits=[file.name+'：识别 '+result.entries.length+' 个候选文件，自动匹配 '+matched+' 个。'];
    if(retained)bits.push('已保留 '+retained+' 个现有文件，可在下方明确改选。');
    if(missing.length)bits.push('尚缺 '+missing.join('、')+'；请手动匹配或单独导入。');
    else bits.push('必需文件已齐全，可核对并预览。');
    if(warnings.length)bits.push(warnings.join('；'));
    feedback(missing.length||warnings.length?'warning':'success',bits.join(' '));
    status.textContent=missing.length?'请选择所缺的必需文件。':'文件已就绪，请核对并预览。';
  }catch(e){
    if(ticket===zipEpoch){feedback('error','ZIP 未导入：'+e.message);status.textContent='现有输入保留，可以选择其他 ZIP 或单独导入。';}
  }finally{
    if(ticket===zipEpoch){zipBusy=false;scan.disabled=false;zipInput.value='';}
  }
}
function discardDownloads(){
  cancelNovelReader(novelJob);novelJob=null;novelOutput=null;$('read-result').hidden=true;$('reader-fallback').hidden=true;
  for(const u of urls.splice(0))URL.revokeObjectURL(u);
  $('download-panel').hidden=true;
  for(const a of [epub,txt]){a.hidden=true;a.removeAttribute('href');a.removeAttribute('download');}
}
function clear({inputs=false}={}){
  epoch++;current=null;chosen.clear();busy=false;
  make.disabled=true;scan.disabled=zipBusy;preview.hidden=true;setStep(0);rows.replaceChildren();summary.textContent='';
  discardDownloads();
  if(inputs){
    zipEpoch++;zipBusy=false;zipResult=null;zipName='';zipInput.value='';zipFeedback.hidden=true;zipFeedback.textContent='';zipOptions.hidden=true;zipOptions.replaceChildren();
    for(const role of roles)files[role]=null;
    for(const f of fileInputs)f.value='';modeSelect.value='detect';scan.disabled=false;updateFiles();
  }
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
  preview.hidden=false;setStep(1);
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
  preview.hidden=false;setStep(1);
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
  if(zipBusy)return;
  clear();const token=epoch;
  const [a,b,c]=roles.map(role=>files[role]);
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
    novelOutput={blob:result.epub,name:result.base+'.epub'};$('read-result').hidden=false;$('read-result').disabled=false;
    $('download-panel').hidden=false;setStep(2);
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
fileInputs.forEach((f,i)=>{
  const role=roles[i];
  f.addEventListener('change',()=>{
    if(!f.files?.[0])return;
    files[role]=f.files[0];clear();updateFiles();renderZipOptions();
  });
  $(roleIds[i]+'-remove').addEventListener('click',()=>{
    f.value='';files[role]=null;clear();updateFiles();renderZipOptions();
  });
});
zipInput.addEventListener('change',()=>importZip(zipInput.files?.[0]));
let dragDepth=0;
zipZone.addEventListener('dragenter',e=>{e.preventDefault();dragDepth++;zipZone.classList.add('dragging');});
zipZone.addEventListener('dragover',e=>{e.preventDefault();if(e.dataTransfer)e.dataTransfer.dropEffect='copy';});
zipZone.addEventListener('dragleave',e=>{e.preventDefault();if(--dragDepth<=0){dragDepth=0;zipZone.classList.remove('dragging');}});
zipZone.addEventListener('drop',e=>{
  e.preventDefault();dragDepth=0;zipZone.classList.remove('dragging');
  const incoming=Array.from(e.dataTransfer?.files||[]);
  if(incoming.length!==1){feedback('error','请每次拖放一个 ZIP 文件。');return;}
  importZip(incoming[0]);
});
updateFiles();
modeSelect.addEventListener('change',()=>clear());
$('reset').addEventListener('click',()=>clear({inputs:true}));
addEventListener('pagehide',()=>clear({inputs:true}));

$('read-result').addEventListener('click',async()=>{
  if(!novelOutput||novelJob)return;const job=beginNovelReader();novelJob=job;const out=novelOutput;$('reader-fallback').hidden=true;$('read-result').disabled=true;
  try{const result=await launchNovelReader(job,out.blob,out.name);if(novelJob!==job)return;if(!result.opened){$('reader-fallback').href=result.url;$('reader-fallback').hidden=false;status.textContent='书稿已准备好，请点击继续打开阅读。';}else status.textContent='已在新标签页打开阅读。';}
  catch(e){cancelNovelReader(job);if(novelJob===job)status.textContent='打开阅读失败：'+e.message;}
  finally{if(novelJob===job){novelJob=null;$('read-result').disabled=false;}}
});
