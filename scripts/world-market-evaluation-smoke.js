'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {freezeForecast,evaluateForecast}=require('../functions/worldMarketEvaluation');
const scope={metric:'purchase',denominator:'eligible unique purchase opportunity',population:'synthetic-cohort',offer:'offer-a',channel:'channel-a'};
const ts=d=>'2026-01-'+String(d).padStart(2,'0')+'T00:00:00Z';
const obs=(id,from,to,successes,trials=100)=>({id,scope,evidence:'SYNTHETIC',start:ts(from),end:ts(to),observedAt:ts(to),successes,trials,sourceRef:'synthetic:'+id});
const input=()=>({id:'forecast-a',scope,evidence:'SYNTHETIC',registeredAt:ts(4),holdoutStart:ts(5),holdoutEnd:ts(7),
  candidateRateBps:3000,candidateRunRef:'synthetic:run-a',modelRefs:[],minTrials:200,minWindows:2,minBrierImprovementBps:10,
  training:[obs('t1',1,2,10),obs('t2',2,3,20)]});
const held=()=>[obs('h1',5,6,30),obs('h2',6,7,30)];
test('frozen training baseline, exact Brier comparison, synthetic result cannot verify market capability',()=>{
  const p=freezeForecast(input());
  assert.equal(p.baseline.rate,.15);
  const result=evaluateForecast(p,held());
  assert.equal(result.rate,.3);assert.equal(result.trials,200);
  assert.ok(Math.abs(result.candidate.brier-.21)<1e-12);
  assert.ok(Math.abs(result.baseline.brier-.2325)<1e-12);
  assert.equal(result.candidateBeatsBaseline,true);
  assert.equal(result.marketCapabilityVerified,false);
  assert.equal(result.classification,'SYNTHETIC_METHOD_TEST');
  const bad=input();bad.candidateRateBps=9000;
  assert.equal(evaluateForecast(freezeForecast(bad),held()).candidateBeatsBaseline,false);
});
test('frozen effect and minimum sample prevent incidental positive result',()=>{
  const s=input();s.minTrials=201;
  assert.equal(evaluateForecast(freezeForecast(s),held()).candidateBeatsBaseline,null);
  s.minTrials=200;s.minBrierImprovementBps=300;
  assert.equal(evaluateForecast(freezeForecast(s),held()).candidateBeatsBaseline,false);
});
test('reject late training, overlap, mixed scope, altered plan, selected holdout and reused sources',()=>{
  for(const mutate of [x=>x.training[0].observedAt=ts(5),x=>x.training[1].start=ts(1),
    x=>x.training[0].scope={...scope,metric:'click'},x=>x.training[0].evidence='OBSERVED',
    x=>x.training[0].successes=101,x=>x.registeredAt=ts(5)]){
    const x=input();mutate(x);assert.throws(()=>freezeForecast(x),/WORLD_MARKET_INVALID/);
  }
  const p=freezeForecast(input());
  assert.throws(()=>evaluateForecast({...p,candidateRateBps:4000},held()),/frozen plan mismatch/);
  assert.throws(()=>evaluateForecast({...p,baseline:{...p.baseline,rate:.3}},held()),/frozen plan mismatch/);
  assert.throws(()=>evaluateForecast(p,[held()[0]]),/complete preregistered window/);
  const h=held();h[0].sourceRef='synthetic:t1';assert.throws(()=>evaluateForecast(p,h),/holdout leakage/);
});
test('declared real observations still require source and registration verification outside evaluator',()=>{
  const x=input();x.evidence='OBSERVED';x.training=x.training.map(v=>({...v,evidence:'OBSERVED'}));
  assert.throws(()=>freezeForecast(x),/frozen model refs/);
  x.modelRefs=[{id:'example-model',version:'1.0',revision:1}];
  const result=evaluateForecast(freezeForecast(x),held().map(v=>({...v,evidence:'OBSERVED'})));
  assert.equal(result.classification,'OBSERVATIONS_DECLARED_SOURCE_VERIFICATION_REQUIRED');
  assert.equal(result.marketCapabilityVerified,false);
});
