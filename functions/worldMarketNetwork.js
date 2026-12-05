'use strict';
// P2: explicit synthetic mechanisms, not estimates of population behaviour.
const { LABEL, object, integer, identifier, normalizeRef, draw, fail, MAX_PEOPLE, MAX_MONEY } = require('./worldMarketEngine');
const VERSION = '0.2.0';
const cmp = (a,b) => a.localeCompare(b,'en');
function list(raw,name,max,parse) {
  if (!Array.isArray(raw) || raw.length>max) fail(name+' size');
  return raw.map(parse);
}
function unique(xs, key, name) {
  const seen=new Set();
  for(const x of xs){const k=key(x);if(seen.has(k))fail('duplicate '+name);seen.add(k);}
  return xs;
}
function normalizeNetwork(input) {
  object(input,'network',['seed','currency','periods','products','cohorts','media','relationships']);
  const seed=integer(input.seed,'seed',0,0xffffffff);
  if(typeof input.currency!=='string'||!/^[A-Z]{3}$/.test(input.currency))fail('currency');
  const periods=integer(input.periods,'periods',1,30);
  const products=unique(list(input.products,'products',30,p=>{
    object(p,'product',['id','sellerId','price','initialStock','restock']);
    return {id:identifier(p.id,'product'),sellerId:identifier(p.sellerId,'seller'),
      price:integer(p.price,'price',0,MAX_MONEY),initialStock:integer(p.initialStock,'initialStock',0,MAX_PEOPLE),
      restock:integer(p.restock,'restock',0,MAX_PEOPLE)};
  }),p=>p.id,'product').sort((a,b)=>cmp(a.id,b.id));
  if(!products.length)fail('products required');
  const pids=products.map(p=>p.id);
  const cohorts=unique(list(input.cohorts,'cohorts',100,c=>{
    object(c,'cohort',['id','population','budget','attentionSlots','willingnessToPay','modelRef']);
    object(c.willingnessToPay,'willingnessToPay',pids);
    return {id:identifier(c.id,'cohort'),population:integer(c.population,'population',1,MAX_PEOPLE),
      budget:integer(c.budget,'budget',0,MAX_MONEY),attentionSlots:integer(c.attentionSlots,'attentionSlots',0,30),
      willingnessToPay:Object.fromEntries(pids.filter(id=>Object.hasOwn(c.willingnessToPay,id))
        .map(id=>[id,integer(c.willingnessToPay[id],'willingnessToPay',0,MAX_MONEY)])),
      modelRef:c.modelRef==null?null:normalizeRef(c.modelRef)};
  }),c=>c.id,'cohort').sort((a,b)=>cmp(a.id,b.id));
  const population=cohorts.reduce((s,c)=>s+c.population,0);
  if(!population||population>MAX_PEOPLE||population*periods*products.length>1000000)fail('network workload');
  const cids=cohorts.map(c=>c.id);
  const media=unique(list(input.media,'media',200,m=>{
    object(m,'medium',['id','productId','cohortId','reachBps']);
    if(!pids.includes(m.productId)||!cids.includes(m.cohortId))fail('unknown media endpoint');
    return {id:identifier(m.id,'medium'),productId:m.productId,cohortId:m.cohortId,
      reachBps:integer(m.reachBps,'reachBps',0,10000)};
  }),m=>JSON.stringify([m.id,m.productId,m.cohortId]),'media route').sort((a,b)=>cmp(JSON.stringify(a),JSON.stringify(b)));
  const relationships=unique(list(input.relationships,'relationships',200,e=>{
    object(e,'relationship',['from','to','referralBps','feedback']);
    if(!cids.includes(e.from)||!cids.includes(e.to)||e.from===e.to)fail('invalid relationship endpoint');
    let feedback=null;
    if(e.feedback!==undefined&&e.feedback!==null){
      object(e.feedback,'relationship feedback',['purchaseGainBps','noPurchaseLossBps']);
      feedback={purchaseGainBps:integer(e.feedback.purchaseGainBps,'purchaseGainBps',0,10000),
        noPurchaseLossBps:integer(e.feedback.noPurchaseLossBps,'noPurchaseLossBps',0,10000)};
    }
    return {from:e.from,to:e.to,referralBps:integer(e.referralBps,'referralBps',0,10000),feedback};
  }),e=>JSON.stringify([e.from,e.to]),'relationship').sort((a,b)=>cmp(JSON.stringify(a),JSON.stringify(b)));
  if(population*periods*(media.length+relationships.length*products.length)>2000000)fail('exposure workload');
  return {seed,currency:input.currency,periods,products,cohorts,media,relationships};
}
function simulateNetwork(input) {
  const scenario=normalizeNetwork(input);
  const {seed,products,cohorts,media,relationships,periods}=scenario;
  const buyers=cohorts.flatMap(c=>Array.from({length:c.population},(_,i)=>({
    id:c.id+':'+i,c,budget:c.budget,aware:new Set()
  })));
  const stocks=new Map(products.map(p=>[p.id,p.initialStock]));
  const byProduct=new Map(products.map(p=>[p.id,{id:p.id,sellerId:p.sellerId,initialStock:p.initialStock,supplied:0,sold:0,revenue:0}]));
  const initialBudget=buyers.reduce((s,b)=>s+b.budget,0);
  let prior=new Set();
  const edgeKey=e=>JSON.stringify([e.from,e.to]);
  const edgeRates=new Map(relationships.map(e=>[edgeKey(e),e.referralBps]));
  const relationshipChanges=[];
  const history=[], transactions=[], exposures=[];
  const hit=(b,t,source,rate)=>draw(seed,b.id,JSON.stringify([t,source]))/0x100000000<rate/10000;
  for(let t=0;t<periods;t++){
    if(t>0)for(const p of products){stocks.set(p.id,stocks.get(p.id)+p.restock);byProduct.get(p.id).supplied+=p.restock;}
    const exposureStart=exposures.length;
    const exposure=(b,pid,cause)=>{
      if(b.aware.has(pid))return;
      b.aware.add(pid);exposures.push({period:t,buyerId:b.id,productId:pid,...cause});
    };
    // Awareness phase before trading: no same-period feedback, even if buyer order changes.
    for(const b of buyers){
      const candidates=[];
      for(const m of media)if(m.cohortId===b.c.id&&!b.aware.has(m.productId)&&hit(b,t,['media',m.id,m.productId],m.reachBps))
        candidates.push({pid:m.productId,cause:{kind:'media',mediumId:m.id}});
      for(const e of relationships)if(e.to===b.c.id)for(const p of products)
        if(!b.aware.has(p.id)&&prior.has(JSON.stringify([e.from,p.id]))&&hit(b,t,['referral',e.from,p.id],edgeRates.get(edgeKey(e))))
          candidates.push({pid:p.id,cause:{kind:'referral',fromCohort:e.from,sourcePeriod:t-1}});
      // Competing products share a finite attention budget. Channel duplicates do not consume additional slots.
      candidates.sort((a,c)=>draw(seed,b.id,JSON.stringify(['attention',t,a.pid]))-draw(seed,b.id,JSON.stringify(['attention',t,c.pid]))
        ||cmp(a.pid,c.pid)||cmp(JSON.stringify(a.cause),JSON.stringify(c.cause)));
      let remaining=b.c.attentionSlots;
      for(const v of candidates){if(!remaining)break;if(b.aware.has(v.pid))continue;exposure(b,v.pid,v.cause);remaining--;}
    }
    const current=new Set();
    const before=transactions.length;
    const order=[...buyers].sort((a,b)=>draw(seed,a.id,'priority:'+t)-draw(seed,b.id,'priority:'+t)||cmp(a.id,b.id));
    for(const b of order){
      // Unknown willingness is not zero and is not eligible. Choice is a stated surplus heuristic.
      const choices=products.filter(p=>b.aware.has(p.id)&&Object.hasOwn(b.c.willingnessToPay,p.id)
        &&p.price<=b.budget&&p.price<=b.c.willingnessToPay[p.id]&&stocks.get(p.id)>0);
      choices.sort((a,c)=>(b.c.willingnessToPay[c.id]-c.price)-(b.c.willingnessToPay[a.id]-a.price)
        ||draw(seed,b.id,JSON.stringify(['choice',t,a.id]))-draw(seed,b.id,JSON.stringify(['choice',t,c.id]))||cmp(a.id,c.id));
      const p=choices[0];if(!p)continue;
      stocks.set(p.id,stocks.get(p.id)-1);b.budget-=p.price;
      const row=byProduct.get(p.id);row.sold++;row.revenue+=p.price;
      transactions.push({period:t,buyerId:b.id,cohortId:b.c.id,productId:p.id,sellerId:p.sellerId,amount:p.price});
      current.add(JSON.stringify([b.c.id,p.id]));
    }
    // Synthetic feedback: only actual referral exposures can change the following period's edge rate.
    // No attribution claim is made about real-world causation.
    const referrals=exposures.slice(exposureStart).filter(e=>e.kind==='referral');
    const purchasedNow=new Set(transactions.slice(before).map(t=>JSON.stringify([t.buyerId,t.productId])));
    const byBuyer=new Map(buyers.map(b=>[b.id,b.c.id]));
    for(const e of relationships){
      if(!e.feedback)continue;
      const related=referrals.filter(v=>v.fromCohort===e.from&&byBuyer.get(v.buyerId)===e.to);
      if(!related.length)continue;
      const purchases=related.filter(v=>purchasedNow.has(JSON.stringify([v.buyerId,v.productId]))).length;
      const key=edgeKey(e),previous=edgeRates.get(key);
      const next=Math.max(0,Math.min(10000,previous+(purchases>0?e.feedback.purchaseGainBps:-e.feedback.noPurchaseLossBps)));
      edgeRates.set(key,next);
      relationshipChanges.push({period:t,from:e.from,to:e.to,exposures:related.length,purchases,previousBps:previous,nextBps:next});
    }
    prior=current;
    history.push({period:t,sold:transactions.length-before,stock:Object.fromEntries(stocks),
      remainingBuyerBudget:buyers.reduce((s,b)=>s+b.budget,0)});
  }
  const outcomes=[...byProduct.values()].map(p=>({...p,stockRemaining:stocks.get(p.id)}));
  const sellers=[...new Set(products.map(p=>p.sellerId))].sort(cmp).map(id=>({id,
    revenue:outcomes.filter(p=>p.sellerId===id).reduce((s,p)=>s+p.revenue,0),
    sold:outcomes.filter(p=>p.sellerId===id).reduce((s,p)=>s+p.sold,0),profit:null}));
  return {engineVersion:VERSION,label:LABEL,scenario,history,transactions,exposures,relationshipChanges,relationships:relationships.map(e=>({...e,currentBps:edgeRates.get(edgeKey(e))})),outcomes,sellers,
    buyers:buyers.map(b=>({id:b.id,cohortId:b.c.id,budgetRemaining:b.budget,aware:[...b.aware].sort(cmp)})),
    totals:{sold:transactions.length,revenue:outcomes.reduce((s,p)=>s+p.revenue,0),initialBuyerBudget:initialBudget,
      remainingBuyerBudget:buyers.reduce((s,b)=>s+b.budget,0)},
    limitations:['Synthetic, uncalibrated assumptions; no population estimates.',
      'One purchase per buyer per period, persistent awareness, no income or consumption replenishment.',
      'Referral is one probability per eligible cohort edge/product, conditional on any prior-period purchase; not observed network topology.',
      'Optional relationship feedback is an uncalibrated exposure/purchase heuristic, not measured trust.',
      'Choice maximizes explicit product surplus; no demand inference or seller profit model; attention slots are explicit synthetic constraints.']};
}
module.exports={normalizeNetwork,simulateNetwork};
