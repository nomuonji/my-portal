'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {freezeNetworkForecast,evaluateNetworkForecast}=require('../functions/worldMarketForecast');
const {evaluateForecast}=require('../functions/worldMarketEvaluation');
const scope={metric:'purchase',denominator:'unique_assigned_buyers_per_window',population:'buyers',offer:'p',channel:'all_channels'};
function fixture(){
 const observation={id:'train',scope,evidence:'SYNTHETIC',start:'2026-01-01T00:00:00Z',end:'2026-01-02T00:00:00Z',observedAt:'2026-01-02T00:00:00Z',trials:4,successes:1,sourceRef:'synthetic:train'};
 return {network:{seed:1,currency:'JPY',periods:2,products:[{id:'p',sellerId:'s',price:100,initialStock:2,restock:2}],cohorts:[{id:'buyers',population:2,budget:200,attentionSlots:1,willingnessToPay:{p:100}}],media:[{id:'m',productId:'p',cohortId:'buyers',reachBps:10000}],relationships:[]},seeds:[1,2],productId:'p',cohortId:'buyers',plan:{id:'test',evidence:'SYNTHETIC',registeredAt:'2026-01-03T00:00:00Z',holdoutStart:'2026-01-04T00:00:00Z',holdoutEnd:'2026-01-05T00:00:00Z',minTrials:4,minWindows:1,minBrierImprovementBps:1,training:[observation]}};
}
test('candidate counts unique assigned people not transactions, and binds actual run to frozen plan',async()=>{
 const f=fixture(),result=await freezeNetworkForecast(f);
 assert.equal(result.receipt.simulatedAssigned,4);
 assert.equal(result.receipt.simulatedUniquePurchasers,4);
 assert.equal(result.receipt.runs.reduce((s,r)=>s+r.transactions,0),8);
 assert.equal(result.plan.candidateRateBps,10000);
 assert.equal(result.plan.candidateRunRef,'world-market-network:sha256:'+result.receiptHash);
 assert.deepEqual(await freezeNetworkForecast({...f,seeds:[2,1]}),result);
 const h={...f.plan.training[0],id:'test-held',sourceRef:'synthetic:held',start:f.plan.holdoutStart,end:f.plan.holdoutEnd,observedAt:f.plan.holdoutEnd,successes:4};
 assert.equal(evaluateForecast(result.plan,[h]).candidateBeatsBaseline,true);
 assert.equal(evaluateForecast(result.plan,[h]).marketCapabilityVerified,false);
 assert.equal(evaluateNetworkForecast(result,[h]).candidateReceiptHash,result.receiptHash);
 assert.throws(()=>evaluateNetworkForecast({...result,receipt:{...result.receipt,candidateRateBps:10}},[h]),/receipt mismatch/);
 f.network.products[0].price=101;
 const changed=await freezeNetworkForecast(f);
 assert.equal(changed.plan.candidateRateBps,0);
 assert.notEqual(changed.receiptHash,result.receiptHash);
 assert.notEqual(changed.plan.planHash,result.plan.planHash);
});
test('reject hand-entered candidate, repeated seeds, and mismatched denominator or target',async()=>{
 let f=fixture();f.plan.candidateRateBps=5000;await assert.rejects(freezeNetworkForecast(f));
 f=fixture();f.seeds=[1,1];await assert.rejects(freezeNetworkForecast(f));
 f=fixture();f.plan.training[0].scope={...scope,denominator:'impressions'};await assert.rejects(freezeNetworkForecast(f));
 f=fixture();f.productId='other';await assert.rejects(freezeNetworkForecast(f));
});
test('all runs share the verified fixed refs; no synthetic forecast can pass as market evidence',async()=>{
 const f=fixture();const ref={id:'test-model',version:'1.0',revision:1};f.network.cohorts[0].modelRef=ref;
 let calls=0;const result=await freezeNetworkForecast(f,{resolver:async()=>{calls++;return {model:{...ref,name:'Test'}}}});
 assert.equal(calls,1);
 assert.deepEqual(result.plan.modelRefs,[ref]);
 await assert.rejects(freezeNetworkForecast(f,{resolver:async()=>({model:{...ref,revision:2}})}),/MODEL_MISMATCH/);
});
