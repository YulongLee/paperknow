import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
const html=await readFile(new URL('../dist/index.html',import.meta.url),'utf8');
const code=await readFile(new URL('../dist/home-app.js',import.meta.url),'utf8');

const settle=()=>new Promise(resolve=>setImmediate(resolve));
// The runner can keep completed hooks alive until the suite finishes. Capture
// only the window and release it after closing, including on test failures.
function closeAfter(t,win){
 t.after(()=>{
  try{win.close();}finally{win=null;}
 });
}

async function page(t,user,prepare){
 const dom=new JSDOM(html,{url:'http://localhost/',runScripts:'outside-only'});
 closeAfter(t,dom.window);
 const w=dom.window;
 w.matchMedia=query=>({media:query,matches:false,addEventListener(){},removeEventListener(){}});
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'));};
 w.localStorage.setItem('paperknow-local-profile',JSON.stringify({name:'过期本地昵称'}));
 w.fetch=async path=>{
  if(user==='offline')throw new Error('offline');
  const ok=path!=='/api/auth/me'||!!user;
  return {ok,status:ok?200:401,json:async()=>path==='/api/auth/me'?{user}:path==='/api/desktop/releases'?{version:'0.1.0',releases:[]}:{ai:false}};
 };
 prepare?.(w);
 w.eval(code);
 await settle();
 return w.document;
}

test('guest homepage ignores local nickname and offers real registration plus direct writing entry',async t=>{const d=await page(t,null);assert.equal(d.querySelector('#account-button').textContent,'登录');assert.equal(d.querySelector('#account-button').classList.contains('is-signed-in'),false);assert.equal(d.querySelector('#header-start').getAttribute('href'),'/auth.html?mode=register');assert.equal(d.querySelector('#header-start').textContent.trim(),'开始使用');const initial=new JSDOM(html);closeAfter(t,initial.window);assert.equal(initial.window.document.querySelector('#header-start').textContent.trim(),'开始使用');const originalLabels=Array.from(initial.window.document.querySelectorAll('[data-service-start]:not(#header-start)'),a=>a.textContent.trim());assert.deepEqual(Array.from(d.querySelectorAll('[data-service-start]:not(#header-start)'),a=>a.textContent.trim()),originalLabels,'guest CTA copy outside the header keeps its own context');assert.ok(d.querySelector('a[href="/workspace.html#category/writing"]'));assert.equal(d.querySelectorAll('#status-button').length,1);});
test('authenticated homepage safely renders actual account name and shows admin entry only for administrator',async t=>{const name='管理员<script>';const d=await page(t,{id:'test-account',name,email:'a@example.invalid',role:'admin'});const account=d.querySelector('#account-button');assert.equal(account.classList.contains('is-signed-in'),true);assert.equal(account.querySelector('.home-account-name').textContent,name);assert.equal(account.querySelector('.home-account-avatar').textContent,'管');assert.equal(account.title,name);assert.equal(account.getAttribute('aria-label'),`打开 ${name} 的账户`);assert.equal(account.querySelector('script'),null);assert.equal(d.querySelector('#header-start').getAttribute('href'),'/workspace.html#home');assert.equal(d.querySelector('#header-start').textContent.trim(),'进入工作台');account.click();assert.ok(d.querySelector('a[href="/admin.html"]'));assert.equal(d.querySelector('#home-dialog-body script'),null);assert.ok(d.querySelector('#home-dialog-body').textContent.includes(name));});
test('account display truncates text while preserving full identity and email or phone fallback',async t=>{const name='Researcher<img src=x onerror=alert(1)>';const d=await page(t,{id:'test-account',name,email:'u@example.invalid',role:'user'});const account=d.querySelector('#account-button');assert.equal(account.querySelector('.home-account-name').textContent,Array.from(name).slice(0,16).join(''));assert.equal(account.title,name);assert.equal(account.querySelector('img'),null);const email=await page(t,{id:'test-account',email:'person@example.invalid',role:'user'});assert.equal(email.querySelector('.home-account-avatar').textContent,'P');assert.equal(email.querySelector('.home-account-name').textContent,'person@example.i');const phone=await page(t,{id:'test-account',phone:'13800138000',role:'user'});assert.equal(phone.querySelector('.home-account-name').textContent,'13800138000');});
test('ordinary user keeps contextual CTA labels and offline homepage retains usable links and the guest header CTA',async t=>{const d=await page(t,{id:'test-account',name:'用户',email:'u@example.invalid',role:'user'});const guest=await page(t,null);assert.deepEqual(Array.from(d.querySelectorAll('[data-service-start]:not(#header-start)'),a=>a.textContent.trim()),Array.from(guest.querySelectorAll('[data-service-start]:not(#header-start)'),a=>a.textContent.trim()),'account hydration preserves each section’s action label');assert.ok(Array.from(d.querySelectorAll('[data-service-start]'),a=>a.getAttribute('href')).every(href=>href==='/workspace.html#home'));d.querySelector('#account-button').click();assert.equal(d.querySelector('a[href="/admin.html"]'),null);const offline=await page(t,'offline');assert.equal(offline.querySelector('#account-button').textContent,'登录');assert.equal(offline.querySelector('#header-start').textContent.trim(),'开始使用');assert.equal(offline.querySelector('#header-start').getAttribute('href'),'/auth.html?mode=register');assert.deepEqual(Array.from(offline.querySelectorAll('[data-service-start]'),a=>[a.textContent.trim(),a.getAttribute('href')]),Array.from(guest.querySelectorAll('[data-service-start]'),a=>[a.textContent.trim(),a.getAttribute('href')]));assert.ok(offline.querySelector('a[href="/workspace.html#home"]'));});

test('account hydration completes independently when capability discovery fails or remains pending',async t=>{
 const user={id:'test-account',name:'已登录研究员',email:'researcher@example.invalid',role:'user'};
 for(const pending of [false,true]){
  const d=await page(t,user,w=>{const fetch=w.fetch;w.fetch=path=>path==='/api/capabilities'?(pending?new Promise(()=>{}):Promise.reject(new Error('capabilities unavailable'))):fetch(path);});
  assert.equal(d.querySelector('.home-account-name').textContent,user.name);
  assert.equal(d.querySelector('#header-start').getAttribute('href'),'/workspace.html#home');
 }
});

test('navigation indicator follows pointer and keyboard focus, restores the current page, and repositions after layout changes',async t=>{
 let finishFonts;
 const metrics={navLeft:100,homeLeft:120,homeWidth:28,writingLeft:200,writingWidth:56};
 const d=await page(t,null,w=>{
  const nav=w.document.querySelector('#main-nav');
  nav.getBoundingClientRect=()=>({left:metrics.navLeft,width:800});
  nav.scrollLeft=12;
  for(const link of nav.querySelectorAll('a')){
   const isHome=link.getAttribute('href')==='/';
   const rect=()=>({left:isHome?metrics.homeLeft:metrics.writingLeft,width:isHome?metrics.homeWidth:metrics.writingWidth});
   link.getBoundingClientRect=rect;
   const label=link.querySelector('.nav-link-label');
   if(label)label.getBoundingClientRect=rect;
  }
  Object.defineProperty(w.document,'fonts',{value:{ready:new Promise(resolve=>{finishFonts=resolve;})}});
 });
 const w=d.defaultView,nav=d.querySelector('#main-nav');
 const home=nav.querySelector('a[href="/"]'),writing=nav.querySelector('[data-research-category="writing"]');
 assert.ok(home,'homepage remains the actual current page');
 assert.equal(nav.style.getPropertyValue('--nav-line-x'),'32px');
 assert.equal(nav.style.getPropertyValue('--nav-line-width'),'28px');
 writing.dispatchEvent(new w.Event('pointerover',{bubbles:true}));
 assert.equal(nav.style.getPropertyValue('--nav-line-x'),'112px');
 assert.equal(nav.style.getPropertyValue('--nav-line-width'),'56px');
 assert.equal(home.getAttribute('aria-current'),'page');
 assert.equal(writing.getAttribute('aria-current'),null);
 nav.dispatchEvent(new w.Event('pointerleave'));
 assert.equal(nav.style.getPropertyValue('--nav-line-x'),'32px');
 writing.focus();
 assert.equal(nav.style.getPropertyValue('--nav-line-x'),'112px');
 metrics.writingLeft=215;
 metrics.writingWidth=60;
 w.dispatchEvent(new w.Event('resize'));
 assert.equal(nav.style.getPropertyValue('--nav-line-x'),'127px');
 assert.equal(nav.style.getPropertyValue('--nav-line-width'),'60px');
 metrics.writingWidth=64;
 finishFonts();await Promise.resolve();
 assert.equal(nav.style.getPropertyValue('--nav-line-width'),'64px');
 d.querySelector('#account-button').focus();
 assert.equal(nav.style.getPropertyValue('--nav-line-x'),'32px');
 assert.equal(nav.style.getPropertyValue('--nav-line-width'),'28px');
});

test('scroll styling changes at the header threshold without measuring layout and mobile menu retains keyboard dismissal',async t=>{
 let measurements=0;
 const d=await page(t,null,w=>{
  const prototype=w.HTMLElement.prototype;
  prototype.getBoundingClientRect=()=>{measurements++;return {left:0,width:40};};
 });
 const w=d.defaultView,header=d.querySelector('.product-header');
 const initialMeasurements=measurements;
 assert.equal(header.classList.contains('is-scrolled'),false);
 Object.defineProperty(w,'scrollY',{value:9,writable:true});
 w.dispatchEvent(new w.Event('scroll'));
 assert.equal(header.classList.contains('is-scrolled'),true);
 w.scrollY=8;w.dispatchEvent(new w.Event('scroll'));
 assert.equal(header.classList.contains('is-scrolled'),false);
 assert.equal(measurements,initialMeasurements,'scroll handling does not measure layout');
 const menu=d.querySelector('#mobile-menu'),nav=d.querySelector('#main-nav');
 menu.click();
 assert.equal(menu.getAttribute('aria-expanded'),'true');
 assert.equal(nav.classList.contains('mobile-open'),true);
 d.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
 assert.equal(menu.getAttribute('aria-expanded'),'false');
 assert.equal(nav.classList.contains('mobile-open'),false);
 assert.equal(d.activeElement,menu);
});

const previewGroups=[
 [
  ['文献问答','category/literature?view=answer','如何计算课堂参与率'],
  ['双语对照','category/literature?view=translation','中文译文'],
  ['高亮笔记','category/literature?view=reading','我的笔记']
 ],
 [
  ['论文提纲','tool/writing','8,000 字'],
  ['初稿撰写','tool/writing','初稿节选'],
  ['终稿检查','tool/writing','终稿核对清单']
 ],
 [
  ['重复率检测','category/detection?view=web','相似来源'],
  ['AI 率检测','category/detection?view=ai','疑似片段'],
  ['降重复率','category/reduce','改写示例'],
  ['降 AI 率','category/aigc','修改后']
 ],
 [
  ['PPT 创作','category/ppt','毕业论文答辩'],
  ['格式排版','category/format','格式模板'],
  ['科研绘图','category/research?mode=basic','各组课堂回应人数'],
  ['公式编辑','category/research?mode=formula','LaTeX']
 ]
];
function checkSelection(list,selected){
 const tabs=[...list.querySelectorAll('[role="tab"]')];
 assert.equal(list.hidden,false);
 assert.ok(tabs[selected]);
 for(const [i,tab] of tabs.entries()){
  const panel=list.ownerDocument.getElementById(tab.getAttribute('aria-controls'));
  assert.equal(panel.getAttribute('role'),'tabpanel');
  assert.equal(panel.getAttribute('aria-labelledby'),tab.id);
  assert.equal(tab.getAttribute('aria-selected'),String(i===selected),tab.id);
  assert.equal(tab.tabIndex,i===selected?0:-1,tab.id);
  assert.equal(panel.hidden,i!==selected,panel.id);
 }
 return list.ownerDocument.getElementById(tabs[selected].getAttribute('aria-controls'));
}
function pressKey(d,key,options={}){
 const event=new d.defaultView.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...options});
 d.activeElement.dispatchEvent(event);
 return event.defaultPrevented;
}

test('four independent preview cards switch content and action links for all fourteen tools without changing direct entries',async t=>{
 const d=await page(t,null),cards=[...d.querySelectorAll('#capabilities .feat')];
 const categories=['writing','literature','detection','reduce','aigc','ppt','format','research'];
 const checkLinks=()=>{
  for(const selector of ['#product a','#main-nav [data-research-category]']){
   assert.deepEqual([...d.querySelectorAll(selector)].map(link=>link.getAttribute('href')),categories.map(key=>'/workspace.html#category/'+key));
  }
 };
 checkLinks();
 assert.equal(cards.length,previewGroups.length);
 const lists=cards.map(card=>card.querySelector('[role="tablist"]'));
 const selected=lists.map(()=>0);
 for(const [i,card] of cards.entries()){
  const tabs=[...lists[i].querySelectorAll('[role="tab"]')];
  assert.deepEqual(tabs.map(tab=>tab.textContent.trim()),previewGroups[i].map(([label])=>label));
  const action=card.querySelector('a.forward');
  assert.equal(action.getAttribute('href'),'/workspace.html#'+previewGroups[i][0][1]);
  for(const [j,[label,route,example]] of previewGroups[i].entries()){
   tabs[j].click();
   selected[i]=j;
   lists.forEach((list,k)=>checkSelection(list,selected[k]));
   const panel=card.querySelector('[role="tabpanel"]:not([hidden])');
   assert.ok(panel.textContent.includes(example),label);
   assert.equal(action.getAttribute('href'),'/workspace.html#'+route,label);
   assert.ok(tabs[j].dataset.label?.trim(),label);
   assert.equal(action.getAttribute('aria-label'),tabs[j].dataset.label);
   for(const other of card.querySelectorAll('[role="tabpanel"]'))assert.equal(other.inert,other!==panel);
  }
 }
 checkLinks();
 assert.equal(d.location.hash,'');
});

test('arrow keys wrap within the focused preview and leave browser shortcuts and neighboring previews alone',async t=>{
 const d=await page(t,null);
 const groups=[...d.querySelectorAll('.hero [role="tablist"],#capabilities [role="tablist"]')];
 assert.equal(groups.length,5);
 for(const group of groups){
  const tabs=[...group.querySelectorAll('[role="tab"]')],last=tabs.length-1;
  const neighbors=groups.filter(other=>other!==group);
  const selections=()=>neighbors.map(other=>other.querySelector('[aria-selected="true"]').id);
  const before=selections();
  tabs.find(tab=>tab.tabIndex===0).focus();
  for(const [key,index] of [['Home',0],['ArrowLeft',last],['ArrowRight',0],['End',last],['Home',0]]){
   assert.equal(pressKey(d,key),true,key);
   checkSelection(group,index);
   assert.equal(d.activeElement,tabs[index]);
   if(group.closest('.feat'))assert.equal(group.closest('.feat').querySelector('a.forward').getAttribute('href'),tabs[index].dataset.href);
  }
  for(const modifier of ['altKey','ctrlKey','metaKey']){
   assert.equal(pressKey(d,'ArrowRight',{[modifier]:true}),false);
   assert.equal(d.activeElement,tabs[0]);
   checkSelection(group,0);
  }
  assert.deepEqual(selections(),before);
 }
});

test('the hero opens on the draft and keeps a manual selection through idle time, resizing and dialogs',async t=>{
 t.mock.timers.enable({apis:['setTimeout','setInterval']});
 const d=await page(t,'offline'),w=d.defaultView,list=d.querySelector('.hero [role="tablist"]');
 const tabs=[...list.querySelectorAll('[role="tab"]')];
 assert.deepEqual(tabs.map(tab=>tab.textContent.trim()),['论文提纲','正文片段','答辩 PPT']);
 assert.match(checkSelection(list,1).textContent,/模拟数据/);
 tabs[0].click();
 assert.match(checkSelection(list,0).textContent,/8,000 字/);
 tabs[2].click();
 assert.match(checkSelection(list,2).textContent,/讲稿/);
 const features=[...d.querySelectorAll('#capabilities [role="tablist"]')];
 for(const group of features)group.querySelectorAll('[role="tab"]')[1].click();
 d.querySelector('#about-button').click();
 d.querySelector('#dialog-close').click();
 w.dispatchEvent(new w.Event('resize'));
 d.dispatchEvent(new w.Event('visibilitychange'));
 for(const elapsed of [5500,55000]){
  t.mock.timers.tick(elapsed);
  checkSelection(list,2);
  for(const group of features)checkSelection(group,1);
 }
});

const releaseFixture=(platform,arch,extra={})=>({platform,arch,version:'0.1.0',fileName:`PaperKnow-0.1.0-${platform}-${arch}.${platform==='macos'?'dmg':'exe'}`,bytes:120*1024*1024,sha256:'a'.repeat(64),downloadUrl:`/api/desktop/download/${platform}/${arch}`,signed:false,minSystem:platform==='macos'?'macOS 13 或更高版本':'Windows 10 或更高版本',format:platform==='macos'?'dmg':'exe',...extra});
const allReleases=()=>[releaseFixture('macos','arm64'),releaseFixture('macos','x64'),releaseFixture('windows','x64')];
const desktopResponse=(w,data)=>{w.fetch=async path=>({ok:path!=='/api/auth/me',status:path==='/api/auth/me'?401:200,json:async()=>path==='/api/desktop/releases'?data:{ai:false}});};

test('public sample cards open the matching local file preview and restore focus when closed',async t=>{
 const d=await page(t,null),viewer=d.querySelector('#sample-viewer');
 const list=viewer.querySelector('[role="tablist"]');
 const cards=[...d.querySelectorAll('#sample-grid a')];
 assert.deepEqual(cards.map(card=>card.dataset.sample),['paper','report','slides']);
 const requests=[];
 d.defaultView.fetch=async path=>{requests.push(path);return {ok:false};};
 for(const [i,card] of cards.entries()){
  card.focus();
  card.click();
  assert.ok(viewer.open);
  assert.equal(d.activeElement.id,'show-'+card.dataset.sample);
  const panel=checkSelection(list,i);
  assert.ok(panel.querySelector('a[download][href="'+card.getAttribute('href')+'"]'));
  if(card.dataset.sample==='report'){
   assert.match(panel.textContent,/两份自制示例材料.*不代表全网查重率/);
   assert.match(panel.textContent,/匹配来源/);
   assert.match(panel.querySelector('mark').textContent,/学习者已有知识/);
  }
  pressKey(d,'ArrowRight');
  checkSelection(list,(i+1)%cards.length);
  viewer.querySelector('.icon-button').click();
  assert.equal(viewer.open,false);
  assert.equal(d.activeElement,card);
 }
 assert.deepEqual(requests,[]);
});

test('browsers without native modal support retain the direct sample file links',async t=>{
 const d=await page(t,null,w=>{w.HTMLDialogElement.prototype.showModal=undefined;});
 const files=['classroom-draft.docx','comparison-result.json','classroom-defense.pptx'];
 const links=[...d.querySelectorAll('#sample-grid a')];
 assert.deepEqual(links.map(a=>a.pathname),files.map(file=>'/samples/'+file));
 for(const link of links)assert.equal(link.hasAttribute('aria-haspopup'),false);
});

test('homepage keeps unpublished desktop files and unknown service status clearly identified',async t=>{
 const d=await page(t,null);
 for(const card of d.querySelectorAll('[data-desktop-card]')){
  assert.equal(card.querySelector('[data-desktop-status]').textContent,'暂未提供');
  assert.equal(card.querySelector('[data-desktop-action] a'),null);
  assert.ok(card.querySelector('[data-desktop-action] button').disabled);
 }
 assert.match(d.querySelector('#desktop-download-notice').textContent,/暂无已发布/);
 assert.ok(d.querySelector('a[href="/workspace.html#home"]'));
 assert.equal(d.querySelector('[data-download-platform]'),null,'old unavailable modal has been removed');
 d.querySelector('#status-button').click();
 assert.match(d.querySelector('#home-dialog-body').textContent,/10 类写作与研究任务/);
 assert.match(d.querySelector('#home-dialog-body').textContent,/OpenAlex、arXiv/);
 assert.match(d.querySelector('#home-dialog-body').textContent,/进入功能确认/);
 assert.doesNotMatch(d.querySelector('#home-dialog-body').textContent,/尚未接入|AI 尚未接入|待开放/);
});

test('homepage describes real feature coverage and only reports service readiness from capability values',async t=>{
 const d=await page(t,null,w=>{const fetch=w.fetch;w.fetch=path=>path==='/api/capabilities'?Promise.resolve({ok:true,json:async()=>({writing:{ready:true},thesis:{ready:false},academicSearch:true,aigcDetection:{ready:true},webSimilarity:{ready:true},tools:{ready:true,presentation:{ready:true},researchImages:{ready:true}},payment:true})}):fetch(path);});
 d.querySelector('#status-button').click();
 const rows=Array.from(d.querySelectorAll('.status-list > div'));
 const status=title=>rows.find(row=>row.querySelector('b').textContent===title).querySelector('.status-tag').textContent;
 assert.equal(status('AI 写作'),'当前可用');
 assert.equal(status('毕业论文五步流程'),'暂不可用');
 assert.equal(status('文献翻译'),'进入功能确认');
 assert.equal(status('论文重复率检测'),'当前可用');
 assert.equal(status('会员、积分与套餐'),'当前可用');
 d.querySelector('#dialog-close').click();d.querySelector('#about-button').click();
 assert.match(d.querySelector('#home-dialog-body').textContent,/会员、科研积分与专项套餐/);
 assert.doesNotMatch(d.querySelector('#home-dialog-body').textContent,/尚未开放|尚未接入/);
});

const planFixture=(type,extra={})=>({id:type+'-sample',title:{membership:'基础研究会员',credits:'科研积分包',bundle:'文献研读套餐'}[type],status:'active',purchasable:true,currency:'CNY',priceCents:{membership:1990,credits:1000,bundle:990}[type],entitlementType:type,durationDays:type==='credits'?null:type==='bundle'?90:30,creditAmount:type==='credits'?100:null,...extra});
function withHomePlanResponse(result,calls=[]){return w=>{
 if(!w.document.querySelector('[data-home-plan-summary]')){
  const section=w.document.createElement('section');section.dataset.homePlanSummary='';
  section.innerHTML=['membership','credits','bundle'].map(type=>`<article data-home-plan="${type}"><strong data-home-plan-price="${type}">查看当前方案</strong><small data-home-plan-detail="${type}">以工作台当前商品为准</small><a data-home-plan-link="${type}" href="/workspace.html#membership">查看方案</a></article>`).join('');
  w.document.body.append(section);
 }
 const fetch=w.fetch;w.fetch=async(path,options)=>{calls.push({path,options});if(path!=='/api/payments/options')return fetch(path,options);if(result instanceof Error)throw result;return{ok:result?.ok!==false,json:async()=>result};};
};}

test('homepage prices use the lowest purchasable product in each type and link to plan selection without creating orders',async t=>{
 const calls=[],d=await page(t,null,withHomePlanResponse({enabled:true,channels:[{provider:'wechat',ready:true}],products:[planFixture('membership',{priceCents:9900,durationDays:365}),planFixture('bundle',{priceCents:15900,durationDays:180}),planFixture('credits',{priceCents:5000,creditAmount:500}),planFixture('membership'),planFixture('credits'),planFixture('bundle')]},calls));
 assert.equal(d.querySelector('[data-home-plan-price="membership"]').textContent,'¥19.9 起 / 30天');
 assert.equal(d.querySelector('[data-home-plan-price="credits"]').textContent,'¥10 起');
 assert.equal(d.querySelector('[data-home-plan-price="bundle"]').textContent,'¥9.9 起 / 90天');
 assert.match(d.querySelector('[data-home-plan-detail="credits"]').textContent,/100 科研积分/);
 assert.match(d.querySelector('[data-home-plan-detail="bundle"]').textContent,/文献研读套餐/);
 for(const [type,route] of [['membership','plans'],['credits','recharge'],['bundle','bundles']])assert.equal(d.querySelector(`[data-home-plan-link="${type}"]`).getAttribute('href'),'/workspace.html#membership/'+route);
 assert.equal(calls.filter(call=>call.path==='/api/payments/options').length,1);
 assert.ok(calls.every(call=>!call.options?.body&&(!call.options?.method||call.options.method==='GET')));
 assert.ok(calls.every(call=>!call.path.startsWith('/api/orders')));
 assert.doesNotMatch(d.querySelector('[data-home-plan-summary]').textContent,/微信|支付宝/);
});

test('unavailable or malformed prices keep the original plan copy without inventing a fallback amount',async t=>{
 const invalid=[
  planFixture('membership',{purchasable:false,priceCents:1}),planFixture('membership',{status:'preview'}),planFixture('membership',{currency:'USD'}),planFixture('membership',{priceCents:'1990'}),planFixture('membership',{priceCents:0}),planFixture('membership',{priceCents:1990.1}),planFixture('membership',{durationDays:0}),planFixture('bundle',{durationDays:367}),planFixture('credits',{creditAmount:-1}),planFixture('credits',{purchasable:undefined}),planFixture('credits',{entitlementType:'storage'}),planFixture('credits',{entitlementType:'__proto__'})
 ];
 for(const response of [{enabled:true,products:invalid},{enabled:false,products:[planFixture('membership')]},{enabled:true,products:{}},{ok:false},new Error('offline')]){
  let defaults;
  const prepare=withHomePlanResponse(response),d=await page(t,null,w=>{prepare(w);defaults=Array.from(w.document.querySelectorAll('[data-home-plan-price],[data-home-plan-detail]'),el=>el.textContent);});
  assert.deepEqual(Array.from(d.querySelectorAll('[data-home-plan-price],[data-home-plan-detail]'),el=>el.textContent),defaults);
  assert.doesNotMatch(d.querySelector('[data-home-plan-summary]').textContent,/¥/);
 }
});

test('homepage price product titles render as text and invalid cheaper entries do not hide a valid product',async t=>{
 const d=await page(t,null,withHomePlanResponse({enabled:true,products:[planFixture('bundle',{priceCents:1,purchasable:false}),planFixture('bundle',{title:'研读 <img src=x onerror=alert(1)>',priceCents:990}),planFixture('membership',{priceCents:1,currency:'USD'}),planFixture('membership',{priceCents:1999,durationDays:45})]}));
 assert.equal(d.querySelector('[data-home-plan-price="bundle"]').textContent,'¥9.9 起 / 90天');
 assert.equal(d.querySelector('[data-home-plan-detail] img'),null);
 assert.match(d.querySelector('[data-home-plan-detail="bundle"]').textContent,/<img src=x/);
 assert.equal(d.querySelector('[data-home-plan-price="membership"]').textContent,'¥19.99 起 / 45天');
 assert.equal(d.querySelector('[data-home-plan-price="credits"]').textContent,'查看当前方案');
});

test('homepage credit details avoid repeating quantity titles and preserve distinct product titles safely',async t=>{
 for(const title of ['200 科研积分',' 200 积分 ','200科研积分','2,000 科研积分']){
  const creditAmount=title.includes('2,000')?2000:200;
  const d=await page(t,null,withHomePlanResponse({enabled:true,products:[planFixture('credits',{title,creditAmount})]}));
  assert.equal(d.querySelector('[data-home-plan-detail="credits"]').textContent,`${creditAmount.toLocaleString('zh-CN')} 科研积分`);
 }
 const d=await page(t,null,withHomePlanResponse({enabled:true,products:[planFixture('credits',{title:'研究补给 <img src=x onerror=alert(1)>',creditAmount:200})]}));
 assert.equal(d.querySelector('[data-home-plan-detail="credits"]').textContent,'研究补给 <img src=x onerror=alert(1)> · 200 科研积分');
 assert.equal(d.querySelector('[data-home-plan-detail="credits"] img'),null);
});

test('desktop download cards use published API files, switch Mac architectures, and show honest metadata',async t=>{
 let calls=0;
 const d=await page(t,null,w=>{desktopResponse(w,{version:'0.1.0',releases:allReleases()});const fetch=w.fetch;w.fetch=(path,...rest)=>{if(path==='/api/desktop/releases')calls++;return fetch(path,...rest);};});
 const mac=d.querySelector('[data-desktop-card="macos"]'),windows=d.querySelector('[data-desktop-card="windows"]');
 assert.equal(calls,1);
 assert.equal(mac.querySelector('[data-desktop-status]').textContent,'v0.1.0');
 assert.equal(mac.querySelector('[data-desktop-download]').getAttribute('href'),'/api/desktop/download/macos/arm64');
 assert.equal(windows.querySelector('[data-desktop-download]').getAttribute('href'),'/api/desktop/download/windows/x64');
 assert.match(mac.querySelector('[data-desktop-meta]').textContent,/120.0 MB/);
 assert.match(mac.querySelector('[data-desktop-meta]').textContent,/macOS 13/);
 assert.match(mac.querySelector('code').textContent,new RegExp('a'.repeat(64)));
 assert.match(d.querySelector('#desktop-download-notice').textContent,/尚未签名/);
 assert.match(d.querySelector('#desktop-faq-status').textContent,/v0.1.0 已提供下载/);
 d.querySelector('input[name="desktop-mac-arch"][value="x64"]').click();
 assert.equal(mac.querySelector('[data-desktop-download]').getAttribute('href'),'/api/desktop/download/macos/x64');
 assert.equal(calls,1,'switching hardware does not create a second request');
 assert.equal(mac.getAttribute('aria-busy'),'false');
});

test('desktop release loading and failure never expose fake links, and retry recovers from the same API',async t=>{
 let resolveReleases;
 const d=await page(t,null,w=>{w.fetch=async path=>path==='/api/desktop/releases'?new Promise(resolve=>{resolveReleases=resolve;}):({ok:false,status:401,json:async()=>({})});});
 assert.equal(d.querySelector('[data-desktop-card]').getAttribute('aria-busy'),'true');
 assert.equal(d.querySelector('[data-desktop-download]'),null);
 resolveReleases({ok:false,status:503});
 await settle();
 assert.match(d.querySelector('#desktop-download-notice').textContent,/暂时无法获取/);
 assert.equal(d.querySelector('[data-desktop-download]'),null);
 assert.equal(d.querySelector('#desktop-download-retry').hidden,false);
 desktopResponse(d.defaultView,{version:'0.1.0',releases:[releaseFixture('windows','x64')]});
 d.querySelector('#desktop-download-retry').click();
 await settle();
 assert.ok(d.querySelector('[data-desktop-download="windows/x64"]'));
 assert.equal(d.querySelector('[data-desktop-card="macos"] a'),null);
});

test('desktop downloads reject untrusted paths and malformed release metadata without injecting content',async t=>{
 const malicious=[
  releaseFixture('macos','arm64',{downloadUrl:'https://untrusted.invalid/install.dmg'}),
  releaseFixture('macos','x64',{bytes:0}),
  releaseFixture('windows','x64',{downloadUrl:'javascript:alert(1)'}),
  releaseFixture('windows','arm64'),
  releaseFixture('windows','x64',{sha256:'missing'}),
  releaseFixture('windows','x64',{fileName:'../../malware.exe'})
 ];
 const d=await page(t,null,w=>desktopResponse(w,{version:'0.1.0',releases:malicious}));
 assert.equal(d.querySelector('[data-desktop-download]'),null);
 assert.match(d.querySelector('#desktop-download-notice').textContent,/暂无已发布/);
 const safe=await page(t,null,w=>desktopResponse(w,{version:'0.1.0',releases:[releaseFixture('windows','x64',{minSystem:'<img src=x onerror=alert(1)>'})]}));
 assert.equal(safe.querySelector('[data-desktop-meta] img'),null);
 assert.match(safe.querySelector('[data-desktop-card="windows"] [data-desktop-meta]').textContent,/<img/);
});

function checkClient(d,selected){
 const buttons=[...d.querySelectorAll('#download button[data-client]')];
 assert.deepEqual(buttons.map(button=>button.dataset.client),['windows','macos']);
 for(const button of buttons){
  const platform=button.dataset.client,expanded=platform===selected;
  assert.equal(button.getAttribute('aria-controls'),'download-'+platform);
  assert.equal(button.getAttribute('aria-expanded'),String(expanded));
  const card=d.getElementById('download-'+platform);
  assert.equal(card.dataset.desktopCard,platform);
  assert.equal(card.hidden,!expanded);
 }
 assert.equal(d.querySelector('.desktop-release-foot').hidden,!selected);
 assert.ok(d.querySelector('#download a[href="/workspace.html#home"]'));
}

test('keyboard-accessible platform buttons toggle one release at a time and remember the Mac architecture',async t=>{
 const d=await page(t,null,w=>desktopResponse(w,{version:'0.1.0',releases:allReleases()}));
 const requests=[];
 d.defaultView.fetch=async path=>{requests.push(path);return {ok:false};};
 checkClient(d,null);
 const intel=d.querySelector('input[name="desktop-mac-arch"][value="x64"]');
 for(const [index,platform] of ['macos','windows','macos'].entries()){
  const button=d.querySelector('button[data-client="'+platform+'"]');
  assert.equal(button.type,'button');
  assert.equal(button.tabIndex,0);
  button.focus();
  button.click();
  assert.equal(d.activeElement,button);
  checkClient(d,platform);
  if(index===0)intel.click();
  assert.equal(intel.checked,true);
  assert.ok(d.querySelector('#download-'+platform+' [data-desktop-download="'+platform+'/x64"]'));
 }
 d.querySelector('button[data-client="macos"]').click();
 checkClient(d,null);
 assert.deepEqual(requests,[]);
});

test('saved download fragments and later hash changes reveal the correct platform even before release information arrives',async t=>{
 let resolveReleases;
 const d=await page(t,null,w=>{
  w.history.replaceState(null,'','#download-windows');
  const fetch=w.fetch;
  w.fetch=path=>path==='/api/desktop/releases'?new Promise(resolve=>{resolveReleases=resolve;}):fetch(path);
 });
 const w=d.defaultView;
 checkClient(d,'windows');
 assert.equal(d.querySelector('#download-windows').getAttribute('aria-busy'),'true');
 assert.equal(d.querySelector('[data-desktop-download]'),null);
 w.history.replaceState(null,'','#download-macos');
 w.dispatchEvent(new w.HashChangeEvent('hashchange'));
 checkClient(d,'macos');
 resolveReleases({ok:true,json:async()=>({releases:[releaseFixture('windows','x64'),releaseFixture('macos','x64')]})});
 await settle();
 checkClient(d,'macos');
 const mac=d.querySelector('#download-macos');
 assert.equal(mac.getAttribute('aria-busy'),'false');
 assert.equal(mac.querySelector('[data-desktop-status]').textContent,'暂未提供');
 assert.ok(mac.querySelector('[data-desktop-action] button').disabled);
 mac.querySelector('input[value="x64"]').click();
 assert.ok(mac.querySelector('[data-desktop-download="macos/x64"]'));
});

test('hero shortcuts reveal and focus their platform, including repeated activations and offline recovery',async t=>{
 const d=await page(t,'offline');
 for(const platform of ['windows','macos','macos']){
  const shortcut=d.querySelector('.hero a[href="#download-'+platform+'"]');
  shortcut.focus();
  shortcut.click();
  checkClient(d,platform);
  assert.equal(d.activeElement,d.querySelector('button[data-client="'+platform+'"]'));
  const card=d.getElementById('download-'+platform);
  assert.equal(card.querySelector('[data-desktop-status]').textContent,'暂时不可用');
  assert.ok(card.querySelector('[data-desktop-action] button').disabled);
  assert.equal(card.querySelector('[data-desktop-download]'),null);
 }
 desktopResponse(d.defaultView,{releases:[releaseFixture('macos','arm64',{signed:true})]});
 d.querySelector('#desktop-download-retry').click();
 await settle();
 checkClient(d,'macos');
 assert.ok(d.querySelector('#download-macos [data-desktop-download="macos/arm64"]'));
 assert.doesNotMatch(d.querySelector('#desktop-download-notice').textContent,/尚未签名/);
});

test('modified sample and platform shortcuts preserve native link behavior without opening previews',async t=>{
 const d=await page(t,null),w=d.defaultView;
 for(const link of d.querySelectorAll('.clientlinks a,#sample-grid a')){
  for(const options of [{metaKey:true},{ctrlKey:true},{altKey:true},{shiftKey:true},{button:1}]){
   let handled;
   d.addEventListener('click',event=>{
    handled=event.defaultPrevented;
    event.preventDefault(); // Keep JSDOM from attempting external navigation.
   },{once:true});
   link.dispatchEvent(new w.MouseEvent('click',{...options,bubbles:true,cancelable:true}));
   assert.equal(handled,false,link.href);
   assert.equal(d.querySelector('#sample-viewer').open,false);
   checkClient(d,null);
  }
 }
});

test('unknown platform fragments and invalid release lists never produce an install action',async t=>{
 for(const releases of [null,{},Array(21).fill(releaseFixture('windows','x64'))]){
  const d=await page(t,null,w=>{
   w.history.replaceState(null,'','#download-windows-extra');
   desktopResponse(w,{releases});
  });
  checkClient(d,null);
  d.querySelector('button[data-client="windows"]').click();
  checkClient(d,'windows');
  assert.equal(d.querySelector('[data-desktop-download]'),null);
  assert.equal(d.querySelector('#desktop-download-retry').hidden,false);
  assert.match(d.querySelector('#desktop-download-notice').textContent,/暂时无法获取/);
 }
});

test('malformed account responses retain the guest entry and direct writing destination',async t=>{
 for(const user of [{name:'missing id'},{id:123,name:'numeric id'},[]]){
  const d=await page(t,user);
  assert.equal(d.querySelector('#account-button').classList.contains('is-signed-in'),false);
  assert.equal(d.querySelector('#header-start').getAttribute('href'),'/auth.html?mode=register');
  assert.equal(d.querySelector('#hero-writing-start').getAttribute('href'),'/workspace.html#tool/writing');
 }
});
