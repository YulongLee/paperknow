import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {purchaseSelection,mountMemberPlans,mountMemberCheckout,mountCommerce,writingBundles} from '../dist/workspace/membership-purchase.mjs';
import {servicePricingEntry} from '../dist/workspace/service-pricing.mjs';
import {specialistBundleOffers} from '../dist/workspace/specialist-commercial-offers.mjs';
const catalogue=()=>({enabled:true,channels:[{provider:'wechat',ready:true},{provider:'alipay',ready:true}],products:[200,500,1000].map(n=>({id:`credits-${n}`,status:'active',currency:'CNY',priceCents:n*10,entitlementType:'credits',creditAmount:n,entitlement:{type:'credits',creditAmount:n}}))});
const memberProduct=(id,overrides={})=>({id,title:`${id} 会员`,description:'后台发布的会员服务说明。',status:'active',currency:'CNY',priceCents:2899,durationDays:45,entitlementType:'membership',membershipItems:[{key:'review',title:'导师意见修改',quantity:10}],entitlement:{type:'membership',durationDays:45},...overrides});
const settle=()=>new Promise(resolve=>setImmediate(resolve));
const setup=()=>{const dom=new JSDOM('<main class="dashboard"></main>',{url:'http://localhost/workspace.html#membership/plans'});for(const key of ['window','document','localStorage','location'])globalThis[key]=dom.window[key];dom.requests=[];dom.window.fetch=async(url,options)=>{dom.requests.push({url,...options});return {ok:true,json:async()=>catalogue()};};return dom;};
test('live membership catalogue paints at the latest viewport and restores the matching offer focus',async()=>{
 const dom=setup();let finish,y=800;const scrolls=[];dom.window.fetch=async()=>new Promise(resolve=>{finish=resolve;});Object.defineProperty(window,'scrollY',{configurable:true,get:()=>y});window.scrollTo=options=>{scrolls.push(options);y=options.top;};
 try{
  mountMemberPlans();await settle();const root=document.querySelector('.dashboard');root.getBoundingClientRect=()=>({top:100-y,left:0,width:1200,height:2400});const pending=document.querySelector('[data-commerce-offer="member:reading-v1"]');assert.ok(pending);pending.focus({preventScroll:true});y=1200;
  const options=catalogue();options.products.push(memberProduct('reading-v1'));finish({ok:true,json:async()=>options});await settle();const live=document.querySelector('[data-member-product="reading-v1"] [data-commerce-offer="member:reading-v1"]');assert.ok(live);assert.notEqual(live,pending);assert.equal(document.activeElement,live);assert.equal(y,1200);assert.equal(scrolls.length,0);assert.match(root.style.minHeight,/1868px/);assert.equal(dom.requests.length,0);assert.equal(localStorage.length,0);
 }finally{dom.window.close();}
});
test('benchmark prices do not become live billing prices; quantity normalized',()=>{const s=purchaseSelection('professional-v1',3);assert.equal(s.referencePrice,69.9);assert.equal(s.quantity,3);assert.equal(s.price,null);assert.equal(s.paymentEnabled,false);for(const n of [0,-1,366,1.5,'foo'])assert.equal(purchaseSelection('x',n).quantity,1);assert.equal(purchaseSelection('dual',2,'bundle').referencePrice,99);});
test('the unified price entry opens a separate catalogue without reading or changing saved drafts',()=>{const dom=setup();localStorage.setItem('paperknow-drafts','[{"id":"test"}]');document.querySelector('.dashboard').innerHTML=servicePricingEntry(document);assert.ok(document.querySelector('a[href="#membership/pricing"]'));assert.doesNotMatch(document.querySelector('.dashboard').textContent,/本地内容|账户内容|备份/);assert.equal(localStorage.getItem('paperknow-drafts'),'[{"id":"test"}]');dom.window.close();});
test('launch member tiers show exact proposed prices and periods without claiming publication',()=>{const dom=setup();mountMemberPlans();assert.equal(document.querySelectorAll('.purchase-plan').length,3);assert.equal(document.querySelectorAll('.commerce-tabs a').length,3);assert.doesNotMatch(document.querySelector('.dashboard').textContent,/¥10/);assert.match(document.querySelector('.dashboard').textContent,/¥29\.9/);assert.match(document.querySelector('.dashboard').textContent,/¥69\.9/);assert.match(document.querySelector('.dashboard').textContent,/建议价 \/ 30 天 · 未上架/);assert.match(document.querySelector('.dashboard').textContent,/60 次/);assert.equal(localStorage.length,0);dom.window.close();});
test('published membership cards use server identities, exact price and duration with escaped descriptions',async()=>{const dom=setup(),options=catalogue();options.products.push(memberProduct('basic',{title:'基础会员 <img src=x>',description:'仅提供当前说明中的服务。\n<script>测试文本</script>'}),memberProduct('advanced'),memberProduct('premium'));dom.window.fetch=async(url,request)=>{dom.requests.push({url,...request});return {ok:true,json:async()=>options};};localStorage.setItem('paperknow-drafts','[{"id":"preserved"}]');mountMemberPlans();await settle();assert.equal(document.querySelectorAll('.purchase-plan').length,4);assert.deepEqual([...document.querySelectorAll('[data-member-product]')].map(p=>p.dataset.memberProduct),['basic','advanced','premium']);const card=document.querySelector('[data-member-product="basic"]');assert.equal(card.querySelector('h3').textContent,'基础会员 <img src=x>');assert.match(card.querySelector('.purchase-price').textContent,/¥28\.99.*45 天/);assert.equal(card.querySelector('.commerce-member-description').textContent,'仅提供当前说明中的服务。\n<script>测试文本</script>');assert.equal(card.querySelector('a.btn').getAttribute('href'),'#membership/pay?product=basic');assert.equal(card.querySelector('a.btn').textContent.trim(),'确认购买');assert.equal(card.querySelector('img'),null);assert.equal(document.querySelector('script'),null);assert.equal(document.querySelector('[data-member-plan-grid] a[href*="membership/checkout"]'),null);assert.match(document.querySelector('[data-member-status]').textContent,/价格与有效期已核对/);assert.doesNotMatch(document.querySelector('.commerce-center-availability').textContent,/会员订阅周期.*尚未发布/);assert.equal(dom.requests.length,1);assert.equal(dom.requests[0].method,'GET');assert.equal(dom.requests[0].cache,'no-store');assert.equal(localStorage.getItem('paperknow-drafts'),'[{"id":"preserved"}]');dom.window.close();});
test('no published membership keeps clearly labelled reference tiers without inventing a published offer',async()=>{const dom=setup();mountMemberPlans();await settle();assert.equal(document.querySelectorAll('[data-member-product]').length,0);assert.equal(document.querySelectorAll('.purchase-plan').length,3);assert.match(document.querySelector('[data-member-status]').textContent,/正式会员尚未上架.*参考方案/);assert.equal(document.querySelector('[data-member-plan-grid] a[href*="membership/pay"]'),null);assert.equal(localStorage.length,0);dom.window.close();});
test('published memberships use one neutral checkout entry regardless of channel availability',async()=>{const dom=setup(),options=catalogue();options.enabled=false;options.channels.forEach(c=>c.ready=false);options.products.push(memberProduct('premium'));dom.window.fetch=async()=>({ok:true,json:async()=>options});mountMemberPlans();await settle();const card=document.querySelector('[data-member-product="premium"]');assert.equal(card.querySelector('a.btn').getAttribute('href'),'#membership/pay?product=premium');assert.equal(card.querySelector('a.btn').textContent.trim(),'确认购买');assert.doesNotMatch(document.querySelector('.dashboard').textContent,/微信|支付宝|支付渠道待开通/);assert.equal(localStorage.length,0);dom.window.close();});
test('late membership catalogue cannot overwrite a subsequent route',async()=>{const dom=setup();let resolveResponse,signal;dom.window.fetch=async(_url,request)=>{signal=request.signal;return new Promise(resolve=>{resolveResponse=resolve;});};mountMemberPlans();await settle();window.history.replaceState(null,'','#assets');window.dispatchEvent(new window.HashChangeEvent('hashchange'));document.querySelector('.dashboard').innerHTML='<p>文件管理页面</p>';const options=catalogue();options.products.push(memberProduct('basic'));resolveResponse({ok:true,json:async()=>options});await settle();assert.equal(signal.aborted,true);assert.equal(document.querySelector('.dashboard').textContent,'文件管理页面');assert.equal(localStorage.length,0);dom.window.close();});
test('membership catalogue timeout preserves references and ignores a late response even if abort is not respected',async()=>{const dom=setup();let timeoutCallback,resolveResponse,signal;const originalSetTimeout=window.setTimeout.bind(window);window.setTimeout=(callback,delay,...args)=>{if(delay===12000){timeoutCallback=callback;return 998;}return originalSetTimeout(callback,delay,...args);};dom.window.fetch=async(_url,request)=>{signal=request.signal;return new Promise(resolve=>{resolveResponse=resolve;});};mountMemberPlans();await settle();timeoutCallback();assert.equal(signal.aborted,true);assert.match(document.querySelector('[data-member-status]').textContent,/正式会员信息暂未取得/);const options=catalogue();options.products.push(memberProduct('basic'));resolveResponse({ok:true,json:async()=>options});await settle();assert.equal(document.querySelectorAll('[data-member-product]').length,0);assert.equal(document.querySelectorAll('.purchase-plan').length,3);assert.equal(localStorage.length,0);dom.window.close();});
test('bundles preserve independent prices and service counts',()=>{const dom=setup();mountCommerce('bundles');assert.equal(document.querySelectorAll('.purchase-plan').length,5);assert.match(document.querySelector('.dashboard').textContent,/¥79/);assert.doesNotMatch(document.querySelector('.dashboard').textContent,/¥9\.9/);assert.match(document.querySelector('.dashboard').textContent,/¥19\.9/);assert.match(document.querySelector('.dashboard').textContent,/¥29\.9/);assert.match(document.querySelector('.dashboard').textContent,/90 天/);assert.equal(document.querySelector('a[href*="kind=bundle&plan=reading"]'),null);dom.window.close();});
test('quantity updates a current research reference total, rejects fractions and preserves product',()=>{const dom=setup();mountMemberCheckout('polishing',2,'bundle');assert.equal(document.querySelector('#reference-total').textContent,'¥39.8');const input=document.querySelector('#purchase-quantity');input.value='1.5';input.oninput();assert.equal(document.querySelector('#reference-total').textContent,'—');input.value='3';input.oninput();assert.equal(location.hash,'#membership/checkout?kind=bundle&plan=polishing&quantity=3');assert.equal(document.querySelector('#reference-total').textContent,'¥59.7');assert.equal(document.querySelector('.purchase-confirm button').disabled,true);assert.equal(localStorage.length,0);dom.window.close();});
test('credit packs use the three approved prices without changing account balances',async()=>{const dom=setup();mountCommerce('recharge');await settle();assert.equal(document.querySelector('#credit-custom'),null);assert.deepEqual([...document.querySelectorAll('[data-credit]')].map(b=>Number(b.dataset.credit)),[200,500,1000]);for(const [credits,price] of [[200,20],[500,50],[1000,100]]){document.querySelector(`[data-credit="${credits}"]`).click();assert.equal(document.querySelector('#credit-selected-amount').textContent,String(credits));assert.equal(document.querySelector('#credit-selected-price').textContent,String(price));assert.match(document.querySelector('#credit-summary').textContent,new RegExp(`${credits} 科研积分，支付金额 ¥${price}\\.00`));assert.equal(document.querySelector('#credit-checkout').getAttribute('href'),`#membership/pay?product=credits-${credits}`);}assert.match(document.querySelector('.commerce-credit-use-note').textContent,/任务成功后结算/);assert.equal(localStorage.length,0);dom.window.close();});
test('credit purchase chooses only the product and defers payment method to checkout',async()=>{const dom=setup();mountCommerce('recharge');await settle();document.querySelector('[data-credit="500"]').click();assert.equal(document.querySelectorAll('[data-credit-provider]').length,0);assert.equal(document.querySelector('#credit-checkout').getAttribute('href'),'#membership/pay?product=credits-500');assert.doesNotMatch(document.querySelector('.dashboard').textContent,/微信|支付宝/);assert.equal(location.hash,'#membership/plans');assert.equal(document.querySelectorAll('.payment-qr').length,0);assert.equal(dom.requests.filter(r=>r.method!=='GET').length,0);assert.equal(localStorage.length,0);dom.window.close();});
test('credit catalogue updates visible prices, received credits and exchange information from GET only',async()=>{const dom=setup(),options=catalogue();options.products[0].priceCents=2599;options.products[0].creditAmount=250;options.products[0].entitlement.creditAmount=250;options.products[0].title='<img src=x onerror=alert(1)>';dom.window.fetch=async(url,request)=>{dom.requests.push({url,...request});return {ok:true,json:async()=>options};};mountCommerce('recharge');await settle();assert.equal(document.querySelector('[data-credit="200"] [data-credit-amount]').textContent,'250');assert.equal(document.querySelector('[data-credit="200"] [data-credit-price]').textContent,'25.99');assert.equal(document.querySelector('#credit-selected-amount').textContent,'250');assert.equal(document.querySelector('#credit-selected-price').textContent,'25');assert.equal(document.querySelector('#credit-selected-fraction').textContent,'.99');assert.equal(document.querySelector('#credit-selected-rate').textContent,'¥25.99 = 250 积分');assert.equal(document.querySelector('#credit-rate-label').textContent,'¥25.99 = 250 积分');assert.equal(document.querySelector('#credit-checkout').getAttribute('href'),'#membership/pay?product=credits-200');assert.equal(document.querySelector('img[src="x"]'),null);assert.equal(dom.requests.length,1);assert.equal(dom.requests[0].url,'/api/payments/options');assert.equal(dom.requests[0].method,'GET');assert.equal(localStorage.length,0);dom.window.close();});
test('unlisted credit pack stays unavailable without substituting a different sale product',async()=>{const dom=setup(),options=catalogue();options.products=options.products.filter(p=>p.id!=='credits-200');dom.window.fetch=async()=>({ok:true,json:async()=>options});mountCommerce('recharge');await settle();assert.equal(document.querySelector('[data-credit="200"]').disabled,true);assert.match(document.querySelector('[data-credit="200"] [data-credit-status]').textContent,/暂不可购买/);assert.equal(document.querySelector('#credit-checkout').getAttribute('aria-disabled'),'true');assert.equal(document.querySelector('#credit-checkout').getAttribute('href'),null);assert.equal(document.querySelector('#credit-selected-amount').textContent,'200');assert.equal(document.querySelector('#credit-selected-price').textContent,'—');document.querySelector('[data-credit="500"]').click();assert.equal(document.querySelector('#credit-checkout').getAttribute('href'),'#membership/pay?product=credits-500');assert.equal(localStorage.length,0);dom.window.close();});
test('closed channels are checked only at checkout and do not add choices to credit cards',async()=>{const dom=setup(),options=catalogue();options.enabled=false;options.channels.forEach(c=>c.ready=false);dom.window.fetch=async()=>({ok:true,json:async()=>options});mountCommerce('recharge');await settle();assert.equal(document.querySelectorAll('[data-credit-provider]').length,0);assert.equal(document.querySelector('#credit-checkout').getAttribute('href'),'#membership/pay?product=credits-200');assert.equal(document.querySelector('#credit-checkout').textContent,'确认购买');assert.doesNotMatch(document.querySelector('.dashboard').textContent,/微信|支付宝/);assert.equal(document.querySelectorAll('.payment-qr').length,0);assert.equal(localStorage.length,0);dom.window.close();});
test('failed catalogue read keeps reference amounts and directs to preparation without claiming readiness',async()=>{const dom=setup();dom.window.fetch=async(url,request)=>{dom.requests.push({url,...request});throw new Error('offline');};mountCommerce('recharge');await settle();assert.equal(document.querySelector('#credit-selected-price').textContent,'20');assert.equal(document.querySelector('#credit-price-label').textContent,'参考金额');assert.match(document.querySelector('#credit-summary').textContent,/参考展示/);assert.match(document.querySelector('#credit-rate-label').textContent,/待核对/);assert.equal(document.querySelectorAll('[data-credit-provider]').length,0);assert.equal(document.querySelector('#credit-checkout').textContent,'前往收银台核对');assert.equal(document.querySelector('#credit-checkout').getAttribute('href'),'#membership/pay?product=credits-200');assert.ok(dom.requests.every(r=>r.method==='GET'));assert.equal(localStorage.length,0);dom.window.close();});
test('credit read timeout aborts the request and shows reference pricing instead of endless loading',async()=>{const dom=setup();let timeoutCallback,signal;const originalSetTimeout=window.setTimeout.bind(window);window.setTimeout=(callback,delay,...args)=>{if(delay===12000){timeoutCallback=callback;return 997;}return originalSetTimeout(callback,delay,...args);};dom.window.fetch=async(_url,request)=>{signal=request.signal;return new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(Object.assign(new Error('aborted'),{name:'AbortError'})),{once:true}));};mountCommerce('recharge');await settle();timeoutCallback();await settle();assert.equal(signal.aborted,true);assert.equal(document.querySelector('#credit-checkout').textContent,'前往收银台核对');assert.match(document.querySelector('#credit-rate-label').textContent,/待核对/);assert.match(document.querySelector('#credit-summary').textContent,/参考展示/);assert.equal(localStorage.length,0);dom.window.close();});
test('late catalogue response cannot repaint a different page and route change aborts its read',async()=>{const dom=setup();let resolveResponse,signal;dom.window.fetch=async(_url,request)=>{signal=request.signal;return new Promise(resolve=>{resolveResponse=resolve;});};mountCommerce('recharge');await settle();window.history.replaceState(null,'','#projects');window.dispatchEvent(new window.HashChangeEvent('hashchange'));document.querySelector('.dashboard').innerHTML='<p id="new-page">项目页面</p>';assert.equal(signal.aborted,true);resolveResponse({ok:true,json:async()=>catalogue()});await settle();assert.equal(document.querySelector('.dashboard').textContent,'项目页面');assert.equal(localStorage.length,0);dom.window.close();});
test('repeated credit mounts remove the old listener and ignore an aborted previous response',async()=>{const dom=setup(),pending=[];let listeners=0;const add=window.addEventListener.bind(window),remove=window.removeEventListener.bind(window);window.addEventListener=(name,...args)=>{if(name==='hashchange')listeners++;return add(name,...args);};window.removeEventListener=(name,...args)=>{if(name==='hashchange')listeners--;return remove(name,...args);};dom.window.fetch=async(_url,request)=>new Promise(resolve=>pending.push({resolve,signal:request.signal}));mountCommerce('recharge');await settle();mountCommerce('recharge');await settle();assert.equal(listeners,1);assert.equal(pending[0].signal.aborted,true);pending[1].resolve({ok:true,json:async()=>catalogue()});await settle();const stale=catalogue();stale.products[0].priceCents=9999;stale.products[0].entitlement.creditAmount=999;pending[0].resolve({ok:true,json:async()=>stale});await settle();assert.equal(document.querySelector('#credit-selected-price').textContent,'20');assert.equal(document.querySelector('#credit-selected-amount').textContent,'200');mountCommerce('redeem');assert.equal(listeners,1);assert.equal(pending[1].signal.aborted,true);assert.equal(localStorage.length,0);dom.window.close();});
test('purchase routes have independent decorative artwork and a single shared heading',()=>{const dom=setup();mountMemberPlans();assert.equal(document.querySelectorAll('h1').length,1);assert.equal(document.querySelectorAll('.tool-banner').length,1);assert.deepEqual([...document.querySelectorAll('.commerce-center-tab-art img')].map(img=>img.getAttribute('src')),['/workspace/assets/commerce-member-v2.webp','/workspace/assets/commerce-credits-v2.webp','/workspace/assets/commerce-bundles-v2.webp']);assert.equal(document.querySelectorAll('.commerce-center-plan-cover').length,3);assert.equal(document.querySelector('.commerce-center-tab-plans').getAttribute('aria-current'),'page');assert.equal(document.querySelectorAll('.commerce-center-tab[aria-current]').length,1);dom.window.close();});
test('redemption requires a service account and never changes browser drafts or creates a fake order',async()=>{const dom=setup();localStorage.setItem('paperknow-drafts','[{"id":"preserved"}]');window.history.replaceState(null,'','#membership/redeem');window.fetch=async(url,request)=>{dom.requests.push({url,...request});return{ok:false,status:401,json:async()=>({error:'请先登录'})};};mountCommerce('redeem');await settle();const section=document.querySelector('[data-credit-redemption-root]');assert.ok(section.querySelector('form'));assert.equal(section.querySelector('input').disabled,true);assert.ok(section.querySelector('a[href*="auth.html"]'));assert.equal(dom.requests.length,1);assert.equal(dom.requests[0].url,'/api/auth/me');assert.equal(dom.requests[0].method,'GET');assert.equal(localStorage.getItem('paperknow-drafts'),'[{"id":"preserved"}]');dom.window.close();});
test('invalid direct link cannot inject markup or select arbitrary price',()=>{const dom=setup();mountMemberCheckout('<img src=x onerror=alert(1)>',-1,'<script>');assert.equal(document.querySelector('img'),null);assert.match(document.querySelector('.purchase-confirm').textContent,/研读会员/);assert.match(document.querySelector('.purchase-confirm-note').textContent,/未扣款/);dom.window.close();});
const bundleProduct=(id='bundle-dual',overrides={})=>({id,title:'双降服务套餐',description:'后台发布的服务组合和交付说明。',status:'active',purchasable:true,currency:'CNY',priceCents:19888,durationDays:60,entitlementType:'bundle',bundleItems:[{key:'plagiarism-check',title:'查重服务',quantity:3},{key:'dual-reduce',title:'内容修改',quantity:2}],entitlement:{type:'bundle',durationDays:60},...overrides});
test('published member cards expose one exact product entry without payment provider promotion',async()=>{const dom=setup(),options=catalogue();options.products.push(memberProduct('premium'));dom.window.fetch=async()=>({ok:true,json:async()=>options});mountMemberPlans();await settle();assert.equal(document.querySelectorAll('.commerce-supported-payment').length,0);assert.equal(document.querySelector('[data-member-product="premium"] a').getAttribute('href'),'#membership/pay?product=premium');assert.doesNotMatch(document.querySelector('.dashboard').textContent,/微信|支付宝/);assert.equal(localStorage.length,0);dom.window.close();});
test('published bundle uses backend amount duration and quantities with one neutral checkout and GET only',async()=>{const dom=setup(),options=catalogue();options.products.push(bundleProduct('bundle-dual',{title:'套餐 <img src=x>',bundleItems:[{key:'review',title:'修改 <script>文本</script>',quantity:9}]}));dom.window.fetch=async(url,request)=>{dom.requests.push({url,...request});return {ok:true,json:async()=>options};};window.history.replaceState(null,'','#membership/bundles?mode=detect');mountCommerce('bundles');await settle();const card=document.querySelector('[data-bundle-product="bundle-dual"]');assert.equal(card.querySelector('h3').textContent,'套餐 <img src=x>');assert.match(card.querySelector('.purchase-price').textContent,/¥198\.88/);assert.match(card.textContent,/60 天/);assert.match(card.querySelector('ul').textContent,/修改 <script>文本<\/script>\s*× 9/);assert.equal(card.querySelector('img'),null);assert.equal(card.querySelector('script'),null);assert.equal(card.querySelectorAll('.commerce-supported-payment').length,0);assert.doesNotMatch(document.querySelector('.dashboard').textContent,/微信|支付宝/);assert.equal(card.querySelector('.btn').getAttribute('href'),'#membership/pay?product=bundle-dual');assert.match(document.querySelector('[data-revision-bundle-catalogue-status]').textContent,/1 个套餐已上架/);assert.equal(document.querySelectorAll('[data-bundle-product]').length,1);assert.equal(dom.requests.length,2);assert.ok(dom.requests.every(request=>request.url==='/api/payments/options'&&request.method==='GET'&&request.cache==='no-store'));assert.equal(localStorage.length,0);dom.window.close();});
test('published bundles defer method selection to the guarded checkout when channels are closed',async()=>{const dom=setup(),options=catalogue();options.enabled=false;options.channels.forEach(c=>c.ready=false);options.products.push(bundleProduct());dom.window.fetch=async()=>({ok:true,json:async()=>options});window.history.replaceState(null,'','#membership/bundles?mode=detect');mountCommerce('bundles');await settle();const card=document.querySelector('[data-bundle-product]');assert.equal(card.querySelector('.btn').textContent.trim(),'确认购买');assert.equal(card.querySelector('.btn').getAttribute('href'),'#membership/pay?product=bundle-dual');assert.equal(card.querySelectorAll('.commerce-supported-payment').length,0);assert.doesNotMatch(document.querySelector('.dashboard').textContent,/微信|支付宝/);assert.equal(localStorage.length,0);dom.window.close();});
test('unlisted or malformed bundle cannot be upgraded to a live offer using another SKU',async()=>{const dom=setup(),options=catalogue();options.products.push(bundleProduct('bundle-dual',{bundleItems:[{key:'same',title:'重复',quantity:1},{key:'same',title:'重复',quantity:1}]}),bundleProduct('bundle-junior'));dom.window.fetch=async()=>({ok:true,json:async()=>options});mountCommerce('bundles');await settle();assert.equal(document.querySelectorAll('[data-bundle-product]').length,0);assert.match(document.querySelector('[data-bundle-status]').textContent,/套餐尚未上架/);assert.equal(document.querySelectorAll('.commerce-supported-payment').length,0);assert.equal(localStorage.length,0);dom.window.close();});
test('late reads from both bundle sections abort together and cannot repaint another route or mutate local drafts',async()=>{
 const dom=setup(),pending=[];try{
  dom.window.fetch=async(_url,request)=>new Promise(resolve=>pending.push({resolve,signal:request.signal}));localStorage.setItem('paperknow-drafts','[{"id":"kept"}]');mountCommerce('bundles');await settle();assert.equal(pending.length,2);
  window.history.replaceState(null,'','#assets');window.dispatchEvent(new window.HashChangeEvent('hashchange'));document.querySelector('.dashboard').innerHTML='<p>会员页面</p>';assert.ok(pending.every(request=>request.signal.aborted));
  const options=catalogue();options.products.push(bundleProduct());for(const request of pending)request.resolve({ok:true,json:async()=>options});await settle();assert.equal(document.querySelector('.dashboard').textContent,'会员页面');assert.equal(localStorage.getItem('paperknow-drafts'),'[{"id":"kept"}]');
 }finally{dom.window.close();}
});
test('legacy bundle detail resolves only its matching published SKU and confirms one server priced package',async()=>{const dom=setup(),options=catalogue();options.products.push(bundleProduct());dom.window.fetch=async(url,request)=>{dom.requests.push({url,...request});return {ok:true,json:async()=>options};};mountMemberCheckout('dual',3,'bundle');await settle();assert.equal(document.querySelector('.purchase-confirm h2').textContent,'双降服务套餐');assert.match(document.querySelector('.purchase-confirm').textContent,/¥198\.88/);assert.doesNotMatch(document.querySelector('.purchase-confirm').textContent,/¥477/);assert.equal(document.querySelector('#purchase-quantity').value,'1');assert.equal(document.querySelector('#purchase-quantity').disabled,true);assert.equal(document.querySelectorAll('.purchase-confirm .commerce-supported-payment').length,0);assert.doesNotMatch(document.querySelector('.dashboard').textContent,/微信|支付宝/);assert.equal(document.querySelector('.purchase-confirm .btn').getAttribute('href'),'#membership/pay?product=bundle-dual');assert.equal(dom.requests.length,1);assert.equal(dom.requests[0].method,'GET');assert.equal(localStorage.length,0);dom.window.close();});
test('an old detection detail holds off reference quantity changes while still accepting its real published bundle',async()=>{const dom=setup();window.history.replaceState(null,'','#membership/checkout?kind=bundle&plan=dual&quantity=1');let resolveResponse;dom.window.fetch=async()=>new Promise(resolve=>resolveResponse=resolve);mountMemberCheckout('dual',1,'bundle');await settle();const input=document.querySelector('#purchase-quantity');assert.equal(input.disabled,true);input.value='2';input.oninput();assert.match(location.hash,/quantity=1/);const options=catalogue();options.products.push(bundleProduct());resolveResponse({ok:true,json:async()=>options});await settle();assert.equal(input.disabled,true);assert.equal(input.value,'1');assert.equal(document.querySelector('.purchase-confirm .btn').getAttribute('href'),'#membership/pay?product=bundle-dual');assert.match(document.querySelector('.purchase-confirm').textContent,/198\.88/);assert.equal(localStorage.length,0);dom.window.close();});


test('credit sale pauses and shows the reason until a real consumption service is open',async()=>{
 const dom=setup(),options=catalogue();options.products=options.products.map(item=>({...item,purchasable:false,unavailableReason:'积分消费服务尚未开放，当前暂停充值。'}));
 options.billing={services:[{key:'polish',title:'学术润色',mode:'free',creditCost:null,available:true},{key:'review',title:'导师意见修改',mode:'paid',creditCost:12,available:true},{key:'agent',title:'科研智能助手',mode:'disabled',creditCost:null,available:false}]};
 dom.window.fetch=async()=>({ok:true,json:async()=>options});mountCommerce('recharge');await settle();
 assert.equal(document.querySelector('#credit-checkout').getAttribute('aria-disabled'),'true');assert.equal(document.querySelector('#credit-checkout').hasAttribute('href'),false);assert.match(document.querySelector('#credit-summary').textContent,/暂停充值/);
 assert.ok(document.querySelector('[data-commerce-service-prices] a[href="#membership/pricing"]'));assert.equal(document.querySelector('[data-commerce-service-prices] table'),null);dom.window.close();
});


test('published membership requires explicit valid service quotas rather than only a price and period',async()=>{
 const dom=setup(),options=catalogue();options.products.push(memberProduct('missing',{membershipItems:undefined}),memberProduct('empty',{membershipItems:[]}),memberProduct('duplicate',{membershipItems:[{key:'review',title:'修改',quantity:1},{key:'review',title:'修改',quantity:2}]}),memberProduct('bad-count',{membershipItems:[{key:'review',title:'修改',quantity:-1}]}));
 dom.window.fetch=async()=>({ok:true,json:async()=>options});mountMemberPlans();await settle();assert.equal(document.querySelectorAll('[data-member-product]').length,0);assert.equal(document.querySelector('[data-member-plan-grid] a[href*="membership/pay"]'),null);assert.match(document.querySelector('[data-member-status]').textContent,/正式会员尚未上架/);assert.equal(localStorage.length,0);dom.window.close();
});
test('membership quotas nested in the frozen entitlement are visible in both card and legacy confirmation',async()=>{
 const dom=setup(),product=memberProduct('basic',{membershipItems:undefined,entitlement:{type:'membership',durationDays:45,membershipItems:[{key:'review',title:'实际修改额度 <b>内容</b>',quantity:8}]}}),options=catalogue();options.products.push(product);dom.window.fetch=async()=>({ok:true,json:async()=>options});
 mountMemberPlans();await settle();const card=document.querySelector('[data-member-product="basic"]');assert.match(card.querySelector('ul').textContent,/实际修改额度 <b>内容<\/b> × 8 次/);assert.equal(card.querySelector('ul b'),null);
 mountMemberCheckout('standard',1,'member');await settle();const list=document.querySelector('.purchase-checkout-features');assert.match(list.textContent,/实际修改额度 <b>内容<\/b> × 8 次/);assert.equal(list.querySelector('b'),null);assert.match(document.querySelector('.purchase-confirm').textContent,/28\.99/);assert.equal(dom.requests.some(request=>request.method!=='GET'),false);dom.window.close();
});


test('launch member reference totals use integer cents and identify the exact period and non-purchasable status',()=>{
 const dom=setup();try{
  mountMemberCheckout('professional-v1',3,'member');
  assert.equal(document.querySelector('#reference-total').textContent,'¥209.7');
  assert.match(document.querySelector('.purchase-summary').textContent,/30 天/);
  assert.match(document.querySelector('.purchase-summary').textContent,/180 次分项服务/);
  assert.equal(document.querySelector('.purchase-confirm button').disabled,true);
  const quantity=document.querySelector('#purchase-quantity');quantity.value='7';quantity.oninput();
  assert.equal(document.querySelector('#reference-total').textContent,'¥489.3');assert.equal(dom.requests.length,0);
 }finally{dom.window.close();}
});

test('launch bundle references contain real service counts without promoting unconnected database detection',async()=>{
 const dom=setup();try{
  mountCommerce('bundles');await settle();
  assert.deepEqual([...document.querySelectorAll('[data-bundle-plan-grid] .purchase-plan h3')].map(node=>node.textContent),['论文润色套餐','科研演示套餐']);
  assert.deepEqual([...document.querySelectorAll('[data-bundle-plan-grid] .commerce-center-feature-label>span')].map(node=>node.textContent),['25 次总额度','28 次总额度']);
  assert.equal(document.querySelector('[data-bundle-plan-grid] a[href*="membership/pay"]'),null);
  assert.doesNotMatch(document.querySelector('[data-bundle-plan-grid]').textContent,/旗舰版查重|AIGC 检测|无限|保证通过/);
  assert.equal(localStorage.length,0);
 }finally{dom.window.close();}
});


test('recharge offers one catalogue entry instead of expanding every service price',async()=>{
 const dom=setup(),options=catalogue();try{
  options.billing={services:[{key:'agent',title:'科研智能助手',mode:'paid',creditCost:10,available:true}]};
  options.toolBilling={services:[{key:'presentation-ai',title:'AI PPT',effectiveMode:'paid',effectiveCreditCost:50,available:true},{key:'literature-read',title:'文献解读',effectiveMode:'paid',effectiveCreditCost:10,available:true}]};
  dom.window.fetch=async()=>({ok:true,json:async()=>options});mountCommerce('recharge');await settle();
  const prices=document.querySelector('[data-commerce-service-prices]');assert.ok(prices.querySelector('a[href="#membership/pricing"]'));assert.doesNotMatch(prices.textContent,/10 积分|50 积分/);assert.equal(prices.querySelector('details'),null);assert.equal(localStorage.length,0);
 }finally{dom.window.close();}
});

test('an already published custom bundle stays discoverable without replacing reference plans or opening paused products',async()=>{
 const dom=setup(),options=catalogue();try{
  const bundle=(id,extra={})=>({id,title:'自定义科研套餐 <img src=x>',description:'后台已经发布的真实说明',status:'active',currency:'CNY',priceCents:2350,durationDays:60,entitlementType:'bundle',bundleItems:[{key:'literature-read',title:'文献解读',quantity:7}],...extra});
  options.products.push(bundle('research-custom'),bundle('paused-custom',{purchasable:false}));dom.window.fetch=async()=>({ok:true,json:async()=>options});
  mountCommerce('bundles');await settle();const card=document.querySelector('[data-bundle-product="research-custom"]');assert.ok(card);assert.equal(card.querySelector('h3').textContent,'自定义科研套餐 <img src=x>');assert.match(card.textContent,/¥23.5/);assert.match(card.textContent,/60 天/);assert.match(card.textContent,/文献解读 × 7/);assert.equal(card.querySelector('a').getAttribute('href'),'#membership/pay?product=research-custom');assert.equal(card.querySelector('img'),null);assert.equal(document.querySelector('[data-bundle-product="paused-custom"]'),null);assert.equal(document.querySelectorAll('[data-bundle-plan-grid] .purchase-plan').length,3);assert.equal(localStorage.length,0);
 }finally{dom.window.close();}
});

test('the main bundle catalogue shows approved prices and discoverable family tabs without enabling unpublished purchases',async()=>{
 const dom=setup();try{
  mountCommerce('bundles');await settle();
  const nav=document.querySelector('nav[aria-label="专项套餐类型"]');assert.ok(nav);assert.equal(nav.querySelector('[data-bundle-mode="detect"]').getAttribute('aria-current'),'page');assert.equal(nav.querySelector('[data-bundle-mode="writing"]').getAttribute('href'),'#membership/bundles?mode=writing');
  assert.deepEqual([...document.querySelectorAll('[data-revision-bundle] .purchase-price b')].map(node=>node.textContent),['¥59','¥79','¥99']);
  assert.equal(document.querySelector('[data-revision-bundle-offers] a[href*="membership/pay"]'),null);assert.equal(document.querySelectorAll('[data-bundle-plan-grid] .purchase-plan').length,2);assert.ok(dom.requests.every(request=>request.method==='GET'));
 }finally{dom.window.close();}
});

test('old unlisted detection links keep the three specialist plans with approved prices and no payment actions',async()=>{
 const dom=setup();try{
  window.history.replaceState(null,'','#membership/bundles?mode=detect');mountCommerce('bundles');await settle();
  assert.equal(document.querySelectorAll('[data-revision-bundle-offers]').length,1);assert.equal(document.querySelectorAll('[data-revision-bundle]').length,3);assert.equal(document.querySelectorAll('[data-revision-bundle-state="unpublished"]').length,3);assert.equal(document.querySelectorAll('[data-bundle-offers]').length,1);assert.equal(document.querySelectorAll('[data-bundle-plan-grid] .purchase-plan').length,2);
  assert.equal(document.querySelector('[data-bundle-mode="detect"]').getAttribute('aria-current'),'page');assert.ok(document.querySelector('a[href="#membership/bundles"]'));assert.equal(document.querySelector('[data-revision-bundle-offers] a[href*="membership/pay"]'),null);assert.match(document.querySelector('[data-revision-bundle-offers]').textContent,/¥99/);
  mountMemberCheckout('dual',2,'bundle');await settle();assert.match(document.querySelector('.purchase-summary').textContent,/方案价格¥99 \/ 180 天/);assert.equal(document.querySelector('#reference-total').textContent,'¥198');assert.equal(document.querySelector('#purchase-quantity').disabled,true);assert.match(document.querySelector('.purchase-checkout-features').textContent,/AIGC\+重复率双降.*2/);assert.match(document.querySelector('.dashboard').textContent,/方案预览 · 未上架/);assert.equal(document.querySelector('.purchase-confirm button').disabled,true);assert.equal(dom.requests.some(request=>request.method!=='GET'),false);
 }finally{dom.window.close();}
});

test('an actual published deliverable detection bundle keeps its catalogue tab and server-priced checkout entry',async()=>{
 const dom=setup(),options=catalogue();try{options.products.push(bundleProduct('bundle-dual',{title:'实际已上架修改组合',bundleItems:[{key:'review',title:'导师意见修改',quantity:4}]}));dom.window.fetch=async()=>({ok:true,json:async()=>options});mountCommerce('bundles');await settle();const tab=document.querySelector('[data-bundle-mode="detect"]');assert.ok(tab);assert.equal(tab.textContent,'查降套餐');assert.equal(tab.getAttribute('href'),'#membership/bundles?mode=detect');window.history.replaceState(null,'',tab.getAttribute('href'));mountCommerce('bundles');await settle();assert.equal(document.querySelector('[data-bundle-mode="detect"]').getAttribute('aria-current'),'page');assert.equal(document.querySelectorAll('[data-bundle-product]').length,1);assert.match(document.querySelector('[data-bundle-product="bundle-dual"]').textContent,/¥198.88/);assert.equal(document.querySelector('[data-bundle-product="bundle-dual"] a').getAttribute('href'),'#membership/pay?product=bundle-dual');assert.doesNotMatch(document.querySelector('[data-bundle-product="bundle-dual"]').textContent,/¥159|¥99|¥129/);assert.equal(localStorage.length,0);}finally{dom.window.close();}
});

test('the default specialist catalogue contains the three retained plans once alongside the original research bundles',async()=>{
 const dom=setup();try{
  window.history.replaceState(null,'','#membership/bundles');mountCommerce('bundles');await settle();
  assert.equal(document.querySelectorAll('[data-revision-bundle-offers]').length,1);
  assert.equal(document.querySelectorAll('[data-revision-bundle]').length,3);
  assert.equal(document.querySelector('[data-revision-bundle-offers]').dataset.revisionBundleContext,'membership');
  assert.equal(document.querySelectorAll('[data-bundle-plan-grid] .purchase-plan').length,2);
  assert.equal(document.querySelector('.commerce-center-tab-bundles strong').textContent,'专项套餐');
  assert.deepEqual([...document.querySelectorAll('[data-revision-bundle] h3')].map(node=>node.textContent),['查重优化套餐','AI 表达优化套餐','双向优化套餐']);
  assert.ok(document.querySelector('[data-revision-bundle-offers]').compareDocumentPosition(document.querySelector('[data-bundle-offers]'))&window.Node.DOCUMENT_POSITION_FOLLOWING);
  assert.equal(document.querySelector('[data-revision-bundle-offers] a[href*="membership/pay"]'),null);
  assert.match(document.querySelector('[data-revision-bundle-offers]').textContent,/¥79/);assert.doesNotMatch(document.querySelector('[data-revision-bundle-offers]').textContent,/规划：|下方修改方案/);
  assert.equal(dom.requests.length,2);assert.ok(dom.requests.every(request=>request.method==='GET'));assert.equal(localStorage.length,0);
 }finally{dom.window.close();}
});

test('the writing catalogue uses four specialist cards and preserves the two additional research offers',async()=>{
 const dom=setup();try{
  window.history.replaceState(null,'','#membership/bundles?mode=writing');mountCommerce('bundles');await settle();
  assert.equal(document.querySelectorAll('[data-revision-bundle-offers]').length,1);assert.equal(document.querySelector('[data-revision-bundle-offers]').dataset.revisionBundleFamily,'writing');assert.equal(document.querySelectorAll('[data-revision-bundle]').length,4);assert.equal(document.querySelectorAll('[data-bundle-plan-grid] .purchase-plan').length,2);assert.match(document.querySelector('[data-revision-bundle-offers]').textContent,/专科写作套餐/);assert.equal(dom.requests.length,2);assert.ok(dom.requests.every(request=>request.method==='GET'));assert.equal(document.querySelector('[data-revision-bundle-offers] a[href*="membership/pay"]'),null);
 }finally{dom.window.close();}
});

test('repeated specialist mounts clean up both readers and switching purchase tabs leaves no stale listeners',async()=>{
 const dom=setup(),pending=[];let listeners=0;
 const add=window.addEventListener.bind(window),remove=window.removeEventListener.bind(window);
 window.addEventListener=(name,...args)=>{if(name==='hashchange')listeners++;return add(name,...args);};
 window.removeEventListener=(name,...args)=>{if(name==='hashchange')listeners--;return remove(name,...args);};
 try{
  window.history.replaceState(null,'','#membership/bundles');window.fetch=async(_url,request)=>new Promise(resolve=>pending.push({resolve,signal:request.signal}));
  mountCommerce('bundles');await settle();assert.equal(pending.length,2);assert.equal(listeners,2);
  mountCommerce('bundles');await settle();assert.equal(pending.length,4);assert.equal(listeners,2);assert.ok(pending.slice(0,2).every(request=>request.signal.aborted));
  const fresh=catalogue();fresh.products.push(bundleProduct('bundle-dual',{title:'新挂载商品'}));for(const request of pending.slice(2))request.resolve({ok:true,json:async()=>fresh});await settle();
  const old=catalogue();old.products.push(bundleProduct('bundle-dual',{title:'旧挂载商品',priceCents:9999}));for(const request of pending.slice(0,2))request.resolve({ok:true,json:async()=>old});await settle();
  assert.match(document.querySelector('[data-revision-bundle-offers]').textContent,/新挂载商品/);assert.doesNotMatch(document.querySelector('[data-revision-bundle-offers]').textContent,/旧挂载商品/);assert.equal(document.querySelectorAll('[data-revision-bundle-offers]').length,1);
  mountCommerce('redeem');assert.equal(listeners,1);assert.ok(pending.slice(0,4).every(request=>request.signal.aborted));assert.equal(localStorage.length,0);
 }finally{dom.window.close();}
});

test('all specialist cards use the shared research purchase layout and the same guarded detail route',async()=>{
 const dom=setup();try{
  window.history.replaceState(null,'','#membership/bundles');localStorage.setItem('paperknow-drafts','[{"id":"unchanged"}]');mountCommerce('bundles');await settle();
  const cards=[...document.querySelectorAll('.purchase-plan')];assert.equal(cards.length,5);
  for(const card of cards){for(const selector of ['.commerce-center-plan-cover','.purchase-price','.commerce-center-plan-body','.commerce-center-feature-label','ul','.btn.full','.commerce-center-plan-footnote'])assert.ok(card.querySelector(selector),selector);assert.ok(card.querySelector('.btn.full').getAttribute('href').startsWith('#membership/checkout?kind=bundle&plan='));}
  assert.equal(document.querySelector('[data-revision-bundle-details],.revision-bundle-art,.revision-bundle-price,.revision-bundle-card'),null);
  const before=dom.requests.length;
  for(const id of ['rewrite','reduce','dual']){
   const link=document.querySelector('[data-revision-bundle="bundle-'+id+'"] .btn.full');assert.equal(link.getAttribute('href'),'#membership/checkout?kind=bundle&plan='+id+'&quantity=1');
  }
  mountMemberCheckout('dual',1,'bundle');await settle();assert.match(document.querySelector('.purchase-checkout-features').textContent,/AIGC\+重复率双降.*2/);assert.equal(document.querySelector('.purchase-confirm button').disabled,true);assert.equal(document.querySelector('.purchase-confirm a[href*="membership/pay"]'),null);assert.equal(document.querySelector('#reference-total').textContent,'¥99');
  assert.equal(dom.requests.length,before+1);assert.ok(dom.requests.every(request=>request.method==='GET'));assert.equal(localStorage.getItem('paperknow-drafts'),'[{"id":"unchanged"}]');
 }finally{dom.window.close();}
});


test('four writing packages match the supplied prices and seven per-degree allowances in cards and details',async()=>{
 for(const [id,name,price,changes] of [['junior','专科',129,5],['bachelor','本科',169,7],['master','硕士',269,10],['doctor','博士',399,15]]){
  const dom=setup();try{
   window.history.replaceState(null,'','#membership/bundles?mode=writing');mountCommerce('bundles');await settle();
   const card=document.querySelector('.commerce-center-plan-'+id);assert.ok(card);assert.equal(card.querySelector('.purchase-price b').textContent,'¥'+price);assert.match(card.querySelector('.purchase-price').textContent,/未上架/);assert.equal(card.querySelectorAll('li').length,7);
   const expected=[`毕业论文-${name} × 1 次`,'开题 PPT × 1 次',`在线修改 × ${changes} 次`,`任务书-${name} × 1 次`,`开题报告-${name} × 1 次`,`文献综述-${name} × 1 次`,'答辩 PPT 基础版 × 1 次'];
   assert.deepEqual([...card.querySelectorAll('li')].map(node=>node.textContent),expected);
   assert.equal(card.querySelector('a').getAttribute('href'),`#membership/checkout?kind=bundle&plan=${id}&quantity=1`);assert.equal(document.querySelector('[data-bundle-mode="writing"]').getAttribute('aria-current'),'page');
   mountMemberCheckout(id,1,'bundle');await settle();assert.match(document.querySelector('.purchase-summary').textContent,new RegExp('¥'+price));assert.equal(document.querySelector('#reference-total').textContent,'¥'+price);assert.deepEqual([...document.querySelectorAll('.purchase-checkout-features li')].map(node=>node.textContent),expected);assert.equal(document.querySelector('.purchase-confirm button').disabled,true);assert.equal(document.querySelector('[href*="membership/pay"]'),null);assert.ok(dom.requests.every(request=>request.method==='GET'));assert.equal(localStorage.length,0);
  }finally{dom.window.close();}
 }
 assert.deepEqual(writingBundles.map(p=>p.priceCents),[12900,16900,26900,39900]);
});


test('switching specialist families preserves one shared purchase layout and the same research section',async()=>{
 const dom=setup();try{
  let detectFrame,researchMarkup;
  for(const [family,count] of [['detect',3],['writing',4],['detect',3]]){
   window.history.replaceState(null,'','#membership/bundles?mode='+family);const mounted=mountCommerce('bundles');await settle();
   const section=document.querySelector('[data-revision-bundle-offers]'),nav=document.querySelector('nav[aria-label="专项套餐类型"]'),research=document.querySelector('[data-bundle-offers]');
   assert.equal(document.querySelectorAll('[data-revision-bundle-offers]').length,1);assert.equal(section.dataset.revisionBundleFamily,family);assert.equal(section.dataset.specialistPanel,family);assert.equal(section.querySelectorAll('[data-revision-bundle]').length,count);
   assert.equal(nav.querySelectorAll('a').length,3);assert.equal(nav.querySelectorAll('[aria-current="page"]').length,1);assert.equal(nav.querySelector('[aria-current="page"]').dataset.bundleMode,family);
   assert.equal(section.querySelectorAll('.purchase-plans.commerce-center-plan-grid').length,1);assert.equal(research.querySelectorAll('.purchase-plan').length,2);assert.ok(section.compareDocumentPosition(research)&window.Node.DOCUMENT_POSITION_FOLLOWING);
   const frame=card=>[card.tagName,[...card.classList].filter(name=>!/^commerce-center-plan-(rewrite|reduce|dual|junior|bachelor|master|doctor)$/.test(name)&&name!=='featured').sort(),[...card.children].map(node=>node.className),[...card.querySelector('.commerce-center-plan-body').children].map(node=>node.tagName)];
   for(const card of section.querySelectorAll('[data-revision-bundle]')){const current=frame(card);if(detectFrame)assert.deepEqual(current,detectFrame);else detectFrame=current;assert.match(card.querySelector('.purchase-price span').textContent,/180 天/);assert.match(card.querySelector('.btn').getAttribute('href'),/^#membership\/checkout\?kind=bundle&plan=[a-z]+&quantity=1$/);}
   if(researchMarkup)assert.equal(research.innerHTML,researchMarkup);else researchMarkup=research.innerHTML;
   assert.equal(document.querySelector('a[href*="membership/pay"]'),null);assert.equal(localStorage.length,0);mounted.dispose();
  }
  assert.equal(dom.requests.length,6);assert.ok(dom.requests.every(request=>request.method==='GET'&&request.url==='/api/payments/options'));
 }finally{dom.window.close();}
});

test('all seven published specialist products use exact server quotas and neutral checkout in both families',async()=>{
 const dom=setup(),options=catalogue(),products=specialistBundleOffers.map(offer=>({...structuredClone(offer),status:'active',purchasable:true,entitlement:{type:'bundle',durationDays:offer.durationDays,bundleItems:structuredClone(offer.bundleItems)}}));
 try{
  assert.deepEqual(products.map(product=>product.priceCents),[5900,7900,9900,12900,16900,26900,39900]);assert.ok(products.every(product=>product.durationDays===180));
  options.products.push(...products);dom.window.fetch=async(url,request)=>{dom.requests.push({url,...request});return {ok:true,json:async()=>options};};
  const seen=[];
  for(const [family,count] of [['detect',3],['writing',4]]){
   window.history.replaceState(null,'','#membership/bundles?mode='+family);const mounted=mountCommerce('bundles');await settle();
   const root=document.querySelector('[data-revision-bundle-offers]'),cards=[...root.querySelectorAll('[data-bundle-product]')];assert.equal(cards.length,count);assert.match(root.querySelector('[role="status"]').textContent,new RegExp(count+' 个套餐已上架'));
   for(const card of cards){const product=products.find(product=>product.id===card.dataset.bundleProduct);seen.push(product.id);assert.equal(card.querySelector('h3').textContent,product.title);assert.equal(card.querySelector('.purchase-price b').textContent,'¥'+product.priceCents/100);assert.match(card.querySelector('.commerce-center-audience').textContent,/180 天/);assert.deepEqual([...card.querySelectorAll('ul li')].map(node=>node.textContent),product.bundleItems.map(item=>item.title+' × '+item.quantity));assert.equal(card.querySelector('.btn').getAttribute('href'),'#membership/pay?product='+product.id);assert.match(card.querySelector('.btn').textContent,/确认购买/);assert.equal(card.querySelectorAll('.commerce-supported-payment,[data-credit-provider],input,button').length,0);}
   assert.equal(document.querySelectorAll('[data-bundle-plan-grid] .purchase-plan').length,2);assert.equal(document.querySelectorAll('[data-bundle-plan-grid] [data-bundle-product]').length,0);assert.doesNotMatch(document.querySelector('.dashboard').textContent,/微信|支付宝|旗舰版|待开放|保证通过/);mounted.dispose();
  }
  assert.deepEqual(seen,products.map(product=>product.id));assert.equal(new Set(seen).size,7);assert.equal(dom.requests.length,4);assert.ok(dom.requests.every(request=>request.method==='GET'&&request.url==='/api/payments/options'&&request.cache==='no-store'));assert.equal(localStorage.length,0);
 }finally{dom.window.close();}
});

test('the reading package uses only the live membership price, period, quotas and checkout',async()=>{
 const dom=setup();
 try{
  const options=catalogue();
  options.products.push(memberProduct('reading-v1',{
   title:'研读会员 <b>春季</b>',priceCents:3912,
   membershipItems:[
    {key:'light-ai',title:'轻量 AI 共用次数',quantity:72},
    {key:'translation-pages',title:'整篇翻译',quantity:32},
    {key:'parse-pages',title:'PDF 解析',quantity:90},
    {key:'cloud-mb',title:'云文件容量',quantity:3072}
   ]
  }),memberProduct('professional-v1'),bundleProduct('bundle-reading'));
  let resolveCatalogue;
  dom.window.fetch=(url,request)=>{
   dom.requests.push({url,...request});
   return new Promise(resolve=>{resolveCatalogue=resolve;});
  };
  window.history.replaceState(null,'','#membership/bundles?mode=reading');
  const page=mountCommerce('bundles');
  await settle();
  const panel=document.querySelector('[data-reading-pack]');
  assert.equal(document.querySelector('[data-bundle-mode][aria-current]').dataset.bundleMode,'reading');
  assert.equal(document.querySelector('[data-revision-bundle-offers],[data-bundle-plan-grid]'),null);
  assert.doesNotMatch(panel.textContent,/¥/);
  assert.equal(panel.querySelector('a'),null);
  resolveCatalogue({ok:true,json:async()=>options});
  await settle();
  const cards=panel.querySelectorAll('.purchase-plan');
  assert.equal(cards.length,1);
  const card=cards[0],cover=card.querySelector('.commerce-center-plan-cover');
  assert.match(cover.querySelector('.purchase-price').textContent,/¥\s*39\.12/);
  assert.match(cover.textContent,/45\s*天/);
  assert.match(panel.textContent,/研读会员 <b>春季<\/b>/);
  assert.equal(panel.querySelector('h3 b,details b'),null);
  const body=card.querySelector('.commerce-center-plan-body'),list=body.querySelector('ul');
  const labels=[...list.querySelectorAll('li')].map(el=>el.textContent.replace(/\s+/g,''));
  const expected=[['轻量AI共用次数','72次'],['整篇翻译','32页'],['PDF解析','90页'],['云文件容量','3GB']];
  assert.equal(labels.length,expected.length);
  for(const [title,quota] of expected){
   assert.ok(labels.some(label=>label.includes(title)&&label.includes(quota)),title+' '+quota);
  }
  assert.match(panel.textContent,/不自动续费/);
  assert.match(panel.textContent,/问答/);
  assert.match(panel.textContent,/原文页数/);
  assert.match(panel.querySelector('details').textContent,/下一周期/);
  const buy=body.querySelector('a[href="#membership/pay?product=reading-v1"]');
  assert.ok(buy);
  assert.ok(list.compareDocumentPosition(buy)&dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
  assert.equal(document.querySelectorAll('a[href*="membership/pay"]').length,1);
  assert.deepEqual(dom.requests.map(request=>[request.url,request.method]),[['/api/payments/options','GET']]);
  page.dispose();
 }finally{dom.window.close();}
});

test('the reading package withholds purchase when the listing, catalogue or payment channel is unavailable',async()=>{
 const dom=setup(),member=memberProduct('reading-v1'),legacy=bundleProduct('bundle-reading');
 try{
  window.history.replaceState(null,'','#membership/bundles?mode=reading');
  const base={...catalogue(),products:[member]};
  const cases=[
   [null,'无法加载'],
   [{...base,products:[legacy,memberProduct('professional-v1')]},'暂不可购买'],
   [{...base,products:[{...member,status:'inactive'}]},'暂不可购买'],
   [{...base,products:[{...member,purchasable:false}]},'暂不可购买'],
   [{...base,products:[member,member]},'暂不可购买'],
   [{...base,products:[{...member,priceCents:0}]},'暂不可购买'],
   [{...base,products:[bundleProduct('reading-v1')]},'暂不可购买'],
   [{...base,products:[{...member,entitlementType:'bundle'}]},'暂不可购买'],
   [{...base,products:[{...member,durationDays:14}]},'暂不可购买'],
   [{...base,channels:[{provider:'unknown',ready:true},{provider:'wechat',ready:false}]},'支付暂不可用'],
   [{...base,enabled:false},'支付暂不可用']
  ];
  for(const [options,message] of cases){
   dom.window.fetch=async()=>({ok:options!==null,json:async()=>options});
   const page=mountCommerce('bundles');
   await settle();
   const panel=document.querySelector('[data-reading-pack]');
   assert.match(panel.querySelector('[role="status"]').textContent,new RegExp(message));
   assert.equal(panel.querySelector('a'),null);
   if(message!=='支付暂不可用')assert.doesNotMatch(panel.textContent,/¥/);
   page.dispose();
  }
 }finally{dom.window.close();}
});

test('published reading terms share one storefront, preserve sorted prices and expose only backed instalments',async()=>{
 const dom=setup();
 try{
  const term=(id,days,periods,priceCents)=>{
   const scope={readingTerm:{family:'reading-v1',periods}};
   return memberProduct(id,{durationDays:days,priceCents,scope,purchasable:true,entitlement:{type:'membership',durationDays:days,scope}});
  };
  const quarter=term('reading-quarter-v1',90,3,7900),year=term('reading-year-v1',365,12,23900);
  const monthly=memberProduct('reading-v1',{priceCents:2990}),options=catalogue();
  options.products=[year,memberProduct('professional-v1'),monthly,quarter];
  dom.window.fetch=async()=>({ok:true,json:async()=>options});
  window.history.replaceState(null,'','#membership/bundles?mode=reading');
  const view=mountCommerce('bundles');await settle();
  const cards=[...document.querySelectorAll('[data-reading-pack] [data-member-product]')];
  assert.deepEqual(cards.map(card=>card.dataset.memberProduct),[monthly.id,quarter.id,year.id]);
  assert.deepEqual(cards.map(card=>card.querySelector('a.btn').hash),[monthly,quarter,year].map(p=>'#membership/pay?product='+p.id));
  assert.match(cards[2].textContent,/12 期.*末期 35 天/);
  assert.match(cards[1].querySelector('ul').textContent,/10 次 \/ 期/);
  assert.match(cards[1].querySelector('details').textContent,/月卡、季卡或年卡/);view.dispose();
  // A stale catalogue exposing an annual SKU without its grant schedule cannot open its checkout.
  options.products=[monthly,{...year,entitlement:{...year.entitlement,scope:{}}}];
  const next=mountCommerce('bundles');await settle();
  assert.equal(document.querySelectorAll('[data-reading-pack] [data-member-product]').length,1);next.dispose();
 }finally{dom.window.close();}
});
