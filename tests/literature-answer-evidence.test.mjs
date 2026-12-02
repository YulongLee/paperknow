import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {readingAnswerEvidence,currentCitationParagraph} from '../dist/workspace/literature-answer-evidence.mjs';
import {readingResultMarkup} from '../dist/workspace/literature-result-view.mjs';
import {normalizeToolRequest,toolRunPlan,parseToolOutput,restoreReadingCheckpoint} from '../backend/tool-run-model.mjs';
import {resolveReadingCitations} from '../backend/literature-execution.mjs';
import {preparePdfSelection,pdfSelectionMaterials} from '../dist/workspace/literature-pdf-selection.mjs';

const paper={title:'Attention Is All You Need',originalFileId:'pdf-a'};
const material={id:'p36',name:paper.title+' · 6.3 English Constituency Parsing · 第 36 段',text:'Table 4: The parsing score is 91.3 in supervised training. The change is 1.4.'};
const claim='监督训练的 F1 是 91.3。';
const row={id:'a1',operation:'answer',sourceScope:'full',materials:[material],output:{text:'前文。\n\n'+claim+'\n\n下一结论不带证据。',citations:[{sourceId:material.id,quote:material.text,claim}]}};

test('verified authored conclusion retains its citation across agent submission, validation and task recovery',()=>{
 const v=normalizeToolRequest({kind:'literature',operation:'answer',snapshot:{title:paper.title,question:'What is the score?',materials:[material]}});
 const unit=toolRunPlan(v)[0],evidence=new Map([['e1',{sourceId:material.id,quote:material.text}]]);
 const trace=unit.ranges.map(r=>({tool:'read_material',status:'completed',materialId:r.sourceId,offset:r.start,limit:r.end-r.start}));
 function parsed(mappedClaim,text=row.output.text){
  const candidate=resolveReadingCitations({complete:true,text,sourceIds:[material.id],citations:[{sourceId:material.id,excerptId:'e1',claim:mappedClaim}]},{evidence});
  return parseToolOutput({text:JSON.stringify(candidate),trace},v,unit);
 }
 const out=parsed(claim);assert.equal(out.citations[0].claim,claim);assert.equal(restoreReadingCheckpoint(out,v,unit,0).citations[0].claim,claim);
 assert.equal(parsed('错误的推断。').citations[0].claim,undefined);
 assert.equal(parsed(claim,claim+'\n'+claim).citations[0].claim,undefined);
});

test('only supported passages get clickable references; unlinked archived and edited answers retain the evidence list',()=>{
 const view=readingAnswerEvidence(row,paper),doc=new JSDOM(readingResultMarkup(row.output.text,view)+view.list).window.document;
 const paragraphs=doc.querySelectorAll('p');assert.equal(paragraphs[0].querySelector('a'),null);assert.equal(paragraphs[1].querySelector('a').dataset.litCitation,'0');
 assert.match(paragraphs[1].textContent,/表 4 · 第 36 段/);assert.equal(paragraphs[2].querySelector('a'),null);
 const citations=[{sourceId:material.id,quote:'The change is 1.4.'}];
 for(const result of [{...row,output:{...row.output,citations}},{...row,editedAt:'today'},{...row,output:{...row.output,answered:false}}]){
  const evidence=readingAnswerEvidence(result,paper);assert.equal(evidence.linksForLine(claim),'');assert.ok(evidence.list.includes('blockquote'));
 }
 const section=readingAnswerEvidence({...row,output:{...row.output,citations}},paper);
 assert.match(section.list,/第 36 段 · 6\.3 English Constituency Parsing/);
 const [pdf]=pdfSelectionMaterials(preparePdfSelection(paper.originalFileId,[{page:7,quote:'Verified selected sentence.'}],'answer'));
 const selected={...row,materials:[pdf],output:{text:claim,citations:[{sourceId:pdf.id,quote:pdf.text,claim}]}};
 assert.match(readingAnswerEvidence(selected,paper).linksForLine(claim),/第 7 页/);
 assert.doesNotMatch(readingAnswerEvidence(selected,{...paper,originalFileId:'other-file'}).list,/第 7 页/);
});

test('Markdown comparison tables render semantically with safe cells and links on supported rows',()=>{
 const text='| 条件 | F1 |\n| :--- | ---: |\n| supervised | 91.3 |\n| <img src=x> | 92.7 |';
 const r={...row,output:{text,citations:[{sourceId:material.id,quote:material.text,claim:'supervised | 91.3'}]}};
 const doc=new JSDOM(readingResultMarkup(text,readingAnswerEvidence(r,paper))).window.document;
 assert.equal(doc.querySelectorAll('th[scope=col]').length,2);assert.equal(doc.querySelectorAll('tbody tr').length,2);
 assert.equal(doc.querySelectorAll('tbody tr:first-child a').length,1);assert.equal(doc.querySelectorAll('tbody tr:last-child a,img').length,0);
 assert.ok(doc.querySelector('tbody tr:last-child').textContent.includes('<img src=x>'));
 assert.doesNotMatch(readingResultMarkup('| A | B |\n| --- | bad |\n| a | b |'),/<table>/);
});

test('citation navigation accepts relocated intact materials only at an unambiguous target',()=>{
 const old={id:'p2',text:'Training took 3.5 days.'},quote='3.5 days';
 const paper='Intro. Training took 3.5 days. Another result.';
 const parts=[{id:'p1',text:'Intro. Training took 3.5 days.'},{id:'p2',text:'Another result.'}];
 assert.equal(currentCitationParagraph(old,quote,paper,parts),'p1');
 assert.equal(currentCitationParagraph(old,quote,paper+paper,parts),null);
 assert.equal(currentCitationParagraph(old,quote,paper+' Repeat 3.5 days.',parts),null);
 assert.equal(currentCitationParagraph(old,quote,paper.replace('Training','Execution'),parts),null);
});
