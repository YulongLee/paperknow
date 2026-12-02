import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {literatureParagraphs} from '../dist/workspace/literature-ai-model.mjs';
import {readerIntroduction,readerIntroductionMarkup} from '../dist/workspace/literature-reader-intro.mjs';

const forPaper=paper=>readerIntroduction(paper,literatureParagraphs(paper.text));
test('first read uses the actual abstract and offers two questions grounded in this paper',()=>{
  const abstract='We report a 3.5 day observation. '.repeat(18);
  const full={title:'Sample',scope:'full',text:['# Sample','## Abstract',abstract,'## 2.1 Multi-Head Attention','Figure 2: Attention functions','## References','Table 99: unrelated'].join('\n\n')};
  const intro=forPaper(full);
  assert.equal(intro.excerpt,abstract.trim());
  assert.ok(intro.preview.endsWith('…'));
  assert.equal(intro.questions.length,2);
  assert.match(intro.questions[0],/Multi-Head Attention/);
  assert.match(intro.questions[1],/Figure 2/);
  const doc=new JSDOM(readerIntroductionMarkup(intro)).window.document;
  assert.equal(doc.querySelector('details p').textContent,abstract.trim());
});
test('intro respects abstract-only scope and escapes untrusted titles, abstracts and headings',()=>{
  const paper={title:'公开论文',scope:'abstract',text:'摘要：选用 <img src=x> 记录。',abstract:'Other metadata',keywords:['观测']};
  const intro=forPaper(paper);
  assert.equal(intro.excerpt,'选用 <img src=x> 记录。');
  assert.match(intro.questions[1],/摘要/);
  assert.doesNotMatch(readerIntroductionMarkup(intro),/<img/);
  const sparse=forPaper({title:'期刊',scope:'full',text:'正文。\n\n## 参考文献\n\nTable 99: something'});
  assert.equal(sparse.excerpt,'');assert.deepEqual(sparse.sections,[]);
  assert.doesNotMatch(sparse.questions.join(' '),/99/);
});

test('reads a multi-paragraph abstract up to the following heading and accepts legacy keyword shapes',()=>{
  const intro=forPaper({title:'Sample',scope:'full',keywords:'legacy',text:'## Abstract\n\nFirst part.\n\nSecond part.\n\n## Model Architecture\n\nMethods.\n\n## Encoder and Decoder Stacks\n\nFigure 1: Architecture diagram.'});
  assert.equal(intro.excerpt,'First part. Second part.');assert.match(intro.questions[0],/Encoder and Decoder Stacks/);assert.match(intro.questions[1],/Architecture diagram/);
});
