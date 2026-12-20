import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {DOMParser} from '@xmldom/xmldom';
import {guidePages} from '../src/public-feature-content.mjs';
import {buildDefenseSample} from '../scripts/public-defense-sample.mjs';

const getText = doc => Array.from(doc.getElementsByTagName('a:t'),item=>item.textContent).join(' ');

test('editable classroom defense tracks every guide topic, speaking note and timing checkpoint',async()=>{
  const bytes = await buildDefenseSample();
  assert.ok(Buffer.isBuffer(bytes));
  const zip = await JSZip.loadAsync(bytes,{checkCRC32:true});
  const read = async part=>new DOMParser({onError:(_,reason)=>assert.fail(reason)})
    .parseFromString(await zip.file(part).async('string'),'application/xml');
  const schedule = guidePages.find(p=>p.slug==='/guides/research-ppt/').sections[0].table.rows;
  assert.equal(schedule.length,8);
  assert.equal((await read('ppt/presentation.xml')).getElementsByTagName('p:sldId').length,8);
  let elapsed=0;
  for(const [index,[topic,duration,cue]] of schedule.entries()){
    const i = index+1;
    const slide=await read('ppt/slides/slide'+i+'.xml');
    const text=getText(slide);
    const note=getText(await read('ppt/notesSlides/notesSlide'+i+'.xml'));
    elapsed+=parseInt(duration,10);
    assert.ok(text.includes(topic) && text.includes(duration));
    assert.ok(note.includes(cue) && note.includes(duration));
    assert.doesNotMatch(note,/。,/);
    assert.ok(text.includes(Math.floor(elapsed/60)+':'+String(elapsed%60).padStart(2,'0')+'  /  5:00'));
    assert.ok(slide.getElementsByTagName('p:txBody').length>=4);
    if([3,6,7].includes(i))assert.equal(slide.getElementsByTagName('a:tbl').length,1);
    if(i===4)assert.equal(slide.getElementsByTagName('a:tailEnd').length,2);
    if(i===5)assert.match(text,/未填入实测值/);
    if(i===6)assert.match(text,/缺少考勤/);
  }
  assert.equal(elapsed,300);
  assert.deepEqual(bytes,await buildDefenseSample());
});
