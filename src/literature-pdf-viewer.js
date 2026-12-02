import {pdfSelectedPageRange,startPdfMouseSelection,finishPdfMouseSelection} from './pdf-selected-page-text.js';
import {locatePdfQuote} from '../dist/workspace/pdf-quote-location.mjs';
import {pdfTextLines} from '../dist/workspace/pdf-content-alignment.mjs';
import {mapPdfView,normalizedSelectionRects} from '../dist/workspace/pdf-view-state.mjs';
import {getDocument,GlobalWorkerOptions,TextLayer} from 'pdfjs-dist/build/pdf.mjs';

GlobalWorkerOptions.workerSrc='/precheck/assets/pdf.worker.min.mjs';

/** Render private, already-verified PDF bytes. Only nearby pages retain a bitmap. */
export async function mountPdfViewer({container,bytes,isCurrent=()=>true,signal,initialPage=1,onLocation=()=>{},onViewChange=()=>{},label="原文"}={}){
 const doc=container.ownerDocument,win=doc.defaultView;
 const selectionListeners=new Set(),annotationListeners=new Set();let annotations=[],following=false,readingX=.2,pan=null,area=null,selectionTimer=null,selectionChanged=null,selectionMouseUp=null,mouseSelection=null;let live=true,scale=1,observer=null,resize=null,revision=0,documentPdf=null,scrollTimer=null,resizeTimer=null,resizing=false;
 const loading=getDocument({data:new Uint8Array(bytes),isEvalSupported:false,enableXfa:false,useSystemFonts:true,cMapUrl:'/workspace/assets/pdf-cmaps/',cMapPacked:true,standardFontDataUrl:'/workspace/assets/pdf-fonts/',wasmUrl:'/workspace/assets/pdf-wasm/'});
 const textContents=new Map(),dimensions=new Map();let textIndexPromise=null;
 const textTasks=new Map(),tasks=new Map(),renders=new Map(),painted=new Set(),visible=new Set(),evictions=new Map(),recent=new Map(),pageVersions=new Map();let touchSequence=0;
 const clearEvictions=()=>{for(const timer of evictions.values())win.clearTimeout(timer);evictions.clear();};
 const current=()=>live&&!signal?.aborted&&container.isConnected&&isCurrent();
 const stop=()=>{if(!live)return;live=false;win.clearTimeout(scrollTimer);win.clearTimeout(resizeTimer);win.clearTimeout(selectionTimer);if(selectionChanged)doc.removeEventListener('selectionchange',selectionChanged);if(selectionMouseUp)doc.removeEventListener('mouseup',selectionMouseUp);revision++;clearEvictions();observer?.disconnect();resize?.disconnect();for(const task of tasks.values())task.cancel();for(const task of textTasks.values())task.cancel();textTasks.clear();tasks.clear();void loading.destroy().catch(()=>{});container.replaceChildren();};
 signal?.addEventListener('abort',stop,{once:true});
 try{
  documentPdf=await loading.promise;if(documentPdf.numPages>100)throw Error('PDF 超过 100 页，请拆分后研读。');if(!current()){stop();return {dispose:stop};}
  container.replaceChildren();container.classList.add('lit-pdf-viewer');
  const tools=doc.createElement('div');tools.className='lit-pdf-tools';
  const count=doc.createElement('span');count.textContent='/ '+documentPdf.numPages+' 页';let currentPage=Math.min(documentPdf.numPages,Math.max(1,(Number.isInteger(Number(initialPage))?Number(initialPage):1))),reportedPage=currentPage;const pageInput=doc.createElement('input');pageInput.type='number';pageInput.min=1;pageInput.max=documentPdf.numPages;pageInput.value=currentPage;pageInput.setAttribute('aria-label','PDF 页码');const previous=doc.createElement('button');previous.type='button';previous.textContent='‹';previous.setAttribute('aria-label','上一页 PDF');const next=doc.createElement('button');next.type='button';next.textContent='›';next.setAttribute('aria-label','下一页 PDF');
  const zoomOut=doc.createElement('button');zoomOut.type='button';zoomOut.textContent='−';zoomOut.setAttribute('aria-label','缩小 PDF');
  const zoom=doc.createElement('span');zoom.textContent='适应宽度';
  const zoomIn=doc.createElement('button');zoomIn.type='button';zoomIn.textContent='+';zoomIn.setAttribute('aria-label','放大 PDF');
  const hand=doc.createElement('button');hand.type='button';hand.textContent='手形';hand.setAttribute('aria-label','手形拖动 PDF');hand.setAttribute('aria-pressed','false');const region=doc.createElement('button');region.type='button';region.textContent='框选';region.setAttribute('aria-label','框选 PDF 区域');region.setAttribute('aria-pressed','false');tools.append(previous,pageInput,count,next,zoomOut,zoom,zoomIn,hand,region);
  const pages=doc.createElement('div');pages.className='lit-pdf-pages';pages.setAttribute('aria-label',label+' PDF 页面');container.append(tools,pages);
  const first=await documentPdf.getPage(1),base=first.getViewport({scale:1}),hosts=[];dimensions.set(1,base);
  function textContent(page,number){if(!textContents.has(number))textContents.set(number,page.getTextContent());return textContents.get(number);}
  async function getTextIndex(){if(textIndexPromise)return textIndexPromise;textIndexPromise=(async()=>{const lines=[];let chars=0;for(let number=1;number<=hosts.length;number++){if(!current())return[];const page=number===1?first:await documentPdf.getPage(number),viewport=page.getViewport({scale:1});dimensions.set(number,viewport);const part=pdfTextLines(await textContent(page,number),viewport,number);for(const line of part){chars+=line.text.length;if(chars>1500000||lines.length>=40000)return lines;lines.push(line);}if(number%3===0)await new Promise(resolve=>win.setTimeout(resolve,0));}return lines;})().catch(()=>[]);return textIndexPromise;}
  for(let number=1;number<=documentPdf.numPages;number++){
   const host=doc.createElement('div');host.className='lit-pdf-page';host.dataset.pdfPage=String(number);host.setAttribute('aria-label','PDF 第 '+number+' 页');
   const layer=doc.createElement('div');layer.className='textLayer';const canvas=doc.createElement('canvas');canvas.setAttribute('role','img');canvas.setAttribute('aria-label',label+'第 '+number+' 页');
   const pageNumber=doc.createElement('span');pageNumber.className='lit-pdf-page-number';pageNumber.textContent=String(number);const marks=doc.createElement('div');marks.className='lit-pdf-marks';host.append(canvas,marks,layer,pageNumber);pages.append(host);hosts.push(host);
  }
  let width=0,renderSlots=0;const renderQueue=[];
  const acquireSlot=async()=>{if(renderSlots>=2)await new Promise(resolve=>renderQueue.push(resolve));else renderSlots++;return ()=>{const next=renderQueue.shift();if(next)next();else renderSlots--;};};
  function paint(number){
   if(!current()||resizing||painted.has(number))return Promise.resolve();if(renders.has(number))return renders.get(number);
   const ticket=revision,pageVersion=pageVersions.get(number)||0,host=hosts[number-1],canvas=host.querySelector('canvas');let task,textTask,releaseSlot;
   const valid=()=>current()&&ticket===revision&&(pageVersions.get(number)||0)===pageVersion;
   const render=(async()=>{try{
    const page=number===1?first:await documentPdf.getPage(number);if(!valid())return;
    releaseSlot=await acquireSlot();if(!valid()||number!==currentPage&&!visible.has(number))return;
    const unit=page.getViewport({scale:1});dimensions.set(number,unit);const viewport=page.getViewport({scale:width*scale/unit.width}),ratio=Math.max(1,Math.min(win.devicePixelRatio||1,2,Math.sqrt(4000000/Math.max(1,viewport.width*viewport.height))));
    // Preserve the actual scroll position unless a differently sized page changes the layout above it.
    const oldHeight=host.offsetHeight,newHeight=viewport.height,top=pages.scrollTop,hostTop=host.offsetTop,delta=newHeight-oldHeight;
    host.style.setProperty('--total-scale-factor',String(viewport.scale));host.style.setProperty('--scale-round-x','1px');host.style.setProperty('--scale-round-y','1px');host.style.width=viewport.width+'px';host.style.height=newHeight+'px';
    if(Math.abs(delta)>.5&&top>hostTop){const fraction=Math.min(1,(top-hostTop)/Math.max(1,oldHeight));pages.scrollTop=Math.max(0,top+delta*fraction);}canvas.width=Math.ceil(viewport.width*ratio);canvas.height=Math.ceil(viewport.height*ratio);canvas.style.width=viewport.width+'px';canvas.style.height=viewport.height+'px';
    task=page.render({canvasContext:canvas.getContext('2d'),viewport,transform:ratio===1?undefined:[ratio,0,0,ratio,0,0]});tasks.set(number,task);await task.promise;
    if(valid()){painted.add(number);recent.set(number,++touchSequence);host.dataset.rendered='true';try{const layer=host.querySelector('.textLayer');layer.replaceChildren();textTask=new TextLayer({textContentSource:await textContent(page,number),container:layer,viewport});textTasks.set(number,textTask);await textTask.render();}catch{host.querySelector('.textLayer').replaceChildren();}}
   }catch(error){if(valid()&&error.name!=='RenderingCancelledException'){host.dataset.rendered='error';host.querySelector('.lit-pdf-page-number').textContent='第 '+number+' 页暂时未能显示，请重新打开或下载'+label+'查看。';}}
   finally{releaseSlot?.();if(tasks.get(number)===task)tasks.delete(number);if(textTasks.get(number)===textTask)textTasks.delete(number);trimCache();}})();
   renders.set(number,render);void render.finally(()=>{if(renders.get(number)===render)renders.delete(number);});return render;
  }
  // Keep recently viewed pages briefly so small scroll reversals do not rerender the PDF.
  // Offscreen bitmaps are bounded; annotations live in a separate layer and are never removed here.
  function evict(number){
   if(visible.has(number)||number===currentPage)return;
   const timer=evictions.get(number);if(timer)win.clearTimeout(timer);evictions.delete(number);
   const ticket=revision,pending=renders.get(number)||Promise.resolve();if(renders.has(number))painted.delete(number);tasks.get(number)?.cancel();textTasks.get(number)?.cancel();
   void pending.finally(()=>{if(!current()||ticket!==revision)return;if(visible.has(number)||number===currentPage){if(!resizing&&!painted.has(number))void paint(number);return;}painted.delete(number);recent.delete(number);const host=hosts[number-1],canvas=host.querySelector('canvas');canvas.width=0;canvas.height=0;host.querySelector('.textLayer').replaceChildren();delete host.dataset.rendered;});
  }
  function trimCache(){if(!current()||resizing)return;const candidates=[...painted].filter(number=>!visible.has(number)&&number!==currentPage).sort((a,b)=>(recent.get(a)||0)-(recent.get(b)||0));let excess=painted.size-6;for(const number of candidates){if(excess--<=0)break;evict(number);}}
  function release(number){
   if(!painted.has(number)&&renders.has(number)&&number!==pageAtScroll()){
    // A page left the viewport before its bitmap completed. Stop spending render slots on it.
    const cancelledVersion=(pageVersions.get(number)||0)+1,ticket=revision;pageVersions.set(number,cancelledVersion);tasks.get(number)?.cancel();textTasks.get(number)?.cancel();
    const pending=renders.get(number);void pending.finally(()=>{if(!current()||resizing||ticket!==revision||pageVersions.get(number)!==cancelledVersion)return;if(visible.has(number)||number===pageAtScroll()){void paint(number);return;}const host=hosts[number-1],canvas=host.querySelector('canvas');canvas.width=0;canvas.height=0;host.querySelector('.textLayer').replaceChildren();delete host.dataset.rendered;});return;
   }
   if(evictions.has(number)||!painted.has(number)&&!renders.has(number))return;evictions.set(number,win.setTimeout(()=>{evictions.delete(number);evict(number);},8000));trimCache();
  }
  function retain(number){const timer=evictions.get(number);if(timer)win.clearTimeout(timer);evictions.delete(number);recent.set(number,++touchSequence);}

  function pageAtScroll(){let low=0,high=hosts.length-1;const top=pages.scrollTop+20;while(low<high){const mid=(low+high)>>1;if(hosts[mid].offsetTop+hosts[mid].offsetHeight<top)low=mid+1;else high=mid;}return low+1;}
  async function layout(target){
   if(!current()||pages.clientWidth<50)return;if(width&&!target){currentPage=pageAtScroll();updatePage();}resizing=true;clearEvictions();recent.clear();const anchor=hosts[currentPage-1],offset=target?.fraction??(width?Math.max(0,(pages.scrollTop-anchor.offsetTop)/Math.max(1,anchor.offsetHeight)):0),gap=target?.anchorGap??(width?Math.min(0,pages.scrollTop-anchor.offsetTop):0),ticket=++revision;for(const task of tasks.values())task.cancel();for(const task of textTasks.values())task.cancel();await Promise.allSettled([...renders.values()]);if(!current()||ticket!==revision)return;if(target?.isCurrent&&!target.isCurrent()){resizing=false;return layout();}tasks.clear();painted.clear();width=Math.max(180,pages.clientWidth-30);
   for(const host of hosts){host.style.width=width*scale+'px';const size=dimensions.get(Number(host.dataset.pdfPage))||base;host.style.height=width*scale*size.height/size.width+'px';host.querySelector('canvas').width=0;host.querySelector('.textLayer').replaceChildren();delete host.dataset.rendered;}
   zoom.textContent=scale===1?'适应宽度':Math.round(scale*100)+'%';zoomOut.disabled=scale<=.75;zoomIn.disabled=scale>=1.75;
   pages.scrollTop=Math.max(0,hosts[currentPage-1].offsetTop+offset*hosts[currentPage-1].offsetHeight+gap);if(target)pages.scrollLeft=(pages.scrollWidth-pages.clientWidth)*(target.xFraction||0);resizing=false;await paint(currentPage);for(const number of visible)void paint(number);
  }
  const updatePage=()=>{pageInput.value=currentPage;previous.disabled=currentPage<=1;next.disabled=currentPage>=documentPdf.numPages;if(currentPage!==reportedPage){reportedPage=currentPage;onLocation(currentPage);}};
  function view(){const host=hosts[currentPage-1],delta=pages.scrollTop-host.offsetTop,height=Math.max(1,host.offsetHeight),fraction=Math.max(0,Math.min(1,delta/height));return{page:currentPage,pageCount:hosts.length,fraction,xFraction:pages.scrollLeft/Math.max(1,pages.scrollWidth-pages.clientWidth),scale,readingX,pageHeight:height,pageOffset:delta-fraction*height};}
  const emit=()=>{if(current()&&!following)onViewChange(view());};
  function userIntent(event){following=false;viewRevision++;if(Number.isFinite(event?.clientX)&&event.target?.closest?.('.lit-pdf-page')){const host=hosts[currentPage-1],r=host.getBoundingClientRect();readingX=Math.max(0,Math.min(1,(event.clientX-r.left)/Math.max(1,r.width)));}}
  function go(number){if(!current())return;userIntent();currentPage=Math.min(documentPdf.numPages,Math.max(1,Number.isInteger(number)?number:currentPage));pages.scrollTop=Math.max(0,hosts[currentPage-1].offsetTop-15);updatePage();void paint(currentPage);emit();}
  previous.onclick=()=>go(currentPage-1);next.onclick=()=>go(currentPage+1);pageInput.onchange=()=>go(Number(pageInput.value));pageInput.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();go(Number(pageInput.value));pageInput.blur();}};
  pages.addEventListener('scroll',()=>{win.clearTimeout(scrollTimer);scrollTimer=win.setTimeout(()=>{if(!current()||resizing||pages.clientWidth<50||pages.clientHeight<50)return;currentPage=pageAtScroll();updatePage();emit();},30);});updatePage();
  pages.addEventListener('wheel',userIntent,{passive:true});
  pages.addEventListener('touchstart',userIntent,{passive:true});
  pages.addEventListener('keydown',userIntent);pages.tabIndex=0;
  zoomOut.onclick=()=>{userIntent();scale=Math.max(.75,scale-.25);void layout().then(emit);};zoomIn.onclick=()=>{userIntent();scale=Math.min(1.75,scale+.25);void layout().then(emit);};
  hand.onclick=()=>{const enabled=hand.getAttribute('aria-pressed')!=='true';hand.setAttribute('aria-pressed',String(enabled));pages.classList.toggle('is-hand',enabled);if(enabled){region.setAttribute('aria-pressed','false');pages.classList.remove('is-area');}};region.onclick=()=>{const enabled=region.getAttribute('aria-pressed')!=='true';region.setAttribute('aria-pressed',String(enabled));pages.classList.toggle('is-area',enabled);if(enabled){hand.setAttribute('aria-pressed','false');pages.classList.remove('is-hand');win.getSelection()?.removeAllRanges();}};
  pages.addEventListener('pointerdown',event=>{userIntent(event);if(event.button!==0)return;if(region.getAttribute('aria-pressed')==='true'){const host=event.target.closest('.lit-pdf-page');if(!host)return;event.preventDefault();pages.setPointerCapture?.(event.pointerId);const box=doc.createElement('div');box.className='lit-pdf-area-preview';host.append(box);area={host,box,x:event.clientX,y:event.clientY};return;}if(hand.getAttribute('aria-pressed')!=='true'){
   const layer=event.target.closest('.textLayer');mouseSelection=layer?startPdfMouseSelection(event,layer):null;return;
  }event.preventDefault();pan={x:event.clientX,y:event.clientY,left:pages.scrollLeft,top:pages.scrollTop};pages.setPointerCapture?.(event.pointerId);pages.classList.add('is-panning');});
  pages.addEventListener('pointermove',event=>{if(area){const page=area.host.getBoundingClientRect(),rects=normalizedSelectionRects([{left:Math.min(area.x,event.clientX),right:Math.max(area.x,event.clientX),top:Math.min(area.y,event.clientY),bottom:Math.max(area.y,event.clientY)}],page);area.rects=rects;if(rects[0]){const r=rects[0];area.box.style.cssText=`left:${r.x*100}%;top:${r.y*100}%;width:${r.width*100}%;height:${r.height*100}%`;}return;}if(!pan)return;pages.scrollTop=pan.top+pan.y-event.clientY;pages.scrollLeft=pan.left+pan.x-event.clientX;});
  const endPan=event=>{if(area){if(event.type==='pointerup'&&area.rects?.length&&area.rects[0].width>.003&&area.rects[0].height>.003)for(const listener of selectionListeners)listener([{page:Number(area.host.dataset.pdfPage),kind:'area',quote:'区域标注',rects:area.rects}]);area.box.remove();area=null;}pan=null;pages.classList.remove('is-panning');};pages.addEventListener('pointerup',endPan);pages.addEventListener('pointercancel',endPan);
  function selected(){
   if(!current()||pan||mouseSelection||hand.getAttribute('aria-pressed')==='true'||region.getAttribute('aria-pressed')==='true')return;
   const selection=win.getSelection();
   if(!selection||selection.isCollapsed||!pages.contains(selection.anchorNode)||!pages.contains(selection.focusNode))return;
   const quote=selection.toString().trim();
   if(!quote)return;
   if(quote.length>6000){for(const listener of selectionListeners)listener([],{message:'选中文字过长，请缩短选段后重试。'});return;}
   const groups=[];
   for(const host of hosts){
    const part=pdfSelectedPageRange(selection,host.querySelector('.textLayer'));
    if(!part?.text)continue;
    const {range,text}=part,rects=normalizedSelectionRects([...range.getClientRects()],host.getBoundingClientRect());
    if(!rects.length)continue;
    const group={page:Number(host.dataset.pdfPage),quote:text,rects};
    if(text.length<5&&range.startContainer===range.endContainer&&range.startContainer.nodeType===3){
     group.context=range.startContainer.textContent.slice(Math.max(0,range.startOffset-150),range.endOffset+150);
    }
    groups.push(group);
   }
   if(groups.length)for(const listener of selectionListeners)listener(groups);
  }
  selectionChanged=()=>{win.clearTimeout(selectionTimer);selectionTimer=win.setTimeout(selected,120);};doc.addEventListener('selectionchange',selectionChanged);selectionMouseUp=event=>{
   if(!mouseSelection){if(pages.contains(event.target))selected();return;}
   const start=mouseSelection;mouseSelection=null;finishPdfMouseSelection(start,event,win.getSelection());selected();
  };
  doc.addEventListener('mouseup',selectionMouseUp);pages.addEventListener('pointercancel',()=>{mouseSelection=null;});pages.addEventListener('keyup',selected);pages.addEventListener('touchend',selected);
  function setAnnotations(items){annotations=Array.isArray(items)?items:[];for(const host of hosts){const marks=host.querySelector('.lit-pdf-marks');marks.replaceChildren();for(const mark of annotations.filter(item=>item.page===Number(host.dataset.pdfPage))){for(const rect of mark.rects){const span=doc.createElement('span');span.className='lit-pdf-mark';span.dataset.annotationId=mark.id;span.dataset.color=mark.color;span.style.cssText=`left:${rect.x*100}%;top:${rect.y*100}%;width:${rect.width*100}%;height:${rect.height*100}%`;marks.append(span);}const button=doc.createElement('button');button.className='lit-pdf-mark-note';button.type='button';button.dataset.annotationId=mark.id;button.dataset.color=mark.color;button.textContent=mark.note?'✎':'●';button.setAttribute('aria-label','查看第 '+mark.page+' 页标注：'+mark.quote.slice(0,40));button.style.top=Math.min(96,mark.rects[0].y*100)+'%';button.title=mark.note||mark.quote;button.onclick=()=>{for(const listener of annotationListeners)listener(mark.id);};marks.append(button);}}}
  let viewRevision=0,citationTimer=null;
  async function focusQuote(quote,page){
   const ticket=++viewRevision,lines=await getTextIndex();if(!current()||ticket!==viewRevision)return false;
   const location=locatePdfQuote(lines,quote,page);if(!location)return false;go(location.page);const applied=viewRevision;await paint(location.page);if(!current()||applied!==viewRevision)return false;
   container.querySelectorAll('.lit-pdf-citation-marks').forEach(n=>n.remove());win.clearTimeout(citationTimer);
   const host=hosts[location.page-1],marks=doc.createElement('div');marks.className='lit-pdf-citation-marks';marks.style.cssText='position:absolute;inset:0;pointer-events:none;z-index:4';
   for(const line of location.lines){const mark=doc.createElement('span');mark.style.cssText=`position:absolute;left:${line.x*100}%;top:${line.y*100}%;width:${Math.max(.01,line.right-line.x)*100}%;height:${line.h*100}%;background:#ffd54f66;outline:1px solid #c48b18;border-radius:2px`;marks.append(mark);}
   host.append(marks);pages.scrollTop=Math.max(0,host.offsetTop+location.fraction*host.offsetHeight);citationTimer=win.setTimeout(()=>marks.remove(),6000);return true;
  }
  async function setView(value,{notify=false,isCurrent:canApply=()=>true}={}){if(!current()||!canApply())return;const target={...mapPdfView(value,hosts.length),anchorGap:Number.isFinite(value.anchorGap)?value.anchorGap:0},ticket=++viewRevision;following=true;if(Number.isFinite(value.readingX))readingX=value.readingX;currentPage=target.page;updatePage();if(scale!==target.scale){scale=target.scale;await layout({...target,isCurrent:()=>ticket===viewRevision&&canApply()});if(ticket!==viewRevision||!current()||!canApply())return;}if(ticket!==viewRevision||!canApply())return;pages.scrollTop=Math.max(0,hosts[target.page-1].offsetTop+target.fraction*hosts[target.page-1].offsetHeight+target.anchorGap);pages.scrollLeft=Math.max(0,pages.scrollWidth-pages.clientWidth)*target.xFraction;void paint(currentPage);if(notify)onViewChange(view());}
  await layout();if(!current())return {dispose:stop};
  if(win.IntersectionObserver){observer=new win.IntersectionObserver(entries=>{for(const entry of entries){const number=Number(entry.target.dataset.pdfPage);if(entry.isIntersecting){visible.add(number);retain(number);void paint(number);}else{visible.delete(number);release(number);}}},{root:pages,rootMargin:'650px 0px'});hosts.forEach(host=>observer.observe(host));}
  else for(let number=2;number<=Math.min(documentPdf.numPages,3);number++)void paint(number);
  if(win.ResizeObserver){let oldWidth=pages.clientWidth;resize=new win.ResizeObserver(()=>{if(Math.abs(pages.clientWidth-oldWidth)<2||pages.clientWidth<50)return;oldWidth=pages.clientWidth;win.clearTimeout(resizeTimer);resizeTimer=win.setTimeout(()=>void layout(),140);});resize.observe(pages);}
  if(pages.clientWidth>=50&&(!hosts[currentPage-1]?.dataset.rendered||hosts[currentPage-1].dataset.rendered==='error'))throw Error(label+' PDF 页面未能显示，请重新打开或下载查看。');
  return {pageCount:documentPdf.numPages,getView:view,setView,getTextIndex,focusQuote,setAnnotations,subscribeSelection(fn){selectionListeners.add(fn);return()=>selectionListeners.delete(fn);},subscribeAnnotation(fn){annotationListeners.add(fn);return()=>annotationListeners.delete(fn);},dispose(){signal?.removeEventListener('abort',stop);stop();}};
 }catch(error){signal?.removeEventListener('abort',stop);stop();throw error;}
}
