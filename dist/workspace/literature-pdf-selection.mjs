// Source IDs must fit the tool service's 160-character material identifier.
function fingerprint(text) {
 let hash=14695981039346656037n;
 for(let i=0;i<text.length;i++)hash=BigInt.asUintN(64,(hash^BigInt(text.charCodeAt(i)))*1099511628211n);
 return hash.toString(36);
}
function fileKey(id){return id.length<=100?'f-'+id:'h-'+fingerprint(id);}
export function pdfSelectionPage(id,fileId){
 if(typeof fileId!=='string'||!fileId||typeof id!=='string')return null;
 const [kind,key,page,selection,...extra]=id.split(':');
 return kind==='pdf'&&key===fileKey(fileId)&&/^[1-9]\d{0,4}$/.test(page)&&/^[a-z0-9]+$/.test(selection)&&!extra.length?Number(page):null;
}
function selectedText(value){
 // Keep row and line boundaries, with one server translation segment per page.
 return value.replace(/\r\n?/g,'\n').replace(/\n(?:[ \t]*\n)+/g,'\n').trim();
}
export function preparePdfSelection(fileId,groups,operation){
 if(!/^[\w-]{1,160}$/.test(fileId||'')||!['answer','translate'].includes(operation))throw Error('原件已更改，请重新打开 PDF 选择原文。');
 if(!Array.isArray(groups)||!groups.length||groups.length>20)throw Error('请最多选择 20 页中的连续文字。');
 let previousPage=0;
 const pages=groups.map(group=>{
  if(!group||!Number.isSafeInteger(group.page)||group.page<=previousPage||group.page>99999||typeof group.quote!=='string'||group.kind==='area')throw Error('请直接选取 PDF 中的文字。');
  previousPage=group.page;
  const quote=selectedText(group.quote);
  if(!quote)throw Error('请直接选取 PDF 中的文字。');
  const context=typeof group.context==='string'?selectedText(group.context):'';
  return {page:group.page,quote,...(operation==='answer'&&quote.length<5&&context.length>=5&&context.length<=500&&context.includes(quote)?{context}:{})};
 });
 if(pages.reduce((n,p)=>n+(p.context||p.quote).length,0)>3000)throw Error('这次选中超过 3,000 字符，请缩短选段后重试。');
 if(operation==='answer'&&pages.every(p=>(p.context||p.quote).length<5))throw Error('请连同前后几个字一起选中，以便核对回答的原文依据。');
 return {fileId,operation,pages};
}
export function pdfSelectionMaterials(selection){
 return selection.pages.map(({page,quote,context})=>({id:'pdf:'+fileKey(selection.fileId)+':'+page+':'+fingerprint(quote+'\n'+(context||'')),name:'PDF 原文 · 第 '+page+' 页',text:context||quote}));
}
export function selectionPageLabel(pages){
 return pages.length===1?'第 '+pages[0].page+' 页':'第 '+pages[0].page+'–'+pages.at(-1).page+' 页';
}
