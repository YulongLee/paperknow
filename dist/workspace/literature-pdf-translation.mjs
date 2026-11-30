import {createPdfContentAlignment} from './pdf-content-alignment.mjs';
import {mapPdfView} from './pdf-view-state.mjs';
import {billingQuoteLabel} from './billing-notice.mjs';
import {validServiceQuote} from './thesis-online.mjs';
import {icon} from './ui.mjs';
import {mountLiteratureOriginalPreview} from './literature-original-preview.mjs';
import {mountPdfAnnotations} from './pdf-annotations.mjs';
export function mountPdfTranslation({studio,paper,getOriginalPreview,signal,fetchImpl=(...args)=>fetch(...args),loadViewer,onModeChange=()=>{}}={}){
 const doc=studio.ownerDocument,win=doc.defaultView,controller=new win.AbortController(),columns=studio.querySelector('.lit-reader-columns'),assistant=studio.querySelector('.lit-reader-assistant'),divider=studio.querySelector('[data-reader-divider]');
 const pane=doc.createElement('section');pane.className='lit-translation-pane';pane.hidden=true;pane.setAttribute('aria-label','译文 PDF');pane.innerHTML=`<header><div><b>译文 PDF</b><span>与原文对照阅读</span></div><label>译为<select data-pdf-language aria-label="PDF 译文语言"><option value="zh">简体中文</option><option value="en">英语</option></select></label><button type="button" data-pdf-link aria-pressed="true">${icon('link',14)}联动已开启</button><button type="button" data-pdf-translate-close>返回 AI 助手</button></header><div class="lit-translation-progress" data-pdf-progress role="status"><b data-pdf-stage>正在准备译文…</b><span data-pdf-detail>原文保持可读，无需重复点击。</span><div class="lit-translation-progress-track"><i></i></div><button type="button" class="btn primary" data-pdf-start hidden>开始翻译</button><button type="button" data-pdf-translate-retry hidden>重试</button></div><p data-pdf-quality role="status" hidden></p><div class="lit-reader-pdf lit-translation-viewer" data-pdf-translated hidden><p data-reader-pdf-status role="status"></p><div data-reader-pdf-pages></div></div><footer><span data-pdf-alignment></span><a data-pdf-download hidden download>下载译文 PDF ${icon('download',14)}</a></footer>`;columns.append(pane);
 const language=pane.querySelector('[data-pdf-language]'),progress=pane.querySelector('[data-pdf-progress]'),stage=pane.querySelector('[data-pdf-stage]'),detail=pane.querySelector('[data-pdf-detail]'),retry=pane.querySelector('[data-pdf-translate-retry]'),startButton=pane.querySelector('[data-pdf-start]'),translated=pane.querySelector('[data-pdf-translated]'),download=pane.querySelector('[data-pdf-download]'),alignment=pane.querySelector('[data-pdf-alignment]');
 language.value=/[\u3400-\u9fff]/.test((paper.text||'').slice(0,1000))&&((paper.text||'').slice(0,1000).match(/[\u3400-\u9fff]/g)||[]).length>100?'en':'zh';
 let live=true,active=false,linked=true,processing=false,version=0,preview=null,annotations=null,completedJobId='',artifact=null,syncPromise=null,queuedView=null,syncRevision=0,contentMap=null,indexing=false,displayedQuote=null,displayedKey='',quoteExpiry=null;
 const current=()=>live&&studio.isConnected&&!signal?.aborted;
 const sleep=ms=>new Promise(resolve=>{const timer=win.setTimeout(done,ms);function done(){win.clearTimeout(timer);controller.signal.removeEventListener('abort',done);resolve();}controller.signal.addEventListener('abort',done,{once:true});});
 async function request(path,body){const deadline=new win.AbortController(),abort=()=>deadline.abort();let timedOut=false;const timer=win.setTimeout(()=>{timedOut=true;deadline.abort();},path.endsWith('/pdf')?150000:30000);controller.signal.addEventListener('abort',abort,{once:true});try{const response=await fetchImpl('/api'+path,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',redirect:'error',signal:deadline.signal,headers:{'Content-Type':'application/json','X-PaperKnow-User':paper.originalOwnerId},...(body?{body:JSON.stringify(body)}:{})});const data=await response.json();if(!current())throw new win.DOMException('页面已关闭','AbortError');if(!response.ok)throw Object.assign(Error(typeof data.error==='string'?data.error:'译文暂未完成，请稍后重试'),{status:response.status});return data;}catch(error){if(timedOut)throw Error('连接等待超时，请重试读取译文，系统会优先复用已有任务');throw error;}finally{win.clearTimeout(timer);controller.signal.removeEventListener('abort',abort);}}

 function status(text,description='原文保持可读，无需重复点击。'){progress.hidden=false;progress.setAttribute('aria-busy','true');stage.textContent=text;detail.textContent=description;retry.hidden=true;startButton.hidden=true;}
 function sync(view,target,direction){if(!active||!linked||!target||!view)return;const revision=++syncRevision;queuedView={view,target,direction,revision};if(indexing||syncPromise)return;syncPromise=(async()=>{while(queuedView&&current()&&active&&linked&&!indexing){const item=queuedView;queuedView=null;const matched=contentMap?.map(item.view,item.direction,item.target.getView?.()||{}),mapped=matched?{...matched,pageCount:item.target.pageCount}:mapPdfView(item.view,item.target.pageCount);alignment.textContent=matched?(matched.alignment==='anchor'?'已按章节或图表锚点联动 · 标注自动保存':'按段落位置近似联动 · 可分别微调') :contentMap?'此处按阅读进度联动，尚未匹配到对应段落':'正在校准原文与译文的对应段落…';await item.target.setView(mapped,{isCurrent:()=>current()&&active&&linked&&item.revision===syncRevision});}})().catch(()=>{}).finally(()=>syncPromise=null);}
 function originalMoved(view){sync(view,preview?.getViewer(),'forward');}
 function translatedMoved(view){sync(view,getOriginalPreview()?.getViewer(),'reverse');}
 function resetPdf(){
  annotations?.dispose();annotations=null;
  preview?.dispose();preview=null;artifact=null;
  contentMap=null;queuedView=null;syncRevision++;indexing=false;alignment.textContent='';
  translated.hidden=true;delete translated.dataset.previewState;
  translated.setAttribute('aria-busy','false');
  download.removeAttribute('href');download.hidden=true;
 }
 function previewMissing(){
  version++;processing=false;language.disabled=false;
  resetPdf();
  status('译文 PDF 文件已失效','可从已完成的翻译任务重新生成 PDF。');
  progress.setAttribute('aria-busy','false');retry.textContent='重新生成译文 PDF';retry.hidden=false;
 }
 async function showPdf(id,ticket){
  if(!current()||ticket!==version)return;
  if(!artifact){
   status('正在生成译文 PDF…','整篇翻译已完成，正在整理译文页面。');
   for(let count=0;count<30;count++){
    try{
     const output=await request('/literature/reader/translations/'+encodeURIComponent(id)+'/pdf',{expectedUserId:paper.originalOwnerId});
     if(!current()||ticket!==version)return;
     if(!output?.artifact?.id)throw Error('暂时无法取得译文 PDF，请重试。');
     artifact=output.artifact;
     break;
    }catch(error){if(error.status!==429||count===29)throw error;await sleep(2000);if(!current()||ticket!==version)return;}
   }
  }
  if(!preview){
   const fileId=artifact.id;
   preview=mountLiteratureOriginalPreview({
    container:translated,paper:{originalFileId:fileId,artifactId:fileId,originalOwnerId:paper.originalOwnerId},
    label:'译文',fetchImpl,...(loadViewer?{loadViewer}:{}),signal:controller.signal,onViewChange:translatedMoved,onDeleted:previewMissing,
    onReady:viewer=>{annotations=mountPdfAnnotations({viewer,container:translated.querySelector('[data-reader-pdf-pages]'),resourceKind:'artifact',resourceId:fileId,ownerId:paper.originalOwnerId,signal:controller.signal,fetchImpl});}
   });
  }
  if(!active){status('译文已就绪','返回对照翻译后即可阅读。');return;}
  download.href=artifact.downloadUrl;download.hidden=false;
  progress.hidden=true;progress.setAttribute('aria-busy','false');translated.hidden=false;
  const ready=await preview.load();if(!current()||ticket!==version)return;
  if(!ready){
   const message=translated.querySelector('[data-reader-pdf-status]').textContent;
   if(translated.dataset.previewState==='missing'){previewMissing();return;}
   throw Error(message||'译文 PDF 暂时无法打开。');
  }
  alignment.textContent='正在校准原文与译文的对应段落…';indexing=true;
  const original=getOriginalPreview()?.getViewer(),target=preview.getViewer();
  try{const [sourceLines,targetLines]=await Promise.all([original?.getTextIndex?.()||[],target?.getTextIndex?.()||[]]);if(!current()||ticket!==version)return;contentMap=createPdfContentAlignment(sourceLines,targetLines);}finally{if(ticket===version)indexing=false;}
  if(current()&&active&&ticket===version){const latest=queuedView;queuedView=null;if(latest)sync(latest.view,latest.target,latest.direction);else originalMoved(original?.getView());}
 }
 async function run({start=false}={}){if(processing||!current())return;processing=true;const ticket=++version;language.disabled=true;alignment.textContent='';
  try{
   if(completedJobId){await showPdf(completedJobId,ticket);return;}
   status('正在读取翻译任务…');
   const ready=await getOriginalPreview()?.load();if(!ready)throw Error('请先成功打开 PDF 原文，再进行翻译');
   const state=await request('/literature/reader/files/'+encodeURIComponent(paper.originalFileId)+'/translations'),source=language.value==='zh'?'en':'zh';let job=state.items.find(item=>item.targetLanguage===language.value&&['queued','running','completed'].includes(item.status));
   if(!job){if(!state.ready)throw Error('整篇 PDF 翻译暂不可用，请稍后重试');const input={fileId:paper.originalFileId,sourceLanguage:source,targetLanguage:language.value,expectedUserId:paper.originalOwnerId},key=JSON.stringify(input);
    if(!start||displayedKey!==key||!validServiceQuote(displayedQuote,'agent')){displayedQuote=null;displayedKey='';status('正在核对本次费用…');const q=await request('/document-translations/quote',input);if(!current()||ticket!==version)return;if(q.existingJobId){job={id:q.existingJobId,status:'queued'};}else{if(!validServiceQuote(q,'agent'))throw Error('暂时无法确认费用，请稍后重试。');displayedQuote=q;displayedKey=key;win.clearTimeout(quoteExpiry);quoteExpiry=win.setTimeout(()=>{if(current()&&active&&displayedQuote===q){displayedQuote=null;displayedKey='';startButton.hidden=true;stage.textContent='正在重新核对费用…';void run();}},Math.min(Math.max(1,Date.parse(q.expiresAt)-Date.now()+1),2147483647));progress.setAttribute('aria-busy','false');stage.textContent='准备翻译';detail.textContent=billingQuoteLabel(q)+' · 成功后结算，失败或取消释放预占';startButton.hidden=false;return;}}
    if(!job){status('正在提交整篇翻译…');const token=displayedQuote.token;displayedQuote=null;displayedKey='';const created=await request('/document-translations',{...input,idempotencyKey:'reader-'+win.crypto.randomUUID(),consent:true,billingToken:token});if(!created?.id)throw Error('未取得任务编号，请稍后读取任务状态。');job={id:created.id,status:'queued'};}}

   const started=Date.now();while(current()&&ticket===version&&job.status!=='completed'){
    if(['failed','cancelled'].includes(job.status))throw Error(job.error||'这次翻译未完成，可重试；原文与已有标注保留');
    status(job.status==='queued'?'翻译任务排队中…':job.stage==='saving'||job.stage==='downloading'?'正在保存译文…':'正在翻译整篇文献…','译文完成后自动打开。可以先阅读和标注左侧原文。');
    await sleep(2000);if(!current()||ticket!==version)return;job=await request('/document-translations/'+encodeURIComponent(job.id));if(Date.now()-started>31*60000)throw Error('翻译仍在处理中，请稍后重新打开译文');
   }
   if(current()&&ticket===version){completedJobId=job.id;const quality=pane.querySelector('[data-pdf-quality]');try{const completed=job.result?job:await request('/document-translations/'+encodeURIComponent(job.id));const terms=Array.isArray(completed.result?.reviewTerms)?completed.result.reviewTerms.filter(t=>typeof t==='string').slice(0,4):[];quality.hidden=!terms.length;quality.textContent=terms.length?'部分术语可能存在歧义，请对照原文核对：'+terms.join('、')+'。':'';}catch{quality.hidden=true;quality.textContent='';}await showPdf(job.id,ticket);}
  }catch(error){if(current()&&ticket===version){
   translated.hidden=true;progress.hidden=false;progress.setAttribute('aria-busy','false');
   stage.textContent=artifact?'译文 PDF 未能打开':completedJobId?'译文 PDF 未能生成':'译文暂未完成';
   detail.textContent=error.message;
   retry.textContent=artifact?'重新打开译文 PDF':completedJobId?'重新生成译文 PDF':'重试';
   retry.hidden=false;
  }}
  finally{if(current()&&ticket===version){processing=false;language.disabled=false;}}
 }
 function close(){active=false;studio.dataset.pdfCompare='false';pane.hidden=true;assistant.hidden=false;divider.setAttribute('aria-label','调整原文与 AI 助手宽度');onModeChange();queuedView=null;syncRevision++;}
 function open(){if(!current())return;if(studio.dataset.focus==='true')studio.querySelector('[data-reader-focus]')?.click();active=true;studio.dataset.pdfCompare='true';studio.dataset.focus='false';studio.dataset.mobilePane='source';pane.hidden=false;assistant.hidden=true;divider.setAttribute('aria-label','调整原文与译文 PDF 宽度');onModeChange();studio.querySelector('[data-read-tab=pdf]')?.click();studio.querySelectorAll('[data-reader-mobile-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.readerMobileView==='source')));if(!translated.hidden&&translated.dataset.previewState==='ready'&&!processing){progress.hidden=true;originalMoved(getOriginalPreview()?.getViewer()?.getView());}else void run();}
 pane.querySelector('[data-pdf-translate-close]').onclick=close;pane.querySelector('[data-pdf-link]').onclick=event=>{linked=!linked;event.currentTarget.setAttribute('aria-pressed',String(linked));event.currentTarget.innerHTML=icon('link',14)+(linked?'联动已开启':'联动已关闭');if(linked&&getOriginalPreview()?.getViewer())originalMoved(getOriginalPreview().getViewer().getView());};retry.onclick=()=>void run();startButton.onclick=()=>void run({start:true});language.onchange=()=>{pane.querySelector('[data-pdf-quality]').hidden=true;displayedQuote=null;displayedKey='';completedJobId='';resetPdf();void run();};
 const dispose=()=>{if(!live)return;live=false;version++;controller.abort();win.clearTimeout(quoteExpiry);annotations?.dispose();preview?.dispose();pane.remove();};signal?.addEventListener('abort',dispose,{once:true});return{open,close,originalMoved,dispose};
}
