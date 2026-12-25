import test from 'node:test';
import assert from 'node:assert/strict';
import {page} from './helpers/home-page.mjs';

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
