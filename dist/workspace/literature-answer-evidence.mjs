import {esc} from './ui.mjs';
import {pdfSelectionPage} from './literature-pdf-selection.mjs';
import {readingDisplayCitations} from './literature-evidence-boundaries.mjs';

function citationLabel(citation,material,paper,scope) {
 const page=pdfSelectionPage(citation.sourceId,paper.originalFileId);
 const paragraph=citation.sourceId.match(/^p([1-9]\d*)$/)?.[1];
 const location=page?'第 '+page+' 页':paragraph?'第 '+paragraph+' 段':'原文摘录';
 if(scope==='abstract')return '摘要 · '+location;
 const caption=citation.quote.match(/^(?:#{1,6}\s*)?(table|figure|表|图)\s*([1-9]\d*(?:[.-]\d+)*[a-z]?)\s*[:.：、]/i);
 if(caption)return (/^(table|表)$/i.test(caption[1])?'表 ':'图 ')+caption[2]+' · '+location;
 const name=material?.name||'',prefix=String(paper.title||'').slice(0,180)+' · ',suffix=' · '+location;
 if(name.startsWith(prefix)&&name.endsWith(suffix)){
  const heading=name.slice(prefix.length,-suffix.length).trim();
  if(heading)return location+' · '+heading;
 }
 return location;
}

export function currentCitationParagraph(material,quote,text,parts) {
 if(!material || !/^p[1-9]\d*$/.test(material.id) || !material.text.includes(quote))return null;
 const original=parts.find(p=>p.id===material.id);
 if(original?.text===material.text)return original.id;
 // Old imports and saved results can use different paragraph boundaries.
 // Accept a new position only if BOTH the frozen material and its quote are
 // still unique in the current text and the quote fits in that paragraph.
 const current=String(text||'').replace(/\r\n?/g,'\n');
 for(const needle of [material.text,quote]){
  const at=current.indexOf(needle);
  if(at<0||at!==current.lastIndexOf(needle))return null;
 }
 return parts.find(p=>p.text.includes(quote))?.id||null;
}

export function readingAnswerEvidence(result,paper) {
 const text=result.output.text,materials=new Map(result.materials.map(row=>[row.id,row])),anchors=[];
 const blocks=readingDisplayCitations(result).map((citation,index)=>{
  const material=materials.get(citation.sourceId),label=citationLabel(citation,material,paper,result.sourceScope);
  const link='<a href="#" class="lit-answer-citation" data-lit-source="'+esc(citation.sourceId)+'" data-lit-result="'+esc(result.id)+'" data-lit-citation="'+index+'" title="'+esc(label)+'">'+esc(label)+'</a>';
  // Archived results lack authored claim links. Only a verbatim quote actually
  // present in the answer can supply a legacy association.
  if(!Object.hasOwn(result,'editedAt')&&result.output.answered!==false&&material?.text.includes(citation.quote)){
   const anchor=citation.claim||(citation.quote.length>=12?citation.quote:'');
   if(typeof anchor==='string'&&anchor.length>=5&&!/[\r\n]/.test(anchor)){
    const at=text.indexOf(anchor);
    if(at>=0&&at===text.lastIndexOf(anchor))anchors.push({anchor,link});
   }
  }
  return '<blockquote data-lit-citation-block="'+index+'">'+link+'<p>'+esc(citation.quote)+'</p></blockquote>';
 });
 return {
  list:blocks.join(''),
  linksForLine(line){return anchors.filter(({anchor})=>line.includes(anchor)).map(({link})=>link).join('');}
 };
}
