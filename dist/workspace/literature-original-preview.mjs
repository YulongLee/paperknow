import {subscribeFileDeletions} from './literature-file-sync.mjs';
const previewCaches=new WeakMap(),previewCacheSubscriptions=new WeakSet();
function cacheOriginal(originalCache,key,bytes){originalCache.delete(key);originalCache.set(key,bytes);let total=[...originalCache.values()].reduce((n,b)=>n+b.byteLength,0);while(originalCache.size>2||total>24*1024*1024){const oldest=originalCache.keys().next().value;total-=originalCache.get(oldest).byteLength;originalCache.delete(oldest);}}
// Preview only an authenticated account original. Never fetch a paper's public URL here.
export function mountLiteratureOriginalPreview({container,paper,isCurrent=()=>true,fetchImpl=(...args)=>fetch(...args),signal,onReady=()=>{},onDeleted=()=>{},onLocation=()=>{},onViewChange=()=>{},label='原文',loadViewer=()=>import('/workspace/assets/literature-pdf-viewer.js')}={}){
 const win=container.ownerDocument.defaultView,pages=container.querySelector('[data-reader-pdf-pages]'),status=container.querySelector('[data-reader-pdf-status]');
 const originalCache=previewCaches.get(win)||new Map();previewCaches.set(win,originalCache);
 if(!previewCacheSubscriptions.has(win)){previewCacheSubscriptions.add(win);subscribeFileDeletions(win,event=>originalCache.delete(event.ownerId+':'+(event.kind==='artifact'?'artifact:':'file:')+event.fileId));}
 let live=true,stopped=false,pending=null,viewer=null,ready=false,controller=null;
 const fileLabel=paper.artifactId?'译文文件':'PDF 原件';
 const fallback=container.querySelector('[data-reader-text-fallback]'),retry=container.querySelector('[data-reader-pdf-retry]');
 const current=()=>live&&!stopped&&!signal?.aborted&&container.isConnected&&isCurrent();
 const abort=()=>{stopped=true;ready=false;controller?.abort();viewer?.dispose();viewer=null;pages.replaceChildren();};
 const stopFileSync=subscribeFileDeletions(win,event=>{
  if(!live||stopped||event.ownerId!==paper.originalOwnerId||event.fileId!==paper.originalFileId||event.kind!==(paper.artifactId?'artifact':'original'))return;
  abort();
  status.textContent=label+'已删除，请返回文献列表选择其他文献。';
  container.dataset.previewState='deleted';onDeleted();
 });
 signal?.addEventListener('abort',abort,{once:true});
 async function request(path,attempt,binary=false){
  const options={credentials:'same-origin',cache:'no-store',redirect:'error',signal:attempt.signal,headers:{'X-PaperKnow-User':paper.originalOwnerId}};
  let response=await fetchImpl(path,options);
  if(binary&&response.status===429&&current()&&!attempt.signal.aborted){
   // Retry only the idempotent file read when all download slots are occupied.
   await new Promise(resolve=>{
    const done=()=>{win.clearTimeout(timer);attempt.signal.removeEventListener('abort',done);resolve();};
    const timer=win.setTimeout(done,1500);
    attempt.signal.addEventListener('abort',done,{once:true});
   });
   if(current()&&!attempt.signal.aborted)response=await fetchImpl(path,options);
  }
  if(!current()||attempt.signal.aborted)throw Object.assign(Error('阅读页已关闭'),{name:'AbortError'});
  if(!response.ok){
   const message=response.status===401?'请登录上传文献的账户后查看。':fileLabel+'暂时无法读取，请重试。';
   throw Object.assign(Error(message),{missing:binary&&response.status===404});
  }
  if(!binary)return response.json();
  if(Number(response.headers?.get('content-length'))>20*1024*1024)throw Error(fileLabel+'超过可预览大小，请下载后查看。');
  return response.arrayBuffer();
 }
 async function openPdf(attempt){
  const usable=()=>current()&&!attempt.signal.aborted;
  const ensureCurrent=()=>{if(!usable())throw new win.DOMException('读取已停止','AbortError');};
  if(!paper.originalFileId||!paper.originalOwnerId)throw Error('这篇文献尚未关联 PDF 原件，请重新选择文件。');
  const modulePending=Promise.resolve().then(loadViewer).then(module=>({module}),error=>({error}));
  const owner=await request('/api/auth/me',attempt);
  if(owner.user?.id!==paper.originalOwnerId)throw Error('请登录上传这份文献的账户后查看 PDF。');
  const cacheKey=paper.originalOwnerId+':'+(paper.artifactId?'artifact:':'file:')+paper.originalFileId;
  const cachedBytes=originalCache.get(cacheKey);
  const path=(paper.artifactId?'/api/artifacts/':'/api/files/')+encodeURIComponent(paper.originalFileId)+'/download?expectedUserId='+encodeURIComponent(paper.originalOwnerId);
  const bytes=cachedBytes?.byteLength?cachedBytes:await request(path,attempt,true);
  ensureCurrent();
  const data=new Uint8Array(bytes);
  if(data.length>20*1024*1024)throw Error(fileLabel+'超过可预览大小，请下载后查看。');
  if(String.fromCharCode(...data.subarray(0,5))!=='%PDF-')throw Error('文件不是有效的 PDF，请重新核对文献。');
  const checked=await request('/api/auth/me',attempt);
  if(checked.user?.id!==paper.originalOwnerId)throw Error('登录账户已变化，请重新打开文献。');
  const loaded=await modulePending;
  ensureCurrent();
  if(loaded.error)throw loaded.error;
  const opened=await loaded.module.mountPdfViewer({container:pages,bytes:bytes.slice(0),isCurrent:usable,signal:attempt.signal,initialPage:paper.readingPosition?.pdfPage||1,onLocation,onViewChange,label});
  if(!usable()){opened?.dispose();ensureCurrent();}
  cacheOriginal(originalCache,cacheKey,bytes);
  return opened;
 }
 function load(){
  if(!current())return Promise.resolve(false);
  if(ready)return Promise.resolve(true);
  if(pending)return pending;
  const attempt=new win.AbortController();controller=attempt;
  let stopWaiting;
  const interrupted=new Promise((resolve,reject)=>{stopWaiting=()=>reject(new win.DOMException('读取已停止','AbortError'));});
  attempt.signal.addEventListener('abort',stopWaiting,{once:true});
  const timer=win.setTimeout(()=>attempt.abort(),45000);
  if(fallback)fallback.hidden=true;
  if(retry)retry.hidden=true;
  container.dataset.previewState='loading';container.setAttribute('aria-busy','true');
  status.textContent=paper.artifactId?'正在打开译文 PDF…':'正在打开 PDF 原件…';
  pending=Promise.race([openPdf(attempt),interrupted]).then(opened=>{
   if(!current()||attempt.signal.aborted){opened?.dispose();throw new win.DOMException('读取已停止','AbortError');}
   viewer=opened;onReady(viewer);ready=true;
   status.textContent=label+' PDF · '+viewer.pageCount+' 页';container.dataset.previewState='ready';
   return true;
  }).catch(error=>{
   if(current()){
    ready=false;viewer?.dispose();viewer=null;pages.replaceChildren();
    status.textContent=attempt.signal.aborted?fileLabel+'读取超时，请重试。':error.message||fileLabel+'暂时无法读取。';
    container.dataset.previewState=error.missing?'missing':'error';
    if(fallback)fallback.hidden=false;
    if(retry)retry.hidden=false;
   }
   return false;
  }).finally(()=>{
   win.clearTimeout(timer);attempt.signal.removeEventListener('abort',stopWaiting);
   if(live&&container.isConnected)container.setAttribute('aria-busy','false');
   pending=null;
  });
  return pending;
 }
 return {load,getViewer:()=>viewer,dispose(){if(!live)return;live=false;stopFileSync();signal?.removeEventListener('abort',abort);abort();}};
}
