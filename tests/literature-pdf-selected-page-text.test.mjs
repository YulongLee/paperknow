import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {pdfSelectedPageRange,startPdfMouseSelection,finishPdfMouseSelection} from '../src/pdf-selected-page-text.js';

test('in one PDF page the submitted passage is exactly the native selection, including breaks and partial words',()=>{
 const {window}=new JSDOM('<div><span>Attention Is All You Need</span><br><span>Ashish Vaswani</span></div>');
 const layer=window.document.querySelector('div'),range=window.document.createRange();
 range.setStart(layer.firstChild.firstChild,10);range.setEnd(layer.lastChild.firstChild,6);
 const native='Is All You Need\nAshish';
 assert.notEqual(range.toString(),native);
 const selected=pdfSelectedPageRange({getRangeAt:()=>range,toString:()=>native},layer);
 assert.equal(selected.text,native);assert.equal(selected.range,range);window.close();
});

test('cross-page selections keep line and whitespace boundaries without splitting font runs or copying viewer controls',()=>{
 const {window}=new JSDOM('<section><div class="page"><span>Attention</span><br><span>Trans</span><span>former</span><span> </span><span>model</span></div><button>1</button></section><section><div class="page"><span>表</span><span>格</span><br><span>score  9</span></div></section><div class="page"><span>excluded</span></div>');
 const pages=window.document.querySelectorAll('.page'),range=window.document.createRange();
 range.setStart(pages[0].firstChild.firstChild,2);range.setEnd(pages[1].lastChild.firstChild,5);
 const selection={getRangeAt:()=>range,toString:()=>{throw Error('cross-page selection includes viewer controls');}};
 assert.equal(pdfSelectedPageRange(selection,pages[0]).text,'tention\nTransformer model');
 assert.equal(pdfSelectedPageRange(selection,pages[1]).text,'表格\nscore');
 assert.equal(pdfSelectedPageRange(selection,pages[2]),null);
 assert.equal(range.startOffset,2);assert.equal(range.endOffset,5);window.close();
});

test('a desktop drag over the scaled edge selects only the intended run in both directions',()=>{
 const {window}=new JSDOM('<div class="textLayer"><span role="presentation">Title</span><br><span role="presentation">Authors</span></div>');
 const doc=window.document,layer=doc.querySelector('.textLayer'),span=layer.firstChild;
 span.getBoundingClientRect=()=>({left:1.3,right:20.6,top:5,bottom:15,width:19.3});
 doc.caretPositionFromPoint=x=>({offsetNode:span.firstChild,offset:x<10?0:5});
 const pointer=x=>({pointerType:'mouse',button:0,target:x<10?span:layer,clientX:x,clientY:10});
 for(const [startX,endX] of [[2,21],[21,2]]){
  const start=startPdfMouseSelection(pointer(startX),layer),sel=window.getSelection();
  sel.setBaseAndExtent(span.firstChild,0,layer,3);
  finishPdfMouseSelection(start,pointer(endX),sel);
  assert.equal(sel.toString(),'Title');assert.equal(sel.anchorOffset,startX<10?0:5);
 }
 const sel=window.getSelection();sel.setBaseAndExtent(span.firstChild,1,layer.lastChild.firstChild,3);
 const original=sel.toString(),start=startPdfMouseSelection(pointer(2),layer);
 finishPdfMouseSelection(start,{...pointer(21),clientY:25},sel);
 assert.equal(sel.toString(),original);
 finishPdfMouseSelection(start,{...pointer(21),target:layer.lastChild},sel);
 assert.equal(sel.toString(),original);
 assert.equal(startPdfMouseSelection({...pointer(2),pointerType:'touch'},layer),null);
 assert.equal(startPdfMouseSelection({...pointer(2),shiftKey:true},layer),null);
 window.close();
});
