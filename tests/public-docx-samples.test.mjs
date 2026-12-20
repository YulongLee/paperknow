import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DOMParser, XMLSerializer} from '@xmldom/xmldom';
import JSZip from 'jszip';
import {buildPublicSamples} from '../scripts/build-public-samples.mjs';
import {buildClassroomSamples, classroomExcerpt} from '../scripts/public-docx-samples.mjs';
import {applyDocx, parseDocx} from '../src/format-document.js';
import {checkFormatting, rulesFromTemplate} from '../dist/workspace/format-model.mjs';
import {parseThesisDraftDocx} from '../backend/thesis-draft-docx.mjs';

test('public classroom downloads rebuild deterministically without exposing browser globals', async t=>{
  const target = await mkdtemp(join(tmpdir(),'pk-classroom-'));
  t.after(()=>rm(target,{recursive:true,force:true}));
  const globals = [globalThis.DOMParser, globalThis.XMLSerializer];
  const [files] = await Promise.all([buildClassroomSamples(),buildPublicSamples(target)]);
  assert.deepEqual([globalThis.DOMParser,globalThis.XMLSerializer],globals);
  for(const name of ['classroom-template.docx','classroom-draft.docx','classroom-formatted.docx']){
    const bytes = await readFile(join(target,'samples',name));
    assert.deepEqual(bytes,Buffer.from(files[name]));
    const zip = await JSZip.loadAsync(bytes,{checkCRC32:true});
    for(const entry of Object.values(zip.files).filter(e=>!e.dir)){
      assert.match(entry.name,/(?:\.xml|\.rels)$/);
      const payload = await entry.async('string');
      assert.doesNotMatch(payload,/TargetMode="External"/);
      new DOMParser({onError:(_,error)=>assert.fail(error)}).parseFromString(payload,'application/xml');
    }
    assert.match(await zip.file('word/header1.xml').async('string'),/课堂反馈方式的研究设计/);
  }
});

test('the sample template formats the editable chapter with the actual workflow, with identical prose and table',async t=>{
  for(const [key,value] of Object.entries({DOMParser,XMLSerializer})){
    const saved = Object.getOwnPropertyDescriptor(globalThis,key);
    t.after(()=>saved ? Object.defineProperty(globalThis,key,saved) : delete globalThis[key]);
    globalThis[key] = value;
  }
  const files = await buildClassroomSamples();
  const draft=Buffer.from(files['classroom-draft.docx']), formatted=Buffer.from(files['classroom-formatted.docx']);
  const {rules,unresolved} = rulesFromTemplate(await parseDocx(files['classroom-template.docx']));
  assert.deepEqual(unresolved,[]);
  assert.deepEqual([rules.font,rules.size,rules.line,rules.indent],['宋体',12,1.5,2]);
  assert.deepEqual([rules.h1Font,rules.h1,rules.h2Font,rules.h2],['黑体',16,'黑体',14]);
  assert.deepEqual([rules.top,rules.bottom,rules.left,rules.right],[2.5,2.5,2.5,2.5]);
  const before = await parseDocx(draft);
  assert.equal(before.paragraphs[2].text,classroomExcerpt);
  assert.deepEqual(before.paragraphs[2].format,{font:['宋体'],size:[10.5],line:[1],indent:[0]});
  assert.ok(checkFormatting(before,rules).length > 0);
  assert.deepEqual(checkFormatting(await parseDocx(formatted),rules),[]);
  const xml=async bytes=>(await JSZip.loadAsync(bytes)).file('word/document.xml').async('string');
  assert.equal(await xml(formatted),await xml(await applyDocx(draft,before,rules)));
  const read=async bytes=>parseThesisDraftDocx(bytes,{snapshot:{}});
  const source=await read(draft), result=await read(formatted);
  assert.equal(source.tableCount,1);
  assert.equal(result.tableCount,1);
  assert.equal(result.chapters[0].title,'第三章 研究方法与材料');
  assert.match(result.chapters[0].text,/实到人数.*考勤汇总表/);
  assert.deepEqual(result.chapters.map(c=>c.text),source.chapters.map(c=>c.text));
});
