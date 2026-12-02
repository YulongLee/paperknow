import test from 'node:test';
import assert from 'node:assert/strict';
import {readingSourceSlices, readingDisplayCitations} from '../dist/workspace/literature-evidence-boundaries.mjs';
import {literatureAiExport,literatureParagraphs} from '../dist/workspace/literature-ai-model.mjs';
import {preloadLiteratureRanges} from '../backend/literature-execution.mjs';
import {toolRunPlan} from '../backend/tool-run-model.mjs';

function excerpts(source) {
 const task={skill:'tool-task',materials:[{id:'p1',text:source}],context:{operation:'answer',unit:{ranges:[{sourceId:'p1',start:0,end:source.length}]}}};
 return [...preloadLiteratureRanges(task).evidence.values()].map(entry=>entry.quote);
}
function frozenResult(source,citations,extra={}) {
 return {operation:'answer',materials:[{id:'p1',text:source,name:'Results'}],output:{text:'Recorded answer.',citations:citations.map(row=>({sourceId:'p1',...row})),...extra}};
}

test('numeric expressions and their units remain exact at excerpt, paragraph and authorized read-unit boundaries',()=>{
 for (const [size,segments] of [
  [480,excerpts],
  [2800,text=>literatureParagraphs(text).map(part=>part.text)],
  [5000,text=>toolRunPlan({operation:'answer',snapshot:{context:{},materials:[{id:'p1',text}]}}).flatMap(unit=>unit.ranges.map(r=>text.slice(r.start,r.end)))]
 ]) {
  for(const [amount,initial] of [['3.5 days','3.'],['41.8 BLEU','41.8 '],['92.7%','92.'],['3.5天','3.5'],['52.3 ms','52.3 '],['3.5\ndays','3.5\n'],['1.7e-3 kg','1.7e-']]) {
   const text='A '.repeat(Math.ceil(size/2)).slice(0,size-initial.length)+amount+' on the original page. '+ 'More evidence. '.repeat(25);
   const parts=segments(text);
   assert.ok(parts.some(p=>p.includes(amount)),size+' '+amount);
   assert.ok(parts.every(p=>text.includes(p)));
  }
 }
});

test('table rows stay together with their score for Markdown, HTML, tabular and flattened PDF tables',()=>{
 for(const [firstRow,target,sep] of [
  ['| Model | Training | F1 |','| Transformer (4 layers) | WSJ only | 91.3 |','\n'],
  ['Model\tTraining\tF1','Transformer (4 layers)\tWSJ only\t91.3','\n'],
  ['<tr><td>Model</td><td>F1</td></tr>','<tr><td>Transformer (4 layers)</td><td>91.3</td></tr>',''],
  ['Parser  Training  WSJ 23 F1','Transformer (4 layers)  WSJ only  91.3','    ']
 ]) {
  const prefix=('Data from earlier pages. '.repeat(24)).slice(0,460-firstRow.length-sep.length-1)+'\n';
  const text=prefix+firstRow+sep+target+sep+target.replace('91.3','92.7')+'\n'+'End of source. '.repeat(30);
  const parts=excerpts(text);
  assert.ok(parts.some(p=>p.includes(target)),target);
  assert.ok(parts.some(p=>p.includes(target.replace('91.3','92.7'))));
 }
 const row='| Model | '+ 'result '.repeat(78)+'91.3 |';
 const quotes=excerpts(row+'\nAnother line of exact PDF text.');
 assert.ok(quotes.some(q=>q.includes(row)));
 assert.ok(quotes.every(q=>q.length<=600));
});

test('legacy numeric excerpts expand only from the exact stored occurrence and keep source IDs, offsets and claim linkage',()=>{
 const text='Details: after training for 3.5 days on eight GPUs. Other experiments lasted 3.7 days.';
 const first={quote:'after training for 3.',claim:'Duration.'},second={quote:'5 days on eight GPUs.'};
 const saved=frozenResult(text,[first,second]),displayed=readingDisplayCitations(saved);
 assert.deepEqual(displayed.map(c=>c.quote),['after training for 3.5 days','3.5 days on eight GPUs.']);
 for(const c of displayed){assert.equal(c.sourceId,'p1');assert.equal(text.slice(c.start,c.end),c.quote);}
 assert.equal(displayed[0].claim,'Duration.');
 assert.equal(saved.output.citations[0].quote,first.quote);
 assert.match(literatureAiExport({title:'Paper'},saved),/after training for 3\.5 days/);
 const repeated='after training for 3.5 days; after training for 3.7 days';
 const savedRepeated=frozenResult(repeated,[first]);
 assert.deepEqual(readingDisplayCitations(savedRepeated),savedRepeated.output.citations);
 const at=repeated.lastIndexOf(first.quote),explicit=frozenResult(repeated,[{...first,start:at,end:at+first.quote.length}]);
 assert.equal(readingDisplayCitations(explicit)[0].quote,'after training for 3.7 days');
 for(const c of [{...first,start:1,end:1+first.quote.length},{quote:'not in source'},{...first,sourceId:'p7'}]){
  const saved=frozenResult(text,[c]);assert.deepEqual(readingDisplayCitations(saved),saved.output.citations);
 }
 const limited=frozenResult(text,[first],{sourceRanges:[{sourceId:'p1',start:0,end:text.indexOf('5 days')}]});
 assert.deepEqual(readingDisplayCitations(limited),limited.output.citations);
});

test('historical quotations never cross a row into another experiment or join separate materials',()=>{
 const row='| Test | WSJ only | 91.3 |',table=[row,'| Test | Semi-supervised | 92.7 |'].join('\n');
 const result=frozenResult(table,[{quote:'WSJ only | 91.'}]);
 assert.equal(readingDisplayCitations(result)[0].quote,row);
 const split=frozenResult('Only the original source: after 3.',[{quote:'after 3.'}]);split.materials.push({id:'p2',text:'5 days on other data'});
 assert.deepEqual(readingDisplayCitations(split),split.output.citations);
});

test('splitter preserves every source code unit, keeps surrogate pairs intact, and handles rows above the hard evidence limit',()=>{
 for(const text of ['a'.repeat(479)+'😀'+'b'.repeat(610),'| long | '+'result '.repeat(150)+'12.2 mg |','。'.repeat(2000)]) {
  const slices=[...readingSourceSlices(text,480)];assert.equal(slices.map(({start,end})=>text.slice(start,end)).join(''),text);
  for(const {start,end} of slices){assert.ok(end>start&&end-start<=600);assert.doesNotMatch(text.slice(start,end),/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/);}
 }
});
