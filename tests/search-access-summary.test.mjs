import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const script = fileURLToPath(new URL('../scripts/search-access-summary.mjs', import.meta.url));
function run(logs, args = []) {
  return spawnSync(process.execPath, [script, ...args], {input: logs.join('\n'), encoding: 'utf8'});
}
function results(logs, args) {
  const result = run(logs, args);
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
  assert.doesNotMatch(result.stdout, /198\.51\.100|secret|Googlebot|Baiduspider|Mozilla|[?]|https?:/);
  return JSON.parse(result.stdout).rows;
}
function line(path, {date = '02/Dec/2026', agent = 'Mozilla/5.0 secret', ref = '-', status = 200, method = 'GET'} = {}) {
  return '198.51.100.1 - - [' + date + ':00:05:00 +0800] "' + method + ' ' + path +
    ' HTTP/2.0" ' + status + ' 301 "' + ref + '" "' + agent + '"';
}
const baiduBot = 'Mozilla/5.0 (compatible; Baiduspider-render/2.0; secret)';
const googleBot = 'Googlebot/2.1 (+http://google.com/secret)';
const baidu = 'https://www.baidu.com/s?wd=secret';
const google = 'https://www.google.com.hk/search?q=secret';

test('counts claimed crawler statuses per public route and log-local day, sorted, with inclusive date filters', () => {
  const rows = results([
    line('/', {date:'03/Dec/2026', agent:googleBot}),
    line('/features/ai-reading/?q=secret', {agent:baiduBot, ref:baidu}),
    line('/features/ai-reading/', {agent:baiduBot, status:304, method:'HEAD'}),
    line('/features/ai-reading/', {agent:baiduBot}),
    line('/features/ai-reading/', {agent:googleBot, status:502}),
    line('/robots.txt', {agent:'Baiduspider/2.0', status:403}),
    line('/sitemap.xml', {agent:googleBot}),
    line('/features/ai-reading/', {date:'01/Dec/2026', agent:googleBot}),
  ], ['--from','2026-12-02','--to','2026-12-03']);
  assert.deepEqual(rows.map(x => [x.day,x.path]), [
    ['2026-12-02','/features/ai-reading/'],['2026-12-02','/robots.txt'],
    ['2026-12-02','/sitemap.xml'],['2026-12-03','/'],
  ]);
  assert.deepEqual(rows[0].baiduspider, {'200':2,'304':1});
  assert.deepEqual(rows[0].googlebot, {'502':1});
  assert.equal(rows[0].baiduReferrer200, 0);
  assert.equal(rows[1].baiduspider['403'], 1);
  assert.equal(rows[2].googlebot['200'], 1);
});

test('excludes private, lookalike, unlisted and malformed routes even for search crawlers', () => {
  const privatePaths = ['/api/files', '/admin.html', '/workspace.html', '/private/', '/features/secret/',
    '/samples/secret.docx','/samples/../secret.txt','/features/%61i-reading/','/sitemap.xml/','//'];
  assert.deepEqual(results([
    ...privatePaths.map(path => line(path, {agent:baiduBot})),
    ...privatePaths.map(path => line(path, {ref:google})),
    line('/features/ai-reading/', {date:'31/Feb/2026', agent:googleBot}),
    'broken secret', 'x'.repeat(180000) + line('/', {agent:baiduBot}),
  ]), []);
});

test('counts only successful sample GETs and search-host leads, drops probes and unrelated hosts', () => {
  const sample = '/samples/classroom-formatted.docx';
  const rows = results([
    line('/guides/docx-format/', {ref:google}),
    line('/guides/docx-format/', {ref:'https://www.google.com/'}),
    line('/guides/docx-format/', {ref:'https://m.baidu.com/'}),
    line('/guides/docx-format/', {ref:baidu}),
    line('/', {ref:'https://www.baidu.com.example/s?wd=secret'}),
    line('/', {ref:'https://google.com@secret.test/search'}),
    line('/', {ref:'https://docs.google.com/'}),
    line('/', {ref:'https://www.google.com/maps'}),
    line('/', {ref:baidu, status:404}),
    line(sample, {method:'HEAD'}),line(sample, {status:206}),
    line(sample, {agent:'bingbot/2.0'}),line(sample, {agent:googleBot}),
    line(sample + '?secret=abc', {ref:google}),line(sample),
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].baiduReferrer200, 2);
  assert.equal(rows[0].googleReferrer200, 2);
  assert.equal(rows[1].sampleGet200, 2);
  assert.equal(rows[1].googleReferrer200, 1);
  assert.equal(rows[1].googlebot['200'], 1);
});

test('rejects invalid options and excessive day counts without partial output or input in errors', () => {
  for (const args of [['--to','2026-02-29'], ['--from','2026-12-01','--to','2026-11-30'], ['--secret']]) {
    const out = run([], args);
    assert.equal(out.status, 2);
    assert.doesNotMatch(out.stderr, /secret/);
  }
  const logs = Array.from({length:181}, (_,i) => line('/', {date:'01/Jan/'+(1800+i), agent:googleBot}));
  const out = run(logs);
  assert.equal(out.status,1);
  assert.equal(out.stdout,'');
  assert.match(out.stderr,/180/);
});
