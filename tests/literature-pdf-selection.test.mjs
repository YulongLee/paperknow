import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {locatePdfQuote} from '../dist/workspace/pdf-quote-location.mjs';
import {pdfSelectionMaterials,pdfSelectionPage,preparePdfSelection} from '../dist/workspace/literature-pdf-selection.mjs';
import {mountLiteratureAi} from '../dist/workspace/literature-ai.mjs';
import {mountPdfAnnotations} from '../dist/workspace/pdf-annotations.mjs';
import {normalizeToolRequest} from '../backend/tool-run-model.mjs';

const quote='Our first model was trained on the WSJ dataset.';
const selection=[{page:9,quote},{page:10,quote:'The second model used additional data.'}];
const until=async predicate=>{for(let i=0;i<600;i++){if(predicate())return;await new Promise(resolve=>setTimeout(resolve,5));}assert.fail('UI did not settle');};

test('selected source identity distinguishes file, page and words and fits the real job contract',()=>{
 const fileId='a'.repeat(160),materials=pdfSelectionMaterials(preparePdfSelection(fileId,selection,'translate'));
 for(const [i,source] of materials.entries()){
  assert.equal(source.text,selection[i].quote);assert.equal(pdfSelectionPage(source.id,fileId),selection[i].page);
  assert.equal(pdfSelectionPage(source.id,'b'.repeat(160)),null);assert.ok(source.id.length<=160);
 }
 const other=pdfSelectionMaterials(preparePdfSelection(fileId,[{page:9,quote:'Different text.'}],'answer'));
 assert.notEqual(other[0].id,materials[0].id);
 const table=pdfSelectionMaterials(preparePdfSelection(fileId,[{page:9,quote:'Model  F1\n\nA  91.3\nB  92.7'}],'translate'));
 assert.equal(table[0].text,'Model  F1\nA  91.3\nB  92.7');
 for(const operation of ['answer','translate']){
  const value=normalizeToolRequest({kind:'literature',operation,snapshot:{title:'Paper',question:'Why?',language:'zh-CN',text:materials.map(m=>m.text).join('\n\n'),materials,context:{paragraphIds:materials.map(m=>m.id)}}});
  assert.deepEqual(value.snapshot.materials,materials);
 }
});

test('short terms can use a surrounding line, multi-page limits report why, and area annotations never become prose',()=>{
 const groups=[{page:3,quote:'F1',context:'Our F1 score improved.'}];
 assert.equal(pdfSelectionMaterials(preparePdfSelection('file',groups,'answer'))[0].text,groups[0].context);
 assert.equal(pdfSelectionMaterials(preparePdfSelection('file',groups,'translate'))[0].text,'F1');
 assert.throws(()=>preparePdfSelection('file',[{page:1,quote:'F1'}],'answer'),/前后几个字/);
 assert.throws(()=>preparePdfSelection('file',[{page:1,quote:'x'.repeat(3001)}],'answer'),/3,000/);
 assert.throws(()=>preparePdfSelection('file',[{page:1,kind:'area',quote:'区域标注'}],'answer'),/文字/);
});

test('PDF toolbar only offers AI for text, keeps annotations usable and reports an oversized selection',()=>{
 const dom=new JSDOM('<div id="pdf"><div class="lit-pdf-tools"></div></div>'),doc=dom.window.document,container=doc.querySelector('#pdf'),calls=[];
 let selected;const viewer={subscribeSelection:fn=>{selected=fn;return()=>{};},subscribeAnnotation:()=>()=>{},setAnnotations(){}};
 const ui=mountPdfAnnotations({viewer,container,ownerId:'alice',resourceId:'file',fetchImpl:async()=>({ok:true,json:async()=>({items:[]})}),onSelectionAction:(groups,op)=>{calls.push([groups,op]);return true;}});
 selected([{page:3,kind:'area',quote:'区域标注'}]);assert.ok(container.querySelector('[data-mark-ai=answer]').hidden);
 assert.equal(container.querySelector('[data-mark-color]').hidden,false);
 selected(selection);container.querySelector('[data-mark-ai=translate]').click();assert.deepEqual(calls,[[selection,'translate']]);
 selected([],{message:'选中文字过长，请缩短选段后重试。'});assert.ok(container.querySelector('[data-mark-ai=translate]').hidden);
 assert.match(container.querySelector('.lit-pdf-selection-bar').textContent,/选中文字过长/);
 ui.dispose();dom.window.close();
});

for(const [operation,scope] of [['answer','full'],['translate','full'],['answer','metadata']])test('PDF '+operation+' from '+scope+' waits for send, restores the selected pages and uses the quoted source for the job',async t=>{
 const dom=new JSDOM('<main class="dashboard"><div id="ai"></div></main>',{url:'https://audit.test',pretendToBeVisual:true}),w=dom.window,old={window:globalThis.window,document:globalThis.document};
 Object.assign(globalThis,{window:w,document:w.document});
 const $=s=>w.document.querySelector(s),calls=[],notices=[];
 let paper={id:'1',scope,title:'Paper',text:scope==='metadata'?'':'This unrelated paragraph must never be sent for a selected question.',originalFileId:'file',aiResults:[]},ui;
 const ctx={notify:msg=>notices.push(msg),api:async(path,data)=>{
  calls.push({path,data});
  if(path==='/auth/me')return {user:{id:'owner'}};
  if(path==='/tool-runs/reuse')return {item:null};
  if(path==='/tool-runs/capabilities')return {ready:true};
  if(path==='/tool-runs/quote-preview'||path==='/tool-runs/quote')return {type:'agent',source:'credits',title:'Reading',token:'q',creditCost:10,expiresAt:new Date(Date.now()+600000).toISOString()};
  if(path==='/tool-runs/jobs'){
   normalizeToolRequest(data);
   const {materials,language}=data.snapshot;
   const output={text:'Result.',sourceIds:materials.map(m=>m.id),...(operation==='translate'?{targetLanguage:language,segments:materials.map(m=>({id:m.id,source:m.text,translation:'译文。'}))}:{citations:[{sourceId:materials[0].id,quote:materials[0].text}]})};
   return {item:{id:'job',kind:'literature',operation,status:'completed',completedUnits:1,totalUnits:1,output}};
  }
  throw Error('Unexpected path '+path);
 }};
 const mount=()=>{ui?.dispose();ui=mountLiteratureAi({container:$('#ai'),getPaper:()=>paper,updatePaper:fn=>{paper=fn(paper);},layout:'assistant',initialOperation:'answer',originalView:true,ctx});};
 t.after(()=>{ui?.dispose();Object.assign(globalThis,old);w.close();});mount();
 assert.equal(ui.setPdfSelection(selection,operation),true);assert.match($('.lit-selected-source').textContent,/第 9–10 页/);
 mount();assert.ok($('.lit-selected-source'));assert.equal(calls.some(c=>c.path==='/tool-runs/jobs'),false);
 assert.equal(ui.setPdfSelection([{page:12,quote:'x'.repeat(3001)}],'answer'),false);assert.deepEqual(ui.getState().pdfSelection.pages,selection);
 assert.match(notices.at(-1),/3,000/);
 await until(()=>/10 科研积分/.test($('[data-lit-price]').textContent));$('[data-lit-ai-open]').click();
 await until(()=>paper.aiResults.length===1);const created=calls.find(c=>c.path==='/tool-runs/jobs').data;
 assert.equal(created.operation,operation);assert.deepEqual(created.snapshot.materials.map(m=>m.text),selection.map(g=>g.quote));assert.doesNotMatch(created.snapshot.text,/unrelated/);
 assert.ok(calls.find(c=>c.path==='/tool-runs/quote').data);assert.equal(created.snapshot.context.scope,'full');assert.equal(paper.aiResults[0].sourceScope,'full');
 $('.lit-selected-source button').click();assert.equal($('.lit-selected-source'),null);
 mount();assert.equal(ui.getState().pdfSelection,undefined);assert.equal(!!$('[data-lit-ai-question]'),scope==='full');
});

test('short citations on a known selected page use exact matches and reject repeated local matches',()=>{
 const lines=[1,2].map(page=>({page,x:.1,y:.7,right:.5,h:.03,text:'Transformer model'}));
 assert.equal(locatePdfQuote(lines,'model'),null);
 assert.equal(locatePdfQuote(lines,'model',2)?.page,2);
 assert.equal(locatePdfQuote([...lines,lines[1]],'model',2),null);
});
