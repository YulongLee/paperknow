import test, {before,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import {JSDOM} from 'jsdom';
import {createHash} from 'node:crypto';
import {buildPublicSite} from '../scripts/build-public-site.mjs';
import {createServer} from '../server.mjs';
import {publicKeywordTargets,keywordFeaturePages,keywordGuidePages} from '../src/public-keyword-content.mjs';

const origin='https://paperknow.cn';

test('Baidu ownership verification serves the unmodified official file publicly without redirecting to login',async()=>{
  const path='/baidu_verify_codeva-eQCVhZBbl9.html';
  const response=await get(path);
  assert.equal(response.status,200);
  assert.equal(response.headers.get('location'),null);
  assert.match(response.headers.get('content-type'),/^text\/html\b/);
  const bytes=Buffer.from(await response.arrayBuffer());
  assert.equal(bytes.length,32);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),'05a18a2c22840ef527a9ab79e44f48b4274fca99674828f6b71982435e8b7b74');
  assert.ok(!manifest.pages.some(page=>page.slug.includes('baidu_verify')),'verification is not a keyword landing page');
  const head=await get(path,'HEAD');
  assert.equal(head.status,200);
  assert.equal(await head.text(),'');
});
const pageUpdateDates=new Map([
  ['/','2026-12-25'],
  ...['/features/','/guides/','/features/ai-writing/','/features/format/',
    '/features/ai-detection/','/features/pdf-translation/','/guides/paper-outline/',
    '/guides/docx-format/','/guides/research-ppt/','/features/ppt/','/guides/material-comparison/'].map(slug=>[slug,'2026-12-20']),
  ...['reduce-ai','reduce-similarity'].map(name=>['/features/'+name+'/','2026-12-16']),
  ...['ai-reading','similarity-check','research-tools',
      'citation-format','questionnaire','data-analysis','formula-editor'
    ].map(name=>'/features/'+name+'/').map(slug=>[slug,'2026-12-12']),
  ['/terms/','2026-11-14'],
]);
const expectedModifiedAt=slug=>pageUpdateDates.get(slug)??'2026-11-04';
const features={
  'ai-writing':'writing','ai-reading':'literature','reduce-similarity':'reduce',
  'reduce-ai':'aigc','similarity-check':'detection','ppt':'ppt',
  'format':'format','research-tools':'research',
  'undergraduate-thesis':'writing','masters-thesis':'writing','proposal':'writing',
  'literature-review':'writing','journal-writing':'writing','paper-revision':'writing',
  'ai-detection':'detection','pdf-translation':'literature','citation-format':'literature',
  'questionnaire':'writing','data-analysis':'writing','formula-editor':'research',
};
const topicRoutes={
 'ai-detection':['论文AI率检测','category/detection?view=ai','similarity-check'],
 'pdf-translation':['PDF论文翻译','category/literature?view=library','ai-reading'],
 'citation-format':['参考文献格式转换','category/literature?view=search','ai-reading'],
 'questionnaire':['AI问卷生成','tool/questionnaire','ai-writing'],
 'data-analysis':['论文数据分析','tool/analysis','ai-writing'],
 'formula-editor':['在线公式编辑器','category/research?mode=formula','research-tools'],
};
const guides=['paper-outline','material-comparison','docx-format','research-ppt','research-charts','ai-writing-vs-ghostwriting','paper-writing-cost'];
const directTools={'ai-writing':'writing','undergraduate-thesis':'writing','masters-thesis':'writing','proposal':'proposal','literature-review':'summary','journal-writing':'article','paper-revision':'writing'};
const information=['about','help','privacy','terms','status','contact'];
const expectedSlugs=[
  '/features/',...Object.keys(features).map(name=>`/features/${name}/`),
  '/guides/',...guides.map(name=>`/guides/${name}/`),
  ...information.map(name=>`/${name}/`),
];
let directory,output,manifest,pages,app,base;

before(async()=>{
  directory=await mkdtemp(join(tmpdir(),'pk-public-seo-'));
  output=join(directory,'public');
  await buildPublicSite({outDir:output});
  manifest=JSON.parse(await readFile(join(output,'public-pages.json'),'utf8'));
  pages=new Map(await Promise.all([
    ['/', 'index.html'],...manifest.pages.map(page=>[page.slug,page.file]),
  ].map(async([slug,file])=>{
    const html=await readFile(join(output,file),'utf8');
    return [slug,{html,document:new JSDOM(html,{url:origin+slug}).window.document}];
  })));
  app=createServer({dbPath:join(directory,'seo.sqlite'),config:{}});
  await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  base=`http://127.0.0.1:${app.server.address().port}`;
});

after(async()=>{
  if(app)await app.close();
  if(directory)await rm(directory,{recursive:true,force:true});
});

const get=(path,method='GET')=>fetch(base+path,{method,redirect:'manual'});
const meta=(document,name,attribute='name')=>document.querySelector(`meta[${attribute}="${name}"]`)?.content;
function structuredNodes(value){
  if(!value||typeof value!=='object')return [];
  return [value,...Object.values(value).flatMap(item=>Array.isArray(item)?item.flatMap(structuredNodes):structuredNodes(item))];
}

test('public build publishes the complete finite route manifest with real output files',async()=>{
  assert.deepEqual(manifest.pages.map(page=>page.slug).sort(),expectedSlugs.toSorted());
  assert.equal(new Set(manifest.pages.map(page=>page.file)).size,manifest.pages.length);
  for(const page of manifest.pages){
    assert.equal(page.modifiedAt,expectedModifiedAt(page.slug),page.slug);
    const file=resolve(output,page.file);
    assert.ok(file.startsWith(resolve(output)+sep),`manifest file must stay in output: ${page.file}`);
    assert.equal((await stat(file)).isFile(),true,page.file);
    assert.match(page.slug,/^\/[a-z0-9-/]+\/$/);
  }
});

test('every public page exposes its own readable title, description, H1 and canonical in initial HTML',()=>{
  const titles=new Set(),descriptions=new Set();
  for(const [slug,{html,document}] of pages){
    assert.equal(document.documentElement.lang,'zh-CN',slug);
    assert.equal(document.querySelectorAll('#header-start').length,1,`header CTA survives public rendering: ${slug}`);
    assert.equal(document.querySelectorAll('#main-nav .tools-menu, #main-nav a[href="#capabilities"]').length,slug==='/'?2:0,`homepage-only controls on ${slug}`);
    assert.equal(document.querySelectorAll('#main-nav a[data-research-category]').length,8,`direct tool navigation on ${slug}`);
    assert.doesNotMatch(html,/id="header-start"=/,`service-only attributes are removed as a whole: ${slug}`);
    const title=document.title.trim(),description=meta(document,'description')?.trim();
    assert.ok(title.includes('PaperKnow'),slug);
    assert.ok(title.length>=12,`specific title: ${slug}`);
    assert.ok(description?.length>=30,`useful description: ${slug}`);
    assert.equal(document.querySelectorAll('h1').length,1,slug);
    assert.ok(document.querySelector('h1').textContent.trim().length>=4,slug);
    assert.equal(document.querySelectorAll('link[rel="canonical"]').length,1,slug);
    assert.equal(document.querySelector('link[rel="canonical"]').href,origin+slug,slug);
    assert.doesNotMatch(meta(document,'robots')||'',/\bnoindex\b/i,slug);
    assert.ok(document.querySelector('main')?.textContent.replace(/\s/g,'').length>=150,`substantive initial HTML: ${slug}`);
    assert.ok(!/千万学生及科研工作者的共同选择|由\s*OneShowAILab\s*出品/.test(html),`unsupported scale claim or removed maker credit: ${slug}`);
    titles.add(title);descriptions.add(description);
  }
  assert.equal(titles.size,pages.size,'page titles should identify distinct pages');
  assert.equal(descriptions.size,pages.size,'descriptions should identify distinct pages');
});

test('share metadata and structured data agree with canonical URLs without fabricated commercial claims',()=>{
  for(const [slug,{document}] of pages){
    assert.equal(meta(document,'og:url','property'),origin+slug,slug);
    assert.equal(meta(document,'og:title','property'),document.title,slug);
    assert.equal(meta(document,'og:description','property'),meta(document,'description'),slug);
    assert.equal(meta(document,'og:image','property'),origin+'/brand/paperknow-share.png',slug);
    assert.equal(meta(document,'twitter:card'),'summary_large_image',slug);
    assert.equal(meta(document,'twitter:image'),origin+'/brand/paperknow-share.png',slug);
    const scripts=[...document.querySelectorAll('script[type="application/ld+json"]')];
    assert.ok(scripts.length>=1,slug);
    const data=scripts.map(script=>JSON.parse(script.textContent));
    const nodes=data.flatMap(structuredNodes);
    assert.ok(nodes.some(node=>node['@context']==='https://schema.org'),slug);
    assert.ok(nodes.some(node=>node.url===origin+slug||node['@id']===origin+slug+'#webpage'),`structured page identity: ${slug}`);
    for(const node of nodes){
      const types=Array.isArray(node['@type'])?node['@type']:[node['@type']];
      assert.ok(!types.some(type=>['Offer','AggregateRating','Review','SearchAction','FAQPage','HowTo'].includes(type)),`unsubstantiated schema: ${slug}`);
    }
  }
});

test('homepage metadata describes shipped research workflows and keeps its own modification date',()=>{
  const {document}=pages.get('/'),description=meta(document,'description');
  assert.equal(document.title,'PaperKnow 科研助手｜AI 论文写作与文献研读');
  for(const capability of ['10 类','PDF','翻译','报告定向优化','论文检测','PPT','DOCX','云端管理','科研绘图','公式'])assert.ok(description.includes(capability),capability);
  assert.doesNotMatch(description,/待接入|尚未开放|在线 AI 与检索能力以实际开放状态为准/);
  const data=JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent)['@graph'];
  assert.equal(data.find(node=>node['@type']==='WebPage').dateModified,expectedModifiedAt('/'));
  assert.match(data.find(node=>node['@type']==='WebApplication').description,/毕业论文五步确认与分章生成/);
  assert.equal(pages.get('/privacy/').document.querySelector('.public-updated').textContent.includes(expectedModifiedAt('/privacy/')),true);
  assert.equal(pages.get('/terms/').document.querySelector('.public-updated').textContent.includes(expectedModifiedAt('/terms/')),true);
});

test('service terms distinguish voluntary renewal from task usage and identify open-source resources',()=>{
  const text=pages.get('/terms/').document.body.textContent;
  assert.match(text,/不自动续费/);
  assert.match(text,/未主动确认购买时从微信或支付宝自动扣款/);
  assert.match(text,/任务优先抵扣有效会员次数/);
  assert.match(text,/需要退款、开票或对账时/);
  assert.match(text,/第三方开源 Skill/);
  assert.match(text,/不影响依法应承担的责任/);
});

test('all feature pages connect to the correct existing tool and useful public documentation',()=>{
  for(const [name,category] of Object.entries(features)){
    const slug=`/features/${name}/`,{document}=pages.get(slug);
    const links=[...document.querySelectorAll('a[href]')].map(link=>link.getAttribute('href'));
    const route=topicRoutes[name]?.[1]??(directTools[name]?'tool/'+directTools[name]:'category/'+category);
    assert.equal(document.querySelector('.public-actions a').getAttribute('href'),'/workspace.html#'+route,slug);
    assert.ok(links.includes('/status/'),`current scope is discoverable: ${slug}`);
    assert.ok(links.includes('/privacy/'),`data policy is discoverable: ${slug}`);
    assert.ok(links.some(link=>link.startsWith('/guides/')),`next-step guide: ${slug}`);
  }
  const reachable=new Set(['/']),queue=['/'];
  for(const current of queue){
    const {document}=pages.get(current);
    for(const link of document.querySelectorAll('a[href]')){
      const url=new URL(link.getAttribute('href'),origin);
      if(url.origin===origin&&pages.has(url.pathname)&&!reachable.has(url.pathname)){
        reachable.add(url.pathname);queue.push(url.pathname);
      }
    }
  }
  assert.deepEqual([...reachable].sort(),[...pages.keys()].sort(),'no published page should be sitemap-only');
});

test('new search topics have accessible examples and relevant inbound links in plain HTML',async()=>{
 for(const [name,[term,route,parent]] of Object.entries(topicRoutes)){
   const slug='/features/'+name+'/';
   const {document}=pages.get(slug);
   for(const text of [document.title,document.querySelector('h1').textContent])assert.ok(text.replace(/\s/g,'').includes(term),text);
   assert.ok(document.querySelectorAll('.public-article section[id^="section-"]').length>=4,slug);
   assert.ok(document.querySelectorAll('.public-article tbody tr').length>=2,slug);
   assert.ok(document.querySelectorAll('.public-faq details').length>=2,slug);
   for(const source of ['/features/','/features/'+parent+'/']){
     assert.ok(pages.get(source).document.querySelector('main a[href="'+slug+'"]'),source+' -> '+slug);
   }
   assert.equal(document.querySelector('.public-actions a').getAttribute('href'),'/workspace.html#'+route);
   const response=await get(slug.slice(0,-1)+'?ref=organic');
   assert.equal(response.status,308);assert.equal(response.headers.get('location'),slug+'?ref=organic');
 }
 const example=await get('/samples/reading-time.csv');
 assert.equal(example.status,200);
 assert.deepEqual((await example.text()).trim().split(/\r?\n/).slice(1),['A,20','B,30','C,40','D,NA']);
});

test('Google ownership meta stays in the public homepage head across builds and is not copied into feature pages',async()=>{
 const selector='meta[name="google-site-verification"]';
 const {document}=pages.get('/');
 assert.equal(document.head.querySelectorAll(selector).length,1);
 const tag=document.head.querySelector(selector);
 assert.match(tag.content,/^[A-Za-z0-9_-]{43}$/);
 const home=await get('/');
 assert.equal(home.status,200);
 assert.ok((await home.text()).includes('name="google-site-verification" content="'+tag.content+'"'));
 for(const [slug,entry] of pages)if(slug!=='/')assert.equal(entry.document.querySelector(selector),null,slug);
});

test('Google and Baidu get the same indexable content, structured dates and breadcrumb destinations',async()=>{
 for(const [slug,{document}] of pages){
  const graph=JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent)['@graph'];
  const page=graph.find(n=>n['@type']==='WebPage');
  assert.equal(page.dateModified,expectedModifiedAt(slug));
  if(slug!=='/'){
   const crumbs=graph.find(n=>n['@id']===page.breadcrumb['@id']);
   assert.equal(crumbs.itemListElement.at(-1).item,page.url);
   for(const c of crumbs.itemListElement)assert.ok(pages.has(new URL(c.item).pathname));
  }
  const rendered=[];
  for(const agent of ['Googlebot','Baiduspider']){
   const response=await fetch(base+slug,{headers:{'User-Agent':agent},redirect:'manual'});
   assert.equal(response.status,200,slug);
   assert.doesNotMatch(response.headers.get('x-robots-tag')??'',/noindex/i);
   rendered.push(await response.text());
  }
  assert.equal(rendered[0],rendered[1],slug);
  assert.ok(rendered[0].includes('<title>'+document.title+'</title>'),slug);
 }
});

test('sitemap lists only real canonical public pages and records actual publication dates',async()=>{
  const xml=await readFile(join(output,'sitemap.xml'),'utf8');
  const document=new JSDOM(xml,{contentType:'application/xml'}).window.document;
  assert.equal(document.documentElement.localName,'urlset');
  assert.equal(document.documentElement.namespaceURI,'http://www.sitemaps.org/schemas/sitemap/0.9');
  const entries=[...document.querySelectorAll('url')];
  const locations=entries.map(entry=>entry.querySelector('loc')?.textContent);
  assert.equal(new Set(locations).size,locations.length);
  assert.deepEqual(locations.toSorted(),[...pages.keys()].map(slug=>origin+slug).toSorted());
  for(const entry of entries){
    const url=new URL(entry.querySelector('loc').textContent);
    assert.equal(url.search,'');assert.equal(url.hash,'');
    assert.doesNotMatch(url.pathname,/workspace|auth|admin|service\.html|precheck|private|preview/);
    assert.equal(entry.querySelector('lastmod')?.textContent,expectedModifiedAt(url.pathname));
  }
});

test('robots declares the sitemap without blocking public content or resources needed to read noindex',async()=>{
  const robots=await readFile(join(output,'robots.txt'),'utf8');
  assert.match(robots,/^User-agent:\s*\*\s*$/im);
  assert.match(robots,/^Sitemap:\s*https:\/\/paperknow\.cn\/sitemap\.xml\s*$/im);
  const blocked=robots.split(/\r?\n/).flatMap(line=>{
    const match=line.match(/^Disallow:\s*(\S+)/i);return match?[match[1]]:[];
  });
  for(const path of blocked){
    assert.notEqual(path,'/','public site cannot be blocked');
    assert.doesNotMatch(path,/features|guides|\.css|\.js|brand|workspace|auth\.html/);
  }
});

test('published public routes support direct GET, HEAD and query-bearing visits',async()=>{
  for(const slug of pages.keys()){
    const response=await get(slug+'?utm_source=seo-check');
    assert.equal(response.status,200,slug);
    assert.match(response.headers.get('content-type')||'',/^text\/html\b/);
    assert.doesNotMatch(response.headers.get('x-robots-tag')||'',/\bnoindex\b/i,slug);
    const document=new JSDOM(await response.text()).window.document;
    assert.equal(document.querySelector('link[rel="canonical"]')?.href,origin+slug,slug);
    const head=await get(slug,'HEAD');
    assert.equal(head.status,200,slug);
    assert.equal(await head.text(),'');
  }
});

test('canonical aliases redirect permanently while preserving query parameters',async()=>{
  const query='?utm_source=seo-check&next=%2Fworkspace.html%23category%2Fwriting';
  for(const slug of expectedSlugs){
    for(const alias of [slug.slice(0,-1),slug+'index.html']){
      const response=await get(alias+query);
      assert.equal(response.status,308,alias);
      assert.equal(response.headers.get('location'),slug+query,alias);
    }
  }
  const home=await get('/index.html?tool=outline');
  assert.equal(home.status,308);
  assert.equal(home.headers.get('location'),'/?tool=outline');
});

test('crawler documents and share images use their actual MIME types and response bodies',async()=>{
  const robots=await get('/robots.txt');
  assert.equal(robots.status,200);assert.match(robots.headers.get('content-type')||'',/^text\/plain\b/);
  assert.match(await robots.text(),/Sitemap:\s*https:\/\/paperknow\.cn\/sitemap\.xml/);
  const sitemap=await get('/sitemap.xml');
  assert.equal(sitemap.status,200);assert.match(sitemap.headers.get('content-type')||'',/^(application|text)\/xml\b/);
  assert.match(await sitemap.text(),/<urlset\b/);
  const image=await get('/brand/paperknow-share.png');
  assert.equal(image.status,200);assert.equal(image.headers.get('content-type'),'image/png');
  const bytes=Buffer.from(await image.arrayBuffer());
  assert.deepEqual([...bytes.subarray(0,8)],[137,80,78,71,13,10,26,10]);
  assert.equal(bytes.readUInt32BE(16),1200);assert.equal(bytes.readUInt32BE(20),630);
});

test('public cache revalidation saves transfer while account pages remain no-store',async()=>{
  for(const path of ['/','/features/ai-writing/','/sitemap.xml','/public-site.css']){
    const first=await get(path),tag=first.headers.get('etag');
    assert.equal(first.status,200,path);assert.ok(tag,path);
    assert.match(first.headers.get('cache-control')||'',/\bmust-revalidate\b/);
    assert.match(first.headers.get('vary')||'',/\bAccept-Encoding\b/i);
    const cached=await fetch(base+path,{headers:{'If-None-Match':tag},redirect:'manual'});
    assert.equal(cached.status,304,path);assert.equal(await cached.text(),'');
    assert.equal(cached.headers.get('etag'),tag,path);
    const changed=await fetch(base+path,{headers:{'If-None-Match':'"different-version"'},redirect:'manual'});
    assert.equal(changed.status,200,path);
  }
  for(const path of ['/auth.html','/workspace.html']){
    const response=await get(path);
    assert.equal(response.headers.get('cache-control'),'no-store',path);
    assert.equal(response.headers.get('etag'),null,path);
  }
});

test('operation and account pages remain noindex, authenticated administration keeps its gate',async()=>{
  for(const path of ['/workspace.html','/auth.html','/admin.html','/service.html','/precheck/']){
    const response=await get(path);
    assert.match(response.headers.get('x-robots-tag')||'',/\bnoindex\b/i,path);
    assert.ok([200,302].includes(response.status),path);
  }
  const admin=await get('/admin.html');
  assert.equal(admin.status,302);
  assert.equal(admin.headers.get('location'),'/auth.html?mode=login&next=%2Fadmin.html');
});

test('existing tool and account query semantics survive the new public routes',async()=>{
  for(const path of ['/?tool=outline','/workspace.html?tool=outline','/auth.html?mode=login&next=%2Fworkspace.html%23category%2Fwriting']){
    const response=await get(path);
    assert.equal(response.status,200,path);assert.equal(response.headers.get('location'),null,path);
  }
  const account=await get('/service.html?view=projects&auth=register');
  assert.equal(account.status,302);
  assert.equal(account.headers.get('location'),'/auth.html?mode=register&next=%2Fworkspace.html%23projects%3Fscope%3Daccount');
});

test('unknown public paths return real 404s and unsupported methods stay rejected',async()=>{
  for(const path of ['/features/not-published/','/guides/not-published/','/features/ai-writing/other/','/not-a-real-page/','/server.mjs']){
    const response=await get(path);
    assert.equal(response.status,404,path);
  }
  assert.equal((await get('/features/','POST')).status,405);
});

test('public capability copy reflects current cloud, DOCX and direct-generation workflows',()=>{
 const text=slug=>pages.get(slug).document.querySelector('main').textContent;
 assert.match(text('/features/ai-writing/'),/10类任务/);
 assert.match(text('/features/ai-writing/'),/初稿撰写/);
 assert.match(text('/features/ai-writing/'),/终稿撰写/);
 assert.match(text('/features/ai-writing/'),/点击生成会核验/);
 assert.match(text('/features/ai-reading/'),/原文与译文/);
 assert.match(text('/features/ai-reading/'),/原文摘录|原文依据/);
 assert.doesNotMatch(text('/features/ai-reading/'),/结果保存在当前浏览器|AI 理解和自动翻译尚未开放/);
 for(const slug of ['/features/reduce-similarity/','/features/reduce-ai/']){
  assert.match(text(slug),/DOCX/);
  assert.match(text(slug),/报告/);
  assert.match(text(slug),/粘贴/);
  assert.match(text(slug),/双降/);
  assert.doesNotMatch(text(slug),/导出 TXT|导出 PDF/);
 }
 assert.match(text('/features/ppt/'),/预览/);
 assert.match(text('/features/ppt/'),/直接/);
 assert.match(text('/features/research-tools/'),/结构示意|仿真/);
 assert.match(text('/features/format/'),/先上传模板，再上传原文，最后开始 AI 排版/);
 assert.match(text('/features/format/'),/独立Word副本|独立可编辑 Word 副本/);
 assert.doesNotMatch(text('/features/format/'),/格式精细复核|格式精修|三类流程|三项服务/);
 assert.match(text('/features/similarity-check/'),/上传 DOCX 原文/);
 assert.doesNotMatch(text('/features/similarity-check/'),/上传 DOCX、PDF 或 TXT|也可粘贴正文/);
 assert.match(text('/features/similarity-check/'),/不保证覆盖全部文献/);
 assert.match(text('/status/'),/2026 年 11 月 4 日/);
 for(const slug of Object.keys(features).map(name=>`/features/${name}/`))assert.doesNotMatch(text(slug),/AMiner|MinerU|阿里云|GPT|Claude|Gemini|私有 OSS|上游/);
});

test('twenty editorial keyword targets map to thirteen useful, readable public destinations',()=>{
 assert.equal(publicKeywordTargets.length,20);
 assert.equal(new Set(publicKeywordTargets.map(item=>item.keyword)).size,20);
 assert.equal(new Set(publicKeywordTargets.map(item=>item.slug)).size,13);
 for(const {keyword,slug} of publicKeywordTargets){
  const {document}=pages.get(slug);
  const text=document.querySelector('main').textContent.replace(/\s/g,'');
  assert.ok(text.includes(keyword.replace(/\s/g,'')),`${keyword} must be addressed visibly on ${slug}`);
 }
 const introductions=new Set(),sectionSets=new Set();
 for(const page of [...keywordFeaturePages,...keywordGuidePages]){
  const {document}=pages.get(page.slug);
  const sections=[...document.querySelectorAll('.public-section')];
  assert.ok(document.querySelector('main').textContent.replace(/\s/g,'').length>700,page.slug);
  assert.ok(sections.length>=4,page.slug);
  assert.match(document.querySelector('main').textContent,/示例/);
  assert.ok(document.querySelector('.public-actions a').getAttribute('href').startsWith('/workspace.html#tool/'),page.slug);
  introductions.add(page.intro);sectionSets.add(page.sections.map(section=>section.heading).join('|'));
 }
 assert.equal(introductions.size,8);
 assert.equal(sectionSets.size,8);
});

test('service comparison and cost pages explain the real offer without fabricated prices or promises',()=>{
 for(const slug of ['/guides/ai-writing-vs-ghostwriting/','/guides/paper-writing-cost/']){
  const text=pages.get(slug).document.querySelector('main').textContent;
  assert.match(text,/不提供人工/);
  assert.match(text,/AI 辅助/);
  assert.doesNotMatch(text,/包过|保证通过|保证录用|元\/千字|低至\s*\d+元/);
 }
 assert.ok(pages.get('/guides/paper-writing-cost/').document.querySelector('a[href="/workspace.html#membership"]'));
 assert.doesNotMatch(pages.get('/').document.querySelector('main').textContent,/论文代写/);
});

test('editorial links resolve to published content and every table-of-contents entry has a target',()=>{
 for(const [slug,{document}] of pages){
  for(const link of document.querySelectorAll('.public-section a[href],.public-toc a[href]')){
   const value=link.getAttribute('href'),url=new URL(value,origin+slug);
   if(url.origin!==origin)continue;
   if(url.pathname==='/workspace.html'){
    if(!Object.values(topicRoutes).some(([,route])=>url.hash==='#'+route))
     assert.match(url.hash,/^#(?:tool\/(?:writing|proposal|summary|article)|category\/[a-z-]+|membership|home)$/);
   }else if(value.startsWith('#')){
    assert.ok(document.getElementById(url.hash.slice(1)),`${slug}${value}`);
   }else if(!url.pathname.startsWith('/samples/')){
    assert.ok(pages.has(url.pathname),`${slug} -> ${value}`);
   }
  }
 }
});


test('public pages retain both verified filing links and a separate footer layout',async()=>{
 for(const [slug,{document}] of pages){
  assert.ok(document.querySelector('a[href="https://beian.miit.gov.cn/"]'),slug);
  assert.ok(document.querySelector('a[href="https://beian.mps.gov.cn/#/query/webSearch?code=33010602015036"]'),slug);
 }
 const css=await readFile('dist/public-site.css','utf8');
 assert.match(css,/\.public-site \.public-footer\{display:block/);
});

test('public examples can be opened and downloaded before login without JavaScript', async()=>{
 const writing=['paper-outline.txt','classroom-draft.docx'];
 const format=['classroom-template.docx','classroom-draft.docx','classroom-formatted.docx'];
 const defense=['classroom-defense.pptx'];
 for(const [path,files] of [
  ['/features/ai-writing/',writing],['/guides/paper-outline/',writing],
  ['/features/format/',format],['/guides/docx-format/',format],
  ['/features/ppt/',defense],['/guides/research-ppt/',defense],
  ['/features/ai-detection/',[]],['/features/pdf-translation/',[]],
 ]){
  const {document}=pages.get(path);
  assert.equal(document.querySelectorAll('#example').length,1,path);
  assert.ok(document.querySelector('.public-actions a[href="#example"]'),path);
  assert.ok(document.querySelector('.public-toc a[href="#example"]'),path);
  const sample=document.querySelector('article #example');
  assert.ok(sample.querySelector('h2#example-title'),path);
  assert.equal(sample.querySelector('script, form, iframe'),null,path);
  assert.deepEqual([...sample.querySelectorAll('a[download]')].map(a=>a.pathname),files.map(f=>'/samples/'+f),path);
  assert.equal(document.querySelector('article').firstElementChild===sample,path.startsWith('/features/'),path);
 }
 assert.equal(pages.get('/').document.querySelectorAll('a[href$="/#example"]').length,3);
 for(const [path,{document}] of pages)for(const link of document.querySelectorAll('a[href$="#example"]')){
  assert.ok(pages.get(link.pathname)?.document.querySelector('#example'),path+' -> '+link.href);
 }
});

test('new office samples serve the generated files directly, with attachment and noindex headers',async()=>{
 for(const file of ['classroom-template.docx','classroom-draft.docx','classroom-formatted.docx','classroom-defense.pptx']){
  const built=await readFile(join(output,'samples',file));
  assert.ok(built.length>2000);
  for(const method of ['GET','HEAD']){
   const response=await get('/samples/'+file,method);
   assert.equal(response.status,200,file);
   const kind=file.endsWith('.docx')?'wordprocessingml.document':'presentationml.presentation';
   assert.equal(response.headers.get('content-type'),'application/vnd.openxmlformats-officedocument.'+kind);
   assert.equal(response.headers.get('content-disposition'),'attachment; filename="'+file+'"');
   assert.equal(response.headers.get('x-robots-tag'),'noindex');
   const bytes=Buffer.from(await response.arrayBuffer());
   assert.equal(bytes.length,method==='GET'?built.length:0);
   if(method==='GET')assert.ok(bytes.equals(built),'deployed sample differs from reproducible build for '+file);
  }
 }
 assert.equal((await get('/samples/classroom-missing.docx')).status,404);
});

test('example figures and translated qualifications match their visible explanations',()=>{
 const tableValues=(path,heading)=> {
  const table=[...pages.get(path).document.querySelectorAll('article table')].find(el=>el.querySelector('thead').textContent.includes(heading));
  return [...table.querySelectorAll('tbody tr')].map(tr=>parseInt(tr.cells[1].textContent.replace(/,/g,''),10));
 };
 const words=tableValues('/guides/paper-outline/','目标字数');
 assert.equal(words.length,5);
 assert.equal(words.reduce((a,b)=>a+b),8000);
 const seconds=tableValues('/guides/research-ppt/','时长');
 assert.equal(seconds.length,8);
 assert.equal(seconds.reduce((a,b)=>a+b),300);
 const compare=pages.get('/features/format/').document.querySelectorAll('.example-sheet p');
 assert.equal(compare.length,2);
 assert.equal(compare[0].textContent,compare[1].textContent);
 assert.equal(compare[0].textContent,pages.get('/features/ai-writing/').document.querySelector('.example-page p').textContent);
 const example=pages.get('/features/ai-detection/').document.querySelector('#example');
 assert.match(example.textContent,/自制演示/);
 assert.match(example.textContent,/未判定/);
 const [rate,total,flagged]=example.querySelector('.example-score').textContent.replaceAll(',','').match(/\d+/g).map(Number);
 assert.equal(rate,100*flagged/total);
 const bilingual=pages.get('/features/pdf-translation/').document.querySelectorAll('#example mark');
 assert.deepEqual([...bilingual].map(mark=>mark.textContent),['not significant','class size','无统计学意义','班级人数']);
});

test('report guide quotes the exact shared passage from the two downloadable sources',async()=>{
 const {document}=pages.get('/guides/material-comparison/');
 const text=document.querySelector('article').textContent;
 const phrase='反馈内容需要提供可以执行的改进方向，并在后续任务中检查改进情况。';
 assert.ok(text.includes(phrase));
 assert.ok(text.includes('转述仍需标注来源'));
 for(const file of ['comparison-paper.txt','comparison-reference.txt']){
  const content=await readFile(join(output,'samples',file),'utf8');
  assert.ok(content.includes(phrase));
  assert.ok(document.querySelector('a[href="/samples/'+file+'"]'));
 }
});
