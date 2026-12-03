import test from 'node:test';
import assert from 'node:assert/strict';
import {database} from '../backend/database.mjs';
import {paymentCatalog,savePaymentProduct} from '../backend/payment-settings.mjs';
import {addReadingTermProducts,applyV1Commerce,planV1Commerce} from '../backend/v1-commercial-launch.mjs';
import {readingMembershipPeriods} from '../dist/workspace/v1-pricing.mjs';

const quarter='reading-quarter-v1',year='reading-year-v1';
const rows=db=>db.prepare('SELECT * FROM products ORDER BY id').all();
const input=product=>Object.fromEntries(['title','description','priceCents','durationDays','status','entitlementType','membershipItems'].map(key=>[key,product[key]]));

test('incremental launch and first-time V1 launch publish the same two period-based order snapshots',t=>{
 const db=database(':memory:'),fresh=database(':memory:');
 t.after(()=>{db.close();fresh.close();});
 const previous=rows(db);
 assert.deepEqual(addReadingTermProducts(db).map(p=>p.id),[quarter,year]);
 assert.deepEqual(rows(db),previous);
 addReadingTermProducts(db,{apply:true});
 assert.deepEqual(rows(db).filter(row=>![quarter,year].includes(row.id)),previous);
 applyV1Commerce(fresh,planV1Commerce(fresh).expected);
 for(const [id,priceCents,days,periods] of [[quarter,7900,90,3],[year,23900,365,12]]){
  const product=paymentCatalog(db).find(p=>p.id===id);
  assert.deepEqual(product,paymentCatalog(fresh).find(p=>p.id===id));
  assert.deepEqual([product.priceCents,product.entitlement.durationDays],[priceCents,days]);
  assert.equal(readingMembershipPeriods(id),periods);
  assert.deepEqual(product.scope.readingTerm,{family:'reading-v1',periods});
  assert.deepEqual(product.entitlement.scope,product.scope);
  assert.deepEqual(product.entitlement.membershipItems.map(i=>i.quantity),[60,20,100,2048]);
 }
 assert.equal(readingMembershipPeriods('reading-v1'),1);
 for(const id of ['professional-v1','bundle-reading','constructor',null])assert.equal(readingMembershipPeriods(id),0);
});

test('a repeat launch preserves merchant price, per-period quantities and suspended sales',t=>{
 const db=database(':memory:');t.after(()=>db.close());addReadingTermProducts(db,{apply:true});
 const product=paymentCatalog(db).find(p=>p.id===quarter);
 const edit={...input(product),title:'学期研读',priceCents:7600,status:'preview'};
 edit.membershipItems=edit.membershipItems.map(i=>i.key==='light-ai'?{...i,quantity:78}:i);
 const updated=savePaymentProduct(db,quarter,edit);
 assert.deepEqual(updated.scope.readingTerm,{family:'reading-v1',periods:3});
 assert.deepEqual(addReadingTermProducts(db,{apply:true}),[]);
 assert.equal(paymentCatalog(db).some(p=>p.id===quarter),false);
 const retained=paymentCatalog(db,{all:true}).find(p=>p.id===quarter);
 assert.equal(retained.membershipItems[0].quantity,78);
 assert.equal(retained.priceCents,7600);
 assert.deepEqual(retained.scope,product.scope);
 assert.throws(()=>savePaymentProduct(db,quarter,{...edit,status:'active',durationDays:365}),{status:400});
});

test('corrupt or conflicting billing-period policies never yield purchasable long-term products',t=>{
 const db=database(':memory:');t.after(()=>db.close());addReadingTermProducts(db,{apply:true});
 const product=paymentCatalog(db).find(p=>p.id===year);
 const original=JSON.parse(db.prepare('SELECT rules FROM products WHERE id=?').get(year).rules);
 for(const patch of [
  {durationDays:360},
  {membershipItems:[]},
  {scope:{...product.scope,readingTerm:undefined}},
  {scope:{...product.scope,readingTerm:{family:'reading-v1',periods:3}}},
  {scope:{...product.scope,readingTerm:{family:'different',periods:12}}},
  {entitlementType:'credits',creditAmount:1}
 ]){
  db.prepare('UPDATE products SET rules=? WHERE id=?').run(JSON.stringify({...original,...patch}),year);
  assert.equal(paymentCatalog(db).some(item=>item.id===year),false);
 }
});
