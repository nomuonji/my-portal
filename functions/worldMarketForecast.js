'use strict';
// Bind the P3 candidate to actual P2 transaction traces. Synthetic replicates
// quantify the assumed scenario, not uncertainty in an observed population.
const {createHash}=require('node:crypto');
const {object,integer,fail}=require('./worldMarketEngine');
const {normalizeNetwork,simulateNetwork}=require('./worldMarketNetwork');
const {runNetwork}=require('./worldMarketService');
const {freezeForecast,evaluateForecast}=require('./worldMarketEvaluation');
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
async function freezeNetworkForecast(raw,{resolver}={}){
  object(raw,'network forecast',['network','seeds','productId','cohortId','plan']);
  const network=normalizeNetwork(raw.network);
  object(raw.plan,'network forecast plan',['id','evidence','registeredAt','holdoutStart','holdoutEnd','minTrials','minWindows','minBrierImprovementBps','training']);
  if(!Array.isArray(raw.seeds)||!raw.seeds.length||raw.seeds.length>16)fail('forecast seed count');
  const seeds=raw.seeds.map(s=>integer(s,'forecast seed',0,0xffffffff)).sort((a,b)=>a-b);
  if(new Set(seeds).size!==seeds.length||network.seed!==seeds[0])fail('unique seeds; network seed must equal lowest seed');
  const {productId,cohortId}=raw;
  const cohort=network.cohorts.find(c=>c.id===cohortId);
  if(!cohort||!network.products.some(p=>p.id===productId))fail('unknown forecast target');
  const people=network.cohorts.reduce((s,c)=>s+c.population,0);
  if(people*network.periods*seeds.length*Math.max(network.products.length,network.media.length+network.relationships.length*network.products.length)>4000000)fail('forecast workload');
  // Resolve fixed model refs once through the service; all remaining runs use
  // the exact same canonical scenario with only the seed changed.
  const first=await runNetwork(network,{resolver});
  const modelRefs=first.modelRefs.map(({id,version,revision})=>({id,version,revision}));
  const runs=seeds.map(seed=>{
    const run=seed===network.seed?first:simulateNetwork({...network,seed});
    const buyers=new Set(run.buyers.filter(b=>b.cohortId===cohortId).map(b=>b.id));
    const purchases=run.transactions.filter(t=>t.productId===productId&&buyers.has(t.buyerId));
    const {modelRefs:_ignored,...trace}=run;
    return {seed,engineVersion:run.engineVersion,assigned:buyers.size,
      uniquePurchasers:new Set(purchases.map(t=>t.buyerId)).size,transactions:purchases.length,
      traceHash:digest(trace)};
  });
  const assigned=runs.reduce((s,r)=>s+r.assigned,0);
  const purchasers=runs.reduce((s,r)=>s+r.uniquePurchasers,0);
  const candidateRateBps=Math.round(purchasers/assigned*10000);
  const scope={metric:'purchase',denominator:'unique_assigned_buyers_per_window',population:cohortId,offer:productId,channel:'all_channels'};
  const receipt={label:first.label,scenario:network,scope,seeds,runs,modelRefs,
    simulatedAssigned:assigned,simulatedUniquePurchasers:purchasers,candidateRateBps};
  const receiptHash=digest(receipt);
  const plan=freezeForecast({...raw.plan,scope,modelRefs,candidateRateBps,candidateRunRef:'world-market-network:sha256:'+receiptHash});
  return {plan,receipt,receiptHash,limitations:[
    'Unique assigned buyer means every modeled person in the selected cohort, not impressions, clicks or exposed buyers.',
    'One simulation window is all configured periods. Match the actual observation window and assignment definition independently.',
    'All channels pooled: no single-channel attribution. Synthetic seed replicates are not independent observed people.',
    'Candidate is an uncalibrated scenario; actual source, mapping and registration time require independent verification.'
  ]};
}
function evaluateNetworkForecast(bundle,holdout){
  object(bundle,'network forecast receipt',['plan','receipt','receiptHash','limitations']);
  if(!bundle.receipt||!bundle.plan||digest(bundle.receipt)!==bundle.receiptHash||
    bundle.plan.candidateRunRef!=='world-market-network:sha256:'+bundle.receiptHash||
    bundle.plan.candidateRateBps!==bundle.receipt.candidateRateBps||
    JSON.stringify(bundle.plan.scope)!==JSON.stringify(bundle.receipt.scope))fail('network forecast receipt mismatch');
  return {...evaluateForecast(bundle.plan,holdout),candidateReceiptHash:bundle.receiptHash,candidateLabel:bundle.receipt.label};
}
module.exports={freezeNetworkForecast,evaluateNetworkForecast};
