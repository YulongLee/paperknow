import {mountCreditRedemption} from './credit-redemption.mjs';
import {servicePricingEntry} from './service-pricing.mjs';
import {entitlementLabel,entitlementUnit} from './v1-pricing.mjs';
import {commercialBundleOffers} from './commercial-offers.mjs';
import {v1MemberOffers as commercialMemberOffers} from './v1-pricing.mjs';
import {specialistWritingOffers} from './specialist-commercial-offers.mjs';
import {withStableView} from './view-stability.mjs';
import {toolBanner} from './tool-banner.mjs';
import {icon} from './ui.mjs';
import {revisionBundlePlans,revisionBundleOffersMarkup,mountRevisionBundleOffers} from './revision-bundle-offers.mjs';
import {bundlePreviewCard,publishedBundleCard as renderPublishedBundleCard,offersByPrice} from './commerce-bundle-card.mjs';
const $=s=>document.querySelector(s);
const escapeHTML=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
let disposeCreditPage=null;
function clearCreditPage(){const dispose=disposeCreditPage;disposeCreditPage=null;dispose?.();}
function ownCommercePages(...pages){let disposed=false;const dispose=()=>{if(disposed)return;disposed=true;for(const page of pages)page?.dispose?.();if(disposeCreditPage===dispose)disposeCreditPage=null;};disposeCreditPage=dispose;return {dispose};}
// Screenshot benchmark values are preview data, not a live billing catalogue.
const planFromOffer=offer=>({id:offer.id.replace(/^bundle-/,''),name:offer.title,price:offer.priceCents/100,priceCents:offer.priceCents,durationDays:offer.durationDays,totalUses:offer.totalUses??offer.light,audience:offer.audience,description:offer.description,featured:offer.featured,features:(offer.membershipItems||offer.bundleItems).map(entitlementLabel),available:false});
export const memberPlans=[
 {id:'free',name:'免费体验',price:0,features:['文献检索与阅读标注','500 MB 云文件空间','20 页 PDF 解析体验'],available:true},
 ...commercialMemberOffers.map(offer=>({...planFromOffer(offer),id:({basic:'standard',premium:'pro'})[offer.id]||offer.id}))
];
export const launchBundles=commercialBundleOffers.map(planFromOffer);
export const serviceBundles=revisionBundlePlans.map(plan=>({...plan,price:plan.priceCents/100}));
export const writingBundles=specialistWritingOffers.map(planFromOffer);
const researchBundlePlans=launchBundles.filter(plan=>plan.id!=='reading');
const bundleCatalog=[...launchBundles,...serviceBundles,...writingBundles];
function bundleKinds(mode){
 const families=[['detect','查降套餐'],['writing','写作套餐'],['reading','文献研读']];
 return `<nav class="purchase-kind-tabs commerce-center-kind-tabs" aria-label="专项套餐类型">${families.map(([key,title])=>`<a href="#membership/bundles?mode=${key}" data-bundle-mode="${key}" ${mode===key?'aria-current="page"':''}>${title}</a>`).join('')}</nav>`;
}
export function purchaseSelection(plan,quantity=1,kind='member'){
 const selected=(kind==='bundle'?bundleCatalog:memberPlans.filter(p=>!p.available)).find(p=>p.id===plan)||(kind==='bundle'?launchBundles[0]:memberPlans[1]);
 const n=Number(quantity);return {plan:selected,quantity:Number.isInteger(n)&&n>=1&&n<=365?n:1,kind:kind==='bundle'?'bundle':'member',price:null,referencePrice:selected.price,paymentEnabled:false};
}
const commerceOptions=[
 {id:'plans',title:'会员订阅',icon:'diamond',scene:'为持续写作与研究而准备',caption:'共用 AI 次数，独立页数与云空间',label:'持续研究',art:'member'},
 {id:'recharge',title:'积分购买',icon:'plus',scene:'按需补充，你的科研积分',caption:'三个面额，清晰计价',label:'灵活补充',art:'credits'},
 {id:'bundles',title:'专项套餐',icon:'grid',scene:'围绕论文阶段，组合服务',caption:'论文查降、写作与文献研读',label:'阶段任务',art:'bundles'}
];
function navigation(tab){return `<div class="commerce-center-navigation"><nav class="commerce-tabs commerce-center-tabs" aria-label="购买方式">${commerceOptions.map(o=>`<a class="commerce-center-tab commerce-center-tab-${o.id}" href="#membership/${o.id}" data-commerce-tab="${o.id}" ${tab===o.id?'aria-current="page"':''}><span class="commerce-center-tab-art" aria-hidden="true"><img src="/workspace/assets/commerce-${o.art}-v2.webp" alt="" width="480" height="360"></span><span class="commerce-center-tab-copy"><span class="commerce-center-tab-label">${icon(o.icon,15)} ${o.label}</span><strong>${o.title}</strong><span>${o.scene}</span><small>${o.caption}</small></span><span class="commerce-center-tab-state">${tab===o.id?`${icon('check',13)} 已选择`:`查看 ${icon('arrow',14)}`}</span></a>`).join('')}</nav><div class="commerce-center-subnav"><span>账户权益、科研积分与购买记录，在这里统一管理。</span><div><a class="commerce-redeem-entry" href="#membership/redeem" ${tab==='redeem'?'aria-current="page"':''}>积分兑换 ${icon('arrow',14)}</a><a href="#orders">查看购买记录 ${icon('arrow',14)}</a></div></div>`;}
function heading(tab){const credits=tab==='recharge',redeem=tab==='redeem';return `${toolBanner('membership',{title:'会员与购买中心',description:'持续研究选会员，按需使用选积分，阶段任务选套餐。',actions:`<a class="btn secondary" href="#membership/pricing">服务价目表</a><a class="btn secondary" href="#membership">我的权益 ${icon('arrow',16)}</a><a class="btn secondary" href="#orders">订单记录</a>`})}${navigation(tab)}<div class="commerce-center-availability ${credits?'commerce-center-availability-credits':''}" role="note"><span>${icon(credits?'shield':'clock',16)}${redeem?'兑换说明':credits?'充值前请确认':'购买须知'}</span><p>${redeem?'每个兑换码仅可成功兑换一次，积分到账后可用于已开放的计费任务。':credits?'积分用于后台已开放的计费任务。提交前确认用量，成功扣减；失败或取消释放预占。未开放消费服务时暂停充值。':'确认商品后进入收银台，再选择可用的支付方式。付款前请核对金额、有效期及交付说明。'}</p></div>`;}
function rules(){return `<div class="purchase-notice commerce-center-rules">${icon('shield',18)}<p>当前仅供查看参考方案，不创建订单、扣款或发放权益；不启用自动续费。实际服务范围、有效期及退款规则以正式开放时公布的内容为准。</p></div>`;}
const memberAudience={free:'初次体验，整理已有研究材料',standard:'有单项论文辅助需求的学生',advanced:'需要跨阶段研究辅助的用户',pro:'需要多类科研工具支持的用户'};
const bundleAudience={rewrite:'查重与重复内容修改',reduce:'AI 表达调整与文本修改',dual:'重复内容与 AI 表达协同处理',junior:'专科论文与答辩准备',bachelor:'本科论文与答辩准备',master:'硕士论文与研究汇报',doctor:'博士论文与研究汇报'};
function card(plan,kind){if(kind==='bundle')return bundlePreviewCard({...plan,audience:plan.audience||bundleAudience[plan.id]});const offerKey=kind==='member'?({standard:'basic',advanced:'advanced',pro:'premium'}[plan.id]||plan.id):'bundle-'+plan.id;const audience=plan.audience||(kind==='bundle'?bundleAudience[plan.id]:memberAudience[plan.id]),featured=plan.featured||plan.id==='advanced';return `<article class="purchase-plan commerce-center-plan commerce-center-plan-${kind} commerce-center-plan-${plan.id} ${featured?'featured':''} ${plan.available?'commerce-center-plan-free':''}"><div class="commerce-center-plan-cover"><div class="commerce-center-plan-decoration" aria-hidden="true">${icon(kind==='bundle'?'grid':'diamond',88)}</div><div class="purchase-plan-top"><span class="purchase-plan-icon">${icon(plan.available?'user':kind==='bundle'?'grid':'diamond',24)}</span><span class="purchase-status">${plan.available?'当前可用':kind==='bundle'?'组合方案':'规划会员'}</span></div><h3>${plan.name}</h3><p class="commerce-center-audience">${audience}</p><div class="purchase-price"><b>${plan.available?'免费':plan.priceCents?'<small>¥</small>'+escapeHTML(String(plan.price)):'待发布'}</b><span>${plan.available?'基础服务体验':plan.durationDays?`建议价 / ${plan.durationDays} 天 · 未上架`:kind==='bundle'?'服务与售价待确认':'权益与售价待确认'}</span></div></div><div class="commerce-center-plan-body"><div class="commerce-center-feature-label">${plan.available?'从这些功能开始':kind==='bundle'?'一套包含这些服务':'了解规划权益'}<span>${plan.totalUses?plan.totalUses+' 次总额度':plan.features.length+' 项'}</span></div><ul>${plan.features.map(f=>`<li><span aria-hidden="true">${icon(plan.available?'check':'clock',14)}</span>${escapeHTML(f.replace(/^规划：/,''))}</li>`).join('')}</ul>${plan.available?'<a class="btn secondary full" data-commerce-offer="member:free" href="#home">继续免费体验</a>':`<a class="btn secondary full" data-commerce-offer="${kind}:${escapeHTML(offerKey)}" href="#membership/checkout?kind=${kind}&plan=${plan.id}&quantity=1">${kind==='bundle'?'查看套餐详情':'查看会员权益'} ${icon('arrow',16)}</a>`}<small class="commerce-center-plan-footnote">${plan.available?'随时保存你的研究内容':plan.durationDays?'各服务次数独立使用 · 不自动续费':'尚未上架 · 确认规则后开放购买'}</small></div></article>`;}
function publishedMemberCard(product,index){const price=(product.priceCents/100).toFixed(2).replace(/\.00$/,''),title=escapeHTML(product.title),description=escapeHTML(product.description),tone=({basic:'standard',advanced:'advanced',premium:'pro'})[product.id]||['standard','advanced','pro'][index%3];return `<article class="purchase-plan commerce-center-plan commerce-center-plan-member commerce-center-plan-live commerce-center-plan-${tone}" data-member-product="${escapeHTML(product.id)}"><div class="commerce-center-plan-cover"><div class="commerce-center-plan-decoration" aria-hidden="true">${icon('diamond',88)}</div><div class="purchase-plan-top"><span class="purchase-plan-icon">${icon('diamond',24)}</span><span class="purchase-status">已上架</span></div><h3>${title}</h3><p class="commerce-center-audience">会员有效期 ${product.durationDays} 天</p><div class="purchase-price"><b><small>¥</small>${price}</b><span>人民币 / ${product.durationDays} 天</span></div></div><div class="commerce-center-plan-body"><div class="commerce-center-feature-label">商品说明<span>${product.membershipItems.some(item=>item.key==='light-ai')?'共用次数＋独立页数权益':product.membershipItems.reduce((sum,item)=>sum+item.quantity,0)+' 次总额度'}</span></div><p class="commerce-member-description">${description}</p>${Array.isArray(product.membershipItems)&&product.membershipItems.length?`<ul>${product.membershipItems.map(item=>`<li>${escapeHTML(entitlementLabel(item))}</li>`).join('')}</ul><p class="commerce-center-plan-footnote">有效期内使用所列权益；轻量次数共用，翻译页数独立，不重复扣次</p>`:''}<a class="btn primary full" data-commerce-offer="member:${escapeHTML(product.id)}" href="#membership/pay?product=${encodeURIComponent(product.id)}">确认购买 ${icon('arrow',16)}</a><small class="commerce-center-plan-footnote">以收银台确认的金额与说明为准</small></div></article>`;}
function validOffer(product,type,products){const days=product?.entitlement?.durationDays??product?.durationDays;if(!product||typeof product.id!=='string'||!product.id||product.id.length>180||products.filter(p=>p?.id===product.id).length!==1||product.status!=='active'||product.purchasable===false||product.currency!=='CNY'||(product?.entitlement?.type||product?.entitlementType)!==type||!Number.isSafeInteger(product.priceCents)||product.priceCents<1||product.priceCents>10000000||!Number.isSafeInteger(days)||days<1||days>366||typeof product.title!=='string'||!product.title.trim()||product.title.length>80||typeof product.description!=='string'||!product.description.trim()||product.description.length>1000)return null;
 const items=type==='bundle'?product.bundleItems??product.entitlement?.bundleItems:product.membershipItems??product.entitlement?.membershipItems;
 if(!Array.isArray(items)||!items.length||items.length>20||items.some(item=>!item||typeof item.key!=='string'||!/^[a-z][a-z0-9-]{0,63}$/.test(item.key)||items.filter(other=>other?.key===item.key).length!==1||typeof item.title!=='string'||!item.title.trim()||item.title.length>80||!Number.isSafeInteger(item.quantity)||item.quantity<1||item.quantity>100000))return null;
 return {...product,durationDays:days,...(type==='bundle'?{bundleItems:items}:{membershipItems:items})};
}
function watchOfferCatalogue(section,onOptions,onUnavailable,{ignoreQuantity=false}={}){
 const ownerWindow=window,ownerDocument=document,mountHash=location.hash,controller=new AbortController();let disposed=false,timedOut=false;
 const routeKey=hash=>{if(!ignoreQuantity)return hash;const [route,query]=hash.split('?');const params=new URLSearchParams(query||'');params.delete('quantity');params.sort();return route+'?'+params.toString();};
 const sameRoute=()=>routeKey(ownerWindow.location.hash)===routeKey(mountHash);
 const alive=()=>!disposed&&!timedOut&&section.isConnected&&sameRoute()&&document===ownerDocument;
 const stable=update=>withStableView(section.closest('.dashboard')||section,update);
 const failed=()=>{if(alive())stable(onUnavailable);};
 const timeout=ownerWindow.setTimeout(()=>{failed();timedOut=true;controller.abort();},12000);
 const dispose=()=>{if(disposed)return;disposed=true;ownerWindow.clearTimeout(timeout);controller.abort();ownerWindow.removeEventListener('hashchange',onRouteChange);if(disposeCreditPage===dispose)disposeCreditPage=null;};
 const onRouteChange=()=>{if(!sameRoute())dispose();};disposeCreditPage=dispose;ownerWindow.addEventListener('hashchange',onRouteChange);
 const fetchOptions=typeof ownerWindow.fetch==='function'?ownerWindow.fetch.bind(ownerWindow):globalThis.fetch;
 Promise.resolve().then(()=>alive()?fetchOptions('/api/payments/options',{method:'GET',credentials:'same-origin',cache:'no-store',headers:{accept:'application/json'},signal:controller.signal}):null).then(async response=>{if(!alive()||!response)return;if(!response.ok)throw new Error('payment options unavailable');const options=await response.json();if(!alive())return;if(!options||!Array.isArray(options.products)||!Array.isArray(options.channels))throw new Error('invalid payment options');stable(()=>onOptions(options));}).catch(error=>{if(!alive()||error?.name==='AbortError'&&!timedOut)return;failed();}).finally(()=>ownerWindow.clearTimeout(timeout));return {dispose};
}
function publishedBundleCard(product,plan){return renderPublishedBundleCard(product,plan);}
function loadPublishedBundles(dashboard,plans){const section=dashboard.querySelector('[data-bundle-offers]'),status=section.querySelector('[data-bundle-status]');return watchOfferCatalogue(section,options=>{
 const products=options.products.map(product=>validOffer(product,'bundle',options.products)).filter(Boolean);
 const additional=plans===researchBundlePlans?products.filter(product=>!bundleCatalog.some(plan=>product.id==='bundle-'+plan.id)):[];
 const offers=[...plans.map(plan=>({plan,product:products.find(p=>p.id==='bundle-'+plan.id)})).filter(offer=>offer.product||!options.commercialVersion&&plans!==serviceBundles),...additional.map(product=>({product,plan:{id:'custom',featured:false}}))];
 const available=offers.filter(offer=>offer.product).length;section.querySelector('[data-bundle-plan-grid]').innerHTML=offersByPrice(offers,offer=>offer.product?.priceCents??offer.plan.priceCents).map(({product,plan})=>product?publishedBundleCard(product,plan):card(plan,'bundle')).join('');
 status.textContent=available?'已核对已上架套餐 · 确认商品后进入收银台':plans===serviceBundles?'此历史检测套餐尚未开放，不提供付款入口':'套餐尚未上架 · 请等待正式发布';
 if(plans===serviceBundles&&!available)section.querySelector('[data-bundle-plan-grid]').innerHTML='<div class="account-empty"><h3>历史检测套餐尚未开放</h3><p>PaperKnow 论文重复率检测与本地材料比对可从论文检测进入，检测范围以页面说明为准，无需购买此套餐。</p><a class="btn primary" href="#category/detection">前往 PaperKnow 查重</a></div>';
 section.querySelector('[data-bundle-fineprint]').textContent=available?'已上架套餐的价格、服务项与有效期以后台发布及付款确认页为准；未上架方案仅供比较。':plans===serviceBundles?'此入口只为兼容历史链接保留；已有订单及权益仍可在账户记录中核对。':'未上架套餐仅供比较，需在后台确认有效期及可交付服务后上架。';
 },()=>{status.textContent=plans===serviceBundles?'暂未取得历史套餐商品信息，当前不展示售价或付款入口':'套餐商品信息暂未取得 · 当前仅展示参考方案';});}
function mountReadingBundle(dashboard){
 dashboard.innerHTML=heading('bundles')+`<section class="commerce-bundle-family" aria-labelledby="reading-pack-title">
  ${bundleKinds('reading')}
  <article class="commerce-reading-pack" data-reading-pack>
   <h2 id="reading-pack-title">文献研读包</h2>
   <p data-reading-pack-status role="status">正在获取研读包权益…</p>
   <div data-reading-pack-offer></div>
  </article>
 </section>`+purchaseFAQ();
 const section=dashboard.querySelector('[data-reading-pack]');
 const status=section.querySelector('[data-reading-pack-status]');
 return watchOfferCatalogue(section,options=>{
  const raw=options.products.find(item=>item?.id==='reading-v1');
  const product=validOffer(raw,'membership',options.products);
  if(!product||(raw.entitlementType!=null&&raw.entitlementType!=='membership')||
     (raw.durationDays!=null&&raw.durationDays!==product.durationDays)){
   status.textContent='文献研读包暂不可购买。';return;
  }
  const canPay=options.enabled===true&&options.channels.some(channel=>channel?.ready===true&&['wechat','alipay'].includes(channel.provider));
  status.textContent=canPay?'':'支付暂不可用，请稍后再试。';
  status.hidden=canPay;
  const items=product.membershipItems.map(item=>{
   let value=item.quantity.toLocaleString('zh-CN'),unit=entitlementUnit(item.key);
   if(item.key==='cloud-mb'&&item.quantity%1024===0){value=String(item.quantity/1024);unit='GB';}
   return `<div><dt>${escapeHTML(item.title)}</dt><dd>${value} <small>${unit}</small></dd></div>`;
  }).join('');
  const uses=[];
  if(product.membershipItems.some(item=>item.key==='light-ai'))uses.push('文献问答、总结和片段翻译共用轻量 AI 次数。');
  if(product.membershipItems.some(item=>item.key==='translation-pages'))uses.push('整篇翻译按原文页数计。');
  section.querySelector('[data-reading-pack-offer]').innerHTML=`
   <div class="commerce-reading-purchase"><p class="commerce-reading-price"><strong>¥${(product.priceCents/100).toFixed(2)}</strong><span>/ ${product.durationDays} 天 · 不自动续费</span></p>
    ${canPay?`<a class="btn primary" href="#membership/pay?product=reading-v1" data-commerce-offer="member:reading-v1">确认购买 ${icon('arrow',16)}</a>`:''}
   </div>
   <dl class="commerce-reading-benefits">${items}</dl>
   ${uses.length?`<p class="commerce-reading-usage">${uses.join('')}</p>`:''}
   <details class="commerce-reading-details"><summary>权益与续购说明</summary>
    <p>本包与会员中心的「${escapeHTML(product.title)}」共用同一份权益。续购的次数从下一周期开始使用。</p>
    <p>${escapeHTML(product.description)}</p>
   </details>`;
 },()=>{status.textContent='研读包信息暂时无法加载，请稍后再试。';});
}
function purchaseWays(){return `<section class="commerce-center-methods" aria-labelledby="commerce-ways-heading"><div class="commerce-center-section-title"><h2 id="commerce-ways-heading">三种方式，按你的研究节奏选择</h2><p>会员、积分与套餐分别满足持续、零散和集中使用的需要。</p></div><div class="commerce-center-method-grid">${commerceOptions.map(o=>`<article><span>${icon(o.icon,20)}</span><div><h3>${o.title}</h3><p>${o.caption}</p><small>${o.scene}</small></div></article>`).join('')}</div></section>`;}
function purchaseFAQ(){return `<section class="card purchase-faq commerce-center-faq"><h2>购买前，了解这些就够了</h2><details><summary>会员、科研积分和套餐有什么区别？</summary><p>会员面向持续使用，按周期提供组合权益；科研积分按档位购买，具体价格、到账数量以服务器当前发布的商品及付款确认页为准；套餐把特定阶段的服务按次数组合。标注“方案预览”的内容尚未上架；正式商品的周期和服务范围以当前商品说明为准。</p></details><details><summary>确认购买后如何付款？</summary><p>确认购买后，在收银台选择当前可用的支付方式。暂未开放收款时不会创建付款订单。积分仅用于已开放的计费任务；收费服务优先使用适用会员权益，其次使用专项套餐，最后使用积分；具体以提交前显示的费用为准。失败或取消会释放预占。</p></details><details><summary>会员会自动续费吗？购买能保证检测结果吗？</summary><p>当前不启用会员自动续费。工具用于辅助研究与内容整理，不承诺检测分数或论文通过。实际服务范围、有效期、退款与开票规则以购买时公布的内容为准。</p></details><details><summary>买会员会送充值积分吗？续购后立即增加次数吗？</summary><p>会员与套餐发放所列权益，不增加充值积分；轻量 AI 共用次数，整篇翻译使用独立页数额度。同一会员方案续购会顺延有效期，新一份次数从新周期开始使用；不同方案独立记录，当前不提供自动升级折算。</p></details><details><summary>遇到交付问题，如何查询与联系支持？</summary><p>请在任务中心查看执行结果，在会员与用量核对实际扣减。退款、对账和开票请在帮助与反馈中提交订单号，或联系 contact@oneshowailab.com，由人工核对处理；当前未提供自助退款和开票入口。</p></details></section>`;}
export function mountMemberPlans(){
 clearCreditPage();
 const dashboard=$('.dashboard');dashboard.innerHTML=heading('plans')+`<section class="commerce-center-section" data-member-offers><div class="purchase-section-head commerce-center-section-title"><div><span class="commerce-center-eyebrow">MEMBERSHIP</span><h2>为持续研究，选择一份长期支持</h2><p data-member-description>轻量研读、持续修改或多工具协作，按研究节奏选择。每份会员有效期 30 天，不自动续费。</p></div><span class="commerce-center-unit-note" data-member-status role="status">正在核对已上架会员 · 下列为参考方案</span></div><div class="purchase-plans commerce-member-plans commerce-center-plan-grid" data-member-plan-grid>${memberPlans.map(p=>card(p,'member')).join('')}</div></section>`+purchaseWays()+purchaseFAQ();
 const section=dashboard.querySelector('[data-member-offers]');
 return watchOfferCatalogue(section,options=>{
 const products=offersByPrice(options.products.map(product=>validOffer(product,'membership',options.products)).filter(Boolean));
 if(!products.length){section.querySelector('[data-member-status]').textContent='正式会员尚未上架 · 当前为 30 天首发定价方案';return;}
 section.querySelector('[data-member-plan-grid]').innerHTML=card(memberPlans[0],'member')+products.map((product,index)=>publishedMemberCard(product,index)).join('');section.querySelector('[data-member-description]').textContent='以下会员方案来自服务器当前发布的商品，按具体服务范围与有效期选择。';section.querySelector('[data-member-status]').textContent='价格与有效期已核对 · 付款前请再次确认';const notice=dashboard.querySelector('.commerce-center-availability');notice.querySelector('span').innerHTML=icon('shield',16)+'会员商品';notice.querySelector('p').textContent='会员价格、有效期与服务说明已发布，收银台会再次核验。当前不启用自动续费。';
 },()=>{section.querySelector('[data-member-status]').textContent='正式会员信息暂未取得 · 当前仅展示参考方案';});
}

export function mountCommerce(tab,{modal}={}){
 clearCreditPage();
 if(tab==='bundles'){
  const requestedMode=new URLSearchParams(location.hash.split('?')[1]||'').get('mode');
  const dashboard=$('.dashboard');
  if(requestedMode==='reading')return mountReadingBundle(dashboard);
  const family=requestedMode==='writing'?'writing':'detect',plans=family==='writing'?writingBundles:revisionBundlePlans;
  dashboard.innerHTML=heading(tab)+`<div class="commerce-bundle-family">${bundleKinds(family)}${revisionBundleOffersMarkup('membership',{plans,family})}</div><section class="commerce-center-section" data-bundle-offers><div class="purchase-section-head commerce-center-section-title"><div><span class="commerce-center-eyebrow">RESEARCH BUNDLES</span><h2>科研辅助套餐</h2><p>论文润色与科研演示，按场景组合。</p></div><span class="commerce-center-unit-note" data-bundle-status role="status">正在核对套餐商品与支付状态</span></div><div class="purchase-plans commerce-center-plan-grid" data-bundle-plan-grid>${researchBundlePlans.map(plan=>card(plan,'bundle')).join('')}</div><p class="commerce-center-fineprint" data-bundle-fineprint>付款前确认有效期与各项服务次数。</p></section>`+purchaseFAQ();
  const special=mountRevisionBundleOffers({container:dashboard.querySelector('[data-revision-bundle-offers]'),plans});
  const research=loadPublishedBundles(dashboard,researchBundlePlans);
  return ownCommercePages(special,research);
 }
 if(tab==='recharge'){
 const rechargeParams=new URLSearchParams(location.hash.split('?')[1]||''),returnTarget=rechargeParams.get('return')||'',returnToWriting=['writing','proposal','summary','taskbook','article','course','practice','topic','questionnaire','analysis'].includes(returnTarget),returnDraft=rechargeParams.get('draft'),returnHref=returnDraft?`#draft/${encodeURIComponent(returnDraft)}`:`#tool/${returnToWriting?returnTarget:'writing'}`;
 const creditPacks=[{key:200,id:'credits-200',credits:200,priceCents:2000,label:'轻量补充',description:'先补一份，灵活安排'},{key:500,id:'credits-500',credits:500,priceCents:5000,label:'日常储备',description:'为后续任务预留余额'},{key:1000,id:'credits-1000',credits:1000,priceCents:10000,label:'集中准备',description:'按你的研究计划储备'}];
 let selectedCredits=200,catalogueState='checking';
 const money=cents=>(cents/100).toFixed(2),shortMoney=cents=>money(cents).replace(/\.00$/,'');
 $('.dashboard').innerHTML=heading(tab)+`<section class="card purchase-detail commerce-form commerce-surface commerce-center-form commerce-credit-form"><header class="commerce-surface-heading"><div><span class="commerce-center-eyebrow">RESEARCH CREDITS</span><h2>为下一步研究，补充一份准备</h2><p>三档科研积分，按需补充。价格与到账积分以服务器当前发布为准。</p>${returnToWriting?`<a class="commerce-return-writing" href="${returnHref}">${returnTarget==='proposal'?'← 返回开题报告生成确认':returnTarget==='summary'?'← 返回文献综述生成确认':returnTarget==='taskbook'?'← 返回任务书生成确认':returnTarget==='article'?'← 返回期刊文章生成确认':returnTarget==='course'?'← 返回课程作业生成确认':returnTarget==='practice'?'← 返回实践报告生成确认':returnTarget==='topic'?'← 返回课题思路生成确认':returnTarget==='questionnaire'?'← 返回问卷设计生成确认':returnTarget==='analysis'?'← 返回数据分析生成确认':'← 返回生成版本确认'}</a>`:''}</div><span class="commerce-credit-rate" id="credit-rate-label">价格与到账数量核对中</span></header><div class="commerce-form-body"><div class="commerce-credit-selection"><div class="commerce-step-heading"><span>01</span><h3>选择积分面额</h3></div><div class="commerce-amounts" role="group" aria-label="科研积分面额">${creditPacks.map(p=>`<button type="button" class="commerce-credit-pack" data-credit="${p.key}" aria-pressed="${p.key===200}"><span class="commerce-credit-pack-label">${p.label}</span><span class="commerce-credit-coin" aria-hidden="true">${icon('diamond',21)}</span><b><span data-credit-amount>${p.credits}</span><small>科研积分</small></b><span class="commerce-credit-pack-price"><small>¥</small><span data-credit-price>${shortMoney(p.priceCents)}</span><small>人民币</small></span><span class="commerce-credit-pack-description" data-credit-status>参考金额 · 核对中</span><span class="commerce-credit-pack-check" aria-hidden="true">${icon('check',12)}</span></button>`).join('')}</div><div class="commerce-service-prices" data-commerce-service-prices></div><p class="commerce-help" id="credit-payment-note">确认面额后进入收银台，选择当前可用的支付方式。</p></div><aside class="commerce-side-info commerce-center-credit-guide commerce-credit-order"><span class="commerce-credit-order-label">本次充值</span><h3><span id="credit-selected-amount">200</span><small>科研积分</small></h3><dl><div><dt>本档兑换</dt><dd id="credit-selected-rate">参考 ¥20.00 = 200 积分</dd></div><div><dt>支付方式</dt><dd>在收银台选择</dd></div></dl><div class="commerce-credit-order-total"><span id="credit-price-label">参考金额</span><b><small>¥</small><span id="credit-selected-price">20</span><small id="credit-selected-fraction">.00</small></b></div><a class="btn primary full" id="credit-checkout" aria-disabled="true" tabindex="-1">正在核对商品…</a><p id="credit-summary" role="status" aria-live="polite">已选 200 科研积分，参考金额 ¥20.00；价格待核对。</p><p class="commerce-credit-use-note">${icon('clock',16)}<span>提交前确认具体权益或积分，任务成功后结算。失败、取消或中断会释放预占；普通免费任务不扣费；套餐内检测次数的记录规则以检测页面说明为准。</span></p><a class="commerce-credit-balance-link" href="#membership?scope=account">查看账户余额与明细 ${icon('arrow',14)}</a></aside></div></section>`+purchaseFAQ();
 const form=$('.commerce-credit-form'),ownerWindow=window,ownerDocument=document,mountHash=location.hash,controller=new AbortController();let disposed=false,timedOut=false;const readTimeout=ownerWindow.setTimeout(()=>{timedOut=true;controller.abort();},12000);
 const q=selector=>form.querySelector(selector),alive=()=>!disposed&&form.isConnected&&ownerWindow.location.hash===mountHash&&document===ownerDocument;
 const dispose=()=>{if(disposed)return;disposed=true;ownerWindow.clearTimeout(readTimeout);controller.abort();ownerWindow.removeEventListener('hashchange',onRouteChange);if(disposeCreditPage===dispose)disposeCreditPage=null;};
 const onRouteChange=()=>{if(ownerWindow.location.hash!==mountHash)dispose();};disposeCreditPage=dispose;ownerWindow.addEventListener('hashchange',onRouteChange);
 const show=()=>{if(!alive())return;return withStableView(form.closest('.dashboard')||form,()=>{const pack=creditPacks.find(p=>p.key===selectedCredits);if(!pack)return;const verified=catalogueState==='verified',available=!verified||pack.available===true;
 form.querySelectorAll('[data-credit]').forEach(button=>{const p=creditPacks.find(item=>item.key===Number(button.dataset.credit));if(!p)return;button.setAttribute('aria-pressed',String(p.key===selectedCredits));button.disabled=verified&&!p.available;button.querySelector('[data-credit-amount]').textContent=String(p.credits);button.querySelector('[data-credit-price]').textContent=verified&&!p.available?'—':shortMoney(p.priceCents);button.querySelector('[data-credit-status]').textContent=verified?(p.available?p.description:'暂不可购买'):catalogueState==='failed'?'参考金额 · 待核对':'参考金额 · 核对中';});
 q('#credit-selected-amount').textContent=String(pack.credits);const parts=money(pack.priceCents).split('.');q('#credit-selected-price').textContent=available?parts[0]:'—';q('#credit-selected-fraction').textContent=available?'.'+parts[1]:'';
 const exchange=`¥${money(pack.priceCents)} = ${pack.credits} 积分`;q('#credit-selected-rate').textContent=available?(verified?exchange:'参考 '+exchange):'当前未上架';q('#credit-rate-label').textContent=verified?(available?exchange:'此档暂不可购买'):catalogueState==='failed'?'价格与到账数量待核对':'价格与到账数量核对中';q('#credit-price-label').textContent=verified?'应付金额':'参考金额';
 const canProceed=catalogueState==='failed'||verified&&available&&pack.purchasable!==false,link=q('#credit-checkout');link.setAttribute('aria-disabled',String(!canProceed));if(canProceed){link.href=`#membership/pay?product=${pack.id}`;link.removeAttribute('tabindex');}else{link.removeAttribute('href');link.setAttribute('tabindex','-1');}
 link.textContent=catalogueState==='checking'?'正在核对商品…':catalogueState==='failed'?'前往收银台核对':!available?'此档暂不可购买':pack.purchasable===false?'消费服务待开放':'确认购买';
 q('#credit-summary').textContent=catalogueState==='checking'?`已选 ${pack.credits} 科研积分，参考金额 ¥${money(pack.priceCents)}；价格待核对。`:catalogueState==='failed'?`暂未取得最新商品信息。${pack.credits} 科研积分、¥${money(pack.priceCents)} 为参考展示，请在下一步核对。`:!available?'此档商品当前未上架，请勿按参考金额付款。':pack.purchasable===false?(pack.unavailableReason||'积分消费服务尚未开放，当前暂停充值。'):`已选 ${pack.credits} 科研积分，支付金额 ¥${money(pack.priceCents)}。${canProceed?'请在付款确认页再次核对。':'当前不会创建付款订单。'}`;
 });};
 form.querySelectorAll('[data-credit]').forEach(button=>button.onclick=()=>{if(!alive()||button.disabled)return;const n=Number(button.dataset.credit);if(!creditPacks.some(p=>p.key===n))return;selectedCredits=n;show();});q('#credit-checkout').onclick=event=>{if(!alive()||q('#credit-checkout').getAttribute('aria-disabled')==='true')event.preventDefault();};
 const fetchOptions=typeof ownerWindow.fetch==='function'?ownerWindow.fetch.bind(ownerWindow):globalThis.fetch;
 Promise.resolve().then(()=>{if(!alive())return null;return fetchOptions('/api/payments/options',{method:'GET',credentials:'same-origin',cache:'no-store',headers:{accept:'application/json'},signal:controller.signal});}).then(async response=>{if(!alive()||!response)return; if(!response.ok)throw new Error('payment options unavailable');const options=await response.json();if(!alive())return;if(!options||typeof options!=='object'||!Array.isArray(options.products)||!Array.isArray(options.channels))throw new Error('invalid payment options');
 for(const pack of creditPacks){const matches=options.products.filter(p=>p&&p.id===pack.id),product=matches.length===1?matches[0]:null,type=product?.entitlement?.type||product?.entitlementType,amount=product?.entitlement?.creditAmount??product?.creditAmount;pack.unavailableReason=typeof product?.unavailableReason==='string'?product.unavailableReason:'';pack.purchasable=product?.purchasable!==false;pack.available=Boolean(product&&product.status==='active'&&product.currency==='CNY'&&type==='credits'&&Number.isSafeInteger(amount)&&amount>=1&&amount<=1000000&&Number.isSafeInteger(product.priceCents)&&product.priceCents>=1&&product.priceCents<=10000000);if(pack.available){pack.credits=amount;pack.priceCents=product.priceCents;}}
 withStableView(form.closest('.dashboard')||form,()=>{const priceList=q('[data-commerce-service-prices]');if(priceList)priceList.innerHTML=servicePricingEntry(form.ownerDocument);
 catalogueState='verified';show();});
 }).catch(error=>{if(!alive()||error?.name==='AbortError'&&!timedOut)return;catalogueState='failed';show();}).finally(()=>ownerWindow.clearTimeout(readTimeout));return {dispose};
 }
 $('.dashboard').innerHTML=heading('redeem')+'<div data-credit-redemption-root></div>';
 return ownCommercePages(mountCreditRedemption({container:$('.dashboard [data-credit-redemption-root]')}));
}
export function mountMemberCheckout(planId,quantity,kind){
 clearCreditPage();
 const s=purchaseSelection(planId,quantity,kind),p=s.plan,legacyDetection=s.kind==='bundle'&&serviceBundles.some(plan=>plan.id===p.id),legacyPlan=legacyDetection?revisionBundlePlans.find(plan=>plan.id===p.id):null;const back=s.kind==='bundle'?'bundles':'plans';const referenceTotal=n=>((Number.isSafeInteger(p.priceCents)?p.priceCents:Math.round(p.price*100))*n/100).toFixed(2).replace(/\.00$/,'').replace(/(\.\d)0$/,'$1');
 $('.dashboard').innerHTML=`<div class="hub-heading"><div><h1>确认购买方案</h1><p>此${s.kind==='bundle'?'套餐':'会员'}方案尚未上架销售，当前仅供查看。</p></div><a class="btn secondary" href="#membership/${back}">重新选择套餐</a></div><div class="purchase-checkout-grid"><section class="card purchase-detail"><div class="purchase-detail-heading"><span class="purchase-plan-icon">${icon('diamond',28)}</span><h2>${p.name}</h2><span class="purchase-status">${legacyDetection?'方案预览 · 未上架':'定价预览'}</span></div><dl class="purchase-summary"><div><dt>${s.kind==='bundle'?'方案价格':'参考价格'}</dt><dd>¥${p.price}${p.durationDays?' / '+p.durationDays+' 天':s.kind==='bundle'?' / 套':' · 计价单位待确认'}</dd></div><div><dt>有效期与额度</dt><dd>${p.durationDays?p.durationDays+' 天内总计 '+p.totalUses+' 次分项服务；各服务次数独立，不按月重置':'待确认'}</dd></div><div><dt>自动续费</dt><dd>不启用</dd></div></dl><label for="purchase-quantity">购买数量${s.kind==='member'?(p.durationDays?'（每份 '+p.durationDays+' 天）':'（计价单位待确认）'):'（套）'}</label><input id="purchase-quantity" type="number" min="1" max="365" step="1" value="${s.quantity}" ${legacyDetection?'disabled':''}><p id="quantity-error" role="status"></p><h3>方案内容（待开放）</h3><ul class="purchase-checkout-features">${(legacyDetection?legacyPlan?.features||[]:p.features).map(f=>`<li>${icon('shield',16)}${escapeHTML(f)}</li>`).join('')}</ul></section><aside class="card purchase-confirm"><span class="purchase-confirm-label">方案确认</span><h2>${p.name}</h2><dl><div><dt>选择数量</dt><dd id="selected-quantity">${s.quantity}</dd></div><div><dt>参考合计</dt><dd id="reference-total">${'¥'+referenceTotal(s.quantity)}</dd></div><div><dt>实际应付</dt><dd>待正式规则确认</dd></div></dl><div class="purchase-payment-state">${icon('clock',20)}<div><b>此方案尚未上架销售</b><p>参考合计仅用于比较，不构成可付款商品或订单。</p></div></div><button class="btn primary full" disabled>方案暂未上架</button><a class="btn secondary full" href="#home">继续免费体验</a><p class="purchase-confirm-note">当前未创建订单、未扣款、未开通会员。服务范围、退款与发票规则将在开放前确认。</p></aside></div>`+rules();
 $('#purchase-quantity').oninput=()=>{if(legacyDetection)return;const n=Number($('#purchase-quantity').value);if(!Number.isInteger(n)||n<1||n>365){$('#quantity-error').textContent='请输入 1～365 的整数数量。';$('#reference-total').textContent='—';$('#selected-quantity').textContent='待修正';return;}window.history.replaceState(null,'',`#membership/checkout?kind=${s.kind}&plan=${p.id}&quantity=${n}`);$('#quantity-error').textContent='';$('#reference-total').textContent='¥'+referenceTotal(n);$('#selected-quantity').textContent=String(n);};
 const requestedId=s.kind==='bundle'&&bundleCatalog.some(item=>item.id===planId)?'bundle-'+planId:s.kind==='member'?({standard:'basic',advanced:'advanced',pro:'premium'})[planId]:null;
 const checkoutSection=$('.purchase-checkout-grid');
 const watcher=watchOfferCatalogue(checkoutSection,options=>{
  if(!requestedId)return;const raw=options.products.find(item=>item?.id===requestedId),product=validOffer(raw,s.kind==='bundle'?'bundle':'membership',options.products);if(!product)return;
  const amount=(product.priceCents/100).toFixed(2),features=s.kind==='bundle'?product.bundleItems.map(item=>`${item.title} × ${item.quantity}`):product.membershipItems.map(entitlementLabel);
  $('.hub-heading p').textContent='商品已上架。确认购买后进入收银台选择支付方式，金额与权益以收银台确认为准。';
  const detail=checkoutSection.querySelector('.purchase-detail');detail.querySelector('h2').textContent=product.title;detail.querySelector('.purchase-status').textContent='已上架';detail.querySelector('.purchase-summary').innerHTML=`<div><dt>实际售价</dt><dd>¥${amount} / ${s.kind==='bundle'?'套':'份'}</dd></div><div><dt>权益有效期</dt><dd>${product.durationDays} 天</dd></div><div><dt>自动续费</dt><dd>不启用</dd></div>`;
  const input=detail.querySelector('#purchase-quantity');input.value='1';input.disabled=true;input.oninput=null;detail.querySelector('#quantity-error').textContent='每笔订单购买 1 份，实际数量与金额由服务器核对。';detail.querySelector('h3').textContent='本次购买内容';detail.querySelector('.purchase-checkout-features').innerHTML=features.map(feature=>`<li>${icon('shield',16)}${escapeHTML(feature)}</li>`).join('');
  checkoutSection.querySelector('.purchase-confirm').innerHTML=`<span class="purchase-confirm-label">订单确认</span><h2>${escapeHTML(product.title)}</h2><dl><div><dt>购买数量</dt><dd>1 份</dd></div><div><dt>有效期</dt><dd>${product.durationDays} 天</dd></div><div><dt>应付金额</dt><dd>¥${amount}</dd></div></dl><div class="purchase-payment-state">${icon('shield',20)}<div><b>在收银台选择支付方式</b><p>收银台将再次核对商品及所选渠道。当前页面不会自动创建订单。</p></div></div><a class="btn primary full" href="#membership/pay?product=${encodeURIComponent(product.id)}">确认购买 ${icon('arrow',16)}</a><p class="purchase-confirm-note">${escapeHTML(product.description)}</p>`;
  $('.commerce-center-rules p').textContent='付款成功后将发放订单中记录的对应权益。当前不启用自动续费；可用支付方式以收银台为准。';
 },()=>{},{ignoreQuantity:true});
 return watcher;
}
