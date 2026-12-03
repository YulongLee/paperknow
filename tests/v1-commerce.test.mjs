import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {database} from '../backend/database.mjs';
import {createBillingService} from '../backend/billing-service.mjs';
import {planV1Commerce,applyV1Commerce} from '../backend/v1-commercial-launch.mjs';
import {paymentCatalog,savePaymentProduct} from '../backend/payment-settings.mjs';
import {commercialToolIdentity,commercialWritingKey} from '../backend/v1-commercial-policy.mjs';
import {cloudCapacity,assertCloudCapacity,reserveParsePages} from '../backend/commercial-resources.mjs';
import {readingAllowancePeriod} from '../backend/reading-period.mjs';
import {v1PriceFor,entitlementLabel} from '../dist/workspace/v1-pricing.mjs';
function fixture(t,{now=()=>new Date(),termDays=1}={}){
 const db=database(':memory:'),at=now().toISOString(),until=new Date(Date.parse(at)+termDays*86400000).toISOString(),user={id:'v1-owner'};
 db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?)').run(user.id,'v1@example.invalid','Synthetic fixture',null,'user',at);
 const config={billingNow:now,pptMasterEnabled:true,pptMasterRenderer(){assert.fail('no rendering in quota tests');},aiURL:'https://example.invalid',aiKey:'fixture',aiModel:'fixture',agentEnabled:true,getAgentSettings:()=>({enabled:true,engine:'claude-agent-sdk',baseURL:'https://example.invalid',apiKey:'fixture',model:'fixture',version:'fixture'}),documentTranslationEnabled:true,documentTranslationAccessKeyId:'fixture-test',documentTranslationAccessKeySecret:'fixture-test',storage:{provider:'aliyun_oss',bucket:'fixture-private',prefix:'fixture/',read(){},putArtifact(){},readArtifact(){},removeArtifact(){},signedOriginalURL(){}}};
 const billing=createBillingService(db,config);applyV1Commerce(db,planV1Commerce(db).expected);
 db.prepare('INSERT INTO payment_config_versions(id,provider,sealed_settings,identity_hash,created_by,created_at) VALUES(?,?,?,?,?,?)').run('v1-fixture','wechat','{}','fixture',user.id,at);
 function grant(items,scope=null,product='reading-v1',type='membership'){
  const id=randomUUID();db.prepare('INSERT INTO orders VALUES(?,?,?,?,?)').run(id,user.id,product,'paid',at);
  const snapshot={type,durationDays:termDays===1?30:termDays,[type==='membership'?'membershipItems':'bundleItems']:items,...(scope?{scope}:{})};
  db.prepare('INSERT INTO payment_orders(order_id,provider,out_trade_no,config_id,amount_cents,title,entitlement,idempotency_key,input_hash,user_id,expires_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(id,'wechat',id,'v1-fixture',2990,'Synthetic fixture',JSON.stringify(snapshot),id,id,user.id,until,at);
  if(type==='membership')db.prepare('INSERT INTO payment_entitlements VALUES(?,?,?,?,?,?,?)').run(id,user.id,product,type,at,until,at);else db.prepare('INSERT INTO payment_bundle_entitlements VALUES(?,?,?,?,?,?,?)').run(id,user.id,product,at,until,at,JSON.stringify(items));return id;
 }
 function job(type='agent',input={}){const id=randomUUID();db.prepare("INSERT INTO jobs(id,user_id,type,status,stage,input,idempotency_key,input_hash,created_at,updated_at) VALUES(?,?,?,'queued','queued',?,?,?,?,?)").run(id,user.id,type,JSON.stringify(input),id,id,at,at);return id;}
 const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const val=fn();db.exec('COMMIT');return val;}catch(e){db.exec('ROLLBACK');throw e;}};
 db.prepare('INSERT INTO admin_credit_adjustments(id,user_id,amount,reason,actor_id,created_at) VALUES(?,?,?,?,?,?)').run(randomUUID(),user.id,100000,'Synthetic fixture',user.id,at);
 t.after(()=>db.close());return{db,billing,user,grant,job,tx,quote:(key,context={})=>billing.quote(user,{type:'agent',serviceKey:key,context}),reserve:(id,q)=>tx(()=>billing.reserve(user,id,1,'agent',q.token,q.serviceKey))};
}
test('V1 publishes executable entry tiers, withdraws old sales and snapshots scope without changing paid history',t=>{
 const f=fixture(t),catalog=paymentCatalog(f.db),get=id=>catalog.find(p=>p.id===id);
 assert.equal(get('reading-v1').priceCents,2990);assert.equal(get('professional-v1').priceCents,6990);assert.equal(get('bundle-bachelor').priceCents,16900);assert.equal(get('bundle-rewrite').priceCents,5900);
 assert.equal(get('bundle-master'),undefined);assert.equal(get('bundle-doctor'),undefined);assert.equal(get('basic'),undefined);assert.equal(get('bundle-reading'),undefined);
 const member=get('reading-v1');assert.deepEqual(member.membershipItems.map(i=>i.quantity),[60,20,100,2048]);
 const old=f.grant([{key:'literature-read',title:'Old paid allowance',quantity:7}],null,'basic');const before=f.db.prepare('SELECT entitlement FROM payment_orders WHERE order_id=?').get(old).entitlement;
 const next=planV1Commerce(f.db);applyV1Commerce(f.db,next.expected);assert.equal(f.db.prepare('SELECT entitlement FROM payment_orders WHERE order_id=?').get(old).entitlement,before);
 const edited=savePaymentProduct(f.db,member.id,{...Object.fromEntries(['title','description','priceCents','durationDays','status','entitlementType','membershipItems'].map(k=>[k,member[k]])),priceCents:3090});assert.deepEqual(edited.scope,member.scope);
});
test('prices cover each operation and server identity selects paragraph, targeted, enhanced and long tiers',t=>{
 const f=fixture(t);for(const [key,cost]of [['thesis-bachelor',1000],['thesis-long',1990],['detection-aigc',99],['revision-paragraph',19],['revision-targeted',299],['presentation-ai',199],['literature-document',99],['literature-document-long',249]])assert.equal(v1PriceFor(key),cost);
 assert.equal(commercialToolIdentity(f.db,{kind:'revision',operation:'rewrite',snapshot:{mode:'reduce',text:'a',context:{plan:'strong',revisionProduct:{mode:'paragraph'}}}}).serviceKey,'revision-paragraph');
 assert.throws(()=>commercialToolIdentity(f.db,{kind:'revision',operation:'rewrite',snapshot:{mode:'reduce',text:'a'.repeat(1001),context:{plan:'strong',revisionProduct:{mode:'paragraph'}}}}),{status:400});
 assert.equal(commercialWritingKey(f.db,'article','draft',{profile:{targetWords:5000}}),'writing-article');assert.equal(commercialWritingKey(f.db,'thesis','draft',{profile:{level:'硕士',targetWords:20000}}),'thesis-long');
 assert.equal(commercialWritingKey(f.db,'proposal','outline',{}),'writing-planning');
});
test('new membership shares light actions, excludes heavy services and falls back after held units are exhausted',t=>{
 const f=fixture(t),order=f.grant([{key:'light-ai',title:'Light AI',quantity:2}]);
 const q1=f.quote('literature-read',{characters:2000}),q2=f.quote('literature-answer',{characters:2000});assert.equal(q1.entitlementKey,'light-ai');
 const id=f.job();f.reserve(id,q1);f.tx(()=>f.billing.settle(id));f.reserve(f.job(),q2);
 assert.equal(f.quote('literature-read',{characters:2000}).source,'credits');assert.equal(f.quote('thesis-bachelor',{kind:'thesis',targetWords:8000}).source,'credits');assert.equal(f.quote('literature-read',{characters:3001}).source,'credits');
 const row=f.billing.entitlements(f.user.id).membershipUsage[order][0];assert.deepEqual([row.used,row.held,row.remaining],[1,1,0]);
});
test('translation reserves actual pages once, checks concurrent holds, releases failures and never consumes light actions',t=>{
 const f=fixture(t),order=f.grant([{key:'light-ai',title:'Light',quantity:60},{key:'translation-pages',title:'Pages',quantity:20}]);
 const q1=f.quote('literature-document',{pages:12}),q2=f.quote('literature-document',{pages:12}),id=f.job('document_translation');
 assert.equal(q1.entitlementKey,'translation-pages');assert.equal(q1.entitlementUnits,12);f.reserve(id,q1);assert.throws(()=>f.reserve(f.job('document_translation'),q2),{status:409});
 assert.equal(f.quote('literature-document',{pages:12}).creditCost,99);f.tx(()=>f.billing.release(id));const q=f.quote('literature-document',{pages:20});const next=f.job('document_translation');f.reserve(next,q);f.tx(()=>f.billing.settle(next));f.tx(()=>f.billing.settle(next));
 const rows=f.billing.entitlements(f.user.id).membershipUsage[order];assert.equal(rows.find(i=>i.key==='light-ai').used,0);assert.equal(rows.find(i=>i.key==='translation-pages').used,20);assert.equal(f.billing.balance(f.user.id).balance,100000);
 assert.throws(()=>f.db.prepare('UPDATE billing_reservations SET entitlement_units=1 WHERE job_id=?').run(next));
});
test('new scoped packages reject oversized work but historical purchased allowances keep their scope',t=>{
 const f=fixture(t),item={key:'thesis-bachelor',title:'Thesis',quantity:1};f.grant([item],{version:'2026-10-31-v1',maxTargetWords:12000},'bundle-bachelor','bundle');
 assert.equal(f.quote('thesis-bachelor',{kind:'thesis',targetWords:12000}).source,'bundle');assert.equal(f.quote('thesis-bachelor',{kind:'thesis',targetWords:14000}).source,'credits');
 assert.throws(()=>f.quote('thesis-bachelor',{kind:'thesis',targetWords:50000}),{status:400});f.grant([item],null,'bundle-bachelor','bundle');assert.equal(f.quote('thesis-bachelor',{kind:'thesis',targetWords:50000}).source,'bundle');
});
test('cloud storage and PDF parse allowances enforce real resources while retaining files on expiry',t=>{
 const f=fixture(t);assert.equal(cloudCapacity(f.db,f.user.id),500*1024*1024);const grant=f.grant([{key:'cloud-mb',title:'Storage',quantity:2048},{key:'parse-pages',title:'Parse',quantity:100}]);assert.equal(cloudCapacity(f.db,f.user.id),2*1024**3);
 assert.throws(()=>assertCloudCapacity(f.db,f.user.id,3*1024**3),{status:409});
 const id=f.job('document_parse');f.tx(()=>reserveParsePages(f.db,f.user.id,id,100));assert.equal(f.billing.entitlements(f.user.id).membershipUsage[grant].find(i=>i.key==='parse-pages').held,100);assert.throws(()=>f.tx(()=>reserveParsePages(f.db,f.user.id,f.job('document_parse'),21)),{status:402});
 f.db.prepare("UPDATE jobs SET status='failed' WHERE id=?").run(id);f.tx(()=>reserveParsePages(f.db,f.user.id,f.job('document_parse'),100));
 assert.equal(entitlementLabel({key:'translation-pages',title:'Full translation',quantity:20}),'Full translation × 20 页');
});

test('enhanced presentations honour the matching historical allowance while new packages retain their 20-slide scope',t=>{
 const f=fixture(t),context={kind:'presentation',pages:25,legacyPresentationKey:'presentation-ai'};
 f.grant([{key:'presentation-ai',title:'Historical AI PPT',quantity:1}],null,'premium','membership');
 f.grant([{key:'presentation-thesis',title:'Historical defence PPT',quantity:1}],null,'bundle-presentation','bundle');
 assert.equal(f.quote('presentation-enhanced',context).entitlementKey,'presentation-ai');
 const current=f.quote('presentation-enhanced',{...context,legacyPresentationKey:'presentation-proposal'});assert.equal(current.source,'credits');assert.equal(current.creditCost,299);
 const g=fixture(t);g.grant([{key:'presentation-thesis',title:'Scoped defence PPT',quantity:1}],{version:'2026-10-31-v1',maxSlides:20},'bundle-bachelor','bundle');
 assert.equal(g.quote('presentation-enhanced',{...context,legacyPresentationKey:'presentation-thesis'}).source,'credits');
});


test('whole dual revisions accept up to 20,000 characters, retain scoped bundles, and reject overflow before billing',t=>{
 const f=fixture(t),snapshot=text=>({mode:'reduce',text,context:{plan:'dual',revisionProduct:{mode:'dual'}}}),request=text=>({kind:'revision',operation:'rewrite',snapshot:snapshot(text)});
 for(const length of [10000,10001,20000])assert.equal(commercialToolIdentity(f.db,request('字'.repeat(length))).serviceKey,'revision-dual');
 assert.throws(()=>commercialToolIdentity(f.db,request('字'.repeat(20001))),/20,000/);
 const item={key:'revision-dual',title:'双降',quantity:1};f.grant([item],{version:'2026-10-31-v1',maxRevisionChars:10000},'bundle-rewrite','bundle');
 assert.equal(f.quote('revision-dual',{kind:'revision',characters:10000}).source,'bundle');const long=f.quote('revision-dual',{kind:'revision',characters:10001});assert.equal(long.source,'credits');assert.equal(long.creditCost,399);
 const report={kind:'revision',operation:'rewrite',snapshot:{mode:'reduce',text:'字'.repeat(10001),context:{plan:'strong',revisionProduct:{mode:'report'}}}};assert.throws(()=>commercialToolIdentity(f.db,report),/10,000/);
});

test('quarterly holds, settlements and PDF reservations stay with their originating period',t=>{
 const day=86400000,start=Date.now();
 let time=start;
 const now=()=>new Date(time),f=fixture(t,{now,termDays:90});
 const scope={readingTerm:{family:'reading-v1',periods:3}};
 const order=f.grant([
  {key:'light-ai',title:'阅读',quantity:1},{key:'translation-pages',title:'译文',quantity:20},
  {key:'parse-pages',title:'解析',quantity:100},{key:'cloud-mb',title:'容量',quantity:2048}
 ],scope);
 const ask=()=>f.quote('literature-answer',{characters:200}),translate=()=>f.quote('literature-document',{pages:20});
 const quotas=()=>Object.fromEntries(f.billing.entitlements(f.user.id).membershipUsage[order].map(item=>[item.key,item.remaining]));
 const parse=id=>f.tx(()=>reserveParsePages(f.db,f.user.id,id,100,now().toISOString()));
 const oldParse=f.job('document_parse'),oldTranslation=f.job('document_translation');
 parse(oldParse);f.reserve(oldTranslation,translate());
 assert.equal(translate().source,'credits');
 time=start+30*day-1000;
 const oldQuote=ask(),oldLight=f.job();f.reserve(oldLight,ask());
 assert.equal(oldQuote.expiresAt,new Date(start+30*day).toISOString());
 time+=1000;
 assert.throws(()=>f.reserve(f.job(),oldQuote),{status:409});
 assert.deepEqual(quotas(),{'light-ai':1,'translation-pages':20,'parse-pages':100,'cloud-mb':2048});
 const currentLight=f.job(),currentTranslation=f.job('document_translation');
 f.reserve(currentLight,ask());f.reserve(currentTranslation,translate());
 const currentParse=f.job('document_parse');parse(currentParse);
 f.tx(()=>{f.billing.settle(oldLight);f.billing.release(oldTranslation);});
 f.db.prepare("UPDATE jobs SET status='completed' WHERE id=?").run(oldParse);
 assert.deepEqual(quotas(),{'light-ai':0,'translation-pages':0,'parse-pages':0,'cloud-mb':2048});
 assert.throws(()=>parse(f.job('document_parse')),{status:402});
 assert.equal(ask().source,'credits');assert.equal(translate().source,'credits');
 time=start+60*day;
 assert.deepEqual(quotas(),{'light-ai':1,'translation-pages':20,'parse-pages':100,'cloud-mb':2048});
 f.reserve(f.job(),ask());
 time=start+90*day;
 assert.equal(ask().source,'credits');
});

test('annual reading allowances refresh exactly twelve times and include the five final days',t=>{
 const start=Date.now(),day=86400000;
 let time=start;
 const f=fixture(t,{now:()=>new Date(time),termDays:365});
 const scope={readingTerm:{family:'reading-v1',periods:12}};
 const order=f.grant([{key:'light-ai',title:'阅读',quantity:2}],scope);
 const ask=()=>f.quote('literature-answer',{characters:200});
 for(let month=0;month<12;month++){
  time=start+month*30*day;const q=ask();
  assert.equal(q.source,'membership');const id=f.job();f.reserve(id,q);f.tx(()=>f.billing.settle(id));
  assert.equal(f.billing.entitlements(f.user.id).membershipUsage[order][0].remaining,1);
 }
 time=start+364*day;
 const finalQuote=ask(),finalJob=f.job();assert.equal(finalQuote.source,'membership');
 f.reserve(finalJob,finalQuote);f.tx(()=>f.billing.settle(finalJob));
 assert.equal(ask().source,'credits');
 const expiry=new Date(start+400*day).toISOString();
 f.db.prepare('INSERT INTO admin_membership_overrides VALUES(?,?,?,?,?,?,?)').run('payment:'+order,f.user.id,expiry,'active','fixture',f.user.id,new Date(time).toISOString());
 time=start+390*day;
 assert.equal(ask().source,'credits');
 const window=readingAllowancePeriod({startsAt:new Date(start).toISOString(),expiresAt:expiry,scope},new Date(time).toISOString());
 assert.equal(window.number,12);assert.equal(window.expiresAt,expiry);
});

test('legacy membership quotas remain cumulative across thirty days',t=>{
 const start=Date.now(),day=86400000;
 let time=start;
 const f=fixture(t,{now:()=>new Date(time),termDays:90});
 const order=f.grant([{key:'light-ai',title:'阅读',quantity:1}]);
 const ask=()=>f.quote('literature-answer',{characters:200});
 const id=f.job();f.reserve(id,ask());f.tx(()=>f.billing.settle(id));
 time+=30*day;
 assert.equal(ask().source,'credits');assert.equal(f.billing.entitlements(f.user.id).membershipUsage[order][0].remaining,0);
});
