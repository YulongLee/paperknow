const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const numeric=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
const number=v=>numeric(v)?v.toLocaleString('zh-CN',{maximumFractionDigits:1}):'—';
const time=(v,full=false)=>new Date(v).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false,...(full?{year:'numeric'}:{})});
const metrics=[
 ['diskPercent','磁盘使用率','%','整台共享服务器',100,'blue'],['hostMemoryPercent','主机内存使用率','%','整台主机，按可用内存统计',100,'teal'],
 ['processMemoryMiB','本站进程内存','MiB','仅PaperKnow进程RSS',null,'violet'],['loadPerCore','主机每核心负载','','主机1分钟平均负载 / 核心数',null,'amber'],
 ['queue','排队任务','条','本站服务任务',null,'blue'],['running','执行中任务','条','本站服务任务',null,'teal'],
 ['p95Ms','接口响应P95','ms','各采样点对应此前5分钟的请求',null,'violet'],['errorPercent','接口5xx比例','%','各采样点对应此前5分钟的请求',100,'rose']
];

// The current reading comes from the latest snapshot, never an older non-null
// point or the maximum of a historical bucket.
const overviewSeries = [
  ['p95Ms', '接口响应 P95', ' ms', m => m.http?.p95Ms, ['http-latency']],
  ['errorPercent', '接口 5xx 错误率', '%', m => m.http?.errorPercent, ['http-errors']],
  ['hostMemoryPercent', '主机内存使用率', '%', m => m.host?.memoryUsedPercent, ['memory']],
  ['diskPercent', '磁盘使用率', '%', m => m.disk?.usedPercent, ['disk', 'disk-free']]
];
const reading = (v, unit) => numeric(v) && (unit !== '%' || v <= 100);
const formatted = (v, unit) => v.toLocaleString('zh-CN', {maximumFractionDigits: 2}) + unit;
const requestSeries = key => key === 'p95Ms' || key === 'errorPercent';

function sparkline(points, from, to, gap, key, label, unit) {
  const values = points.map(p => p[key]).filter(v => reading(v, unit));
  if (!values.length) return '<div class="telemetry-empty">暂无历史采样</div>';
  const low = Math.min(...values), high = Math.max(...values);
  const padding = Math.max((high - low) * .15, unit === '%' ? .5 : 1);
  const floor = Math.max(0, low - padding), ceiling = Math.min(unit === '%' ? 100 : Infinity, high + padding);
  const path = [];
  let previous;
  for (const point of points) {
    const value = point[key];
    if (!reading(value, unit)) { previous = undefined; continue; }
    const x = 2 + (point.timestamp - from) / (to - from) * 236;
    const y = 58 - (value - floor) / (ceiling - floor) * 52;
    // A round zero-length stroke makes an isolated measurement visible.
    const start = previous === undefined || point.timestamp - previous > gap;
    path.push(`${start ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)}${start ? 'h0' : ''}`);
    previous = point.timestamp;
  }
  const title = `${label}，最低 ${formatted(low, unit)}，最高 ${formatted(high, unit)}`;
  return `<svg class="telemetry-spark" role="img" viewBox="0 0 240 64" preserveAspectRatio="none" aria-label="${title}">
    <title>${title}</title>
    <path d="M2 6H238 M2 32H238 M2 58H238" stroke="currentColor" stroke-opacity=".18" stroke-dasharray="3 4" fill="none"/>
    <path d="${path.join(' ')}" vector-effect="non-scaling-stroke" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
  </svg>`;
}

export function overviewMonitoring(data) {
  const sampler = data?.sampler, latest = data?.latest, meta = data?.historyMeta;
  const alerts = Array.isArray(latest?.alerts) ? latest.alerts : [];
  const sampled = Date.parse(latest?.sampledAt);
  const to = Date.parse(meta?.to ?? latest?.sampledAt), from = to - 3600000;
  const interval = sampler?.intervalSeconds ?? meta?.intervalSeconds ?? data?.settings?.sampleIntervalSeconds;
  const gap = numeric(interval) && interval > 0 ? interval * 1500 : 0;
  const points = (Array.isArray(data?.history) ? data.history : [])
    .map(p => ({...p, timestamp: Date.parse(p?.at)}))
    .filter(p => p.timestamp >= from && p.timestamp <= to)
    .sort((a,b) => a.timestamp - b.timestamp);
  const state = typeof sampler?.enabled !== 'boolean' ? ['muted', '暂无监控数据']
    : !sampler.enabled ? ['muted', '采样已暂停']
    : sampler.lastErrorAt ? ['warn', '采样异常']
    : !latest?.metrics || !Number.isFinite(sampled) ? ['muted', '等待首次采样']
    : sampler.stale ? ['warn', '采样已过期']
    : null;
  const [tone, status] = state ?? (
    alerts.some(a => a?.severity === 'critical') ? ['critical', '有严重告警']
    : alerts.length ? ['warn', `${alerts.length} 项告警`]
    : !Array.isArray(latest.alerts) ? ['muted', '暂无告警数据']
    : !overviewSeries.some(([, , unit, read]) => reading(read(latest.metrics), unit)) ? ['muted', '暂无指标读数']
    : ['ok', '未触发告警']
  );
  const cards = overviewSeries.map(([key, label, unit, read, keys]) => {
    const value = read(latest?.metrics ?? {});
    const noRequests = requestSeries(key) && latest?.metrics?.http?.count === 0;
    const visible = !state && !noRequests && reading(value, unit);
    const active = alerts.filter(a => keys.includes(a?.key));
    const [level, hint] = state ? ['muted', '暂无当前读数']
      : active.some(a => a.severity === 'critical') ? ['critical', '严重告警']
      : active.length ? ['warn', '需关注']
      : !visible ? ['muted', noRequests ? '近 5 分钟暂无请求' : '暂无读数']
      : ['ok', requestSeries(key) ? '近 5 分钟' : '共享主机'];
    return `<article class="telemetry-card" data-metric="${key}" data-tone="${level}">
      <header><h3>${label}</h3><strong>${visible ? formatted(value, unit) : '—'}</strong></header>
      <small>${hint}</small>${sparkline(points, from, to, gap, key, label, unit)}
    </article>`;
  });
  const cadence = gap && sampler?.enabled ? ` · 每 ${number(interval)} 秒采样` : '';
  const sampleTime = Number.isFinite(sampled) ? `<time datetime="${new Date(sampled).toISOString()}">最近采样 ${time(sampled)}</time>` : '';
  return `<div class="telemetry-heading"><h2>运行监控</h2><span class="telemetry-state" data-tone="${tone}">${status}</span>
    <a class="text-button" href="#monitoring" data-view="monitoring">查看监控 <span aria-hidden="true">→</span></a></div>
    <div class="telemetry-meta"><span>最近 60 分钟${cadence}</span>${sampleTime}</div>
    <div class="telemetry-grid">${cards.join('')}</div>`;
}

function chart(history,meta,[key,label,unit,scope,fixedMax,tone]){
 const points=history.map(p=>({at:Date.parse(p.at),value:p[key]})).filter(p=>Number.isFinite(p.at));
 const from=Date.parse(meta.from),to=Date.parse(meta.to),valid=points.filter(p=>numeric(p.value)&&p.at>=from&&p.at<=to),rawLast=meta.latestMetrics?.[key],last=meta.latestMetrics?(rawLast&&numeric(rawLast.value)&&Number.isFinite(Date.parse(rawLast.at))?{at:Date.parse(rawLast.at),value:rawLast.value}:null):valid.at(-1),peak=valid.length?Math.max(...valid.map(p=>p.value)):null;
 const lastLabel=meta.aggregation==='max'&&!meta.latestMetrics?'最近时段峰值':'最近有效采样';
 const max=fixedMax??Math.max(1,peak??0)*1.15,width=561,height=160;
 const x=t=>(t-from)/Math.max(1,to-from)*width,y=v=>height-v/max*height,gap=Math.max(1,meta.intervalSeconds||60,meta.bucketSeconds||0)*2500;
 let path='',previous=null;
 for(const p of points){
  if(!numeric(p.value)||p.at<from||p.at>to){previous=null;continue;}
  path+=`${!previous||p.at-previous.at>gap?'M':'L'}${x(p.at).toFixed(2)} ${y(p.value).toFixed(2)} `;previous=p;
 }
 const title=label+(last?`，${lastLabel}${time(last.at)}：${number(last.value)}${unit}，时段峰值${number(peak)}${unit}`:'，该时段暂无有效采样');
 // Keep axis labels outside the SVG so narrowing a chart never shrinks the text.
 const ticks=[0,1,2,3,4];
 const graphic=valid.length?`<div class="monitor-plot">
  <div class="monitor-value-axis" aria-hidden="true">${ticks.map(i=>`<span>${esc(number(max*(4-i)/4))}</span>`).join('')}</div>
  <svg class="monitor-series-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="${esc(title)}">
   <title>${esc(title)}</title>
   ${ticks.map(i=>`<line x1="0" x2="${width}" y1="${height*i/4}" y2="${height*i/4}" class="monitor-grid-line"/>`).join('')}
   <path class="monitor-series-line" d="${path.trim()}"/>${valid.map(p=>`<circle class="monitor-series-point${valid.length===1?' is-single':''}" cx="${x(p.at).toFixed(2)}" cy="${y(p.value).toFixed(2)}" r="${valid.length===1?4:3}"><title>${esc(time(p.at,true)+' · '+number(p.value)+' '+unit+(meta.aggregation==='max'?'（该时间段峰值）':''))}</title></circle>`).join('')}</svg>
  <div class="monitor-time-axis" aria-hidden="true">${[0,.5,1].map(v=>`<span>${esc(time(from+(to-from)*v))}</span>`).join('')}</div>
 </div>`:`<div class="monitor-series-empty">${key==='p95Ms'||key==='errorPercent'?'该时段暂无有效请求采样':'该时段暂无有效采样'}<small>数据不足时保留空白，不按0填补。</small></div>`;
 return `<article class="monitor-series ${tone}" data-monitor-chart="${key}"><header><div><h3>${esc(label)}</h3><p>${esc(scope)}</p></div><div class="monitor-series-value"><strong>${last?esc(number(last.value)):'—'}</strong><span>${esc(unit)}</span></div></header>${graphic}<footer><span>${last?lastLabel+' '+esc(time(last.at)):'等待有效采样'}</span><span>时段峰值 ${esc(number(peak))}${peak===null?'':' '+esc(unit)}</span></footer></article>`;
}
export function monitoringCharts(data,{range=data.historyMeta?.range||'1h'}={}){
 const history=(data.history||[]).filter(p=>Number.isFinite(Date.parse(p.at))).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
 const latest=Date.parse(data.latest?.sampledAt),to=Number.isFinite(latest)?latest:Date.now(),duration=({'1h':3600000,'6h':21600000,'24h':86400000})[range]||3600000;
 const meta={range,from:new Date(to-duration).toISOString(),to:new Date(to).toISOString(),sampleCount:history.length,intervalSeconds:data.settings?.sampleIntervalSeconds||60,aggregation:'none',...data.historyMeta};
 const start=Date.parse(meta.from),end=Date.parse(meta.to);if(!Number.isFinite(start)||!Number.isFinite(end)||start>=end)throw Error('监控历史时间范围无效');
 const rows=history.filter(p=>Date.parse(p.at)>=start&&Date.parse(p.at)<=end);
 return `<section class="panel monitor-history" aria-labelledby="monitor-history-title"><div class="panel-heading"><div><h2 id="monitor-history-title">历史运行趋势</h2><p>北京时间 ${esc(time(start,true))} — ${esc(time(end,true))}</p></div><div class="monitor-range" role="group" aria-label="监控时间范围">${[['1h','近1小时'],['6h','近6小时'],['24h','近24小时']].map(([key,label])=>`<button class="button" type="button" data-monitor-range="${key}" aria-pressed="${key===range}">${label}</button>`).join('')}<span id="monitor-history-loading" class="monitor-note" role="status" hidden>正在更新曲线…</span></div></div><div class="monitor-history-note"><span>${esc(number(meta.sampleCount))} 个采样 · ${esc(number(rows.length))} 个展示点</span><span>${meta.aggregation==='max'?'按时间段展示各指标峰值；接口P95不代表整个时段的总体P95。':'展示实际采样值；缺失读数和采样中断保留空缺。'}</span>${meta.invalidSamples?`<span>有 ${esc(number(meta.invalidSamples))} 条异常历史记录未绘制。</span>`:''}</div><div class="monitor-series-grid">${metrics.map(metric=>chart(rows,meta,metric)).join('')}</div><details class="monitor-data"><summary>查看图表采样值</summary><div class="table-scroll"><table class="data-table"><caption class="visually-hidden">图表采样值；${meta.aggregation==='max'?'降采样点为对应时间段各指标峰值':'实际采样'}</caption><thead><tr><th>北京时间</th>${metrics.map(m=>`<th>${esc(m[1])}${m[2]?'（'+esc(m[2])+'）':''}</th>`).join('')}</tr></thead><tbody>${rows.map(p=>`<tr><td>${esc(time(p.at,true))}</td>${metrics.map(([key])=>`<td>${esc(number(p[key]))}</td>`).join('')}</tr>`).join('')||'<tr><td colspan="9">该时段没有采样记录</td></tr>'}</tbody></table></div></details></section>`;
}
