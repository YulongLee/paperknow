// PDF.js splits words into font runs and emits <br> for line endings.
// Range.toString() drops those line endings. Keep the browser's selected text
// when it belongs to one layer; for cross-page ranges only read this layer.
export function pdfSelectedPageRange(selection, layer) {
 const range=selection.getRangeAt(0);
 if(!range.intersectsNode(layer))return null;
 const startsHere=layer.contains(range.startContainer),endsHere=layer.contains(range.endContainer);
 if(startsHere&&endsHere)return {range,text:selection.toString().trim()};
 const local=range.cloneRange();
 if(!startsHere)local.setStart(layer,0);
 if(!endsHere)local.setEnd(layer,layer.childNodes.length);
 const fragment=local.cloneContents();
 for(const br of fragment.querySelectorAll('br'))br.replaceWith('\n');
 return {range:local,text:fragment.textContent.trim()};
}

function nearbyTextCaret(doc,x,y){
 const position=doc.caretPositionFromPoint?.(x,y);
 if(position)return {node:position.offsetNode,offset:position.offset};
 const range=doc.caretRangeFromPoint?.(x,y);
 return range&&{node:range.startContainer,offset:range.startOffset};
}

export function startPdfMouseSelection(event,layer){
 if(event.pointerType!=='mouse'||event.button!==0||event.shiftKey||event.ctrlKey||event.altKey||event.metaKey)return null;
 const {clientX:x,clientY:y}=event;
 const span=event.target.closest?.('span[role=presentation]')||nearbyTextCaret(layer.ownerDocument,x,y)?.node.parentElement?.closest('span[role=presentation]');
 return {span:span&&layer.contains(span)?span:null,x,y};
}

export function finishPdfMouseSelection(start,event,selection){
 // At a scaled run's subpixel edge Chromium sometimes selects the enclosing
 // page as the endpoint, including unrelated lines far below the pointer.
 // Only repair a mouse drag across the same visible text run. Native keyboard,
 // touch handles, multi-run selections and clicks inside a current selection keep their range.
 const span=start?.span;
 if(!span?.isConnected||!selection?.rangeCount||selection.isCollapsed||Math.abs(event.clientX-start.x)<3)return;
 if(span.contains(selection.anchorNode)&&span.contains(selection.focusNode))return;
 const endTarget=event.target.closest?.('.textLayer span[role=presentation]');
 if(endTarget&&endTarget!==span)return;
 const box=span.getBoundingClientRect();
 const inside=(x,y)=>x>=box.left-1&&x<=box.right+1&&y>=box.top&&y<=box.bottom;
 if(!inside(start.x,start.y)||!inside(event.clientX,event.clientY)||box.width<2)return;
 const caret=(x,y)=>nearbyTextCaret(span.ownerDocument,Math.max(box.left+1,Math.min(box.right-1,x)),y);
 const a=caret(start.x,start.y),b=caret(event.clientX,event.clientY);
 if(!a||!b||!span.contains(a.node)||!span.contains(b.node))return;
 selection.setBaseAndExtent(a.node,a.offset,b.node,b.offset);
}
