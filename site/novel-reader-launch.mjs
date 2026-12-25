// Open a harmless blank tab synchronously on the click, then deliver only the
// generated local blob via a one-use IndexedDB token. Never send a book over
// the network or replace/clear the current editing workspace.
import {saveNovelHandoff} from './novel-reader-core.mjs';
export function beginNovelReader(){
  let tab=null;try{tab=window.open('about:blank','_blank');if(tab)tab.opener=null}catch{}
  return {tab,cancelled:false};
}
export function cancelNovelReader(job){
  if(!job)return;job.cancelled=true;try{job.tab?.close()}catch{}
}
export async function launchNovelReader(job,blob,name){
  if(job.cancelled)throw new Error('阅读请求已取消');
  const token=await saveNovelHandoff(blob,{name});
  if(job.cancelled)throw new Error('阅读请求已取消');
  const url=new URL('./novel-reader.html',location.href);url.searchParams.set('handoff',token);
  if(job.tab&&!job.tab.closed){
    try{job.tab.location.replace(url.href);return {opened:true,url:url.href}}catch{cancelNovelReader(job)}
  }
  return {opened:false,url:url.href};
}
