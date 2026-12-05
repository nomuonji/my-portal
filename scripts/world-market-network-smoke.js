'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {simulateNetwork}=require('../functions/worldMarketNetwork');
const {runNetwork}=require('../functions/worldMarketService');
const sample=()=>({seed:17,currency:'JPY',periods:3,
  products:[{id:'a',sellerId:'s1',price:100,initialStock:1,restock:1},
    {id:'b',sellerId:'s2',price:60,initialStock:5,restock:0}],
  cohorts:[{id:'early',population:1,budget:100,attentionSlots:2,willingnessToPay:{a:140,b:60}},
    {id:'late',population:1,budget:100,attentionSlots:2,willingnessToPay:{a:150,b:70}},
    {id:'later',population:1,budget:100,attentionSlots:2,willingnessToPay:{a:100}}],
  media:[{id:'ad',productId:'a',cohortId:'early',reachBps:10000}],
  relationships:[{from:'early',to:'late',referralBps:10000},{from:'late',to:'later',referralBps:10000}]});
test('two-hop purchase-driven diffusion takes two periods, restocking and budget persist',()=>{
  const x=simulateNetwork(sample());
  assert.deepEqual(x.transactions.map(t=>[t.period,t.cohortId,t.productId]),[[0,'early','a'],[1,'late','a'],[2,'later','a']]);
  assert.deepEqual(x.exposures.map(e=>[e.period,e.kind,e.sourcePeriod]),[[0,'media',undefined],[1,'referral',0],[2,'referral',1]]);
  assert.equal(x.totals.revenue,300);assert.equal(x.totals.remainingBuyerBudget,0);
  assert.equal(x.outcomes[0].stockRemaining,0);assert.equal(x.outcomes[0].supplied,2);
  const noLink=sample();noLink.relationships=[];
  assert.equal(simulateNetwork(noLink).totals.sold,1);
  const noSale=sample();noSale.products[0].price=141;
  assert.equal(simulateNetwork(noSale).exposures.length,1);
  assert.equal(simulateNetwork(noSale).totals.sold,0);
});
test('stock and relative surplus drive substitution across sellers',()=>{
  const s=sample();s.periods=1;s.relationships=[];s.cohorts=[{id:'early',population:2,budget:100,attentionSlots:2,willingnessToPay:{a:140,b:70}}];
  s.media.push({id:'ad',productId:'b',cohortId:'early',reachBps:10000});
  let x=simulateNetwork(s);assert.deepEqual(x.outcomes.map(p=>p.sold),[1,1]);
  assert.deepEqual(x.sellers.map(p=>p.revenue),[100,60]);
  s.products[0].price=150;
  x=simulateNetwork(s);assert.deepEqual(x.outcomes.map(p=>p.sold),[0,2]);
  assert.equal(x.totals.revenue,120);
});
test('finite attention, duplicate channels cannot consume extra slots',()=>{
  const s=sample();s.periods=1;s.relationships=[];s.cohorts=[{id:'early',population:10,budget:100,attentionSlots:1,willingnessToPay:{a:140,b:70}}];
  s.media.push({id:'other',productId:'a',cohortId:'early',reachBps:10000},{id:'ad',productId:'b',cohortId:'early',reachBps:10000});
  let x=simulateNetwork(s);assert.equal(x.exposures.length,10);assert.ok(x.buyers.every(b=>b.aware.length===1));
  s.cohorts[0].attentionSlots=2;
  x=simulateNetwork(s);assert.equal(x.exposures.length,20);assert.ok(x.buyers.every(b=>b.aware.length===2));
  s.cohorts[0].attentionSlots=0;assert.equal(simulateNetwork(s).totals.sold,0);
});
test('conservation and causality across seeds, reorder invariance, missing willingness is not a bid',()=>{
  for(let seed=0;seed<20;seed++){
    const s=sample();s.seed=seed;s.cohorts[0].population=5;s.cohorts[1].population=5;
    s.media.push({id:'ad2',productId:'b',cohortId:'late',reachBps:5000});
    const x=simulateNetwork(s);
    assert.deepEqual(simulateNetwork({...s,products:[...s.products].reverse(),cohorts:[...s.cohorts].reverse(),media:[...s.media].reverse(),relationships:[...s.relationships].reverse()}),x);
    assert.equal(x.totals.initialBuyerBudget-x.totals.remainingBuyerBudget,x.totals.revenue);
    assert.equal(x.transactions.reduce((a,t)=>a+t.amount,0),x.totals.revenue);
    assert.equal(new Set(x.transactions.map(t=>t.period+':'+t.buyerId)).size,x.transactions.length);
    for(const p of x.outcomes)assert.equal(p.initialStock+p.supplied,p.sold+p.stockRemaining);
    for(const e of x.exposures.filter(e=>e.kind==='referral'))assert.ok(x.transactions.some(t=>t.period===e.sourcePeriod&&t.cohortId===e.fromCohort&&t.productId===e.productId));
    for(const t of x.transactions){
      assert.ok(x.exposures.some(e=>e.buyerId===t.buyerId&&e.productId===t.productId&&e.period<=t.period));
      assert.ok(Object.hasOwn(s.cohorts.find(c=>c.id===t.cohortId).willingnessToPay,t.productId));
    }
    assert.ok(x.buyers.every(b=>b.budgetRemaining>=0));
    assert.ok(x.history.every((h,i)=>i===0||h.remainingBuyerBudget<=x.history[i-1].remainingBuyerBudget));
  }
});
test('rejects invalid endpoints, duplicate relationships and hidden numeric defaults',()=>{
  for(const mutate of [s=>s.relationships[0].to='missing',s=>s.relationships.push(s.relationships[0]),s=>s.media[0].reachBps=-1,
    s=>delete s.cohorts[0].attentionSlots,s=>s.cohorts[0].willingnessToPay.missing=1,s=>s.products[0].restock=-1]){
    const s=sample();mutate(s);assert.throws(()=>simulateNetwork(s),/WORLD_MARKET_INVALID/);
  }
});
test('network shares P1 version gate and does not derive numerical parameters from prose',async()=>{
  const s=sample(),ref={id:'sample-model',version:'1.0',revision:2};s.cohorts[0].modelRef=ref;s.cohorts[1].modelRef=ref;
  let calls=0;const actual=await runNetwork(s,{resolver:async req=>{calls++;assert.deepEqual(req,{id:ref.id,version:ref.version});return {model:{...ref,name:'Synthetic'}}}});
  assert.equal(calls,1);assert.equal(actual.modelRefs.length,1);assert.equal(actual.totals.sold,simulateNetwork(sample()).totals.sold);
  await assert.rejects(()=>runNetwork(s,{resolver:async()=>({model:{...ref,revision:3}})}),/MODEL_MISMATCH/);
  await assert.rejects(()=>runNetwork(s,{resolver:async()=>({model:{...ref,definition:{contrast:{role:'negative_comparison'}}}})}),/CONTRAST_ONLY/);
});

test('network fixture runs through existing CLI without database',()=>{
  const {execFileSync}=require('node:child_process'),path=require('node:path');
  const x=JSON.parse(execFileSync(process.execPath,[path.join(__dirname,'world-market.js'),path.join(__dirname,'fixtures/world-market-network-synthetic.json')],{encoding:'utf8'}));
  assert.equal(x.totals.sold,3);assert.equal(x.exposures.filter(e=>e.kind==='referral').length,2);assert.deepEqual(x.modelRefs,[]);
});

test('observed synthetic non-purchase changes next-period relationship state and later diffusion',()=>{
  const s=sample();
  s.cohorts=[{id:'early',population:1,budget:160,attentionSlots:2,willingnessToPay:{a:140,b:60}},
    {id:'late',population:1,budget:100,attentionSlots:2,willingnessToPay:{b:70}}];
  s.media.push({id:'ad',productId:'b',cohortId:'early',reachBps:10000});
  s.relationships=[{from:'early',to:'late',referralBps:10000,feedback:{purchaseGainBps:500,noPurchaseLossBps:10000}}];
  const x=simulateNetwork(s);
  assert.deepEqual(x.transactions.map(t=>[t.period,t.cohortId,t.productId]),[[0,'early','a'],[1,'early','b']]);
  assert.deepEqual(x.relationshipChanges,[{period:1,from:'early',to:'late',exposures:1,purchases:0,previousBps:10000,nextBps:0}]);
  assert.equal(x.relationships[0].currentBps,0);
  assert.ok(!x.exposures.some(e=>e.buyerId==='late:0'&&e.productId==='b'));
  delete s.relationships[0].feedback;
  const control=simulateNetwork(s);
  assert.deepEqual(control.transactions.map(t=>[t.period,t.cohortId,t.productId]),[[0,'early','a'],[1,'early','b'],[2,'late','b']]);
  assert.equal(control.relationships[0].currentBps,10000);
});
test('referral purchase reinforces only an exposed directed edge, bounded at 10000',()=>{
  let observed=0;
  for(let seed=0;seed<10;seed++){
    const s=sample();s.seed=seed;
    s.relationships[0].referralBps=9000;
    s.relationships[0].feedback={purchaseGainBps:2000,noPurchaseLossBps:500};
    const x=simulateNetwork(s),v=x.relationshipChanges[0];
    if(v){observed++;assert.equal(v.period,1);assert.equal(v.purchases,1);assert.equal(v.nextBps,10000);}
    else assert.equal(x.relationships[0].currentBps,9000);
  }
  assert.ok(observed>0);
});
