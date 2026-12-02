import test from 'node:test';
import assert from 'node:assert/strict';
import {retrieveLiteratureMaterials,isReadingFollowUp} from '../dist/workspace/literature-retrieval.mjs';
import {literatureParagraphs} from '../dist/workspace/literature-ai-model.mjs';
import {toolRunPlan,normalizeToolRequest,toolRunTask,validateToolCandidate} from '../backend/tool-run-model.mjs';
const paper=text=>({id:'shared-id',title:'Synthetic literature',scope:'full',text});
test('retrieval finds late evidence beyond the former first twenty paragraphs and preserves exact source identity',()=>{
 const p=paper(Array.from({length:60},(_,i)=>i===57?'The evaluation reports a BLEU score of 28.4 for German translation.':`Paragraph ${i} describes background context.`).join('\n\n'));
 const materials=retrieveLiteratureMaterials(p,'论文的 BLEU 分数是多少？'),parts=literatureParagraphs(p.text);
 assert.ok(materials.some(m=>m.id==='p58'));
 for(const m of materials)assert.equal(m.text,parts.find(p=>p.id===m.id).text);
 assert.ok(materials.length<=6);assert.ok(materials.reduce((n,m)=>n+m.text.length,0)<=5500);
 const value=normalizeToolRequest({kind:'literature',operation:'answer',snapshot:{title:p.title,text:materials.map(m=>m.text).join('\n\n'),materials,question:'BLEU?',context:{answerStrategy:'question-retrieval-v1'}}});
 assert.equal(toolRunPlan(value).length,1);const task=toolRunTask(value,toolRunPlan(value)[0]);assert.doesNotMatch(task.instructions,/chart的全部|演讲备注/);assert.match(task.instructions,/read_material/);assert.match(task.instructions,/不能自行解释为笔误/);assert.match(task.instructions,/其他版本已经纠正/);
 const candidate={text:JSON.stringify({complete:true,text:'The score is 28.4.',sourceIds:['p58'],citations:[{sourceId:'p58',quote:'BLEU score of 28.4'}]}),trace:[]};
 assert.equal(validateToolCandidate(candidate,value,toolRunPlan(value)[0]).valid,false,'fast answers still require actual material reads');
});
test('Chinese method questions can retrieve English methods and content changes invalidate both index and query cache',()=>{
 const p=paper('# Abstract\n\nThis paper describes an example.\n\n# Model Architecture\n\nThe architecture uses a multi-head attention mechanism and an encoder-decoder model.');
 const first=retrieveLiteratureMaterials(p,'作者采用了什么研究方法？');assert.ok(first.some(m=>m.text.includes('multi-head')));
 first[0].text='mutated caller';assert.ok(retrieveLiteratureMaterials(p,'作者采用了什么研究方法？').every(m=>m.text!=='mutated caller'));
 const changed=paper('# Abstract\n\nA replacement document uses a randomized control experiment.');
 assert.ok(retrieveLiteratureMaterials(changed,'作者采用了什么研究方法？').every(m=>!m.text.includes('attention')));
});
test('follow-up retrieval uses previous question to resolve references but never inserts previous answers as source text',()=>{
 assert.equal(isReadingFollowUp('这篇文献研究了什么问题？'),false);assert.equal(isReadingFollowUp('This paper describes what problem?'),false);assert.equal(isReadingFollowUp('那具体是多少？'),true);
 const p=paper('A training dataset includes 400 samples.\n\nThe limitation is restricted evaluation across domains.\n\nResults include a BLEU score of 28.4.');
 const materials=retrieveLiteratureMaterials(p,'那具体是多少？',{previousQuestion:'BLEU score'});
 assert.ok(materials.some(m=>m.text.includes('28.4')));assert.ok(materials.every(m=>p.text.includes(m.text)));
});
test('retrieval remains bounded for long source paragraphs and treats missing source text as unavailable',()=>{
 const p=paper(Array.from({length:40},(_,i)=>('Results dataset '+i+' ').repeat(200)).join('\n\n'));
 const selected=retrieveLiteratureMaterials(p,'results dataset');assert.ok(selected.length);assert.ok(selected.reduce((n,m)=>n+m.text.length,0)<=5500);
 assert.throws(()=>retrieveLiteratureMaterials({...p,scope:'metadata',text:''},'results'));
});
test('a numbered equation question retrieves the matching mathematical source instead of only the conclusion',()=>{
 const p=paper('# Equations\n\n$$E=mc^2\\tag{1}$$\n\nAn unrelated paragraph about history.\n\n$$a^2+b^2=c^2\\tag{2}$$\n\n# Conclusion\n\nThis is an example conclusion.');
 const materials=retrieveLiteratureMaterials(p,'解释公式 2 中的变量。',{maxSources:1});assert.equal(materials.length,1);assert.match(materials[0].text,/tag\{2\}/);
});
test('answer correction feedback identifies invalid quote length and exact-copy mismatch without changing source requirements',()=>{
 const source='Actual source evidence. '.repeat(40),value=normalizeToolRequest({kind:'literature',operation:'answer',snapshot:{title:'Synthetic',text:source,question:'What is the evidence?'}}),unit=toolRunPlan(value)[0];
 const trace=unit.ranges.map(r=>({tool:'read_material',status:'completed',materialId:r.sourceId,offset:r.start,limit:r.end-r.start})),id=unit.ranges[0].sourceId;
 const candidate=quote=>({text:JSON.stringify({complete:true,text:'The source provides evidence.',sourceIds:[id],citations:[{sourceId:id,quote}]}),trace});
 let check=validateToolCandidate(candidate(source.slice(0,700)),value,unit);assert.equal(check.valid,false);assert.equal(check.feedback.reading.code,'quote_length');assert.equal(check.feedback.reading.maxCharacters,600);
 check=validateToolCandidate(candidate('This quote is not present.'),value,unit);assert.equal(check.valid,false);assert.equal(check.feedback.reading.code,'quote_not_exact');
 assert.equal(validateToolCandidate(candidate('Actual source evidence.'),value,unit).valid,true);
});

test('explicit Chinese/English figure and table numbers retrieve the caption and its intact neighboring data, not similarly numbered material',()=>{
 const source=paper([
  'Table 40: Qualitatively different data.', 'Wrong setup  Score  1',
  '表 4.1：另一个实验', '其他实验  0.2',
  'Figure 4: A drawing, not a score.','Unrelated background.',
  '## Table 4: English parsing accuracy','Model  Training  Score    Four layers  WSJ only  91.3    Four layers  Semi-supervised  92.7',
  'The outcomes are reported in Table 4.',
  '图 10：另一个模型。','Other figure content.',
  '图 1：编码器与解码器。','图 1 左右分别展示编码器和解码器。'
 ].join('\n\n'));
 for(const query of ['表４说明了什么？','Explain Table 4.']){
  const result=retrieveLiteratureMaterials(source,query,{maxSources:2});
  assert.deepEqual(result.map(m=>m.id),['p7','p8']);
  assert.ok(result.every(m=>source.text.includes(m.text)));
 }
 assert.deepEqual(retrieveLiteratureMaterials(source,'How do I read Fig. 1?',{maxSources:2}).map(x=>x.id),['p12','p13']);
 assert.deepEqual(retrieveLiteratureMaterials(source,'这两个分数为什么不一样？',{previousQuestion:'表 4 中的数据',maxSources:2}).map(x=>x.id),['p7','p8']);
 assert.throws(()=>retrieveLiteratureMaterials(source,'Table 1',{maxSources:2}),/未找到.*表 1/);
 assert.deepEqual(retrieveLiteratureMaterials(source,'图 10',{maxSources:1}).map(x=>x.id),['p10']);
});

test('when a PDF table precedes the caption or captions are unavailable, the direct source still wins',()=>{
 const p=paper('Another unrelated paragraph.\n\n| Variant | Score |\n| 4 layers | 92.7 |\n\n表2：分组统计结果。\n\nAnother unrelated paragraph.\n\nThe result in Figure 7 applies only to the test split.');
 const selected=retrieveLiteratureMaterials(p,'What does Table 2 show?',{maxSources:2});
 assert.deepEqual(selected.map(m=>m.id),['p2','p3']);
 assert.deepEqual(retrieveLiteratureMaterials(p,'图 7 说明了什么？',{maxSources:1}).map(m=>m.id),['p5']);
 assert.throws(()=>retrieveLiteratureMaterials(p,'图 8 说明了什么？'),/核对编号/);
});

test('caption labels outrank an earlier sentence starting with the same label, and missing comparison targets are disclosed',()=>{
 const p=paper('Table 4 appears later in this paper.\n\nTable 4. Observed trial outcomes\n\n| Condition | Outcome |\n| Baseline | 44 |\n\nFigure 1: Study design.');
 assert.equal(retrieveLiteratureMaterials(p,'表 4：结果是多少？',{maxSources:1})[0].id,'p2');
 assert.deepEqual(retrieveLiteratureMaterials(p,'比较表 4 和图 1',{maxSources:2}).map(r=>r.id),['p2','p4']);
 assert.throws(()=>retrieveLiteratureMaterials(p,'比较表 4 和表 3'),/未找到“表 3”/);
});
