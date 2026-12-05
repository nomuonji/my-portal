'use strict';
// Retrospective mechanism test. Treatment may affect visiting; the purchase
// propensity conditional on visit is shared across arms within a history stratum.
// This is a falsifiable predictive restriction, not a causal mediation claim.
function fitFunnel(training){
  const arms=new Map(),visits=new Map(),conversion=new Map(),all={n:0,y:0};
  const add=(m,k,y)=>{const v=m.get(k)||{n:0,y:0};v.n++;v.y+=y;m.set(k,v);};
  const key=(arm,group)=>JSON.stringify([arm,group]);
  if(!Array.isArray(training)||!training.length)throw Error('training required');
  for(const x of training){
    if(typeof x.arm!=='string'||typeof x.group!=='string'||![0,1].includes(x.visit)||![0,1].includes(x.purchase)||x.purchase>x.visit)throw Error('invalid observed funnel');
    add(arms,x.arm,x.visit);add(visits,key(x.arm,x.group),x.visit);
    if(x.visit){add(conversion,x.group,x.purchase);all.n++;all.y+=x.purchase;}
  }
  if(!all.n)throw Error('no observed visitors');
  const globalConversion=all.y/all.n;
  return {predict({arm,group}){
    const a=arms.get(arm);if(!a)throw Error('unknown intervention');
    const v=visits.get(key(arm,group))||{n:0,y:0},c=conversion.get(group)||{n:0,y:0};
    const visit=(v.y+20*a.y/a.n)/(v.n+20);
    const purchaseGivenVisit=(c.y+20*globalConversion)/(c.n+20);
    return {visit,purchaseGivenVisit,purchase:visit*purchaseGivenVisit};
  }};
}
module.exports={fitFunnel};
