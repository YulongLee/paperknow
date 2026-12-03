import {readingPeriodSummary,readingSnapshotPeriods,validReadingOffer} from './reading-membership-display.mjs';
import {entitlementUnit,readingMembershipPeriods} from './v1-pricing.mjs';
import {toolBanner} from './tool-banner.mjs';
import {esc,icon} from './ui.mjs';
import {withStableView} from './view-stability.mjs';

const mounts=new WeakMap();
const providerLabels={wechat:'微信支付',alipay:'支付宝'};
const statusLabels={pending:'待支付',paid:'支付成功',failed:'支付未完成',expired:'订单已过期',closed:'已关闭',cancelled:'已取消',refunded:'已退款'};
const pending=item=>item?.status==='pending';
const money=value=>Number.isSafeInteger(value)&&value>=0?'¥'+(value/100).toFixed(2):'金额待确认';
const date=value=>{const d=new Date(value);return Number.isNaN(d.getTime())?'时间未记录':new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',dateStyle:'medium',timeStyle:'short',hour12:false}).format(d);};
const channelName=value=>providerLabels[value]||'支付渠道';
const checkoutHref=({productId,orderId}={})=>'#membership/pay'+(orderId?'?order='+encodeURIComponent(orderId):productId?'?product='+encodeURIComponent(productId):'');
const loginHref=()=>'/auth.html?mode=login&next='+encodeURIComponent(location.pathname+location.search+location.hash);
const pagePayment=item=>item?.provider==='alipay'&&((item.paymentUrl!==undefined&&item.paymentUrl!==null)||(item.paymentQrUrl!==undefined&&item.paymentQrUrl!==null));
const createLabel=provider=>provider==='alipay'?'创建支付宝付款订单':provider==='wechat'?'生成微信支付二维码':'请选择支付方式';

// A handoff is only an official cashier link for this exact order. Payment
// confirmation still comes exclusively from the authenticated server query.
function alipayPageURL(item,value,qr=false){
 try{
  if(!pagePayment(item)||item.status!=='pending'||item.currency!=='CNY'||typeof value!=='string'||value.length>8192||!Number.isSafeInteger(item.amountCents)||item.amountCents<=0)return null;
  const url=new URL(value),keys=['app_id','method','format','charset','sign_type','timestamp','version','biz_content','notify_url','return_url','sign'],fields=Object.create(null);
  if(url.origin!=='https://openapi.alipay.com'||url.pathname!=='/gateway.do'||url.username||url.password||url.hash)return null;
  for(const [key,value]of url.searchParams){if(!keys.includes(key)||Object.hasOwn(fields,key))return null;fields[key]=value;}
  if(keys.some(key=>!fields[key])||!/^\d{12,32}$/.test(fields.app_id)||fields.method!=='alipay.trade.page.pay'||fields.format!=='JSON'||fields.charset!=='utf-8'||fields.sign_type!=='RSA2'||fields.version!=='1.0'||!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(fields.timestamp)||fields.notify_url!=='https://paperknow.cn/api/payments/notify/alipay'||fields.return_url!=='https://paperknow.cn/api/payments/return/alipay?order='+encodeURIComponent(item.id)||!/^([A-Za-z0-9+/]{4}){85,}([A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(fields.sign)||fields.sign.length>2048)return null;
  // The expected payload is a flat string object. Read it without silently
  // accepting duplicate keys as JSON.parse alone would do.
  const source=fields.biz_content,biz=Object.create(null);let offset=0;
  const skip=()=>{while(offset<source.length&&/\s/.test(source[offset]))offset++;};
  const string=()=>{const match=/^"(?:[^"\\]|\\.)*"/.exec(source.slice(offset));if(!match)throw new Error('invalid field');offset+=match[0].length;return JSON.parse(match[0]);};
  skip();if(source[offset++]!=='{')return null;
  while(offset<source.length){skip();const key=string();skip();if(source[offset++]!==':'||Object.hasOwn(biz,key))return null;skip();biz[key]=string();skip();if(source[offset]==='}'){offset++;break;}if(source[offset++]!==',')return null;}
  skip();const required=['out_trade_no','product_code','total_amount','subject','seller_id','time_expire',...(qr?['qr_pay_mode','qrcode_width']:[])],expires=Date.parse(item.expiresAt),chinaTime=Number.isFinite(expires)?new Date(expires+8*3600000).toISOString().slice(0,19).replace('T',' '):'';
  if(offset!==source.length||Object.keys(biz).length!==required.length||required.some(key=>!biz[key])||Object.keys(biz).some(key=>!required.includes(key))||biz.out_trade_no!==item.outTradeNo||!/^\w{1,64}$/.test(biz.out_trade_no)||biz.product_code!=='FAST_INSTANT_TRADE_PAY'||biz.total_amount!==(item.amountCents/100).toFixed(2)||!/^\d{10,32}$/.test(biz.seller_id)||biz.subject!==item.title||!biz.subject.trim()||/[\u0000-\u001f]/.test(biz.subject)||!chinaTime||biz.time_expire!==chinaTime||(qr&&(biz.qr_pay_mode!=='4'||biz.qrcode_width!=='244')))return null;
  return {href:url.href,fields,biz};
 }catch{return null;}
}
function alipayCashierURL(item){return alipayPageURL(item,item?.paymentUrl)?.href||null;}
function alipayQRCodeURL(item){
 const cashier=alipayPageURL(item,item?.paymentUrl),qr=alipayPageURL(item,item?.paymentQrUrl,true);
 if(!cashier||!qr)return null;
 // Both signed views must refer to the same frozen merchant and order.
 if(Object.keys(cashier.fields).some(key=>!['biz_content','sign'].includes(key)&&cashier.fields[key]!==qr.fields[key])||Object.keys(cashier.biz).some(key=>cashier.biz[key]!==qr.biz[key]))return null;
 return qr.href;
}
function clearCashierFrames(container){container.querySelectorAll('[data-payment-alipay-qr]').forEach(frame=>{frame.removeAttribute('src');frame.remove();});}

function stylesheet(){if(!document.getElementById('paperknow-payment-styles')){const link=document.createElement('link');link.id='paperknow-payment-styles';link.rel='stylesheet';link.href='/workspace/payment.css';document.head.append(link);}}
function heading(title,description,orders=false){if(orders)return toolBanner('orders',{title,description,extraClass:'payment-heading',actions:`<a class="btn secondary" href="${checkoutHref()}">${icon('diamond',16)}查看可购服务</a>`});return `<header class="payment-heading"><div><span class="payment-eyebrow">PAPERKNOW · CHECKOUT</span><h1>${title}</h1><p>${description}</p></div><a class="btn secondary" href="#orders">${icon('file',16)}我的订单</a></header>`;}
function login(){return `<section class="payment-card payment-empty">${icon('user',32)}<h2>登录后查看账户与支付订单</h2><p>订单和购买记录保存到你的 PaperKnow 账户，不会写入本地草稿。</p><a class="btn primary" href="${esc(loginHref())}">登录账户 ${icon('arrow',16)}</a></section>`;}
function retry(message){return `<section class="payment-card payment-empty">${icon('clock',32)}<h2>暂时无法读取支付信息</h2><p>${esc(message)}</p><button class="btn secondary" data-payment-retry>重新读取</button></section>`;}
function entitlementText(value){if(!value||typeof value!=='object')return '';const parts=[];if(value.type==='credits'&&Number.isSafeInteger(value.creditAmount)&&value.creditAmount>0)parts.push(`${value.creditAmount} 科研积分`);if(Number.isSafeInteger(value.quantity)&&value.quantity>0)parts.push(`${value.quantity} ${value.type==='credits'?'科研积分':value.type==='storage'?'存储额度':'份权益'}`);if(Number.isSafeInteger(value.durationDays)&&value.durationDays>0)parts.push(`有效期 ${value.durationDays} 天`);return parts.join(' · ');}
function entitlementSnapshot(item){const nested=item?.entitlement&&typeof item.entitlement==='object'?item.entitlement:{};return {...nested,type:item?.entitlementType||nested.type,creditAmount:item?.creditAmount??nested.creditAmount,durationDays:item?.durationDays??nested.durationDays,bundleItems:item?.bundleItems??nested.bundleItems,membershipItems:item?.membershipItems??nested.membershipItems};}
function purchaseType(item){return {membership:'会员订阅',credits:'科研积分',bundle:'服务套餐'}[entitlementSnapshot(item).type]||'服务订单';}
function bundleItems(item){const snapshot=entitlementSnapshot(item);const items=snapshot.type==='membership'?snapshot.membershipItems:snapshot.type==='bundle'?snapshot.bundleItems:null;return Array.isArray(items)?items.filter(part=>part&&typeof part.title==='string'&&Number.isSafeInteger(part.quantity)&&part.quantity>0):[];}
function bundleMarkup(item){
 const parts=bundleItems(item),periods=readingSnapshotPeriods(item);
 return parts.length?`<span class="payment-bundle-items">${parts.map(part=>{
  const gb=part.key==='cloud-mb'&&part.quantity%1024===0;
  const amount=(gb?part.quantity/1024:part.quantity)+' '+(gb?'GB':entitlementUnit(part.key));
  const suffix=periods>1?(part.key==='cloud-mb'?'（全期）':' / 期'):'';
  return `<span><span>${esc(part.title)}</span><b>× ${amount}${suffix}</b></span>`;
 }).join('')}</span>`:'';
}
function entitlementRows(item){const value=entitlementSnapshot(item),days=Number.isSafeInteger(value.durationDays)&&value.durationDays>0?value.durationDays:null,credits=Number.isSafeInteger(value.creditAmount)&&value.creditAmount>0?value.creditAmount:Number.isSafeInteger(value.quantity)&&value.quantity>0?value.quantity:null;return `<div><dt>商品类型</dt><dd>${purchaseType(item)}</dd></div>${value.type==='credits'?`<div><dt>到账积分</dt><dd>${credits===null?'以商品说明为准':credits+' 科研积分'}</dd></div>`:`<div><dt>购买数量</dt><dd>${value.type==='bundle'?'1 套':'1 份'}</dd></div>`}${days?`<div><dt>${value.type==='membership'?'会员有效期':value.type==='bundle'?'套餐有效期':'权益有效期'}</dt><dd>${days} 天</dd></div>`:''}${readingSnapshotPeriods(item)>1?`<div><dt>权益发放</dt><dd>${readingPeriodSummary(readingSnapshotPeriods(item))}</dd></div>`:''}`;}
function paidAccountLabel(item){return {membership:'查看会员权益',credits:'查看账户科研积分',bundle:'查看账户已购套餐'}[entitlementSnapshot(item).type]||'查看账户权益与积分';}
function selectionHref(item){if(readingMembershipPeriods(item?.id))return '#membership/bundles?mode=reading';return {membership:'#membership/plans',credits:'#membership/recharge',bundle:'#membership/bundles'}[entitlementSnapshot(item).type]||'#membership/plans';}

function lifecycle(container){
 if(!container)throw new Error('未找到支付页面容器');
 mounts.get(container)?.();stylesheet();
 let alive=true,ownerId=null;const controllers=new Set(),timers=new Set(),listeners=[];
 const accountChanged=()=>{const error=Object.assign(new Error('登录账户已变化，请重新打开支付页面核对。'),{status:409,code:'ACCOUNT_CHANGED'});state.cleanup();withStableView(container,()=>{container.innerHTML=heading('账户已变化','已隐藏原账户订单与付款信息，请重新进入核对。',true)+login();});return error;};
 const state={container,get alive(){return alive&&container.isConnected;},later(fn,delay){const id=setTimeout(()=>{timers.delete(id);if(state.alive)fn();},delay);timers.add(id);return id;},clear(id){clearTimeout(id);timers.delete(id);},listen(target,name,fn){target.addEventListener(name,fn);listeners.push([target,name,fn]);},abort(){for(const controller of controllers)controller.abort();controllers.clear();},bindOwner(id){if(typeof id!=='string'||!id)throw accountChanged();if(ownerId&&ownerId!==id)throw accountChanged();ownerId=id;},async api(path,data){
  if(!state.alive)throw new DOMException('页面已切换','AbortError');
  const controller=new AbortController();controllers.add(controller);const timeout=state.later(()=>controller.abort(),20000);
  try{
   const headers={...(data===undefined?{}:{'Content-Type':'application/json'}),...(ownerId?{'X-PaperKnow-User':ownerId}:{})};
   const response=await fetch('/api'+path,{method:data===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',headers,body:data===undefined?undefined:JSON.stringify(data),signal:controller.signal});
   let value;try{value=await response.json();}catch{throw new Error('服务暂时无法响应，请稍后重试。');}
   if(!state.alive)throw new DOMException('页面已切换','AbortError');
   if(!response.ok){if(response.status===409&&value?.code==='ACCOUNT_CHANGED')throw accountChanged();const error=new Error(typeof value?.error==='string'?value.error:'请求未完成，请稍后重试。');error.status=response.status;error.code=value?.code;if(error.status===401&&ownerId)throw accountChanged();throw error;}
   if(path==='/auth/me'){if(ownerId&&value.user?.id!==ownerId)throw accountChanged();}
   else if(ownerId){const me=await state.api('/auth/me');if(me.user?.id!==ownerId)throw accountChanged();}
   if(!state.alive)throw new DOMException('页面已切换','AbortError');return value;
  }finally{state.clear(timeout);controllers.delete(controller);}
 },cleanup(){if(!alive)return;alive=false;clearCashierFrames(container);container.querySelectorAll('[data-payment-cashier]').forEach(link=>link.removeAttribute('href'));state.abort();for(const id of timers)clearTimeout(id);timers.clear();for(const [target,name,fn] of listeners)target.removeEventListener(name,fn);if(mounts.get(container)===state.cleanup)mounts.delete(container);}};
 mounts.set(container,state.cleanup);
 state.listen(window,'hashchange',state.cleanup);
 return state;
}

async function defaultQRCode(content){const {toDataURL}=await import('../vendor/payment-qr.mjs');return toDataURL(content,{width:244,margin:2,errorCorrectionLevel:'M',color:{dark:'#12213aff',light:'#ffffffff'}});}

/** Mount a checkout using only the authenticated server catalogue and order state. */
export async function renderPaymentCheckout({productId,orderId,provider:preferredProvider,container=document.querySelector('.dashboard'),navigate,renderQRCode=defaultQRCode}={}){
 const state=lifecycle(container),q=selector=>container.querySelector(selector);
 const paintContent=markup=>withStableView(container,()=>{q('.payment-content').innerHTML=markup;});
 let options={enabled:false,channels:[],products:[]},selectedProduct='',provider='',order=null,operation=0,paint=0,creating=false,querying=false,idempotencyKey='',pollTimer=null,tickTimer=null,iframeTimer=null;
 const expired=()=>pending(order)&&Number.isFinite(Date.parse(order.expiresAt))&&Date.parse(order.expiresAt)<=Date.now();
 function stopTimers(){state.clear(pollTimer);state.clear(tickTimer);state.clear(iframeTimer);pollTimer=null;tickTimer=null;iframeTimer=null;}
 function clearOrder(){operation++;state.abort();stopTimers();clearCashierFrames(container);order=null;creating=false;querying=false;idempotencyKey='';}
 function notice(message,error=false){const target=q('[data-payment-notice]');if(target){target.textContent=message;target.classList.toggle('is-error',error);}}
 function channelReady(){return options.enabled&&['wechat','alipay'].includes(provider)&&options.channels.some(channel=>channel&&channel.provider===provider&&channel.ready===true);}
 function availableChannels(){return options.enabled?['wechat','alipay'].filter(value=>options.channels.some(channel=>channel&&channel.provider===value&&channel.ready===true)):[];}
 function currentProduct(){return options.products.find(product=>product.id===selectedProduct);}
 function shell(){withStableView(container,()=>{container.innerHTML=heading('安全支付','确认已开放的服务与金额，选择可用的付款方式继续。')+'<div class="payment-content"></div>';});}
 function emptyCatalogue(){q('.payment-content').innerHTML=`<section class="payment-card payment-empty">${icon('shield',34)}<h2>可购服务正在准备中</h2><p>正式商品、价格和权益确认后会在这里展示。当前不会创建付款订单。</p><a class="btn secondary" href="#home">继续使用工作台</a></section>`;}
 function pausedPayments(){const unavailable=currentProduct()?.purchasable===false?currentProduct().unavailableReason:'';q('.payment-content').innerHTML=`<section class="payment-card payment-empty">${icon('shield',34)}<h2>当前暂停收款</h2><p>${esc(unavailable||'暂时没有可用的付款方式，请稍后再试。')}当前不会创建付款订单；已有订单仍可查看与查询。</p><a class="btn secondary" href="#orders">查看已有订单</a></section>`;}
 function selection(message=''){
  return withStableView(container,()=>{
  stopTimers();const product=currentProduct(),fixedProduct=Boolean(productId&&product?.id===productId),visibleProducts=fixedProduct?[product]:options.products,channels=availableChannels();
  if(!channels.length){pausedPayments();return;}
  if(!options.products.length){emptyCatalogue();return;}
  q('.payment-content').innerHTML=`<div class="payment-checkout-grid"><section class="payment-card payment-selection"><div class="payment-section-heading"><span class="payment-step">01</span><div><h2>${fixedProduct?'确认商品':'选择服务'}</h2><p>商品说明与价格由 PaperKnow 后台发布。${fixedProduct?` <a href="${selectionHref(product)}" data-payment-reselect>重新选择 →</a>`:''}</p></div></div><div class="payment-products" role="group" aria-label="可购服务">${visibleProducts.map(item=>`<button type="button" class="payment-product ${item.id===selectedProduct?'is-selected':''}" data-payment-product="${esc(item.id)}" aria-pressed="${item.id===selectedProduct}"><span class="payment-product-title">${esc(item.title)}</span><strong>${money(item.priceCents)}</strong><span class="payment-product-description">${esc(item.description||'请在付款前确认服务说明。')}</span><small>${purchaseType(item)}${entitlementText(entitlementSnapshot(item))?' · '+esc(entitlementText(entitlementSnapshot(item))):''}</small>${bundleMarkup(item)}${item.id===selectedProduct?`<i>${icon('check',14)}</i>`:''}</button>`).join('')}</div><div class="payment-section-heading payment-channel-heading"><span class="payment-step">02</span><div><h2>选择支付方式</h2><p>选择一种已开放的付款方式继续。</p></div></div><div class="payment-channels" role="group" aria-label="支付方式">${channels.map(value=>`<button type="button" class="payment-channel ${value===provider?'is-selected':''}" data-payment-provider="${value}" aria-pressed="${value===provider}"><span class="payment-provider-mark ${value}" aria-hidden="true">${value==='wechat'?'微':'支'}</span><span>${channelName(value)}<small>${value==='alipay'?'扫码或官方收银台':'扫码支付'}</small></span>${value===provider?icon('check',17):''}</button>`).join('')}</div></section><aside class="payment-card payment-summary"><span class="payment-eyebrow">订单确认</span><h2>${esc(product?.title||'请选择服务')}</h2><p>${esc(product?.description||'')}</p><dl>${entitlementRows(product)}<div><dt>支付方式</dt><dd>${channelReady()?channelName(provider):'请选择可用方式'}</dd></div></dl>${bundleMarkup(product)}${entitlementSnapshot(product).type==='bundle'?'<p class="payment-inline-note">所列为有效期内总次数。按服务提交时确认，成功扣减，失败或取消释放预占。</p>':''}<div class="payment-total"><span>应付金额</span><strong>${money(product?.priceCents)}</strong></div><button type="button" class="btn primary" data-payment-create ${product&&product.purchasable!==false&&channelReady()?'':'disabled'}>${createLabel(channelReady()?provider:'')} ${icon('arrow',16)}</button><p class="payment-notice" data-payment-notice role="status">${esc(product?.purchasable===false?(product.unavailableReason||'此服务当前不可购买。'):(message||(provider==='alipay'?'确认后展示支付宝官方二维码，也可打开官方收银台付款。创建订单不会自动扣款。':'请核对服务说明和金额后扫码。二维码生成后不会自动扣款。')))}</p><p class="payment-legal">付款前请阅读<a href="/terms/" target="_blank" rel="noopener">服务条款</a>与<a href="/privacy/" target="_blank" rel="noopener">隐私政策</a>。订单状态以服务器核验结果为准。会员与套餐为有效期内总次数，不自动续费；需要退款或开票请联系 <a href="mailto:contact@oneshowailab.com">客服邮箱</a> 并提供订单号。</p></aside></div>`;
  container.querySelectorAll('[data-payment-product]').forEach(button=>button.onclick=()=>{if(button.dataset.paymentProduct===selectedProduct)return;clearOrder();selectedProduct=button.dataset.paymentProduct;selection();});
  container.querySelectorAll('[data-payment-provider]').forEach(button=>button.onclick=()=>{if(button.disabled||button.dataset.paymentProvider===provider)return;clearOrder();provider=button.dataset.paymentProvider;selection();});
  q('[data-payment-create]').onclick=createOrder;
  });
 }
 function orderMarkup(){
  const localExpired=expired(),page=pagePayment(order),embedded=Boolean(alipayQRCodeURL(order)),status=localExpired?(page?'付款入口已过期':'二维码已过期'):statusLabels[order.status]||'状态待确认',paid=order.status==='paid';
  const paymentAction=paid?`<span class="payment-complete-icon">${icon('check',52)}</span>`:localExpired?`<span>${icon('clock',38)}<b>${page?'付款入口':'二维码'}已过期</b><small>请返回重新下单，付款记录可在我的订单查看。</small></span>`:pending(order)?page?`<span class="payment-cashier-content">${embedded?'<span class="payment-alipay-frame-slot" data-payment-frame-slot></span><b>支付宝扫码支付</b><small data-payment-frame-status role="status">正在加载支付宝官方二维码…</small>':'<span class="payment-provider-mark alipay" aria-hidden="true">支</span><b>支付宝官方收银台</b><small>打开支付宝收银台后付款，可扫码或登录付款，完成后返回此页核对。</small>'}<span data-payment-link-slot></span></span>`:'<span><b>正在准备二维码…</b></span>':`<span>${icon('file',38)}<b>${status}</b></span>`;
  return `<section class="payment-card payment-order"><div class="payment-order-heading"><div><span class="payment-eyebrow">${paid?'PAYMENT COMPLETE':page?'ALIPAY · SECURE CHECKOUT':'SCAN TO PAY'}</span><h2>${esc(order.title)}</h2><p>订单号 <span>${esc(order.outTradeNo||order.id)}</span></p></div><span class="payment-status ${paid?'is-paid':localExpired?'is-expired':pending(order)?'is-pending':'is-closed'}">${status}</span></div><div class="payment-scan-layout"><div class="payment-qr-column"><div class="payment-qr ${page?'payment-cashier':''} ${embedded?'payment-cashier-embedded':''}" data-payment-qr>${paymentAction}</div><p class="payment-scan-instruction">${paid?'付款结果已经服务器核验。':pending(order)&&!localExpired?page?embedded?'请使用支付宝扫一扫；也可打开收银台付款。':'请打开官方收银台，在新标签页扫码或登录付款。':`请使用${channelName(order.provider)}扫一扫`:'可查询支付状态或前往我的订单核对。'}</p><p class="payment-expiry" data-payment-expiry></p></div><div class="payment-order-summary"><span>本次应付</span><strong>${money(order.amountCents)}</strong><dl>${entitlementRows(order)}<div><dt>支付方式</dt><dd>${channelName(order.provider)}</dd></div><div><dt>创建时间</dt><dd>${date(order.createdAt)}</dd></div>${order.expiresAt&&!paid?`<div><dt>订单有效至</dt><dd>${date(order.expiresAt)}</dd></div>`:''}</dl>${bundleMarkup(order)}${entitlementSnapshot(order).type==='bundle'?'<p class="payment-inline-note">以上为本次购买总次数；可用次数、处理中预占与有效期在账户权益中查看。</p>':''}${paid?'<p class="payment-verified">'+icon('shield',17)+'已完成支付。已购买内容以订单和账户权益记录为准。</p>':'<p class="payment-inline-note">付款后状态会自动更新。请勿重复付款；暂未更新时可主动查询。</p>'}<div class="payment-order-actions">${paid?'':`<button type="button" class="btn primary" data-payment-query>${page?'我已完成付款，查询结果':'查询支付状态'}</button>`}<a class="btn secondary" href="#orders">查看我的订单</a>${paid?'<a class="btn primary" href="#membership?scope=account">'+paidAccountLabel(order)+'</a>':`<button type="button" class="payment-text-button" data-payment-back>${pending(order)?'关闭支付窗口':'返回选择服务'}</button>`}</div><p class="payment-notice" data-payment-notice role="status"></p></div></div></section>`;
 }
 async function showOrder(){
  if(!state.alive||!order)return;stopTimers();clearCashierFrames(container);const ticket=operation,itemId=order.id,rendering=++paint;withStableView(container,()=>{q('.payment-content').innerHTML=orderMarkup();});
  q('[data-payment-query]')?.addEventListener('click',()=>queryOrder(true));
  q('[data-payment-back]')?.addEventListener('click',()=>{const wasPending=pending(order);clearOrder();selection(wasPending?'支付窗口已关闭。尚未支付的订单仍可在“我的订单”查看和继续支付。':'请选择需要购买的服务。');});
  if(pending(order)&&!expired()){
   tick();schedulePoll();
   if(pagePayment(order)){
    const href=alipayCashierURL(order),slot=q('[data-payment-link-slot]');
    if(!href){if(slot)slot.textContent='付款入口暂不可用';notice('支付宝付款入口校验未通过，请查询订单状态或重新下单。',true);return;}
    const link=document.createElement('a');link.href=href;link.target='_blank';link.rel='noopener noreferrer';link.className='btn primary payment-cashier-link';link.dataset.paymentCashier='';link.textContent='前往支付宝收银台';
    state.listen(link,'click',event=>{if(!state.alive||ticket!==operation||rendering!==paint||order?.id!==itemId||!pending(order)||expired()||alipayCashierURL(order)!==link.href){event.preventDefault();if(state.alive&&expired())void showOrder();}});
    slot?.replaceChildren(link);
    const qrHref=alipayQRCodeURL(order),frameSlot=q('[data-payment-frame-slot]');
    if(qrHref&&frameSlot){
     const frame=document.createElement('iframe');frame.title='支付宝官方付款二维码';frame.className='payment-alipay-frame';frame.dataset.paymentAlipayQr='';frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-forms');frame.setAttribute('referrerpolicy','no-referrer');frame.setAttribute('loading','eager');frame.width='280';frame.height='280';
     const current=()=>state.alive&&ticket===operation&&rendering===paint&&order?.id===itemId&&pending(order)&&!expired()&&frame.isConnected;
     const frameStatus=message=>{if(current()){const target=q('[data-payment-frame-status]');if(target)target.textContent=message;}};
     state.listen(frame,'load',()=>{if(!current())return;state.clear(iframeTimer);iframeTimer=null;frameStatus('二维码由支付宝官方提供。如未显示，请使用下方收银台。');});
     state.listen(frame,'error',()=>{if(!current())return;state.clear(iframeTimer);iframeTimer=null;frameStatus('二维码暂时无法加载，请打开下方支付宝收银台继续付款。');frame.removeAttribute('src');frame.remove();});
     frame.src=qrHref;frameSlot.replaceChildren(frame);
     iframeTimer=state.later(()=>frameStatus('二维码加载较慢或被浏览器拦截，请打开下方收银台继续付款。'),12000);
    }else if(order.paymentQrUrl!==undefined&&order.paymentQrUrl!==null){notice('支付宝二维码暂不可用，可点击“前往支付宝收银台”继续付款。',true);}
    return;
   }
   try{if(!order.qrContent||typeof order.qrContent!=='string'||order.qrContent.length>4096)throw new Error('支付二维码暂不可用，请查询订单状态或重新下单。');const imageURL=await renderQRCode(order.qrContent);if(!state.alive||ticket!==operation||rendering!==paint||order?.id!==itemId||!pending(order)||expired())return;if(typeof imageURL!=='string'||!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(imageURL))throw new Error('二维码显示失败，请重试。');const image=document.createElement('img');image.src=imageURL;image.alt=`使用${channelName(order.provider)}扫描支付二维码`;image.width=244;image.height=244;q('[data-payment-qr]')?.replaceChildren(image);}catch(error){if(state.alive&&ticket===operation)notice(error.message,true);}
  }
 }
 function tick(){if(!state.alive||!pending(order))return;if(expired()){void showOrder();return;}const target=q('[data-payment-expiry]');if(target&&order.expiresAt){const seconds=Math.max(0,Math.ceil((Date.parse(order.expiresAt)-Date.now())/1000));target.textContent=Number.isFinite(seconds)?`付款剩余 ${Math.floor(seconds/60)} 分 ${String(seconds%60).padStart(2,'0')} 秒`:'';}tickTimer=state.later(tick,1000);}
 function schedulePoll(){state.clear(pollTimer);if(!state.alive||!pending(order)||expired()||document.hidden)return;pollTimer=state.later(()=>queryOrder(false),5000);}
 async function queryOrder(manual=false){if(!state.alive||!order||querying||(!manual&&(document.hidden||!pending(order)||expired())))return;querying=true;state.clear(pollTimer);const ticket=operation,id=order.id,button=q('[data-payment-query]');if(button)button.disabled=true;try{const data=await state.api('/orders/'+encodeURIComponent(id)+'/query',{});if(!state.alive||ticket!==operation||order?.id!==id)return;if(!data.item||data.item.id!==id)throw new Error('订单状态暂时无法更新，请稍后查询。');const changed=data.item.status!==order.status||data.item.qrContent!==order.qrContent||data.item.paymentUrl!==order.paymentUrl||data.item.paymentQrUrl!==order.paymentQrUrl||data.item.expiresAt!==order.expiresAt;order=data.item;if(changed)await showOrder();if(manual)notice(pending(order)?'已核对，订单尚未支付。如已付款，请稍后再次查询。':'订单状态已更新。');}catch(error){if(state.alive&&ticket===operation&&error.name!=='AbortError'){if(error.status===401){clearOrder();paintContent(login());}else notice(manual?error.message:'状态暂时无法更新，可稍后主动查询。',true);}}finally{if(state.alive&&ticket===operation){querying=false;const current=q('[data-payment-query]');if(current)current.disabled=false;schedulePoll();}}}
 async function createOrder(){
  if(creating||!state.alive||!currentProduct()||currentProduct().purchasable===false||!channelReady())return;creating=true;const ticket=operation;const button=q('[data-payment-create]');button.disabled=true;button.textContent='正在创建订单…';notice('正在与支付渠道建立订单，请稍候。');
  try{idempotencyKey||=crypto.randomUUID();const data=await state.api('/orders',{productId:selectedProduct,provider,idempotencyKey});if(!state.alive||ticket!==operation)return;if(!data.item?.id)throw new Error('订单未能完成创建，请重试。');order=data.item;await showOrder();}catch(error){if(!state.alive||ticket!==operation||error.name==='AbortError')return;if(error.status===401)paintContent(login());else notice(error.message,true);}finally{if(state.alive&&ticket===operation){creating=false;const current=q('[data-payment-create]');if(current){current.disabled=!channelReady()||currentProduct()?.purchasable===false;current.innerHTML=createLabel(channelReady()?provider:'')+' '+icon('arrow',16);}}}
 }
 async function load(){
  shell();paintContent('<section class="payment-card payment-empty" role="status">正在读取账户与支付信息…</section>');
  try{const account=await state.api('/auth/me');if(!account.user){paintContent(login());return;}state.bindOwner(account.user.id);const response=await state.api('/payments/options');options={enabled:response.enabled===true,channels:Array.isArray(response.channels)?response.channels:[],products:Array.isArray(response.products)?response.products.filter(item=>item&&typeof item.id==='string'&&validReadingOffer(item)&&Number.isSafeInteger(item.priceCents)&&item.priceCents>0&&item.currency==='CNY'):[]};if(!state.alive)return;selectedProduct=productId?(options.products.some(item=>item.id===productId)?productId:''):options.products[0]?.id||'';const hasPreference=typeof preferredProvider==='string'&&preferredProvider.length>0;provider=hasPreference?(['wechat','alipay'].includes(preferredProvider)?preferredProvider:''):availableChannels()[0]||'';if(orderId){const data=await state.api('/orders/'+encodeURIComponent(orderId));if(!data.item?.id)throw new Error('没有找到这笔订单。');order=data.item;await showOrder();}else selection([productId&&!selectedProduct?'所选商品暂不可购买，请重新选择已开放的服务。':'',hasPreference&&!channelReady()?'原付款方式当前不可用，请选择页面中可用的付款方式。':''].filter(Boolean).join(' '));}catch(error){if(!state.alive||error.name==='AbortError')return;if(error.status===401){paintContent(login());return;}paintContent(retry(error.message));q('[data-payment-retry]').onclick=load;}
 }
 state.listen(document,'visibilitychange',()=>{state.clear(pollTimer);if(!document.hidden&&pending(order)){if(expired())void showOrder();else schedulePoll();}});
 await load();return state.cleanup;
}

/** Orders are always fetched from the authenticated account; no local demo records. */
export async function renderPaymentOrders({container=document.querySelector('.dashboard'),navigate}={}){
 const state=lifecycle(container),q=selector=>container.querySelector(selector);let loading=false,items=[],filter='all',search='';
 const paintHistory=markup=>withStableView(container,()=>{container.innerHTML=markup;});
 const go=href=>navigate?navigate(href):location.hash=href;
 const matches=item=>{const status=filter==='all'||(filter==='ended'?!['pending','paid'].includes(item.status):item.status===filter),needle=search.trim().toLocaleLowerCase('zh-CN');return status&&(!needle||[item.title,item.outTradeNo,item.id].some(value=>String(value||'').toLocaleLowerCase('zh-CN').includes(needle)));};
 function showItems(){
  return withStableView(container,()=>{
  if(!state.alive)return;const list=q('[data-order-list]');if(!list)return;const visible=items.filter(matches);
  container.querySelectorAll('[data-order-status]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.orderStatus===filter)));
  q('[data-orders-count]').textContent=`显示 ${visible.length} 条 / 最近 ${items.length} 条`;
  list.innerHTML=visible.length?visible.map(item=>`<article class="payment-history-item"><div class="payment-history-main"><span class="payment-provider-mark ${item.provider==='wechat'?'wechat':'alipay'}" aria-hidden="true">${item.provider==='wechat'?'微':'支'}</span><div><h3>${esc(item.title)}</h3><p>${purchaseType(item)} · ${channelName(item.provider)} · ${date(item.createdAt)}</p><small>订单号 ${esc(item.outTradeNo||item.id)}</small></div></div><div class="payment-history-state"><strong>${money(item.amountCents)}</strong><span class="payment-status ${item.status==='paid'?'is-paid':pending(item)?'is-pending':'is-closed'}">${statusLabels[item.status]||'状态待确认'}</span></div><button type="button" class="btn secondary" data-payment-order="${esc(item.id)}">${pending(item)?'继续支付':'查看订单'}</button></article>`).join(''):items.length?`<div class="payment-empty"><h3>没有符合条件的订单</h3><p>可以切换订单状态，或调整商品名称、订单号后重试。</p><button type="button" class="btn secondary" data-orders-clear>清除筛选</button></div>`:`<div class="payment-empty">${icon('file',32)}<h3>还没有订单</h3><p>这里会展示你的真实购买记录。</p><a class="btn secondary" href="${checkoutHref()}">查看可购服务</a></div>`;
  list.querySelectorAll('[data-payment-order]').forEach(button=>button.onclick=()=>go(checkoutHref({orderId:button.dataset.paymentOrder})));
  q('[data-orders-clear]')?.addEventListener('click',()=>{filter='all';search='';q('[data-orders-search]').value='';showItems();});
  });
 }
 function render(){
  return withStableView(container,()=>{
  container.innerHTML=heading('我的订单','订单状态与金额来自服务器记录。请勿对同一笔订单重复付款。',true)+`<section class="payment-card payment-history"><header><div><h2>账户订单</h2><p>显示最近 100 条购买记录。付款后未更新时，请进入原订单查询。</p></div><button type="button" class="btn secondary" data-orders-refresh>${icon('clock',15)}刷新订单</button></header><div class="payment-order-tools"><div class="payment-order-statuses" role="group" aria-label="订单状态">${[['all','全部'],['pending','待支付'],['paid','已支付'],['ended','已结束']].map(([key,label])=>`<button type="button" data-order-status="${key}" aria-pressed="${filter===key}">${label}</button>`).join('')}</div><label class="payment-order-search"><span>搜索订单</span><input type="search" data-orders-search maxlength="180" value="${esc(search)}" placeholder="搜索商品名称或订单号" autocomplete="off"></label></div><p class="payment-order-count" data-orders-count role="status" aria-live="polite"></p><div class="payment-order-list" data-order-list></div><p class="payment-history-note">未显示的历史订单可联系<a href="#help?scope=account">人工支持</a>核对。如对付款有疑问，请提供订单号，请勿发送支付密码。</p></section>`;
  q('[data-orders-refresh]').onclick=load;container.querySelectorAll('[data-order-status]').forEach(button=>button.onclick=()=>{filter=button.dataset.orderStatus;showItems();});q('[data-orders-search]').oninput=event=>{search=event.target.value;showItems();};showItems();
  });
 }
 async function load(){if(loading||!state.alive)return;loading=true;const refresh=q('[data-orders-refresh]');if(refresh)refresh.disabled=true;try{
  const account=await state.api('/auth/me');if(!account.user){paintHistory(heading('我的订单','查看你在 PaperKnow 账户中的真实购买记录。',true)+login());return;}state.bindOwner(account.user.id);
  const data=await state.api('/orders');if(!state.alive)return;items=Array.isArray(data.items)?data.items.filter(item=>item&&typeof item.id==='string'):[];render();
 }catch(error){if(!state.alive||error.name==='AbortError')return;paintHistory(heading('我的订单','查看你在 PaperKnow 账户中的真实购买记录。',true)+(error.status===401?login():retry(error.message)));q('[data-payment-retry]')?.addEventListener('click',load);}finally{loading=false;const button=q('[data-orders-refresh]');if(button)button.disabled=false;}}
 paintHistory(heading('我的订单','查看你在 PaperKnow 账户中的真实购买记录。',true)+'<section class="payment-card payment-empty" role="status">正在读取订单…</section>');
 await load();return state.cleanup;
}

export function disposePayment(container=document.querySelector('.dashboard')){if(container)mounts.get(container)?.();}
