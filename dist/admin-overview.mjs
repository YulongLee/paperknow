import { revenueOverview } from './admin-revenue.mjs';
import { adminTaskLabel } from './admin-task-model.mjs';

// Both series use the same baseline. Keep a missing value distinct from zero.
const valid = n => Number.isSafeInteger(n) && n >= 0;
function tickSize(max) {
  const raw = Math.max(1, max / 4);
  const scale = 10 ** Math.floor(Math.log10(raw));
  return scale * [1, 2, 2.5, 5, 10].find(n => n * scale >= raw && Number.isInteger(n * scale));
}

function activityChart(days, range, { esc, count }) {
  const rows = days.map(day => ({
    label: esc(String(day.date).slice(5, 10).replace('-', '/')),
    description: esc(`${day.date}：新增用户 ${count(day.users)}，任务 ${count(day.jobs)}`),
    jobs: day.jobs, users: day.users
  }));
  const total = key => rows.length && rows.every(row => valid(row[key])) ? count(rows.reduce((n, row) => n + row[key], 0)) : '—';
  const max = Math.max(0, ...rows.flatMap(r => [r.jobs, r.users]).filter(valid));
  const step = tickSize(max);
  const x = i => rows.length === 1 ? 50 : 100 * i / (rows.length - 1);
  const y = value => 100 - value * 25 / step;
  const series = key => {
    const paths = [];
    for (const [i, row] of rows.entries()) {
      if (!valid(row[key])) continue;
      if (!valid(rows[i - 1]?.[key])) paths.push({ start: x(i), points: [] });
      const path = paths.at(-1);
      path.points.push(x(i) + ',' + y(row[key]));
      path.end = x(i);
    }
    return paths.map(({ start, points, end }) => `
      <polygon points="${start},100 ${points.join(' ')} ${end},100" fill="url(#area-${key})"/>
      <polyline points="${points.join(' ')}" fill="none" class="series-${key}" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"/>`).join('');
  };
  const point = (row, key) => valid(row[key]) ? `<i class="dot-${key}" style="top:${y(row[key])}%"></i>` : '';
  const labelCount = Math.min(7, rows.length);
  const labels = new Set(Array.from({length: labelCount}, (_, i) => Math.round(i * (rows.length - 1) / Math.max(1, labelCount - 1))));
  const plot = `<div class="activity-plot" role="img" aria-label="${rows.map(r => r.description).join('；') || '暂无趋势数据'}">
    ${[4,3,2,1,0].map(i => `<span class="activity-gridline" style="top:${100-i*25}%"><span>${count(step*i)}</span></span>`).join('')}
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <defs>${['jobs','users'].map(key => `<linearGradient id="area-${key}" x1="0" x2="0" y1="0" y2="1"><stop stop-color="var(--${key})" stop-opacity=".17"/><stop offset="1" stop-color="var(--${key})" stop-opacity=".01"/></linearGradient>`).join('')}</defs>
      ${series('jobs')}${series('users')}
    </svg>
    ${rows.map((row, i) => `<div class="activity-point" style="left:${x(i)}%">
      ${point(row,'jobs')}${point(row,'users')}
      ${labels.has(i) ? `<span class="axis-date">${row.label}</span>` : ''}
    </div>`).join('')}
  </div>`;
  return `<section class="panel activity-panel">
    <div class="panel-heading"><h2>用户与任务趋势</h2><div class="period-selector" role="group" aria-label="趋势时间范围">
      ${[7,30].map(n => `<button type="button" data-days="${n}" aria-pressed="${range===n}">近 ${n} 天</button>`).join('')}
    </div></div>
    <div class="activity-legend"><span>新建任务 <b>${total('jobs')}</b></span><span>新增用户 <b>${total('users')}</b></span></div>
    <div class="activity-body" style="--ticks:${String(step*4).length}">
      ${max ? plot+`<div class="activity-targets" role="group" aria-label="按日查看数据">
        ${rows.map((row,i) => `<button type="button" class="day-target" style="left:${x(i)}%;width:${100 / Math.max(1, rows.length - 1)}%" data-side="${x(i)<35?'start':x(i)>65?'end':'middle'}" aria-label="${row.description}">
          <span class="day-info"><b>${row.label}</b>新建任务　${count(row.jobs)}<br>新增用户　${count(row.users)}</span>
        </button>`).join('')}
      </div>` : `<div class="activity-empty" role="img" aria-label="${rows.map(r => r.description).join('；') || '暂无趋势数据'}">${rows.length && rows.every(d=>d.jobs===0 && d.users===0) ? '这段时间还没有新增用户或任务' : '暂无趋势数据'}</div>`}
    </div>
  </section>`;
}

export function overviewPage(data, range, ui) {
  const {count, icon, serviceRow, storageName, bytes, esc, badge, date, empty} = ui;
  const m = data.metrics || {}, services = data.services || {};
  const days = Array.isArray(data.daily) ? data.daily.slice(-range) : [];
  const today = days.at(-1);
  const submitted = row => `<time title="${esc(date(row.created_at))}">${esc(date(row.created_at).replace(/^\d{4}\//,''))}</time>`;
  const recent = Array.isArray(data.recentJobs) ? data.recentJobs.slice(0,6) : [];
  const cards = [
    ['累计用户', m.users, 'users', '今日新增', today?.users],
    ['累计任务', m.jobs, 'jobs', '今日新建', today?.jobs],
    ['研究成果', m.results, 'results', '研究项目', m.projects],
    ['未解决反馈', m.feedbackOpen, 'feedback', '待处理与处理中', null, 'unresolved']
  ];
  const queues = [['等待执行', 'waiting', m.queued], ['执行或取消中', 'active', m.running], ['累计失败', 'failed', m.failed], ['已完成', 'completed', m.completed]];
  return `<div class="metrics-grid">
    ${cards.map(([label,value,view,hint,amount,status])=>`<a class="panel metric-card" href="#${view}" data-view="${view}" data-filter="${status || ''}">
      <div class="metric-top">${icon(ui.paths[view][2])}${label}${icon('next')}</div>
      <strong class="metric-number">${count(value)}</strong><div class="metric-foot">${hint}${amount===null?'':` <b>${count(amount)}</b>`}</div>
    </a>`).join('')}
  </div>
  <div class="dashboard-grid">
    ${activityChart(days,range,ui)}
    ${revenueOverview(data.revenue)}
    <section class="panel recent-tasks">
      <div class="panel-heading"><h2>最近任务</h2><a href="#jobs" data-view="jobs" data-filter="" class="text-button">全部任务 ${icon('next')}</a></div>
      <div class="task-queues">${queues.map(([name,filter,value])=>`<a href="#jobs" data-view="jobs" data-filter="${filter}">${name}<b>${count(value)}</b></a>`).join('')}</div>
      ${recent.length ? `<div class="table-scroll"><table class="data-table"><thead><tr><th>任务</th><th>用户</th><th>状态</th><th>提交时间</th></tr></thead>
      <tbody>${recent.map(row => `<tr><td><a class="task-link" href="#jobs" data-view="jobs" data-filter="" data-job="${esc(row.id)}">${esc(adminTaskLabel(row))}</a><span class="mobile-submitted">${submitted(row)}</span></td>
        <td><div class="recent-name">${esc(row.user_name || row.user_email || row.user_phone || '未填写昵称')}</div></td>
        <td>${badge(row.status)}</td><td>${submitted(row)}</td></tr>`).join('')}</tbody></table></div>`
        : empty('暂无任务','用户提交任务后，最新记录会显示在这里。')}
    </section>
    <section class="panel overview-services">
      <div class="panel-heading"><h2>服务配置</h2><a href="#settings" data-view="settings" class="text-button">系统设置 ${icon('next')}</a></div>
      <div class="service-status-list">${serviceRow('AI 模型','ai',services.ai,'已就绪')}${serviceRow('邮箱验证码','mail',services.email)}${serviceRow('短信验证码','phone',services.sms)}${serviceRow('在线支付','order',services.payment,'已开放')}</div>
      <div class="storage-strip"><div>文件存储 <b>${bytes(m.storageBytes)}</b></div><span>${storageName(services.storage)} · ${count(m.files)} 份原件</span></div>
      <a class="monitor-link" href="#monitoring" data-view="monitoring">${icon('pulse')}查看运行监控${icon('next')}</a>
    </section>
  </div>`;
}
