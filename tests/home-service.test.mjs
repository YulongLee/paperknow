import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {html,page} from './helpers/home-page.mjs';

test('guest homepage ignores local nickname and offers real registration plus direct writing entry',async t=>{const d=await page(t,null);assert.equal(d.querySelector('#account-button').textContent,'登录');assert.equal(d.querySelector('#account-button').classList.contains('is-signed-in'),false);assert.equal(d.querySelector('#header-start').getAttribute('href'),'/auth.html?mode=register');assert.equal(d.querySelector('#header-start').textContent.trim(),'开始使用');const initial=new JSDOM(html);t.after(()=>initial.window.close());assert.equal(initial.window.document.querySelector('#header-start').textContent.trim(),'开始使用');const originalLabels=Array.from(initial.window.document.querySelectorAll('[data-service-start]:not(#header-start)'),a=>a.textContent.trim());assert.deepEqual(Array.from(d.querySelectorAll('[data-service-start]:not(#header-start)'),a=>a.textContent.trim()),originalLabels,'guest CTA copy outside the header keeps its own context');assert.ok(d.querySelector('a[href="/workspace.html#category/writing"]'));assert.equal(d.querySelectorAll('#status-button').length,1);});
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

test('malformed account responses retain the guest entry and direct writing destination',async t=>{
 for(const user of [{name:'missing id'},{id:123,name:'numeric id'},[]]){
  const d=await page(t,user);
  assert.equal(d.querySelector('#account-button').classList.contains('is-signed-in'),false);
  assert.equal(d.querySelector('#header-start').getAttribute('href'),'/auth.html?mode=register');
  assert.equal(d.querySelector('#hero-writing-start').getAttribute('href'),'/workspace.html#tool/writing');
 }
});
