'use strict';
const {fitLogit}=require('../functions/worldChoiceModel');
// Exploratory, row-held-out prediction for this published teaching dataset.
// No gender, identities or other attributes enter the fit.
function benchmark(rows){
 if(!Array.isArray(rows)||rows.length<3||rows.some(r=>!r||!Number.isFinite(r.offer)||r.offer<0||r.offer>100||![0,1].includes(r.accept)))throw Error('invalid ultimatum records');
 const errors={material:0,pooled:0,offerLogit:0};let positive=0,rejectedPositive=0,zero=0;
 for(let i=0;i<rows.length;i++){
  const r=rows[i],train=rows.filter((_,j)=>i!==j);
  const p=train.reduce((s,t)=>s+t.accept,0)/train.length;
  const fit=fitLogit(train.map(t=>[1,t.offer/100]),train.map(t=>t.accept));
  const candidates={material:r.offer>0?1:.5,pooled:p,offerLogit:fit.predict([1,r.offer/100])};
  for(const [k,v] of Object.entries(candidates))errors[k]+=(v-r.accept)**2;
  if(r.offer>0){positive++;if(!r.accept)rejectedPositive++;}else zero++;
 }
 return {classification:'EXPLORATORY_OBSERVED_ULTIMATUM_ROW_HOLDOUT',records:rows.length,positive,rejectedPositive,zero,
  accepted:rows.reduce((s,r)=>s+r.accept,0),brier:Object.fromEntries(Object.entries(errors).map(([k,v])=>[k,v/rows.length])),
  limitations:['Small graduate-student teaching sample; row holdout is not independent participant or experiment holdout.',
   'Offer association does not identify fairness, motives or causal price effects.',
   'Material-only rule is a deliberately restrictive counterfactual, not a calibrated probability model.'],
  worldModelCapabilityVerified:false};
}
module.exports={benchmark};
if(require.main===module)console.log(JSON.stringify(benchmark(JSON.parse(require('node:fs').readFileSync(process.argv[2],'utf8'))),null,2));
