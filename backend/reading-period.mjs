const allowancePeriodMs=30*86400000;

// Quotas belong to the period in which work was reserved. The last period
// includes the remaining days of the paid term (35 days for a 365-day year).
export function readingAllowancePeriod(grant,at){
 const term=grant.scope?.readingTerm;
 if(term?.family!=='reading-v1'||![3,12].includes(term.periods))return null;
 const start=Date.parse(grant.startsAt),end=Date.parse(grant.expiresAt);
 const when=Math.max(start,Math.min(Date.parse(at),end-1));
 const index=Math.min(term.periods-1,Math.floor((when-start)/allowancePeriodMs));
 const next=index===term.periods-1?end:Math.min(start+(index+1)*allowancePeriodMs,end);
 return {number:index+1,periods:term.periods,startsAt:new Date(start+index*allowancePeriodMs).toISOString(),expiresAt:new Date(next).toISOString()};
}
