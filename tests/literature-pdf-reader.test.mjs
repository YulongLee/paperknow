import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import JSZip from 'jszip';
import {PDFDocument} from 'pdf-lib';
import {JSDOM} from 'jsdom';
import {database} from '../backend/database.mjs';
import {digest} from '../backend/auth.mjs';
import {createLiteratureReaderService,validatePdfAnnotation} from '../backend/literature-reader-service.mjs';
import {createDocumentTranslationService} from '../backend/document-translation-service.mjs';
import {startDocumentTranslationWorker} from '../backend/document-translation-worker.mjs';
import {prepareTranslationPreview} from '../backend/document-translation-document.mjs';
import {mapPdfView,normalizedSelectionRects} from '../dist/workspace/pdf-view-state.mjs';
import {mountPdfAnnotations} from '../dist/workspace/pdf-annotations.mjs';
const mark=()=>({id:randomUUID(),action:'create',page:1,color:'yellow',quote:'Selected scientific evidence',note:'My interpretation',rects:[{x:.2,y:.3,width:.5,height:.02}],expectedUserId:'alice'});
const rejected=(promise,status)=>assert.rejects(promise,error=>error.status===status);
async function fixture(t){
 const db=database(':memory:'),objects=new Map(),calls={create:0,convert:0,put:0},pdf=await PDFDocument.create();pdf.addPage();pdf.addPage();const bytes=Buffer.from(await pdf.save()),zip=new JSZip();zip.file('[Content_Types].xml','<Types/>');zip.file('word/document.xml','<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>译文测试</w:t></w:r></w:p></w:body></w:document>');const docx=await zip.generateAsync({type:'nodebuffer'});
 for(const id of ['alice','bob'])db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?)').run(id,id+'@example.invalid',id,null,'user',new Date().toISOString());
 const storage={provider:'aliyun_oss',bucket:'unit-bucket',prefix:'paperknow/',read:async file=>objects.get(file.storage_key),signedOriginalURL:async()=> 'https://unit.oss-cn-hangzhou.aliyuncs.com/source.pdf',putArtifact:async(id,user,kind,data)=>{calls.put++;const key=`paperknow/users/${user}/exports/${id}.${kind}`;objects.set(key,Buffer.from(data));return key;},readArtifact:async row=>objects.get(row.storage_key),removeArtifact:async row=>objects.delete(row.storage_key)};
 const config={storage,documentTranslationEnabled:true,documentTranslationAccessKeyId:'unit-key-id',documentTranslationAccessKeySecret:'unit-key-secret',documentTranslationTickMs:60000,documentTranslationPollDelayMs:0,documentTranslationPageCount:async()=>2,documentTranslationClient:{create:async()=>{calls.create++;return{taskId:'provider-id',state:'ready'};},poll:async()=>({state:'translated',pageCount:2,downloadURL:'result'}),downloadResult:async()=>docx},literatureTranslationRenderer:{status:async()=>({available:true}),convert:async()=>{calls.convert++;return{bytes,pages:2};}}};
 const service=createLiteratureReaderService(db,config),translator=createDocumentTranslationService(db,config),worker=startDocumentTranslationWorker(db,config);t.after(async()=>{await worker.stop();db.close();});
 function upload(user='alice'){const id=randomUUID(),key=`paperknow/users/${user}/originals/${id}.pdf`;objects.set(key,bytes);db.prepare("INSERT INTO files(id,user_id,project_id,name,kind,bytes,sha256,body,created_at,storage_provider,storage_bucket,storage_key) VALUES(?,?,NULL,'paper.pdf','pdf',?,?,?,?, 'aliyun_oss',?,?)").run(id,user,bytes.length,digest(bytes),Buffer.alloc(0),new Date().toISOString(),storage.bucket,key);return id;}
 const request=(path,input,user='alice')=>service.handle({path:'/api/literature/reader'+path,method:input===undefined?'GET':'POST',user:user?{id:user}:null,readBody:async()=>input});
 async function translate(file){const quote=await translator.handle({path:'/api/document-translations/quote',method:'POST',user:{id:'alice'},readBody:async()=>({fileId:file,sourceLanguage:'en',targetLanguage:'zh',expectedUserId:'alice'})});const created=await translator.handle({path:'/api/document-translations',method:'POST',user:{id:'alice'},readBody:async()=>({fileId:file,sourceLanguage:'en',targetLanguage:'zh',billingToken:quote.value.token,idempotencyKey:randomUUID(),consent:true,expectedUserId:'alice'})});await worker.tick();await worker.tick();assert.equal(db.prepare('SELECT status FROM jobs WHERE id=?').get(created.value.id).status,'completed');return created.value.id;}
 return{db,objects,config,calls,upload,request,translate};
}
test('annotations persist exact page coordinates with owner isolation, idempotent creation and optimistic edits',async t=>{
 const f=await fixture(t),id=f.upload(),path='/file/'+id+'/annotations',input=mark();await rejected(f.request(path,input,null),401);await rejected(f.request(path,undefined,'bob'),404);await rejected(f.request(path,{...input,expectedUserId:'bob'}),409);
 const first=(await f.request(path,input)).value.item;assert.equal(first.version,1);assert.deepEqual((await f.request(path,input)).value.item,first);assert.equal((await f.request(path)).value.items.length,1);
 await rejected(f.request(path,{...input,quote:'different'}),409);const changed=(await f.request(path,{...input,action:'update',version:1,note:'Saved on another page',color:'blue'})).value.item;assert.equal(changed.version,2);
 await rejected(f.request(path,{...input,action:'update',version:1}),409);assert.equal((await f.request(path)).value.items[0].note,'Saved on another page');
 await f.request(path,{id:input.id,action:'delete',version:2,expectedUserId:'alice'});assert.deepEqual((await f.request(path)).value.items,[]);await rejected(f.request(path,input),409);
});
test('annotation validation bounds untrusted normalized positions and refuses stale immutable sources',async t=>{
 const f=await fixture(t),id=f.upload(),path='/file/'+id+'/annotations',input=mark();for(const extra of [{page:0},{page:101},{color:'url(javascript:bad)'},{rects:[{x:.9,y:0,width:.3,height:.1}]},{rects:[{x:0,y:0,width:Infinity,height:.1}]},{rects:[]},{note:'n'.repeat(3001)},{quote:''}])assert.throws(()=>validatePdfAnnotation({...input,...extra}));
 await f.request(path,input);f.db.prepare('UPDATE files SET sha256=? WHERE id=?').run(digest('changed'),id);assert.deepEqual((await f.request(path)).value.items,[]);await rejected(f.request(path,{...input,action:'update',version:1}),404);
});
test('completed translation PDF is private, reusable, deduplicated and has independently saved annotations',async t=>{
 const f=await fixture(t),file=f.upload(),id=await f.translate(file),path='/translations/'+id+'/pdf';assert.equal((await f.request('/files/'+file+'/translations')).value.items[0].id,id);await rejected(f.request(path,{expectedUserId:'bob'},'bob'),404);
 const [a,b]=await Promise.all([f.request(path,{expectedUserId:'alice'}),f.request(path,{expectedUserId:'alice'})]);assert.equal(a.value.artifact.kind,'pdf');assert.equal(a.value.artifact.id,b.value.artifact.id);assert.equal(f.calls.convert,1);assert.equal(f.calls.create,1);assert.equal(a.value.alignment,'unverified');await f.request(path,{expectedUserId:'alice'});assert.equal(f.calls.convert,1);
 const annotation='/artifact/'+a.value.artifact.id+'/annotations';await f.request(annotation,mark());assert.equal((await f.request(annotation)).value.items.length,1);assert.equal((await f.request('/file/'+file+'/annotations')).value.items.length,0);await rejected(f.request(annotation,undefined,'bob'),404);
 f.db.prepare("UPDATE artifacts SET status='deleted' WHERE id=?").run(a.value.artifact.id);await f.request(path,{expectedUserId:'alice'});assert.equal(f.calls.convert,2);assert.equal(f.calls.create,1);
});
test('translation preview validates cloud bytes and does not start another translation after conversion failure',async t=>{
 const f=await fixture(t),file=f.upload(),id=await f.translate(file),source=f.db.prepare("SELECT * FROM artifacts WHERE kind='docx'").get();f.objects.set(source.storage_key,Buffer.from('tampered'));await rejected(f.request('/translations/'+id+'/pdf',{expectedUserId:'alice'}),503);assert.equal(f.calls.create,1);assert.equal(f.calls.convert,0);
});
test('preview preparation removes external hyperlinks and field instructions but rejects external images and active content',async()=>{
 async function make(extra='',rel=''){const z=new JSZip();z.file('[Content_Types].xml','<Types/>');z.file('word/document.xml','<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:instrText>INCLUDETEXT secret</w:instrText><w:t>保留内容</w:t></w:r>'+extra+'</w:p></w:body></w:document>');z.file('word/_rels/document.xml.rels','<Relationships>'+rel+'</Relationships>');return z.generateAsync({type:'nodebuffer'});}
 const result=await prepareTranslationPreview(await make('', '<Relationship Id="h" Type="x/hyperlink" TargetMode="External" Target="https://example.invalid"/>')),zip=await JSZip.loadAsync(result.bytes);assert.doesNotMatch(await zip.file('word/document.xml').async('string'),/INCLUDETEXT/);assert.match(await zip.file('word/document.xml').async('string'),/保留内容/);assert.doesNotMatch(await zip.file('word/_rels/document.xml.rels').async('string'),/example.invalid/);
 await assert.rejects(prepareTranslationPreview(await make('', '<Relationship Type="x/image" TargetMode="External" Target="file:///secret"/>')),/外部资源/);await assert.rejects(prepareTranslationPreview(await make('<w:altChunk/>')),/嵌入内容/);await assert.rejects(prepareTranslationPreview(await make('', '<Relationship Type="x/image" Target="file:///secret"/>')),/资源路径/);await assert.rejects(prepareTranslationPreview(await make('', '<Relationship Type="x/image" Target="../../outside.png"/>')),/路径越界/);
});
test('PDF synchronization maps page fraction and horizontal pan without assuming equal pagination',()=>{
 assert.deepEqual(mapPdfView({page:3,pageCount:5,fraction:.4,scale:1.5,xFraction:.7},5),{page:3,pageCount:5,fraction:.3999999999999999,scale:1.5,xFraction:.7});const view=mapPdfView({page:3,pageCount:5,fraction:.5},10);assert.equal(view.page,6);assert.equal(view.fraction,0);assert.equal(mapPdfView({page:500,fraction:3,scale:100,xFraction:-1},3).page,3);
 assert.deepEqual(normalizedSelectionRects([{left:10,right:110,top:20,bottom:40},{left:10,right:110,top:20,bottom:40},{left:500,right:510,top:20,bottom:40}],{left:10,right:210,top:0,bottom:400,width:200,height:400}),[{x:0,y:.05,width:.5,height:.05}]);
});
test('annotation UI keeps account state through save/reopen and shows a failed save without losing note input',async()=>{
 const dom=new JSDOM('<div id="viewer"><div class="lit-pdf-tools"></div></div>',{url:'https://reading.test',pretendToBeVisual:true}),win=dom.window,container=win.document.querySelector('#viewer');let selected,clicked,saved=[],failSave=false,painted=[];
 const viewer={subscribeSelection:fn=>(selected=fn,()=>{}),subscribeAnnotation:fn=>(clicked=fn,()=>{}),setAnnotations:items=>painted=items,getView:()=>({scale:1}),setView:async()=>{}};
 const fetchImpl=async(path,options)=>{if(options.method==='POST'){if(failSave)return{ok:false,json:async()=>({error:'Cloud temporarily unavailable'})};const input=JSON.parse(options.body),item={...input,version:1};saved=[item];return{ok:true,json:async()=>({item})};}return{ok:true,json:async()=>({items:saved})};};
 const flush=()=>new Promise(r=>setImmediate(r));let ui=mountPdfAnnotations({viewer,container,resourceId:'paper',ownerId:'alice',fetchImpl});await flush();selected([{page:1,quote:'Source text',rects:mark().rects}]);container.querySelector('[data-mark-note]').click();container.querySelector('textarea').value='Keep this interpretation';failSave=true;container.querySelector('form').dispatchEvent(new win.Event('submit',{bubbles:true,cancelable:true}));await flush();assert.equal(container.querySelector('textarea').value,'Keep this interpretation');assert.match(container.textContent,/Cloud temporarily unavailable/);failSave=false;container.querySelector('form').dispatchEvent(new win.Event('submit',{bubbles:true,cancelable:true}));await flush();assert.equal(saved[0].note,'Keep this interpretation');ui.dispose();ui=mountPdfAnnotations({viewer,container,resourceId:'paper',ownerId:'alice',fetchImpl});await flush();assert.equal(painted[0].note,'Keep this interpretation');clicked(saved[0].id);assert.equal(container.querySelector('textarea').value,'Keep this interpretation');ui.dispose();win.close();
});

test('PDF reader reuses an existing translated task, retries only rendering when busy and restores the assistant',async()=>{
 const {mountPdfTranslation}=await import('../dist/workspace/literature-pdf-translation.mjs');
 const dom=new JSDOM('<section id="studio"><button data-read-tab="pdf"></button><div class="lit-reader-columns"><aside class="lit-reader-assistant"></aside><div data-reader-divider></div></div></section>',{url:'https://reading.test',pretendToBeVisual:true}),w=dom.window,studio=w.document.querySelector('#studio'),calls=[],views=[];let conversions=0,modes=0;
 const timer=w.setTimeout.bind(w);w.setTimeout=(fn,ms)=>timer(fn,ms===2000?0:ms);
 const mockViewer={pageCount:2,getView:()=>({page:2,pageCount:2,fraction:.4,scale:1.25,xFraction:.2}),setView:async view=>views.push(view),setAnnotations(){},subscribeSelection:()=>()=>{},subscribeAnnotation:()=>()=>{},dispose(){}};
 const fetchImpl=async(path,options={})=>{calls.push({path,options});assert.equal(options.credentials,'same-origin');assert.equal(options.redirect,'error');if(path==='/api/auth/me')return{ok:true,json:async()=>({user:{id:'alice'}})};if(path.endsWith('/translations'))return{ok:true,json:async()=>({ready:true,items:[{id:'existing',status:'completed',targetLanguage:'zh'}]})};if(path==='/api/document-translations/existing')return{ok:true,json:async()=>({result:{reviewTerms:['Transformer','self-attention']}})};if(path.endsWith('/existing/pdf')){if(++conversions===1)return{ok:false,status:429,json:async()=>({error:'busy'})};return{ok:true,json:async()=>({artifact:{id:'translated',downloadUrl:'/api/artifacts/translated/download'},pages:2,sourcePages:2,alignment:'page'})};}if(path.includes('/annotations'))return{ok:true,json:async()=>({items:[]})};if(path.includes('/artifacts/translated/download'))return{ok:true,headers:new Headers(),arrayBuffer:async()=>new TextEncoder().encode('%PDF-1.7 test').buffer};throw Error('Unexpected path '+path);};
 const ui=mountPdfTranslation({studio,paper:{originalFileId:'source',originalOwnerId:'alice',text:'English paper'},getOriginalPreview:()=>({load:async()=>true,getViewer:()=>mockViewer}),onModeChange:()=>modes++,fetchImpl,loadViewer:async()=>({mountPdfViewer:async({container})=>{container.innerHTML='<div class="lit-pdf-tools"></div>';return mockViewer;}})});
 try{ui.open();for(let n=0;n<50&&!studio.querySelector('[data-pdf-progress]').hidden;n++)await new Promise(r=>setTimeout(r,5));assert.equal(studio.querySelector('[data-pdf-progress]').hidden,true);assert.equal(studio.querySelector('.lit-reader-assistant').hidden,true);assert.equal(conversions,2);assert.ok(views.some(v=>v.page===2&&v.scale===1.25));assert.equal(calls.filter(c=>c.path==='/api/document-translations').length,0);assert.equal(studio.querySelector('[data-pdf-download]').getAttribute('href'),'/api/artifacts/translated/download');assert.equal(studio.querySelector('[data-pdf-quality]').hidden,false);assert.match(studio.querySelector('[data-pdf-quality]').textContent,/Transformer、self-attention/);const before=calls.length;ui.close();assert.equal(studio.dataset.pdfCompare,'false');assert.equal(studio.querySelector('.lit-reader-assistant').hidden,false);ui.open();await new Promise(r=>setImmediate(r));assert.equal(calls.length,before);assert.equal(modes,3);}finally{ui.dispose();w.close();}
});

test('a translated PDF download timeout offers one preview retry and keeps the completed translation',async t=>{
 const {mountPdfTranslation}=await import('../dist/workspace/literature-pdf-translation.mjs');
 const dom=new JSDOM('<main><div class="lit-reader-columns"><aside class="lit-reader-assistant"></aside><div data-reader-divider></div></div></main>',{url:'https://reading.test'});
 const win=dom.window,studio=win.document.querySelector('main'),get=selector=>studio.querySelector(selector);
 const paths=[],downloads=[];let finishDownload,lateDownload,timeout;
 const timer=win.setTimeout.bind(win);
 win.setTimeout=(fn,ms)=>{if(ms===45000)timeout=fn;return timer(fn,ms);};
 const response=data=>({ok:true,json:async()=>data});
 const viewer={pageCount:1,getView:()=>({page:1}),setView:async()=>{},setAnnotations(){},subscribeSelection:()=>()=>{},subscribeAnnotation:()=>()=>{},dispose(){}};
 const ui=mountPdfTranslation({
  studio,paper:{originalFileId:'original',originalOwnerId:'alice'},getOriginalPreview:()=>({load:async()=>true,getViewer:()=>viewer}),
  fetchImpl:async(path,options)=>{
   paths.push(path);
   if(path.endsWith('/translations'))return response({items:[{id:'done',status:'completed',targetLanguage:'zh',result:{reviewTerms:['model']}}]});
   if(path.endsWith('/done/pdf'))return response({artifact:{id:'translated',downloadUrl:'/api/artifacts/translated/download'}});
   if(path==='/api/auth/me')return response({user:{id:'alice'}});
   if(path.includes('/annotations'))return response({items:[]});
   if(path.includes('/artifacts/translated/download')){
    downloads.push(options.signal);
    if(downloads.length===1)return new Promise(resolve=>{lateDownload=()=>resolve({ok:false,status:404});});
    if(downloads.length===2)return {ok:false,status:503};
    return new Promise(resolve=>{finishDownload=()=>resolve({ok:true,arrayBuffer:async()=>new TextEncoder().encode('%PDF-1.7').buffer});});
   }
   throw Error('Unexpected request '+path);
  },
  loadViewer:async()=>({mountPdfViewer:async({container})=>{container.innerHTML='<div class="lit-pdf-tools"></div>';return viewer;}})
 });
 t.after(()=>{ui.dispose();win.close();});
 const settle=()=>new Promise(resolve=>setImmediate(resolve));
 ui.open();await settle();
 const progress=get('[data-pdf-progress]'),translated=get('[data-pdf-translated]'),retry=get('[data-pdf-translate-retry]');
 assert.equal(downloads.length,1);assert.equal(translated.hidden,false);assert.equal(progress.hidden,true);
 assert.match(translated.textContent,/正在打开译文 PDF/);
 timeout();await settle();
 assert.equal(translated.hidden,true);assert.equal(progress.hidden,false);assert.equal(retry.hidden,false);
 assert.match(get('[data-pdf-stage]').textContent,/译文 PDF 未能打开/);assert.match(get('[data-pdf-detail]').textContent,/读取超时/);
 assert.equal(get('[data-pdf-download]').hidden,false);assert.equal(get('[data-pdf-quality]').hidden,false);
 retry.click();await settle();assert.equal(downloads.length,2);assert.equal(downloads[1].aborted,false);
 assert.equal(translated.hidden,true);assert.match(get('[data-pdf-detail]').textContent,/译文文件暂时无法读取/);
 ui.close();ui.open();await settle();assert.equal(downloads.length,3);
 assert.equal(progress.hidden,true);assert.equal(translated.hidden,false);
 finishDownload();await settle();lateDownload();await settle();
 assert.equal(translated.dataset.previewState,'ready');assert.equal(progress.hidden,true);
 assert.equal(paths.filter(path=>path.endsWith('/done/pdf')).length,1);assert.equal(paths.filter(path=>path.endsWith('/translations')).length,1);
 assert.equal(paths.some(path=>path.startsWith('/api/document-translations')),false);
});

test('a missing preview is regenerated from the same completed job without starting another translation',async t=>{
 const {mountPdfTranslation}=await import('../dist/workspace/literature-pdf-translation.mjs');
 const dom=new JSDOM('<section><div class="lit-reader-columns"><aside class="lit-reader-assistant"></aside><div data-reader-divider></div></div></section>',{url:'https://reading.test'});
 const win=dom.window,studio=win.document.querySelector('section'),get=selector=>studio.querySelector(selector);
 const paths=[];let renders=0;
 const response=data=>({ok:true,json:async()=>data});
 const viewer={pageCount:1,getView:()=>({page:1}),setView:async()=>{},setAnnotations(){},subscribeSelection:()=>()=>{},subscribeAnnotation:()=>()=>{},dispose(){}};
 const ui=mountPdfTranslation({
  studio,paper:{originalFileId:'original',originalOwnerId:'alice'},getOriginalPreview:()=>({load:async()=>true,getViewer:()=>viewer}),
  fetchImpl:async path=>{
   paths.push(path);
   if(path.endsWith('/translations'))return response({items:[{id:'done',status:'completed',targetLanguage:'zh',result:{}}]});
   if(path.endsWith('/done/pdf')){
    const id=++renders===1?'missing':'replacement';
    return response({artifact:{id,downloadUrl:'/api/artifacts/'+id+'/download'}});
   }
   if(path==='/api/auth/me')return response({user:{id:'alice'}});
   if(path.includes('/annotations'))return response({items:[]});
   if(path.includes('/artifacts/missing/'))return {ok:false,status:404};
   if(path.includes('/artifacts/replacement/'))return {ok:true,arrayBuffer:async()=>new TextEncoder().encode('%PDF-1.7').buffer};
   throw Error('Unexpected request '+path);
  },
  loadViewer:async()=>({mountPdfViewer:async({container})=>{container.innerHTML='<div class="lit-pdf-tools"></div>';return viewer;}})
 });
 t.after(()=>{ui.dispose();win.close();});
 const settle=()=>new Promise(resolve=>setImmediate(resolve));
 ui.open();await settle();
 assert.equal(get('[data-pdf-translated]').hidden,true);assert.equal(get('[data-pdf-download]').hidden,true);
 const retry=get('[data-pdf-translate-retry]');assert.equal(retry.textContent,'重新生成译文 PDF');retry.click();await settle();
 assert.equal(get('[data-pdf-translated]').dataset.previewState,'ready');
 assert.equal(get('[data-pdf-download]').getAttribute('href'),'/api/artifacts/replacement/download');
 assert.equal(renders,2);assert.equal(paths.filter(path=>path.endsWith('/translations')).length,1);
 assert.equal(paths.some(path=>path.startsWith('/api/document-translations')),false);
});

test('cross-tab deletion invalidates the translated PDF immediately and leaves retries on the completed job',async t=>{
 const {mountPdfTranslation}=await import('../dist/workspace/literature-pdf-translation.mjs');
 const {fileChangeKey}=await import('../dist/workspace/literature-file-sync.mjs');
 const win=new JSDOM('<main><div class="lit-reader-columns"><aside class="lit-reader-assistant"></aside><div data-reader-divider></div></div></main>',{url:'https://reading.test'}).window;
 const studio=win.document.querySelector('main'),get=selector=>studio.querySelector(selector);
 const jobs=['zh','en'].map(lang=>({id:lang,status:'completed',targetLanguage:lang,result:{}}));
 const paths=[],bytes=new TextEncoder().encode('%PDF-1.7').buffer;
 const response=data=>({ok:true,json:async()=>data}),pdf={ok:true,arrayBuffer:async()=>bytes};
 let chineseRenders=0,finishOldDownload,oldSignal,finishConversion;
 const viewer={pageCount:1,getView:()=>({page:1}),setView:async()=>{},setAnnotations(){},subscribeSelection:()=>()=>{},subscribeAnnotation:()=>()=>{},dispose(){}};
 const ui=mountPdfTranslation({
  studio,paper:{originalOwnerId:'alice',originalFileId:'original'},getOriginalPreview:()=>({load:async()=>true,getViewer:()=>viewer}),
  fetchImpl:async(path,options)=>{
   paths.push(path);
   if(path.endsWith('/translations'))return response({items:jobs});
   if(path.endsWith('/pdf')){
    const id=path.endsWith('/zh/pdf')?'zh-'+(++chineseRenders):'en';
    if(id==='zh-3')await new Promise(resolve=>{finishConversion=resolve;});
    return response({artifact:{id,downloadUrl:'/api/artifacts/'+id+'/download'}});
   }
   if(path==='/api/auth/me')return response({user:{id:'alice'}});
   if(path.includes('/annotations'))return response({items:[]});
   if(path.startsWith('/api/artifacts/zh-2/download')){
    oldSignal=options.signal;
    return new Promise(resolve=>{finishOldDownload=()=>resolve(pdf);});
   }
   if(path.startsWith('/api/artifacts/'))return pdf;
   throw Error('Unexpected request '+path);
  },
  loadViewer:async()=>({mountPdfViewer:async({container})=>{container.innerHTML='<div class="lit-pdf-tools"></div>';return viewer;}})
 });
 t.after(()=>{ui.dispose();win.close();});
 const settle=()=>new Promise(resolve=>setImmediate(resolve));
 const deleted=(fileId,ownerId='alice',kind='artifact')=>win.dispatchEvent(new win.StorageEvent('storage',{key:fileChangeKey,newValue:JSON.stringify({fileId,ownerId,kind})}));
 const translated=get('[data-pdf-translated]'),download=get('[data-pdf-download]'),retry=get('[data-pdf-translate-retry]'),language=get('[data-pdf-language]');
 ui.open();await settle();
 deleted('zh-1','someone-else');deleted('zh-1','alice','original');
 assert.equal(translated.dataset.previewState,'ready');
 deleted('zh-1');
 assert.equal(translated.hidden,true);assert.equal(download.hasAttribute('href'),false);
 assert.equal(get('[data-pdf-progress]').hidden,false);assert.equal(retry.hidden,false);
 assert.equal(retry.textContent,'重新生成译文 PDF');assert.match(get('[data-pdf-stage]').textContent,/已失效/);
 retry.click();await settle();
 assert.equal(chineseRenders,2);assert.equal(translated.dataset.previewState,'loading');
 ui.close();deleted('zh-2');
 assert.equal(oldSignal.aborted,true);assert.equal(download.hidden,true);assert.equal(get('.lit-translation-pane').hidden,true);
 ui.open();await settle();ui.close();finishConversion();await settle();
 assert.equal(paths.some(path=>path.includes('/zh-3/download')),false);
 deleted('zh-3');ui.open();await settle();
 assert.equal(download.getAttribute('href'),'/api/artifacts/zh-4/download');
 assert.equal(paths.filter(path=>path.endsWith('/translations')).length,1);
 language.value='en';language.dispatchEvent(new win.Event('change'));await settle();
 deleted('zh-4');finishOldDownload();await settle();
 assert.equal(translated.dataset.previewState,'ready');assert.equal(download.getAttribute('href'),'/api/artifacts/en/download');
 assert.equal(get('[data-pdf-progress]').hidden,true);assert.equal(paths.some(path=>path.startsWith('/api/document-translations')),false);
});

test('PDF and assistant splitter preferences remain independent across reading modes',async()=>{
 const {mountReadingLayout}=await import('../dist/workspace/literature-layout.mjs');const d=new JSDOM('<section><div class="lit-reader-columns"></div><div data-reader-divider></div><div data-reader-height></div></section>',{url:'https://reading.test',pretendToBeVisual:true}),w=d.window,studio=w.document.querySelector('section'),handle=studio.querySelector('[data-reader-divider]'),ui=mountReadingLayout(studio);handle.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowRight'}));assert.equal(handle.getAttribute('aria-valuenow'),'62');studio.dataset.pdfCompare='true';ui.refresh();assert.equal(handle.getAttribute('aria-valuenow'),'50');handle.dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowRight'}));assert.equal(handle.getAttribute('aria-valuenow'),'52');assert.match(handle.getAttribute('aria-valuetext'),/译文 PDF/);studio.dataset.pdfCompare='false';ui.refresh();assert.equal(handle.getAttribute('aria-valuenow'),'62');assert.deepEqual(JSON.parse(w.localStorage.getItem('paperknow-reading-layout-v1')),{ratio:62,compareRatio:52,height:null});ui.dispose();w.close();
});

test('translation finishing while closed is opened only after return, so hidden PDF geometry is never frozen',async()=>{
 const {mountPdfTranslation}=await import('../dist/workspace/literature-pdf-translation.mjs'),dom=new JSDOM('<section><button data-read-tab="pdf"></button><div class="lit-reader-columns"><aside class="lit-reader-assistant"></aside><div data-reader-divider></div></div></section>',{url:'https://reading.test',pretendToBeVisual:true}),w=dom.window,studio=w.document.querySelector('section');let resolvePreview,converting=false,mounts=0,previewReady=false;
 const wait=new Promise(resolve=>resolvePreview=resolve),viewer={pageCount:1,getView:()=>({page:1,pageCount:1,fraction:.6,scale:1}),setView:async()=>{},setAnnotations(){},subscribeSelection:()=>()=>{},subscribeAnnotation:()=>()=>{},dispose(){}};
 const fetchImpl=async path=>{if(path.endsWith('/translations'))return{ok:true,json:async()=>({ready:true,items:[{id:'existing',status:'completed',targetLanguage:'zh'}]})};if(path.endsWith('/existing/pdf')){converting=true;if(!previewReady)await wait;return{ok:true,json:async()=>({artifact:{id:'translated',downloadUrl:'/api/artifacts/translated/download'},pages:1,alignment:'page'})};}if(path==='/api/auth/me')return{ok:true,json:async()=>({user:{id:'alice'}})};if(path.includes('/annotations'))return{ok:true,json:async()=>({items:[]})};return{ok:true,headers:new Headers(),arrayBuffer:async()=>new TextEncoder().encode('%PDF-1.7').buffer};};
 const ui=mountPdfTranslation({studio,paper:{originalFileId:'source',originalOwnerId:'alice',text:'English'},getOriginalPreview:()=>({load:async()=>true,getViewer:()=>viewer}),fetchImpl,loadViewer:async()=>({mountPdfViewer:async({container})=>{mounts++;container.innerHTML='<div class="lit-pdf-tools"></div>';return viewer;}})});
 try{ui.open();for(let n=0;n<20&&!converting;n++)await new Promise(r=>setImmediate(r));assert.equal(converting,true);ui.close();previewReady=true;resolvePreview();for(let n=0;n<5;n++)await new Promise(r=>setImmediate(r));assert.equal(mounts,0);ui.open();for(let n=0;n<20&&studio.querySelector('[data-pdf-translated]').dataset.previewState!=='ready';n++)await new Promise(r=>setImmediate(r));assert.equal(mounts,1);assert.equal(studio.querySelector('[data-pdf-progress]').hidden,true);}finally{ui.dispose();w.close();}
});

test('reader synchronizes corresponding paragraph locations in both directions with different PDF page counts',async()=>{
 const {mountPdfTranslation}=await import('../dist/workspace/literature-pdf-translation.mjs'),dom=new JSDOM('<section><button data-read-tab="pdf"></button><div class="lit-reader-columns"><aside class="lit-reader-assistant"></aside><div data-reader-divider></div></div></section>',{url:'https://reading.test',pretendToBeVisual:true}),w=dom.window,studio=w.document.querySelector('section'),forward=[],reverse=[];let moved;
 const line=(text,page,y)=>({text,page,y,x:.1,h:.02}),source=[line('1 Introduction',1,.15),line('The SheepNet method extracts identity features.',1,.3),line('2 Method',2,.15)],target=[line('1 引言',2,.25),line('SheepNet 方法提取身份特征。',2,.6),line('2 方法',5,.4)];
 const base={setAnnotations(){},subscribeSelection:()=>()=>{},subscribeAnnotation:()=>()=>{},dispose(){}},original={...base,pageCount:2,getTextIndex:async()=>source,getView:()=>({page:1,pageCount:2,fraction:.3,readingX:.1,scale:1,xFraction:0}),setView:async(view,guard)=>reverse.push({view,guard})},translated={...base,pageCount:5,getTextIndex:async()=>target,setView:async(view,guard)=>forward.push({view,guard})};
 const fetchImpl=async path=>{if(path.endsWith('/translations'))return{ok:true,json:async()=>({ready:true,items:[{id:'existing',status:'completed',targetLanguage:'zh'}]})};if(path.endsWith('/existing/pdf'))return{ok:true,json:async()=>({artifact:{id:'translated',downloadUrl:'/api/artifacts/translated/download'},pages:5,alignment:'unverified'})};if(path==='/api/auth/me')return{ok:true,json:async()=>({user:{id:'alice'}})};if(path.includes('/annotations'))return{ok:true,json:async()=>({items:[]})};return{ok:true,headers:new Headers(),arrayBuffer:async()=>new TextEncoder().encode('%PDF-1.7').buffer};};
 const ui=mountPdfTranslation({studio,paper:{originalFileId:'source',originalOwnerId:'alice',text:'English'},getOriginalPreview:()=>({load:async()=>true,getViewer:()=>original}),fetchImpl,loadViewer:async()=>({mountPdfViewer:async options=>{moved=options.onViewChange;options.container.innerHTML='<div class="lit-pdf-tools"></div>';return translated;}})});
 try{ui.open();for(let n=0;n<50&&!forward.length;n++)await new Promise(r=>setImmediate(r));assert.equal(forward[0].view.page,2);assert.equal(forward[0].view.fraction,.6);assert.match(studio.querySelector('[data-pdf-alignment]').textContent,/章节|段落|图表/);assert.equal(forward[0].guard.isCurrent(),true);moved({page:5,pageCount:5,fraction:.4,readingX:.1,scale:1,xFraction:0});for(let n=0;n<10&&!reverse.length;n++)await new Promise(r=>setImmediate(r));assert.equal(reverse[0].view.page,2);assert.equal(reverse[0].view.fraction,.15);assert.equal(forward[0].guard.isCurrent(),false);ui.close();assert.equal(reverse[0].guard.isCurrent(),false);}finally{ui.dispose();w.close();}
});

test('translation strips dangling external hyperlinks per part while preserving all text and valid internal links',async()=>{
 const z=new JSZip(),W='http://schemas.openxmlformats.org/wordprocessingml/2006/main',R='http://schemas.openxmlformats.org/officeDocument/2006/relationships',para='<w:p><w:hyperlink r:id="ext"><w:r><w:t>外部文本</w:t></w:r></w:hyperlink><w:hyperlink r:id="missing"><w:r><w:t>未知文本</w:t></w:r></w:hyperlink><w:hyperlink r:id="internal"><w:r><w:t>内部文本</w:t></w:r></w:hyperlink><w:hyperlink w:anchor="bookmark"><w:r><w:t>书签文本</w:t></w:r></w:hyperlink><w:r><w:instrText>INCLUDETEXT https://example.invalid/x</w:instrText></w:r></w:p>';
 z.file('[Content_Types].xml','<Types/>');for(const part of ['document','header1','footer1']){z.file('word/'+part+'.xml',`<w:document xmlns:w="${W}" xmlns:r="${R}"><w:body>${para}</w:body></w:document>`);z.file('word/_rels/'+part+'.xml.rels','<Relationships><Relationship Id="ext" Type="x/hyperlink" TargetMode="External" Target="https://example.invalid"/><Relationship Id="internal" Type="x/hyperlink" Target="local.xml"/></Relationships>');}z.file('word/local.xml','<root/>');const result=await prepareTranslationPreview(await z.generateAsync({type:'nodebuffer'})),out=await JSZip.loadAsync(result.bytes);
 for(const part of ['document','header1','footer1']){const xml=await out.file('word/'+part+'.xml').async('string'),rels=await out.file('word/_rels/'+part+'.xml.rels').async('string');assert.match(xml,/外部文本/);assert.match(xml,/未知文本/);assert.match(xml,/内部文本/);assert.match(xml,/书签文本/);assert.doesNotMatch(xml,/r:id="(?:ext|missing)"|INCLUDETEXT/);assert.match(xml,/r:id="internal"/);assert.match(xml,/w:anchor="bookmark"/);assert.doesNotMatch(rels,/example.invalid/);assert.match(rels,/Id="internal"/);}
});

test('translation rejects ambiguous duplicate relationship ids rather than treating an external link as internal',async()=>{
 const z=new JSZip();z.file('[Content_Types].xml','<Types/>');z.file('word/document.xml','<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body/></w:document>');z.file('word/local.xml','<root/>');z.file('word/_rels/document.xml.rels','<Relationships><Relationship Id="same" Type="x/hyperlink" TargetMode="External" Target="https://example.invalid"/><Relationship Id="same" Type="x/hyperlink" Target="local.xml"/></Relationships>');await assert.rejects(prepareTranslationPreview(await z.generateAsync({type:'nodebuffer'})),/关系重复/);
});

test('drawing hyperlinks with removed relationships lose only their link action',async()=>{
 const z=new JSZip(),W='http://schemas.openxmlformats.org/wordprocessingml/2006/main',R='http://schemas.openxmlformats.org/officeDocument/2006/relationships',A='http://schemas.openxmlformats.org/drawingml/2006/main';z.file('[Content_Types].xml','<Types/>');z.file('word/document.xml',`<w:document xmlns:w="${W}" xmlns:r="${R}" xmlns:a="${A}"><w:body><w:p><w:r><w:drawing><a:graphic><a:hlinkClick r:id="external"/><a:hlinkHover r:id="unknown"/></a:graphic></w:drawing><w:t>图形与文字保留</w:t></w:r></w:p></w:body></w:document>`);z.file('word/_rels/document.xml.rels','<Relationships><Relationship Id="external" Type="x/hyperlink" TargetMode="External" Target="https://example.invalid"/></Relationships>');const result=await prepareTranslationPreview(await z.generateAsync({type:'nodebuffer'})),out=await JSZip.loadAsync(result.bytes),xml=await out.file('word/document.xml').async('string');assert.match(xml,/a:graphic/);assert.match(xml,/图形与文字保留/);assert.doesNotMatch(xml,/hlinkClick|hlinkHover/);
});
test('new PDF translation displays its exact per-page entitlement before a single start action',async()=>{
 const {mountPdfTranslation}=await import('../dist/workspace/literature-pdf-translation.mjs');
 const dom=new JSDOM('<main><div class="lit-reader-columns"><div class="lit-reader-assistant"></div><div data-reader-divider></div></div><button data-read-tab="pdf"></button></main>',{url:'https://paperknow.test',pretendToBeVisual:true});const studio=dom.window.document.querySelector('main'),calls=[];
 const response=value=>new Response(JSON.stringify(value),{status:200,headers:{'Content-Type':'application/json'}});const fetchImpl=async(url,opts)=>{const body=opts.body?JSON.parse(opts.body):null;calls.push({url,body});if(url.includes('/literature/reader/files/'))return response({ready:true,items:[]});if(url==='/api/document-translations/quote')return response({type:'agent',source:'bundle',title:'翻译',creditCost:0,token:'pages-quote',entitlementKey:'translation-pages',entitlementUnits:4,expiresAt:new Date(Date.now()+60000).toISOString()});if(url==='/api/document-translations')return response({id:'new-translation'});throw Error('unexpected '+url);};
 const ui=mountPdfTranslation({studio,paper:{originalFileId:'source',originalOwnerId:'alice',text:'English'},getOriginalPreview:()=>({load:async()=>true}),fetchImpl});try{ui.open();for(let i=0;i<100&&studio.querySelector('[data-pdf-start]').hidden;i++)await new Promise(r=>setTimeout(r,2));assert.match(studio.querySelector('[data-pdf-detail]').textContent,/4 页套餐权益/);assert.equal(calls.some(call=>call.url==='/api/document-translations'),false);studio.querySelector('[data-pdf-start]').click();for(let i=0;i<100&&!calls.some(call=>call.url==='/api/document-translations');i++)await new Promise(r=>setTimeout(r,2));assert.equal(calls.find(call=>call.url==='/api/document-translations').body.billingToken,'pages-quote');}finally{ui.dispose();dom.window.close();}
});

test('a temporarily busy PDF read retries the same file once',async t=>{
 const {mountLiteratureOriginalPreview}=await import('../dist/workspace/literature-original-preview.mjs');
 const dom=new JSDOM('<main><span data-reader-pdf-status></span><div data-reader-pdf-pages></div></main>',{url:'https://reading.test'});
 const win=dom.window,container=win.document.querySelector('main'),paths=[];
 const timer=win.setTimeout.bind(win);
 win.setTimeout=(fn,ms)=>timer(fn,ms===1500?0:ms);
 const preview=mountLiteratureOriginalPreview({
  container,paper:{originalOwnerId:'reader',originalFileId:'translated',artifactId:'translated'},
  fetchImpl:async path=>{
   if(path==='/api/auth/me')return Response.json({user:{id:'reader'}});
   paths.push(path);
   return paths.length===1?new Response(null,{status:429}):new Response('%PDF-1.7 file');
  },
  loadViewer:async()=>({mountPdfViewer:async()=>({pageCount:1,dispose(){}})})
 });
 t.after(()=>{preview.dispose();win.close();});
 assert.equal(await preview.load(),true);
 assert.deepEqual(paths,Array(2).fill('/api/artifacts/translated/download?expectedUserId=reader'));
});
