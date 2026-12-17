import { revenueMoney, revenueOverview } from './admin-revenue.mjs';
import { adminTaskLabel } from './admin-task-model.mjs';

const valid = n => Number.isSafeInteger(n) && n >= 0;
const trends = { amountCents: '实收金额', orders: '支付订单', activity: '用户与任务' };
const seriesNames = { jobs: '新建任务', users: '新增用户', orders: '支付订单', amountCents: '实收金额' };

export function initialTrend(data) {
  return Array.isArray(data.revenue?.daily) && data.revenue.daily.some(row => row.amountCents > 0) ? 'amountCents' : 'activity';
}

function tickSize(max) {
  const raw = Math.max(1, max / 4);
  const scale = 10 ** Math.floor(Math.log10(raw));
  return scale * [1, 2, 2.5, 5, 10].find(n => n * scale >= raw && Number.isInteger(n * scale));
}

function comparison(now, previous) {
  if (!valid(now) || !valid(previous)) return '';
  if (previous === now) return '<small>与上期持平</small>';
  if (!previous) return '<small>上期为 0</small>';
  const percent = Math.abs(now - previous) / previous * 100;
  const amount = percent < 0.1 ? '不足 0.1' : percent.toLocaleString('zh-CN',{maximumFractionDigits:1});
  return `<small>较上期 <em class="${now>previous?'rise':'fall'}">${now>previous?'↑':'↓'} ${amount}%</em></small>`;
}

// Intervals containing missing samples stay open. An actual zero touches the baseline.
function line(rows, key, x, y) {
  const segments = [];
  for (const [i, row] of rows.entries()) {
    if (!valid(row[key])) continue;
    if (!valid(rows[i - 1]?.[key])) segments.push({start:x(i), points:[]});
    const segment = segments.at(-1);
    segment.points.push(x(i)+','+y(row[key]));
    segment.end = x(i);
  }
  return segments.map(({start,end,points}) => `
    <polygon points="${start},100 ${points.join(' ')} ${end},100" fill="url(#area-${key})"/>
    <polyline points="${points.join(' ')}" fill="none" stroke="var(--${key})" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"/>`).join('');
}

export function activityChart(data, range, metric, {esc,count}) {
  const isActivity = metric === 'activity', money = metric === 'amountCents';
  const group = isActivity ? data : data.revenue;
  const days = Array.isArray(group?.daily) ? group.daily.slice(-range) : [];
  const keys = isActivity ? ['jobs','users'] : [metric];
  const format = n => valid(n) ? (money ? revenueMoney(n) : count(n)) : '—';
  const rows = days.map(day => ({
    ...day, label:esc(String(day.date).slice(5,10).replace('-','/')),
    description:esc(day.date+'：'+(isActivity ? '新增用户 '+format(day.users)+'，任务 '+format(day.jobs) : seriesNames[metric]+' '+format(day[metric])))
  }));
  const total = key => rows.length && rows.every(row=>valid(row[key])) ? rows.reduce((n,row)=>n+row[key],0) : null;
  const values = rows.flatMap(r=>keys.map(k=>r[k])).filter(valid);
  const max = Math.max(0,...values);
  const step = tickSize(max);
  const x = i => rows.length===1 ? 50 : 100*i/(rows.length-1);
  const y = v => 100-v*25/step;
  const axis = i => money ? (step*i/100).toLocaleString('zh-CN',{maximumFractionDigits:2}) : count(step*i);
  const labelCount = Math.min(7,rows.length);
  const labels = Array.from({length:labelCount},(_,i)=>Math.round(i*(rows.length-1)/Math.max(1,labelCount-1)));
  const summary = keys.map(key => {
    const sum=total(key);
    return `<span class="trend-total" style="--series:var(--${key})">${isActivity ? seriesNames[key]+' ' : ''}<b>${format(sum)}</b>${rows.length===range ? comparison(sum,group.previous?.[key]) : ''}</span>`;
  }).join('');
  const point = (row,key) => valid(row[key]) ? `<i style="top:${y(row[key])}%;--series:var(--${key})"></i>` : '';
  const plot = `<div class="activity-plot" role="img" aria-label="${rows.map(r=>r.description).join('；')}">
    ${[4,3,2,1,0].map(i=>`<span class="activity-gridline" style="top:${100-i*25}%"><span>${axis(i)}</span></span>`).join('')}
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      <defs>${keys.map(key=>`<linearGradient id="area-${key}" x1="0" x2="0" y1="0" y2="1"><stop stop-color="var(--${key})" stop-opacity=".32"/><stop offset="1" stop-color="var(--${key})" stop-opacity=".015"/></linearGradient>`).join('')}</defs>
      ${keys.map(key=>line(rows,key,x,y)).join('')}
    </svg>
    ${rows.map((row,i)=>`<div class="activity-point" style="left:${x(i)}%">
      ${keys.map(key=>point(row,key)).join('')}
      ${labels.includes(i)?`<span class="axis-date ${labels.indexOf(i) % 3===0?'major':''}">${row.label}</span>`:''}
    </div>`).join('')}
  </div>
  <div class="activity-targets" role="group" aria-label="按日查看数据">
    ${rows.map((row,i)=>`<button type="button" class="day-target" style="left:${x(i)}%;width:${100/Math.max(1,rows.length-1)}%" data-side="${x(i)<35?'start':x(i)>65?'end':'middle'}" aria-label="${row.description}" tabindex="${i===rows.length-1?0:-1}">
      ${keys.map(key=>point(row,key)).join('')}<span class="day-info"><b>${row.label}</b>${keys.map(k=>seriesNames[k]+'　'+format(row[k])).join('<br>')}</span>
    </button>`).join('')}
  </div>`;
  return `<div class="panel-heading"><h2>运营趋势</h2>
    <div class="period-selector" role="group" aria-label="趋势时间范围">${[7,30,90].map(n=>`<button type="button" data-days="${n}" aria-label="近 ${n} 天" aria-pressed="${range===n}">${n} 天</button>`).join('')}</div></div>
    <div class="trend-controls">
      <select aria-label="趋势指标" id="trend-metric">${Object.entries(trends).map(([k,v])=>`<option value="${k}"${metric===k?' selected':''}>${v}</option>`).join('')}</select>
      <div class="activity-legend${isActivity?' dual':''}" aria-live="polite">${summary}</div>
    </div>
    <div class="activity-body" style="--ticks:${axis(4).length}">${values.length ? plot : '<div class="activity-empty">暂无趋势数据</div>'}</div>
    <footer class="trend-dates"><span>${rows.length?esc(rows[0].date+' 至 '+rows.at(-1).date):''}</span><span>北京时间 · 含今日</span></footer>`;
}

export function overviewPage(data, range, ui, metric=initialTrend(data)) {
  const {count, icon, serviceRow, storageName, bytes, esc, badge, date, empty} = ui;
  const m = data.metrics || {}, services = data.services || {};
  const today = data.daily?.at(-1), paid = data.revenue?.totals?.today;
  const submitted = row => `<time title="${esc(date(row.created_at))}">${esc(date(row.created_at).replace(/^\d{4}\//,''))}</time>`;
  const recent = Array.isArray(data.recentJobs) ? data.recentJobs.slice(0,6) : [];
  const cards = [
    ['今日实收', revenueMoney(paid?.amountCents), 'revenue', `支付成功 <b>${count(paid?.orders)}</b> 笔`, 'wallet'],
    ['累计用户', count(m.users), 'users', `今日新增 <b>${count(today?.users)}</b>`, 'users'],
    ['累计任务', count(m.jobs), 'jobs', `今日新建 <b>${count(today?.jobs)}</b>`, 'task'],
    ['未解决反馈', count(m.feedbackOpen), 'feedback', '待处理与处理中', 'message']
  ];
  const queues = [['等待执行','waiting',m.queued,'jobs','clock'],['执行或取消中','active',m.running,'jobs','pulse'],['未解决反馈','unresolved',m.feedbackOpen,'feedback','message']];
  const actions = `<div class="task-queues"><h3>任务与反馈</h3>${queues.map(([label,filter,value,view,glyph])=>
    `<a href="#${view}" data-view="${view}" data-filter="${filter}" class="${filter==='unresolved'&&value>0?'needs-reply':''}">${icon(glyph)}${label}<b>${count(value)}</b>${icon('next')}</a>`).join('')}</div>`;
  return `<div class="metrics-grid">
    ${cards.map(([label,value,view,hint,glyph])=>`<a class="panel metric-card${view==='feedback'&&m.feedbackOpen>0?' needs-reply':''}" href="#${view}" data-view="${view}" data-filter="${view==='feedback'?'unresolved':''}"${view==='revenue'?' data-revenue-range="today"':''}>
      <div class="metric-top">${icon(glyph)}${label}${icon('next')}</div>
      <strong class="metric-number">${value}</strong><div class="metric-foot">${hint}</div>
    </a>`).join('')}
  </div>
  <div class="dashboard-grid">
    <section class="panel activity-panel">${activityChart(data,range,metric,ui)}</section>
    <section class="panel revenue-overview">${revenueOverview(data.revenue)}${actions}</section>
    <section class="panel overview-telemetry" aria-label="运行监控" aria-busy="true"><div class="telemetry-pending">正在读取运行监控…</div></section>
    <section class="panel recent-tasks">
      <div class="panel-heading"><h2>最近任务</h2><a href="#jobs" data-view="jobs" data-filter="" class="text-button">全部任务 ${icon('next')}</a></div>
      <div class="task-counts"><a href="#jobs" data-view="jobs" data-filter="completed">累计完成 <b>${count(m.completed)}</b></a><a href="#jobs" data-view="jobs" data-filter="failed">累计失败 <b>${count(m.failed)}</b></a><a href="#results" data-view="results" data-filter="">研究成果 <b>${count(m.results)}</b></a></div>
      ${recent.length ? `<div class="table-scroll"><table class="data-table"><thead><tr><th>任务</th><th>用户</th><th>状态</th><th>提交时间</th></tr></thead>
      <tbody>${recent.map(row => `<tr><td><a class="task-link" href="#jobs" data-view="jobs" data-filter="" data-job="${esc(row.id)}">${esc(adminTaskLabel(row))}</a><span class="mobile-submitted">${submitted(row)}</span></td>
        <td><div class="recent-name">${esc(row.user_name || row.user_email || row.user_phone || '未填写昵称')}</div></td>
        <td>${badge(row.status)}</td><td>${submitted(row)}</td></tr>`).join('')}</tbody></table></div>`
        : empty('暂无任务','用户提交任务后，最新记录会显示在这里。')}
    </section>
    <section class="panel overview-services">
      <div class="panel-heading"><h2>服务配置</h2><a href="#settings" data-view="settings" class="text-button">系统设置 ${icon('next')}</a></div>
      <div class="service-status-list">${serviceRow('AI 模型','ai',services.ai,'已就绪')}${serviceRow('邮箱验证码','mail',services.email)}${serviceRow('短信验证码','phone',services.sms)}${serviceRow('在线支付','order',services.payment,'已开放')}</div>
      <div class="storage-strip"><div>研究项目 <b>${count(m.projects)}</b></div><div>文件存储 <b>${bytes(m.storageBytes)}</b></div><span>${storageName(services.storage)} · ${count(m.files)} 份原件</span></div>
    </section>
  </div>`;
}
