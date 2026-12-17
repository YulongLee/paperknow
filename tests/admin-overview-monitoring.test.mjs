import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {overviewMonitoring} from '../dist/admin-monitoring-charts.mjs';
import {monitoringHistory} from '../backend/monitoring-history.mjs';

const now = Date.parse('2026-12-17T06:35:00Z');
const at = minutes => new Date(now - minutes * 60000).toISOString();
function snapshot() {
  const metrics = {disk:{usedPercent:66.5}, host:{memoryUsedPercent:55}, http:{count:20, p95Ms:123, errorPercent:0}};
  const rows = [0, 1, 2].map(i => ({created_at:at(i), payload:JSON.stringify({metrics, alerts:[]})}));
  return {
    ...monitoringHistory(rows, {now}),
    sampler:{enabled:true, running:true, stale:false, intervalSeconds:60},
    latest:{sampledAt:at(0), metrics, alerts:[]}
  };
}
const render = data => JSDOM.fragment(overviewMonitoring(data));
const card = (doc, key) => doc.querySelector(`[data-metric="${key}"]`);

test('overview displays the four latest readings, their spark lines, Beijing sample time and a monitoring link', () => {
  const doc = render(snapshot());
  assert.deepEqual([...doc.querySelectorAll('.telemetry-card strong')].map(el => el.textContent), ['123 ms','0%','55%','66.5%']);
  assert.equal(doc.querySelectorAll('.telemetry-spark').length, 4);
  assert.match(doc.querySelector('time').textContent, /14:35/);
  assert.match(doc.querySelector('.telemetry-meta').textContent, /每 60 秒采样/);
  assert.equal(doc.querySelector('[data-view="monitoring"]').getAttribute('href'), '#monitoring');
  assert.equal(doc.querySelector('.telemetry-state').dataset.tone, 'ok');
});

test('disabled, errored, missing and stale snapshots never present old values as live readings', () => {
  const data = snapshot();
  for (const [value, expected] of [
    [null, '暂无监控数据'],
    [{...data, latest:null, sampler:{enabled:true, stale:true}}, '等待首次采样'],
    [{...data, sampler:{enabled:false}}, '采样已暂停'],
    [{...data, sampler:{enabled:true, lastErrorAt:at(0)}}, '采样异常'],
    [{...data, sampler:{enabled:true, stale:true}}, '采样已过期']
  ]) {
    const doc = render(value);
    assert.equal(doc.querySelector('.telemetry-state').textContent, expected);
    assert.equal(doc.querySelectorAll('.telemetry-card[data-tone="muted"]').length, 4);
    for (const el of doc.querySelectorAll('strong')) assert.equal(el.textContent, '—');
  }
});

test('HTTP inactivity, missing memory and a malformed disk value never fall back to earlier valid samples', () => {
  const data = snapshot();
  data.latest.metrics = {http:{count:0,p95Ms:null,errorPercent:null},host:{memoryUsedPercent:null},disk:{usedPercent:104}};
  const doc = render(data);
  assert.equal(doc.querySelector('.telemetry-state').dataset.tone, 'muted');
  assert.match(card(doc, 'p95Ms').textContent, /暂无请求/);
  assert.match(card(doc, 'hostMemoryPercent').textContent, /暂无读数/);
  assert.equal(doc.querySelectorAll('.telemetry-spark').length, 4);
  for (const el of doc.querySelectorAll('strong')) assert.equal(el.textContent, '—');
});

test('alert status reflects the most severe server alert without printing raw payloads', () => {
  const data = snapshot();
  data.latest.alerts = [
    {key:'http-latency',severity:'warning'},
    {key:'disk',severity:'warning'},
    {key:'disk-free',severity:'critical',title:'<img src=x>'}
  ];
  const doc = render(data);
  assert.equal(doc.querySelector('.telemetry-state').dataset.tone, 'critical');
  assert.equal(card(doc, 'p95Ms').dataset.tone, 'warn');
  assert.equal(card(doc, 'diskPercent').dataset.tone, 'critical');
  assert.equal(card(doc, 'errorPercent').dataset.tone, 'ok');
  assert.equal(doc.querySelector('img'), null);
});

test('sparklines split at missing data and skipped samples, drop out-of-range points and retain observed zeros', () => {
  const data = snapshot();
  data.history = [[0,0],[1,0],[3,0],[4,null],[5,0],[61,96],[-1,95]].map(([offset,errorPercent]) => ({at:at(offset),errorPercent}));
  const doc = render(data);
  const line = card(doc,'errorPercent').querySelector('svg path:last-child').getAttribute('d');
  assert.equal(line.match(/M/g).length, 3);
  assert.equal(line.match(/L/g).length, 1);
  assert.doesNotMatch(line, /Infinity|NaN/);
  assert.match(card(doc,'errorPercent').querySelector('title').textContent, /最高 0%/);
  assert.equal(doc.querySelectorAll('.telemetry-empty').length, 3);
});
