'use strict';
// P3 preparation: a frozen forecast and a simple pooled historical-rate baseline.
// Source authenticity and registration time are external evidence, never inferred here.
const { createHash } = require('node:crypto');
const {object,integer,fail,normalizeRef}=require('./worldMarketEngine');
const MAX_TRIALS=1000000000;
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const iso=(v,name)=>{
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(v))fail(name+' requires UTC ISO timestamp');
  const n=Date.parse(v);if(!Number.isFinite(n)||new Date(n).toISOString()!==v.replace(/Z$/,v.includes('.')?'Z':'.000Z'))fail(name+' invalid timestamp');
  return new Date(n).toISOString();
};
function str(v,name,max=200){
  if(typeof v!=='string'||!v.trim()||v.length>max)fail(name+' invalid text');
  return v;
}
function key(k){
  object(k,'metric scope',['metric','denominator','population','offer','channel']);
  if(!['purchase','click','reach'].includes(k.metric))fail('unsupported metric');
  return {metric:k.metric,denominator:str(k.denominator,'denominator'),population:str(k.population,'population'),
    offer:str(k.offer,'offer'),channel:str(k.channel,'channel')};
}
function observation(raw,scope,evidence){
  object(raw,'observation',['id','scope','evidence','start','end','observedAt','trials','successes','sourceRef']);
  const result={id:str(raw.id,'observation id'),scope:key(raw.scope),evidence:raw.evidence,start:iso(raw.start,'start'),
    end:iso(raw.end,'end'),observedAt:iso(raw.observedAt,'observedAt'),
    trials:integer(raw.trials,'trials',1,MAX_TRIALS),successes:integer(raw.successes,'successes',0,MAX_TRIALS),
    sourceRef:str(raw.sourceRef,'sourceRef',1000)};
  if(JSON.stringify(result.scope)!==JSON.stringify(scope)||result.evidence!==evidence)fail('incomparable observation');
  if(result.start>=result.end||result.end>result.observedAt||result.successes>result.trials)fail('invalid observation window/count');
  return result;
}
function observations(rows,scope,evidence){
  if(!Array.isArray(rows)||rows.length===0||rows.length>1000)fail('observations size');
  const sorted=rows.map(x=>observation(x,scope,evidence)).sort((a,b)=>a.start.localeCompare(b.start));
  const ids=new Set(),sources=new Set();
  for(let i=0;i<sorted.length;i++){
    const x=sorted[i];
    if(ids.has(x.id)||sources.has(x.sourceRef)||i>0&&sorted[i-1].end>x.start)fail('duplicate or overlapping observation');
    ids.add(x.id);sources.add(x.sourceRef);
  }
  return sorted;
}
function freezeForecast(raw){
  object(raw,'forecast',['id','scope','evidence','registeredAt','holdoutStart','holdoutEnd','candidateRateBps','candidateRunRef','modelRefs','minTrials','minWindows','minBrierImprovementBps','training']);
  const scope=key(raw.scope),evidence=raw.evidence;
  if(!['OBSERVED','SYNTHETIC'].includes(evidence))fail('evidence class must be explicit');
  const registeredAt=iso(raw.registeredAt,'registeredAt'),holdoutStart=iso(raw.holdoutStart,'holdoutStart'),holdoutEnd=iso(raw.holdoutEnd,'holdoutEnd');
  if(registeredAt>=holdoutStart||holdoutStart>=holdoutEnd)fail('forecast must precede holdout');
  const training=observations(raw.training,scope,evidence);
  if(training.some(x=>x.observedAt>registeredAt))fail('training leakage');
  const trials=training.reduce((s,x)=>s+x.trials,0),successes=training.reduce((s,x)=>s+x.successes,0);
  if(!Array.isArray(raw.modelRefs)||raw.modelRefs.length>100)fail('modelRefs');
  const modelRefs=raw.modelRefs.map(normalizeRef).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
  if(new Set(modelRefs.map(x=>JSON.stringify(x))).size!==modelRefs.length)fail('duplicate modelRefs');
  if(evidence==='OBSERVED'&&!modelRefs.length)fail('real candidate must identify frozen model refs');
  const plan={id:str(raw.id,'forecast id'),scope,evidence,registeredAt,holdoutStart,holdoutEnd,
    candidateRateBps:integer(raw.candidateRateBps,'candidateRateBps',0,10000),
    candidateRunRef:str(raw.candidateRunRef,'candidateRunRef',1000),modelRefs,
    minTrials:integer(raw.minTrials,'minTrials',1,MAX_TRIALS),minWindows:integer(raw.minWindows,'minWindows',1,1000),
    minBrierImprovementBps:integer(raw.minBrierImprovementBps,'minBrierImprovementBps',1,10000),
    training,baseline:{kind:'pooled_historical_rate',trials,successes,rate:successes/trials}};
  return {...plan,planHash:digest(plan)};
}
function evaluateForecast(plan,rawHoldout){
  if(!plan||typeof plan!=='object')fail('frozen plan required');
  const {baseline,planHash,...raw}=plan;
  const expected=freezeForecast(raw);
  if(expected.planHash!==planHash||JSON.stringify(expected.baseline)!==JSON.stringify(baseline))fail('frozen plan mismatch');
  const holdout=observations(rawHoldout,expected.scope,expected.evidence);
  if(holdout.some(x=>x.start<expected.holdoutStart||x.end>expected.holdoutEnd||
    expected.training.some(t=>t.id===x.id||t.sourceRef===x.sourceRef)))fail('holdout leakage or window mismatch');
  if(holdout[0].start!==expected.holdoutStart||holdout.at(-1).end!==expected.holdoutEnd||
    holdout.some((x,i)=>i>0&&holdout[i-1].end!==x.start))fail('holdout must cover the complete preregistered window');
  const trials=holdout.reduce((s,x)=>s+x.trials,0),successes=holdout.reduce((s,x)=>s+x.successes,0);
  const rate=successes/trials;
  const score=p=>({rate:p,absoluteRateError:Math.abs(rate-p),brier:((trials-successes)*p*p+successes*(1-p)*(1-p))/trials,
    meanAbsoluteCountError:holdout.reduce((s,x)=>s+Math.abs(x.successes-x.trials*p),0)/holdout.length});
  const candidate=score(expected.candidateRateBps/10000),control=score(baseline.rate);
  const sufficient=trials>=expected.minTrials&&holdout.length>=expected.minWindows;
  return {planHash,evidence:expected.evidence,classification:expected.evidence==='SYNTHETIC'?'SYNTHETIC_METHOD_TEST':'OBSERVATIONS_DECLARED_SOURCE_VERIFICATION_REQUIRED',
    trials,successes,rate,windows:holdout.length,candidate,baseline:control,sufficient,
    brierImprovement:control.brier-candidate.brier,
    candidateBeatsBaseline:sufficient?control.brier-candidate.brier>=expected.minBrierImprovementBps/10000:null,
    marketCapabilityVerified:false,
    limitations:['A hash detects accidental plan mutation, not false timestamps or fabricated provenance.',
      'Registration must be independently time-stamped before the intervention; verify observation sources, population, and nonoverlapping windows.',
      'No causal attribution, statistical significance or proof of generalization is implied by a lower score.']};
}
module.exports={freezeForecast,evaluateForecast};
