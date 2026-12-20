// Offline filter for the public site's Nginx combined stream. Never echo input.
import {readFile} from 'node:fs/promises';

const usage = 'node scripts/search-access-summary.mjs [--from YYYY-MM-DD] [--to YYYY-MM-DD] < access.log';
const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const combined = /^\S+ \S+ \S+ \[(\d{2})\/([A-Z][a-z]{2})\/(\d{4}):\d{2}:\d{2}:\d{2} [+-]\d{4}\] "(GET|HEAD) (\/[^ ?"#]*)(?:\?[^ "]*)? HTTP\/[123](?:\.\d)?" ([1-5]\d{2}) \d+ "([^"]*)" "([^"]*)"\r?$/;
const baiduSearch = /^https?:\/\/(?:(?:www|m|wap)\.)?baidu\.com(?:\/(?:s|from)?(?:[?#].*)?)?$/i;
const googleSearch = /^https?:\/\/(?:www\.)?google\.(?:com|com\.hk|cn|com\.tw|co\.jp|co\.uk|com\.sg)(?:\/(?:search)?(?:[?#].*)?)?$/i;

async function publicPaths() {
  const {pages} = JSON.parse(await readFile(new URL('../dist/public-pages.json', import.meta.url), 'utf8'));
  const paths = new Set(['/', '/robots.txt', '/sitemap.xml']);
  for (const {slug, file} of pages) {
    if (/^\/(?:[a-z0-9-]+\/)+$/.test(slug) && file === slug.slice(1) + 'index.html') paths.add(slug);
  }
  // Do not infer a public route from arbitrary files in a directory or from request text.
  for (const name of [
    'paper-outline.txt', 'reading-time.csv', 'comparison-paper.txt', 'comparison-reference.txt',
    'comparison-result.json', 'research-data.csv', 'research-chart.svg', 'README.txt',
    'classroom-template.docx', 'classroom-draft.docx', 'classroom-formatted.docx', 'classroom-defense.pptx',
  ]) paths.add('/samples/' + name);
  return new Map([...paths].map(path => [path, path]));
}

function validDay(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(value);
  return Number.isFinite(day.getTime()) && day.toISOString().slice(0, 10) === value;
}

function range(args) {
  const options = {};
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i], value = args[i + 1];
    if (!['--from', '--to'].includes(key) || options[key] || !validDay(value)) return null;
    options[key] = value;
  }
  const from = options['--from'] || '0000-01-01', to = options['--to'] || '9999-12-31';
  return from <= to ? {from, to} : null;
}

// A damaged file with no line breaks must not fill memory or expose a suffix as a new request.
async function* logLines(input) {
  const maxLength = 16384;
  let pending = '', skipping = false;
  input.setEncoding('utf8');
  for await (const chunk of input) {
    let start = 0;
    while (start < chunk.length) {
      const newline = chunk.indexOf('\n', start);
      const end = newline < 0 ? chunk.length : newline;
      if (pending.length + end - start > maxLength) skipping = true;
      if (!skipping) pending += chunk.slice(start, end);
      if (newline < 0) break;
      if (!skipping && pending) yield pending;
      pending = '';
      skipping = false;
      start = newline + 1;
    }
  }
  if (!skipping && pending) yield pending;
}

async function summarize({from, to}) {
  const paths = await publicPaths(), rows = new Map(), days = new Set();
  for await (const line of logLines(process.stdin)) {
    const match = combined.exec(line);
    if (!match) continue;
    const [, dd, mon, yyyy, method, requestPath, status, referrer, agent] = match;
    const path = paths.get(requestPath);
    if (!path) continue;
    const day = yyyy + '-' + String(months.indexOf(mon) + 1).padStart(2, '0') + '-' + dd;
    if (day < from || day > to || !validDay(day)) continue;
    const crawler = /\bBaiduspider\b/i.test(agent) ? 'baiduspider' : /\bGooglebot\b/i.test(agent) ? 'googlebot' : '';
    const ordinaryGet = method === 'GET' && status === '200' && !crawler && !/bot|spider|crawler|curl\/|wget\//i.test(agent);
    const baidu = ordinaryGet && baiduSearch.test(referrer);
    const google = ordinaryGet && googleSearch.test(referrer);
    const sample = ordinaryGet && path.startsWith('/samples/');
    if (!crawler && !baidu && !google && !sample) continue;
    if (days.add(day).size > 180) throw new RangeError();
    const key = day + path;
    const row = rows.get(key) || {day, path, baiduspider: {}, googlebot: {}, baiduReferrer200: 0, googleReferrer200: 0, sampleGet200: 0};
    if (crawler) row[crawler][status] = (row[crawler][status] || 0) + 1;
    if (baidu) row.baiduReferrer200++;
    if (google) row.googleReferrer200++;
    if (sample) row.sampleGet200++;
    rows.set(key, row);
  }
  return [...rows.keys()].sort().map(key => rows.get(key));
}

const options = range(process.argv.slice(2));
if (process.argv.length === 3 && process.argv[2] === '--help') {
  console.log(usage);
} else if (!options || process.stdin.isTTY) {
  console.error(usage);
  process.exitCode = 2;
} else {
  try {
    const rows = await summarize(options);
    console.log(JSON.stringify({rows}, null, 2));
  } catch (error) {
    console.error(error instanceof RangeError ? '请用 --from 和 --to 将汇总窗口缩至 180 天以内。' : '无法读取公开页面清单或日志流。');
    process.exitCode = 1;
  }
}
