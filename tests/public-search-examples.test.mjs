import test, {before, after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {JSDOM} from 'jsdom';
import {buildPublicSite} from '../scripts/build-public-site.mjs';
import {finalWritingSteps} from '../dist/workspace/thesis-final-flow.mjs';
import {completionPrepareText} from '../dist/workspace/thesis-completion-panel.mjs';
import {revisionProductSpec} from '../dist/workspace/revision-product-model.mjs';

let outDir, manifest;
before(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'pk-search-examples-'));
  manifest = await buildPublicSite({outDir});
});
after(async () => {
  if (outDir) await rm(outDir, {recursive: true, force: true});
});

async function article(name, nextTopic) {
  const slug = '/features/' + name + '/';
  const entry = manifest.pages.find(page => page.slug === slug);
  const html = await readFile(join(outDir, entry.file), 'utf8');
  const main = JSDOM.fragment(html).querySelector('main');
  const example = [...main.querySelectorAll('.public-section')].find(section =>
    section.querySelector('h2')?.textContent.includes('虚构示例'));
  assert.ok(example, 'Identify illustrative examples in the initial HTML of ' + slug);
  assert.ok(example.querySelectorAll('tbody tr').length >= 3, slug);
  const href = '/features/' + nextTopic + '/';
  assert.ok(main.querySelector('.public-section a[href="' + href + '"]'), href);
  assert.ok(manifest.pages.some(page => page.slug === href), href);
  return {text: main.textContent, example: example.textContent};
}

test('writing example distinguishes missing attendance from an outdated draft and uses real review actions', async () => {
  const {text, example} = await article('ai-writing', 'citation-format');
  assert.match(example, /课次.*去重.*实到人数/);
  for (const [, label] of finalWritingSteps) assert.ok(text.includes(label), label);
  for (const dirty of [true, false]) {
    const label = completionPrepareText({completionReview: {basisChanged: true}}, {dirty});
    assert.ok(text.includes(label), label);
  }
});

for (const [name, kind, nextTopic] of [
  ['reduce-similarity', 'similarity', 'citation-format'],
  ['reduce-ai', 'aigc', 'data-analysis'],
]) {
  test(name + ' shows the three workspace modes and a bounded revision example', async () => {
    const {text, example} = await article(name, nextTopic);
    for (const mode of ['report', 'paragraph', 'dual']) {
      const {title} = revisionProductSpec(kind, mode);
      assert.ok(text.includes(title), title);
    }
    assert.match(example, /原句.*修改要求.*修改后正文/);
    if (kind === 'similarity') {
      assert.match(example, /出处.*保留原引文标注/);
    } else {
      assert.match(example, /首次反馈.*无法判断.*学习效果/);
      assert.match(text, /不能保证固定比例/);
    }
  });
}
