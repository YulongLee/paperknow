import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { createAdminPage } from '../dist/admin.mjs';
import { revenueFixture, revenueNow } from './helpers/admin-revenue.mjs';

const html = await readFile(new URL('../dist/admin.html', import.meta.url), 'utf8');
const account = { user: { id: 'admin-1', name: '管理测试', phone: '13800138000', email: null, role: 'admin' } };
const overview = { metrics: { users: 8, projects: 3, files: 4, storageBytes: 2048, jobs: 20, queued: 2, running: 1, failed: 2, completed: 15, results: 15, feedbackOpen: 3, orders: 0 }, recentJobs: [], daily: [{ date: '2026-10-14', users: 2, jobs: 7 }, { date: '2026-10-15', users: 1, jobs: 3 }], services: { ai: true, email: true, sms: false, payment: false, storage: 'local_server_sqlite' } };
const settings = { ai: { provider: 'test-provider', model: 'test-model', configured: true, enabled: true, ready: true }, auth: { emailCode: true, phoneCode: false }, storage: { provider: 'local_server_sqlite' }, payment: false };
const user = { id: 'user-1', name: '手机用户', email: null, phone: '13800138000', role: 'user', created_at: '2026-10-14T10:00:00.000Z', phone_verified_at: '2026-10-14T10:00:00.000Z', project_count: 2, job_count: 3 };
const job = { id: 'job-1', user_id: user.id, user_name: user.name, user_phone: user.phone, user_email: null, type: 'polish', status: 'queued', stage: 'queued', attempt: 0, created_at: '2026-10-15T10:00:00.000Z', updated_at: '2026-10-15T10:00:00.000Z' };
const feedback = { id: 'feedback-1', user_name: user.name, user_phone: user.phone, category: '功能建议', body: '希望增加研究分类', status: 'open', note: '', created_at: '2026-10-15T10:00:00.000Z' };
const list = (items = [], total = items.length, page = 1) => ({ items, total, page, pageSize: 20 });
function paidOverview(days = 7) {
  const daily = Array.from({ length: days }, (_, i) => ({
    date: new Date(Date.UTC(2026, 9, 16 - days + i)).toISOString().slice(0, 10), users: 1, jobs: 2
  }));
  const revenue = {
    totals: { today: { amountCents: 1000, orders: 1 } },
    daily: daily.map(({ date }) => ({ date, amountCents: 1000, orders: 1 })),
    previous: { amountCents: 5600, orders: 14 }
  };
  return { ...overview, daily, previous: { users: 5, jobs: 14 }, revenue };
}
function switchTrend(ui, metric) {
  const selector = ui.$('#trend-metric');
  selector.value = metric;
  selector.dispatchEvent(new ui.win.Event('change', { bubbles: true }));
  assert.equal(ui.$('#trend-metric').value, metric);
  assert.equal(ui.win.document.activeElement, ui.$('#trend-metric'));
}
async function settle(check) { for (let i = 0; i < 100; i++) { if (check()) return; await new Promise(resolve => setTimeout(resolve, 5)); } throw new Error('UI did not settle'); }
async function page(t, { hash = '', role = 'admin', guest = false, handle, requestTimeoutMs, wait = true } = {}) {
  const dom = new JSDOM(html, { url: 'https://paperknow.cn/admin.html' + hash, pretendToBeVisual: true });
  const win = dom.window, calls = [], navigations = [];
  win.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  win.HTMLDialogElement.prototype.close = function () { this.open = false; };
  win.fetch = async (url, init = {}) => {
    const payload = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ url, method: init.method || 'GET', payload });
    let response = await handle?.(url, payload, init);
    if (!response) {
      if (url === '/api/auth/me') response = guest ? { status: 401, body: { error: '未登录' } } : { body: { user: { ...account.user, role } } };
      else if (url === '/api/admin/overview') response = { body: overview };
      else if (url === '/api/admin/settings') response = { body: settings };
      else if (payload !== undefined) response = { body: { ok: true } };
      else response = { body: list() };
    }
    const status = response.status || 200;
    return { ok: status >= 200 && status < 300, status, json: async () => response.body };
  };
  const app = createAdminPage(win.document, { navigate: url => navigations.push(url), requestTimeoutMs, pollIntervalMs: 60_000 });
  t.after(() => { app.destroy(); win.close(); });
  if (wait) await app.ready;
  const $ = selector => win.document.querySelector(selector);
  const fill = (selector, value) => { $(selector).value = value; $(selector).dispatchEvent(new win.Event('input', { bubbles: true })); };
  const click = selector => $(selector).click();
  const submit = selector => $(selector).dispatchEvent(new win.Event('submit', { cancelable: true, bubbles: true }));
  return { app, $, win, fill, click, submit, calls, navigations };
}

test('guests are sent to sign-in without fetching any administration data', async t => {
  const ui = await page(t, { guest: true });
  assert.equal(ui.calls.length, 1);
  assert.equal(ui.calls[0].url, '/api/auth/me');
  assert.equal(ui.$('#admin-app').hidden, true);
  assert.equal(ui.$('#admin-content').textContent, '');
  assert.deepEqual(ui.navigations, ['/auth.html?mode=login&next=%2Fadmin.html']);
});

test('a normal account receives an access-denied page without fetching admin APIs', async t => {
  const ui = await page(t, { role: 'user', hash: '#users' });
  assert.equal(ui.calls.length, 1);
  assert.match(ui.$('#access-title').textContent, /没有管理权限/);
  assert.equal(ui.$('#admin-app').hidden, true);
  assert.equal(ui.$('#admin-navigation').textContent, '');
  assert.equal(ui.navigations.length, 0);
});

test('administrator sees real metrics and service states only after role verification', async t => {
  let finishAuth;
  const ui = await page(t, { wait: false, handle: url => url === '/api/auth/me' ? new Promise(resolve => { finishAuth = resolve; }) : undefined });
  assert.equal(ui.$('#admin-app').hidden, true);
  assert.equal(ui.calls.length, 1);
  finishAuth({ body: account }); await ui.app.ready;
  assert.equal(ui.$('#admin-app').hidden, false);
  assert.equal(ui.$('#admin-name').textContent, '管理测试');
  assert.equal(ui.$('#admin-avatar').textContent, '管');
  assert.deepEqual([...ui.win.document.querySelectorAll('.metric-top')].map(el => el.textContent.trim()), ['今日实收', '累计用户', '累计任务', '未解决反馈']);
  assert.deepEqual([...ui.win.document.querySelectorAll('.metric-number')].map(el => el.textContent), ['—', '8', '20', '3']);
  assert.match(ui.$('.task-counts [data-view="results"]').textContent, /研究成果\s*15/);
  assert.equal(ui.$('#trend-metric').value, 'activity');
  assert.match(ui.$('#admin-content').textContent, /2 KB/);
  assert.match(ui.$('[role="img"]').getAttribute('aria-label'), /2026-10-14：新增用户 2，任务 7/);
  assert.equal(ui.win.document.querySelectorAll('.admin-nav-link').length, 13);
});

test('a paid overview switches metrics locally and keeps the selected series across a 90-day request', async t => {
  const ui = await page(t, { handle: url => {
    if (url === '/api/admin/overview') return { body: paidOverview() };
    if (url === '/api/admin/overview?days=90') return { body: paidOverview(90) };
  } });
  assert.equal(ui.$('.metric-card[data-view="revenue"] .metric-number').textContent, '¥10.00');
  assert.match(ui.$('.metric-card[data-view="revenue"] .metric-foot').textContent, /支付成功\s*1\s*笔/);
  assert.deepEqual([...ui.$('#trend-metric').options].map(el => el.textContent), ['实收金额', '支付订单', '用户与任务']);
  assert.equal(ui.$('#trend-metric').value, 'amountCents');
  assert.match(ui.$('.activity-legend').textContent, /¥70\.00.*↑\s*25%/);
  assert.match(ui.$('.day-target:last-child').getAttribute('aria-label'), /2026-10-15.*实收金额 ¥10\.00/);
  const calls = ui.calls.length;
  switchTrend(ui, 'activity');
  assert.match(ui.$('.activity-legend').textContent, /新建任务\s*14.*与上期持平.*新增用户\s*7.*↑\s*40%/);
  switchTrend(ui, 'orders');
  assert.match(ui.$('.activity-legend').textContent, /7.*↓\s*50%/);
  assert.doesNotMatch(ui.$('.activity-legend').textContent, /¥/);
  assert.equal(ui.calls.length, calls);
  ui.click('[data-days="90"]');
  await settle(() => ui.$('[data-days="90"][aria-pressed="true"]'));
  assert.deepEqual(ui.calls.slice(calls).map(c => c.url), ['/api/admin/overview?days=90']);
  assert.equal(ui.win.document.activeElement, ui.$('[data-days="90"]'));
  assert.equal(ui.$('#trend-metric').value, 'orders');
  assert.equal(ui.win.document.querySelectorAll('.day-target').length, 90);
  assert.equal(ui.$('.trend-total b').textContent, '90');
  switchTrend(ui, 'amountCents');
  assert.equal(ui.$('.trend-total b').textContent, '¥900.00');
});

test('zero previous sales do not create an invented growth percentage', async t => {
  const data = paidOverview();
  data.revenue.previous = { amountCents: 0, orders: 0 };
  const ui = await page(t, { handle: url => url === '/api/admin/overview' ? { body: data } : undefined });
  for (const key of ['amountCents', 'orders']) {
    switchTrend(ui, key);
    assert.match(ui.$('.activity-legend').textContent, /上期为 0/);
    assert.doesNotMatch(ui.$('.activity-legend').textContent, /%|Infinity|NaN/);
  }
});

test('missing revenue leaves a break in the curve and suppresses the comparison while zero remains readable', async t => {
  const data = paidOverview();
  data.revenue.daily[2].amountCents = null;
  data.revenue.daily[3].amountCents = 0;
  const ui = await page(t, { handle: url => url === '/api/admin/overview' ? { body: data } : undefined });
  assert.equal(ui.$('.activity-legend').textContent.trim(), '—');
  assert.equal(ui.win.document.querySelectorAll('.activity-plot polyline').length, 2);
  assert.match(ui.$('.day-target:nth-child(3)').getAttribute('aria-label'), /实收金额 —/);
  assert.match(ui.$('.day-target:nth-child(4)').getAttribute('aria-label'), /实收金额 ¥0\.00/);
  switchTrend(ui, 'orders');
  assert.equal(ui.$('.trend-total b').textContent, '7');
});

test('keyboard navigation through a chart only puts one day in the tab order', async t => {
  const ui = await page(t, { handle: url => url === '/api/admin/overview' ? { body: paidOverview() } : undefined });
  const points = [...ui.win.document.querySelectorAll('.day-target')];
  assert.equal(points.at(-1).tabIndex, 0);
  points.at(-1).focus();
  for (const [key, index] of [['ArrowLeft', 5], ['Home', 0], ['ArrowRight', 1], ['End', 6]]) {
    const event = new ui.win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    ui.win.document.activeElement.dispatchEvent(event);
    assert.equal(event.defaultPrevented, true);
    assert.equal(ui.win.document.activeElement, points[index]);
    assert.deepEqual(points.filter(p => p.tabIndex === 0), [points[index]]);
  }
});

test('dragging across a narrow 90-day chart selects the nearest date without scrolling the document', async t => {
  const ui = await page(t, { handle: url => url.startsWith('/api/admin/overview') ? { body: paidOverview(90) } : undefined });
  ui.click('[data-days="90"]');
  await settle(()=>ui.$('[data-days="90"][aria-pressed=true]'));
  const group = ui.$('.activity-targets');
  group.getBoundingClientRect = () => ({ left: 25, width: 267 });
  for (const [clientX,index] of [[-1,0],[100,25],[400,89]]) {
    const event = new ui.win.MouseEvent('pointermove', {bubbles:true, cancelable:true, clientX});
    Object.defineProperty(event, 'pointerType', {value:'touch'});
    group.firstElementChild.dispatchEvent(event);
    assert.equal(ui.win.document.activeElement, group.children[index]);
    assert.equal(event.defaultPrevented, false);
  }
});

test('overview keeps the active trend until the selected range loads and can retry a failed switch', async t => {
  const daily = Array.from({ length: 30 }, (_, i) => ({ date: '2026-10-' + String(i + 1).padStart(2, '0'), users: 1, jobs: 4 }));
  let failRequest;
  const ui = await page(t, { handle: url => {
    if (url === '/api/admin/overview?days=30') return failRequest
      ? { body: { ...overview, daily } }
      : new Promise(resolve => { failRequest = resolve; });
  } });
  const activeRange = () => ui.$('[data-days][aria-pressed="true"]')?.dataset.days;
  assert.equal(activeRange(), '7');
  const originalPlot = ui.$('.activity-plot');
  ui.click('[data-days="30"]');
  await settle(() => failRequest);
  assert.equal(ui.$('.activity-panel').getAttribute('aria-busy'), 'true');
  assert.equal(activeRange(), '7');
  failRequest({ status: 503, body: { error: '趋势暂不可用' } });
  await settle(() => ui.$('#admin-toast').textContent.includes('趋势暂不可用'));
  assert.equal(ui.$('.activity-plot'), originalPlot);
  assert.equal(ui.$('.activity-panel').hasAttribute('aria-busy'), false);
  assert.equal(activeRange(), '7');
  ui.click('[data-days="30"]');
  await settle(() => activeRange() === '30');
  assert.equal(ui.win.document.querySelectorAll('.day-target').length, 30);
  assert.match(ui.$('.day-target:last-child').getAttribute('aria-label'), /2026-10-30.*新增用户 1.*任务 4/);
  assert.match(ui.$('.activity-legend').textContent, /新建任务\s*120.*新增用户\s*30/);
  ui.click('[data-days="7"]');
  await settle(() => activeRange() === '7');
  assert.equal(ui.calls.at(-1).url, '/api/admin/overview');
  assert.equal(ui.win.document.querySelectorAll('.day-target').length, overview.daily.length);
});

test('trend totals distinguish a missing value from a measured zero', async t => {
  const daily = [{ date: '2026-10-15', users: null, jobs: 1 }, { date: '2026-10-16', users: 0, jobs: 0 }];
  const ui = await page(t, { handle: url => url === '/api/admin/overview' ? { body: { ...overview, daily } } : undefined });
  assert.match(ui.$('.activity-legend').textContent, /新建任务\s*1.*新增用户\s*—/);
  assert.match(ui.$('.day-target:first-child').getAttribute('aria-label'), /新增用户 —/);
  assert.match(ui.$('.day-target:last-child').getAttribute('aria-label'), /新增用户 0/);
});

test('the revenue card opens payments for today and the detailed report resets to 30 days', async t => {
  const { report, order } = revenueFixture(t);
  order({ amount: 1299, paidAt: revenueNow.toISOString() });
  order({ amount: 2500, paidAt: '2026-10-25T01:00:00Z' });
  const ui = await page(t, { handle: url => {
    if (url === '/api/admin/overview') return { body: { ...overview, revenue: report.overview() } };
    if (url.startsWith('/api/admin/revenue?')) return { body: report.report(new URL(url, 'https://admin.paperknow.cn').searchParams) };
  } });
  assert.equal(ui.$('.metric-card[data-view="revenue"] .metric-number').textContent, '¥12.99');
  ui.click('.metric-card[data-view="revenue"]');
  await settle(() => ui.$('#revenue-filter'));
  assert.equal(ui.$('#revenue-filter [name="range"]').value, 'today');
  assert.equal(ui.$('.revenue-metric.primary strong').textContent, '¥12.99');
  ui.click('#admin-navigation [data-view="overview"]');
  await settle(() => ui.$('.revenue-overview'));
  ui.click('.revenue-overview [data-view="revenue"]');
  await settle(() => ui.$('#revenue-filter'));
  assert.equal(ui.$('#revenue-filter [name="range"]').value, '30d');
  assert.equal(ui.$('.revenue-metric.primary strong').textContent, '¥37.99');
});

test('the results shortcut under recent tasks opens the unfiltered results list', async t => {
  const ui = await page(t);
  ui.click('.task-counts [data-view="results"]');
  await settle(() => ui.$('#search-form'));
  assert.equal(ui.$('#admin-content h1').textContent, '成果记录');
  const request = new URL(ui.calls.at(-1).url, ui.win.location.href);
  assert.equal(request.pathname, '/api/admin/results');
  assert.deepEqual(Object.fromEntries(request.searchParams), { page: '1', pageSize: '20' });
});

test('monitoring can fail and retry independently without replacing the active chart or making duplicate requests', async t => {
  let attempts = 0, finish;
  const ui = await page(t, { handle: url => {
    if (url === '/api/admin/overview') return { body: paidOverview() };
    if (url === '/api/admin/monitoring') return ++attempts === 1
      ? { status: 503, body: { error: 'internal sampler details' } }
      : new Promise(resolve => { finish = resolve; });
  } });
  await settle(() => ui.$('[data-retry-monitor]'));
  assert.doesNotMatch(ui.$('.overview-telemetry').textContent, /internal sampler details/);
  switchTrend(ui, 'orders');
  const plot = ui.$('.activity-plot');
  ui.click('[data-retry-monitor]');
  await settle(() => finish);
  assert.equal(ui.$('.overview-telemetry').getAttribute('aria-busy'), 'true');
  ui.$('[data-retry-monitor]')?.click();
  finish({ body: { sampler: { enabled: true }, latest: {
    sampledAt: '2026-10-15T10:00:00Z', metrics: { http: { count: 4, p95Ms: 84 } }, alerts: []
  } } });
  await settle(() => ui.$('.overview-telemetry [data-metric="p95Ms"]'));
  assert.equal(ui.$('.overview-telemetry [data-metric="p95Ms"] strong').textContent, '84 ms');
  assert.equal(ui.$('.overview-telemetry').getAttribute('aria-busy'), 'false');
  assert.equal(ui.$('[data-retry-monitor]'), null);
  assert.equal(ui.$('.activity-plot'), plot);
  assert.equal(ui.$('#trend-metric').value, 'orders');
  assert.equal(attempts, 2);
  assert.equal(ui.calls.filter(c => c.url === '/api/admin/overview').length, 1);
});

test('a late monitoring failure from a previous visit cannot replace the new overview after navigation', async t => {
  let stale;
  const ui = await page(t, { handle: url => {
    if (url === '/api/admin/monitoring') return stale
      ? { body: { sampler: { enabled: false } } }
      : new Promise(resolve => { stale = resolve; });
  } });
  assert.equal(ui.$('.overview-telemetry').getAttribute('aria-busy'), 'true');
  ui.click('#admin-navigation [data-view="users"]');
  await settle(() => ui.$('#search-form'));
  assert.equal(ui.$('.overview-telemetry'), null);
  ui.click('#admin-navigation [data-view="overview"]');
  await settle(() => ui.$('.telemetry-state')?.textContent === '采样已暂停');
  stale({ status: 503, body: { error: '监控数据暂不可用' } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(ui.$('.telemetry-state').textContent, '采样已暂停');
  assert.equal(ui.$('[data-retry-monitor]'), null);
});

test('overview shortcuts replace previous search and status filters and target the selected job', async t => {
  const ui = await page(t, { hash: '#jobs', handle: url => {
    if (url === '/api/admin/overview') return { body: { ...overview, recentJobs: [job] } };
    if (url.startsWith('/api/admin/jobs?')) return { body: list([job]) };
    if (url.startsWith('/api/admin/feedback?')) return { body: list([feedback]) };
  } });
  ui.fill('#admin-search', 'previous');
  ui.submit('#search-form');
  await settle(() => ui.$('#reset-search'));
  for (const [view, status, q] of [
    ['jobs', 'waiting'], ['jobs', 'active'], ['jobs', 'failed'], ['jobs', '', job.id], ['feedback', 'unresolved']
  ]) {
    ui.click('#admin-navigation [data-view="overview"]');
    await settle(() => ui.$('.metrics-grid'));
    ui.click(q ? '[data-job="' + q + '"]' : '[data-filter="' + status + '"]');
    await settle(() => ui.$('#search-form'));
    const request = new URL(ui.calls.at(-1).url, ui.win.location.href);
    assert.equal(request.pathname, '/api/admin/' + view);
    assert.equal(request.searchParams.get('status'), status || null);
    assert.equal(request.searchParams.get('q'), q || null);
    assert.equal(ui.$('#status-filter').value, status);
    assert.equal(ui.$('#admin-search').value, q || '');
  }
  ui.click('[data-feedback]');
  assert.deepEqual(Array.from(ui.$('#feedback-status').options, option => option.value), ['open', 'processing', 'resolved']);
});

test('changing page size returns to the first page without dropping applied filters', async t => {
  const ui = await page(t, { hash: '#jobs', handle: url => {
    if (!url.startsWith('/api/admin/jobs?')) return;
    const params = new URL(url, 'https://paperknow.cn').searchParams;
    return { body: { ...list([job], 45, Number(params.get('page'))), pageSize: Number(params.get('pageSize')) } };
  } });
  ui.fill('#admin-search', '手机用户');
  ui.$('#status-filter').value = 'waiting';
  ui.submit('#search-form');
  await settle(() => ui.$('#reset-search'));
  ui.click('#next-page');
  await settle(() => ui.$('.pagination-buttons span')?.textContent === '2 / 3');
  ui.$('#list-page-size').value = '50';
  ui.$('#list-page-size').dispatchEvent(new ui.win.Event('change', { bubbles: true }));
  await settle(() => ui.$('.pagination-buttons span')?.textContent === '1 / 1');
  const request = new URL(ui.calls.at(-1).url, ui.win.location.href);
  assert.deepEqual(Object.fromEntries(request.searchParams), { page: '1', pageSize: '50', q: '手机用户', status: 'waiting' });
  assert.equal(ui.$('#list-page-size').value, '50');
  assert.equal(ui.$('#next-page').disabled, true);
});

test('navigation drawer focuses the current view and returns focus on Escape', async t => {
  const ui = await page(t, { hash: '#users' });
  ui.click('#menu-toggle');
  assert.equal(ui.$('#menu-toggle').getAttribute('aria-expanded'), 'true');
  assert.equal(ui.$('.admin-main').inert, true);
  assert.equal(ui.win.document.activeElement, ui.$('#admin-navigation [data-view="users"][aria-current="page"]'));
  ui.win.document.dispatchEvent(new ui.win.KeyboardEvent('keydown', { key: 'Escape' }));
  assert.equal(ui.$('.admin-main').inert, false);
  assert.equal(ui.$('#sidebar-backdrop').hidden, true);
  assert.equal(ui.$('#menu-toggle').getAttribute('aria-expanded'), 'false');
  assert.equal(ui.win.document.activeElement, ui.$('#menu-toggle'));
});

test('settings shortcuts focus the section without remounting unsaved forms', async t => {
  const ui = await page(t, { hash: '#settings' });
  const manual = ui.$('#manual-settings-form').closest('section');
  const model = ui.$('#model-form');
  const count = ui.calls.length;
  ui.fill('#model-name', 'unsaved-model');
  ui.click('[data-jump="' + manual.id + '"]');
  assert.equal(ui.win.document.activeElement, manual);
  assert.equal(ui.$('#model-form'), model);
  assert.equal(ui.$('#model-name').value, 'unsaved-model');
  assert.equal(ui.calls.length, count);
});

test('lists support search, status filtering, pagination and reset while preserving phone-only identity', async t => {
  const ui = await page(t, { hash: '#users', handle: url => url.startsWith('/api/admin/users?') ? { body: list([user], 45, Number(new URL(url, 'https://paperknow.cn').searchParams.get('page'))) } : undefined });
  assert.match(ui.$('tbody').textContent, /13800138000/);
  assert.doesNotMatch(ui.$('tbody').textContent, /null/);
  ui.click('#next-page'); await settle(() => ui.$('.pagination-buttons span')?.textContent === '2 / 3');
  assert.match(ui.calls.at(-1).url, /page=2/);
  ui.fill('#admin-search', '手机用户'); ui.$('#status-filter').value = 'user'; ui.submit('#search-form');
  await settle(() => ui.$('.pagination-buttons span')?.textContent === '1 / 3');
  const request = new URL(ui.calls.at(-1).url, 'https://paperknow.cn');
  assert.equal(request.searchParams.get('q'), '手机用户'); assert.equal(request.searchParams.get('status'), 'user');
  ui.click('#reset-search'); await settle(() => ui.$('#admin-search')?.value === '' && !ui.$('#reset-search'));
  assert.equal(new URL(ui.calls.at(-1).url, 'https://paperknow.cn').searchParams.has('q'), false);
});

test('tasks can only be cancelled after confirming and no retry action is offered', async t => {
  let cancelled = false;
  const ui = await page(t, { hash: '#jobs', handle: (url, payload) => {
    if (url.startsWith('/api/admin/jobs?')) return { body: list([{ ...job, status: cancelled ? 'cancelled' : 'queued' }]) };
    if (url === '/api/admin/jobs/job-1/cancel') { cancelled = true; return { body: { ok: true } }; }
  } });
  ui.click('[data-cancel]');
  assert.equal(ui.$('#admin-dialog').open, true);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
  ui.click('[data-dialog-close]'); assert.equal(ui.$('#admin-dialog').open, false);
  ui.click('[data-cancel]'); ui.click('#confirm-cancel');
  await settle(() => cancelled && ui.$('tbody')?.textContent.includes('已取消'));
  assert.deepEqual(ui.calls.find(call => call.method === 'POST'), { url: '/api/admin/jobs/job-1/cancel', method: 'POST', payload: {} });
  assert.equal(ui.$('[data-cancel]'), null);
  assert.doesNotMatch(ui.$('#admin-content').textContent, /重试任务/);
});

test('feedback editing sends status and note, refreshes list and never sends a message', async t => {
  let saved;
  const ui = await page(t, { hash: '#feedback', handle: (url, payload) => {
    if (url.startsWith('/api/admin/feedback?')) return { body: list([{ ...feedback, ...saved }]) };
    if (url === '/api/admin/feedback/feedback-1') { saved = payload; return { body: { ok: true } }; }
  } });
  ui.click('[data-feedback]');
  assert.match(ui.$('#dialog-body').textContent, /不会自动发送邮件或短信/);
  ui.$('#feedback-status').value = 'resolved'; ui.fill('#feedback-note', '已提供操作说明。'); ui.submit('#feedback-form');
  await settle(() => saved && ui.$('tbody')?.textContent.includes('已解决'));
  assert.deepEqual(saved, { status: 'resolved', note: '已提供操作说明。' });
  assert.equal(ui.$('#admin-dialog').open, false);
  assert.match(ui.$('#admin-toast').textContent, /已保存/);
});

test('model settings validate input and save exactly model and enabled fields', async t => {
  let saved;
  const ui = await page(t, { hash: '#settings', handle: (url, payload) => {
    if (url === '/api/admin/settings') return { body: { ...settings, ai: { ...settings.ai, ...saved } } };
    if (url === '/api/admin/model') { saved = payload; return { body: { ai: saved } }; }
  } });
  ui.fill('#model-name', 'bad model'); ui.submit('#model-form');
  assert.match(ui.$('#model-error').textContent, /有效的模型名称/);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
  ui.fill('#model-name', 'model-v2'); ui.$('#model-enabled').checked = false; ui.submit('#model-form');
  await settle(() => ui.$('#save-model')?.disabled === false && saved);
  assert.deepEqual(saved, { model: 'model-v2', enabled: false });
  assert.equal(ui.$('#model-name').value, 'model-v2');
  assert.equal(ui.win.document.querySelector('input[type=password]'), null);
});

test('server errors preserve feedback editing and leave the save button usable', async t => {
  const ui = await page(t, { hash: '#feedback', handle: (url, payload) => url.startsWith('/api/admin/feedback?') ? { body: list([feedback]) } : url === '/api/admin/feedback/feedback-1' ? { status: 409, body: { error: '该记录暂时无法保存。' } } : undefined });
  ui.click('[data-feedback]'); ui.fill('#feedback-note', '尚未保存的处理记录'); ui.submit('#feedback-form');
  await settle(() => ui.$('#feedback-error')?.textContent.includes('无法保存'));
  assert.equal(ui.$('#feedback-note').value, '尚未保存的处理记录');
  assert.equal(ui.$('#save-feedback').disabled, false);
  assert.equal(ui.$('#admin-dialog').open, true);
});

test('a 403 clears loaded private data, closes dialogs and ignores late responses', async t => {
  let delayed;
  const ui = await page(t, { hash: '#users', handle: url => {
    if (url.startsWith('/api/admin/users?')) return { body: list([user]) };
    if (url.startsWith('/api/admin/jobs?')) return new Promise(resolve => { delayed = resolve; });
    if (url.startsWith('/api/admin/results?')) return { status: 403, body: { error: '管理权限已变更' } };
  } });
  ui.click('[data-detail]'); assert.equal(ui.$('#admin-dialog').open, true);
  ui.click('[data-view="jobs"]'); await settle(() => delayed);
  ui.click('[data-view="results"]'); await settle(() => !ui.$('#access-gate').hidden);
  delayed({ body: list([job]) }); await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(ui.$('#admin-content').textContent, ''); assert.equal(ui.$('#admin-name').textContent, '');
  assert.equal(ui.$('#admin-avatar').textContent, '');
  assert.equal(ui.$('#dialog-body').textContent, ''); assert.equal(ui.$('#admin-dialog').open, false);
  assert.equal(ui.$('#admin-app').hidden, true); assert.equal(ui.navigations.length, 0);
});

test('a 401 during a refresh removes admin content and redirects to sign-in', async t => {
  let count = 0;
  const ui = await page(t, { handle: url => url === '/api/admin/overview' ? ++count === 1 ? { body: overview } : { status: 401, body: { error: '登录已过期' } } : undefined });
  ui.click('#refresh-view'); await settle(() => ui.navigations.length === 1);
  assert.equal(ui.$('#admin-content').textContent, '');
  assert.equal(ui.$('#admin-navigation').textContent, '');
  assert.equal(ui.navigations[0], '/auth.html?mode=login&next=%2Fadmin.html');
});

test('switching views prevents a slow response from overwriting the newer page', async t => {
  let finishJobs;
  const ui = await page(t, { handle: url => {
    if (url.startsWith('/api/admin/jobs?')) return new Promise(resolve => { finishJobs = resolve; });
    if (url.startsWith('/api/admin/users?')) return { body: list([user]) };
  } });
  ui.click('[data-view="jobs"]'); await settle(() => finishJobs);
  ui.click('[data-view="users"]'); await settle(() => ui.$('tbody')?.textContent.includes('手机用户'));
  finishJobs({ body: list([job]) }); await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(ui.$('#admin-content h1').textContent, '用户管理');
  assert.match(ui.$('tbody').textContent, /手机用户/);
  assert.equal(ui.$('[data-cancel]'), null);
});

test('user-controlled strings are escaped in tables and feedback forms', async t => {
  const injected = '<img src=x onerror="window.adminXss=true">';
  const ui = await page(t, { hash: '#feedback', handle: url => url.startsWith('/api/admin/feedback?') ? { body: list([{ ...feedback, user_name: injected, body: injected, note: '</textarea>' + injected }]) } : undefined });
  assert.equal(ui.win.document.querySelector('#admin-content img'), null);
  assert.match(ui.$('tbody').textContent, /<img src=x/);
  ui.click('[data-feedback]');
  assert.equal(ui.win.document.querySelector('#dialog-body img'), null);
  assert.equal(ui.$('#feedback-note').value, '</textarea>' + injected);
  assert.equal(ui.win.adminXss, undefined);
});

test('orders and usage show unavailable commercial information honestly', async t => {
  const ui = await page(t, { hash: '#orders', handle: url => url.startsWith('/api/admin/usage?') ? { body: list([{ id: 'usage-1', user_name: '手机用户', user_phone: '13800138000', model: 'test-model', input_tokens: null, output_tokens: 42, billable: 0 }]) } : undefined });
  assert.match(ui.$('#admin-content').textContent, /未支付订单不计入收入/);
  assert.doesNotMatch(ui.$('#admin-content').textContent, /¥0|￥0/);
  ui.click('[data-view="usage"]'); await settle(() => ui.$('tbody'));
  assert.match(ui.$('tbody').textContent, /— \/ 42/);
  assert.match(ui.$('#admin-content').textContent, /不等于第三方账单/);
});

test('failed loading offers an explicit retry and recovers without fabricated rows', async t => {
  let tries = 0;
  const ui = await page(t, { hash: '#users', handle: url => url.startsWith('/api/admin/users?') ? ++tries === 1 ? { status: 503, body: { error: '服务正在恢复' } } : { body: list([user]) } : undefined });
  assert.equal(ui.$('tbody'), null); assert.match(ui.$('#admin-content').textContent, /服务正在恢复/);
  ui.click('#retry-view'); await settle(() => ui.$('tbody'));
  assert.match(ui.$('tbody').textContent, /手机用户/);
});

test('a request timeout leaves a retry action instead of an endless loading state', async t => {
  const ui = await page(t, { hash: '#users', requestTimeoutMs: 20, handle: (url, payload, init) => url.startsWith('/api/admin/users?') ? new Promise((resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted')))) : undefined });
  assert.match(ui.$('#admin-content').textContent, /请求超时/);
  assert.ok(ui.$('#retry-view')); assert.equal(ui.$('.loading-state'), null);
});

test('administrator can update the user manual link from settings',async t=>{
 let saved;const ui=await page(t,{hash:'#settings',handle:(url,payload)=>{if(url==='/api/admin/settings')return {body:{...settings,userManualUrl:'https://docs.example.com/old'}};if(url==='/api/admin/user-manual'){saved=payload;return {body:{url:payload.url}};}}});
 assert.equal(ui.$('#manual-url').value,'https://docs.example.com/old');ui.fill('#manual-url','https://docs.example.com/new');ui.submit('#manual-settings-form');await settle(()=>!!saved);assert.deepEqual(saved,{url:'https://docs.example.com/new'});
});

test('manual refund entry records a verified channel result without claiming to move funds or entitlements',async t=>{
 const order={id:'order-1',user_name:'用户',product_title:'积分',amount_cents:1000,provider:'wechat',out_trade_no:'trade-1',status:'paid',created_at:'2026-11-14'};
 const ui=await page(t,{hash:'#orders',handle:(url,payload)=>url.startsWith('/api/admin/orders?')?{body:list([order])}:url==='/api/admin/orders/order-1/manual-refunds'?{body:payload?{records:[]}:{paidCents:1000,provider:'wechat',records:[]}}:undefined});
 ui.click('[data-manual-refund]');await settle(()=>!!ui.$('#manual-refund-form'));
 assert.match(ui.$('#dialog-body').textContent,/不会发起退款、核验渠道、修改订单状态或扣回权益/);
 ui.fill('#manual-refund-reference','channel-ref-1');ui.fill('#manual-refund-amount','200');ui.fill('#manual-refund-note','渠道已核对');ui.$('#manual-refund-confirmed').checked=true;ui.submit('#manual-refund-form');
 await settle(()=>ui.calls.some(call=>call.url==='/api/admin/orders/order-1/manual-refunds'&&call.method==='POST'));
 const calls=ui.calls.filter(call=>call.url==='/api/admin/orders/order-1/manual-refunds'&&call.method==='POST');assert.equal(calls.length,1);assert.equal(calls[0].payload.amountCents,200);assert.equal(calls[0].payload.confirmed,true);
});

test('task list and details use the current writing business name and expose transitional state filters',async t=>{
 const record={...job,type:'writing',writing_kind:'article',writing_operation:'draft',status:'preparing',stage:'preparing'};
 const ui=await page(t,{hash:'#jobs',handle:url=>url.startsWith('/api/admin/jobs?')?{body:list([record])}:undefined});
 assert.match(ui.$('tbody').textContent,/期刊文章 · 正文生成/);assert.match(ui.$('tbody').textContent,/准备中/);
 assert.ok(ui.$('#status-filter option[value="preparing"]'));assert.ok(ui.$('#status-filter option[value="cancelling"]'));assert.equal(ui.$('#admin-search').maxLength,100);
 ui.click('[data-detail]');assert.match(ui.$('#admin-dialog').textContent,/期刊文章 · 正文生成/);
});
