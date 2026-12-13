'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {measureCalibration}=require('../functions/dojoCalibration');

test('100% majority-class accuracy never means creative quality gate succeeded',()=>{
 const observations=[...Array(9)].map((_,i)=>({predictedPass:0.2+i*0.01,verdict:'fail'}));
 const c=measureCalibration(observations);
 assert.equal(c.hitRate,1);
 assert.equal(c.baselineHitRate,1);
 assert.equal(c.positiveCalls,0);
 assert.equal(c.precision,null);
 assert.equal(c.probabilitySkill,null);
 assert.equal(c.predictiveStatus,'no_pass_examples');
});
test('overconfident forecasts are penalized against same-sample simple base rate',()=>{
 const observations=[
  {predictedPass:0.9,verdict:'fail'},
  {predictedPass:0.8,verdict:'fail'},
  {predictedPass:0.7,verdict:'fail'},
  {predictedPass:0.9,verdict:'pass'},
  {predictedPass:0.75,verdict:'fail'},
  {predictedPass:0.65,verdict:'fail'},
 ];
 const c=measureCalibration(observations);
 assert.equal(c.predicted,6);
 assert.ok(c.brier>c.inSampleBaseRateBrier);
 assert.ok(c.probabilitySkill<0);
 assert.equal(c.falsePositive,5);
 assert.equal(c.truePositive,1);
 assert.equal(c.precision,0.167);
 assert.equal(c.predictiveStatus,'no_better_than_base_rate');
});
test('calibration ignores unreviewed and out-of-range probabilities',()=>{
 const c=measureCalibration([
  {predictedPass:0.85,verdict:'pass'}, {predictedPass:0.1,verdict:'fail'},
  {predictedPass:0.95,verdict:'awaiting'}, {predictedPass:2,verdict:'pass'}
 ]);
 assert.equal(c.predicted,2);
 assert.equal(c.hitRate,1);
 assert.equal(c.brier,0.016);
 assert.equal(c.predictiveStatus,'too_few');
});
test('sufficient balanced predictions can improve over base-rate forecast',()=>{
 const points=Array.from({length:10},(_,i)=>({
  predictedPass:i<5?0.85:0.15,verdict:i<5?'pass':'fail'
 }));
 const c=measureCalibration(points);
 assert.equal(c.predictiveStatus,'beats_in_sample_base_rate');
 assert.ok(c.brier<c.inSampleBaseRateBrier);
 assert.equal(c.precision,1);assert.equal(c.recall,1);
});

const {replayForecasts} = require('../functions/dojoCalibration');
const trial=(id,start,end,predictedPass,verdict)=>({
 id, status:'rated', createdAt:new Date(start*1000).toISOString(),
 ratedAt:new Date(end*1000).toISOString(), predictedPass, verdict
});
test('only verdicts available before submission can train the comparator',()=>{
 const input=[trial('late',1,9,0.9,'pass'),trial('first',2,3,0.1,'fail'),
  trial('miss',4,6,0.1,'pass'),trial('high',6,8,0.8,'partial')];
 const r=replayForecasts(input);
 assert.deepEqual(replayForecasts([...input].reverse()),r);
 assert.equal(r.compared,2);
 assert.equal(r.coldStart,2);
 assert.equal(r.priorBrier,0.278);
 assert.equal(r.twoBandBrier,0.278);
 assert.equal(r.forecastBrier,0.725);
 assert.equal(r.lastMissId,'miss');
 assert.equal(r.lastOvercallId,'high');
 assert.equal(r.advisoryOnly,true);
});
test('exclude imports, revised judgments, missing dates, duplicates and unseen ratings',()=>{
 const row=trial('a',1,2,0.6,'pass');
 const cases=[{backfilled:true},{ratingHistory:[{}]},{createdAt:null},{ratedAt:'bad'},
  {predictedPass:null},{predictedPass:1.1},{createdAt:row.ratedAt},
  {status:'awaiting'},{verdict:'withdrawn'}].map((patch,i)=>({...row,id:String(i),...patch}));
 assert.equal(replayForecasts(cases),null);
 const r=replayForecasts([row,row,...cases]);
 assert.equal(r.excluded,8);
 assert.equal(r.compared,0);
 assert.equal(r.priorBrier,null);
});
test('prior-only threshold buckets differ from the global baseline',()=>{
 const r=replayForecasts([trial('a',1,2,.9,'pass'),trial('b',3,4,.1,'fail'),trial('c',5,6,.8,'pass')]);
 assert.equal(r.compared,2);
 assert.equal(r.twoBandBrier,.278);
 assert.equal(r.priorBrier,.347);
 assert.equal(r.falseNegative,0);
 assert.equal(r.falsePositive,0);
});

test('review attaches only observed mistakes, preserving partial and absent comments',()=>{
 const rows=[trial('seed',1,2,.2,'fail'),
  {...trial('a',3,4,.2,'pass'),body:'😀'.repeat(601),reason:'AI guess'},
  {...trial('b',5,6,.7,'partial'),userWords:'一部だけ',body:'本文'},
  {...trial('c',7,8,.9,'fail'),status:'awaiting',body:'hidden'}];
 const {examples,usage,...metrics}=replayForecasts(rows,{includeExamples:true});
 assert.deepEqual(metrics,replayForecasts(rows));
 assert.deepEqual(examples.map(e=>e.id),['a','b']);
 assert.equal(examples[0].userWords,null);
 assert.deepEqual(examples[0].body,{text:'😀'.repeat(600),truncated:true});
 assert.equal(examples[1].verdict,'partial');
 assert.deepEqual(examples[1].userWords,{text:'一部だけ',truncated:false});
 assert.doesNotMatch(JSON.stringify(examples),/hidden|AI guess/);
});
