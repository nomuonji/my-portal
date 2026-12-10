'use strict';
// Generic research methods extracted from the established specialist workflow.
// Advice is proportional, not a new success score or universal release gate.
const modes=['observe','compare'],verdicts=['supported','contradicted','inconclusive'];
const txt=(v,n=2000)=>{if(typeof v!=='string'||!v.trim()||v.length>n)throw Error('Research text missing or too long');return v.trim();};
const unique=(v,n,max=500)=>{if(!Array.isArray(v)||v.length>n)throw Error('Invalid research list');const a=v.map(x=>txt(x,max));if(new Set(a).size!==a.length)throw Error('Research list contains duplicates');return a;};
function design(input){
 if(input==null)return null;
 if(!modes.includes(input.mode))throw Error('Invalid research mode');
 const d={mode:input.mode,measurement:txt(input.measurement),falsifier:txt(input.falsifier),alternatives:unique(input.alternatives||[],5,1000)};
 if(d.mode==='compare'){
  d.objective=input.objective||'effect';if(!['effect','discrimination'].includes(d.objective))throw Error('Invalid comparison objective');
  d.manipulation=txt(input.manipulation);d.fixedConditions=txt(input.fixedConditions);
  d.caseKeys=unique(input.caseKeys,8,160);if(!d.caseKeys.length||!d.alternatives.length)throw Error('Comparison requires cases and at least one competing explanation');
 }else if(input.caseKeys||input.manipulation||input.fixedConditions||input.objective)throw Error('Use compare mode for controlled cases');
 return d;
}
function observe(d,input,evidenceRefs,outcome){
 if(!d){if(input!=null)throw Error('Research observation requires preregistered design');return null;}
 if(!input||!verdicts.includes(input.verdict))throw Error('Record research observation and verdict separately from effect');
 const result={verdict:input.verdict,counterevidence:txt(input.counterevidence),limitations:txt(input.limitations)};
 if(d.mode==='compare'){
  const cases=input.cases||[],seen=new Set(),artifacts=new Set();
  if(!Array.isArray(cases)||cases.length>d.caseKeys.length)throw Error('Invalid comparison results');
  result.cases=cases.map(c=>{
   const caseKey=txt(c.caseKey,160);if(!d.caseKeys.includes(caseKey)||seen.has(caseKey))throw Error('Comparison case not preregistered or repeated');seen.add(caseKey);
   if(!['better','same','worse','unknown'].includes(c.difference))throw Error('Invalid comparison difference');
   const controlRef=txt(c.controlRef,500),treatmentRef=txt(c.treatmentRef,500);
   if(controlRef===treatmentRef||artifacts.has(controlRef)||artifacts.has(treatmentRef))throw Error('Independent comparison artifacts must be distinct');
   if(!evidenceRefs.includes(controlRef)||!evidenceRefs.includes(treatmentRef))throw Error('Comparison artifacts must be in evidence references');
   artifacts.add(controlRef);artifacts.add(treatmentRef);
   return {caseKey,controlRef,treatmentRef,difference:c.difference,observation:txt(c.observation)};
  });
  const complete=result.cases.length===d.caseKeys.length&&result.cases.every(c=>c.difference!=='unknown');
  const improved=result.cases.some(c=>c.difference==='better'),regression=result.cases.some(c=>c.difference==='worse');
  if(outcome==='effective'&&!complete)throw Error('Incomplete comparison cannot be recorded as fully effective');
  if(outcome==='effective'&&d.objective!=='discrimination'&&(!improved||regression))throw Error('Non-improving or regressing comparison cannot establish an effective improvement');
  if(outcome==='effective'&&d.objective==='discrimination'&&result.verdict==='inconclusive')throw Error('Inconclusive comparison cannot establish a resolved causal distinction');
  if(result.verdict==='supported'&&!complete)throw Error('Incomplete comparison cannot support the preregistered hypothesis');
  result.coverage={planned:d.caseKeys.length,observed:result.cases.length,complete,regression,independentCaseCountUnverified:true};
 }else if(input.cases?.length)throw Error('Observation mode does not establish a controlled comparison');
 return result;
}
function guidance(attempts=[],hypotheses=[],relations=[],incomplete=false){
 const finished=attempts.filter(a=>a.status==='finished'&&a.outcome&&a.outcome!=='abandoned');
 let nonEffective=0,diagnosticSuccess=0,negativeObservations=0,repeatObservations=0;
 const failureRefs=[],operations=new Set();
 for(const a of finished){
  if(a.researchDesign?.objective==='discrimination'&&a.outcome==='effective'){diagnosticSuccess++;continue;}
  if(a.outcome==='effective')break;
  if(['ineffective','partial','inconclusive'].includes(a.outcome)){
   nonEffective++;
   if(a.outcome!=='partial'||a.researchObservation?.verdict==='contradicted')negativeObservations++;
   // Distinct partial steps may be genuine progress. Only repeated operations
   // or explicit negative observations are signals for a method review.
   // A falsified hypothesis can be partial progress yet still be a negative
   // observation for the current method. Do not confuse outcome with verdict.
   const key=a.operationKey?String(a.problemId||'')+'|'+a.operationKey:null;
   if(key){if(operations.has(key))repeatObservations++;operations.add(key);}
  }
  if((a.outcome==='ineffective'||(a.outcome==='partial'&&a.researchObservation?.verdict==='contradicted'))&&failureRefs.length<5)failureRefs.push(a.id);
 }
 const unassessed=attempts.filter(a=>a.status==='unavailable'||(a.status==='finished'&&!a.outcome)).length;
 const competing=relations.some(e=>e.relation==='contradicts'&&hypotheses.some(h=>h.id===e.sourceId&&['proposed','supported','inconclusive'].includes(h.status))&&hypotheses.some(h=>h.id===e.targetId&&['proposed','supported','inconclusive'].includes(h.status)));
 const level=negativeObservations>=3||repeatObservations>=2?'diagnostic':competing||negativeObservations>=2||repeatObservations>0?'compare':'direct';
 return {level,recentNonEffective:nonEffective,historyIncomplete:!!incomplete,competingHypotheses:competing,
  failureRefs,recentDiagnosticSuccess:diagnosticSuccess,unassessedAttempts:unassessed,negativeObservations,repeatObservations,
  next:unassessed?'Read the unavailable or unassessed original experiment before drawing a conclusion or retrying it. '+(level==='diagnostic'?'Then re-evaluate the method.':'Do not infer success from completion.'):level==='diagnostic'?'Re-examine the source, problem decomposition, measurement and method; read actual positive/negative artifacts and test distinct explanations before another similar intervention.':level==='compare'?'Preregister a discriminating comparison, fixed conditions, measurement and falsifier; use independent cases when generalization matters.':'Use the simplest reversible action and actual verification; no mandatory experiment forms for routine work.',
  caveat:'Advisory only; history outcomes are reported findings, not independent proof. Use stronger methods for high-cost, uncertain or irreversible decisions. Existing specialist preregistration, human evaluation and release gates always prevail. Distinct partial steps do not establish stagnation. Thresholds are advisory prompts, not success conditions or blanket trial quotas. No extra human ratings.'};
}
module.exports={design,observe,guidance,modes,verdicts};
