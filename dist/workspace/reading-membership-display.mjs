import {readingMembershipDays,readingMembershipPeriods} from './v1-pricing.mjs';

// Longer reading offers must carry the same instalment rule that checkout freezes into the order.
export function validReadingOffer(item){
 const periods=readingMembershipPeriods(item?.id);
 if(!periods)return true;
 const nested=item.entitlement,days=nested?.durationDays??item.durationDays;
 if((nested?.type??item.entitlementType)!=='membership'||(item.entitlementType!=null&&item.entitlementType!=='membership'))return false;
 if(item.durationDays!=null&&item.durationDays!==days)return false;
 if(periods===1)return true;
 const rule=(nested?nested.scope:item.scope)?.readingTerm;
 if(!rule||days!==readingMembershipDays(item.id))return false;
 return [rule,item.scope?.readingTerm].filter(Boolean).every(term=>term.family==='reading-v1'&&term.periods===periods);
}

export function readingPeriodSummary(periods){
 if(periods===1)return '月卡 · 1 期';
 if(periods===3)return '季卡 · 3 期，每 30 天更新';
 if(periods===12)return '年卡 · 12 期，每 30 天更新，末期 35 天';
 return '';
}

export function readingSnapshotPeriods(item){
 const expected=readingMembershipPeriods(item?.productId??item?.product_id??item?.id);
 const term=(item?.entitlement?.scope??item?.scope)?.readingTerm;
 if(expected===1)return 1;
 return term?.family==='reading-v1'&&term.periods===expected?expected:0;
}
