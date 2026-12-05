'use strict';
const {fitChoice}=require('../functions/worldChoiceModel');
function run(csv){
 const lines=csv.trim().split(/\r?\n/),header=lines.shift().split(',');
 const keys=['Purchase','WeekofPurchase','LoyalCH','SalePriceMM','SalePriceCH'];
 if(lines.length!==1070||keys.some(k=>!header.includes(k)))throw Error('unexpected OJ source');
 const index=Object.fromEntries(keys.map(k=>[k,header.indexOf(k)]));
 const rows=lines.map(line=>{
  const p=line.split(','),get=k=>p[index[k]];
  const week=Number(get('WeekofPurchase')),loyalty=Number(get('LoyalCH'));
  const priceGap=Number(get('SalePriceMM'))-Number(get('SalePriceCH'));
  if(!['CH','MM'].includes(get('Purchase'))||!Number.isInteger(week)||!Number.isFinite(loyalty)||!Number.isFinite(priceGap))throw Error('invalid source observation');
  return {week,loyalty,priceGap,chosen:Number(get('Purchase')==='CH')};
 });
 const weeks=[...new Set(rows.map(r=>r.week))].sort((a,b)=>a-b);
 const cut=weeks[Math.floor(weeks.length*.8)],train=rows.filter(r=>r.week<cut),held=rows.filter(r=>r.week>=cut);
 const share=train.reduce((s,r)=>s+r.chosen,0)/train.length;
 const predictors={pooled:()=>share},coefficients={};
 for(const mode of ['loyalty','price','joint']){
  const fit=fitChoice(train,mode);predictors[mode]=fit.predict;coefficients[mode]=fit.coefficients;
 }
 const scores={};
 for(const [mode,predict] of Object.entries(predictors)){
  const total={brier:0,logLoss:0,predicted:0,correct:0};
  for(const r of held){
   // Pass only point-in-time features, not the target.
   const p=predict({loyalty:r.loyalty,priceGap:r.priceGap}),q=Math.max(1e-12,Math.min(1-1e-12,p));
   total.brier+=(p-r.chosen)**2;total.logLoss-=r.chosen*Math.log(q)+(1-r.chosen)*Math.log(1-q);
   total.predicted+=p;total.correct+=Number((p>=.5)===Boolean(r.chosen));
  }
  scores[mode]={brier:total.brier/held.length,logLoss:total.logLoss/held.length,predictedShare:total.predicted/held.length,accuracy:total.correct/held.length};
 }
 return {classification:'RETROSPECTIVE_CONDITIONAL_CHOICE_ONLY',cutWeek:cut,trainingRows:train.length,heldoutRows:held.length,
  trainingWeeks:[weeks[0],weeks[weeks.indexOf(cut)-1]],heldoutWeeks:[cut,weeks.at(-1)],actualHeldoutShare:held.reduce((s,r)=>s+r.chosen,0)/held.length,
  scores,coefficients,worldModelCapabilityVerified:false};
}
module.exports={run};
if(require.main===module)console.log(JSON.stringify(run(require('node:fs').readFileSync(process.argv[2],'utf8')),null,2));
