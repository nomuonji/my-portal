'use strict';
const {parseLine,benchmark}=require('./world-market-hillstrom-baseline');
const {fitFunnel}=require('../functions/worldMarketFunnel');
function run(csv){
 const baseline=benchmark(csv),lines=csv.trim().split(/\r?\n/),training=[],held=[];
 for(let i=1;i<lines.length;i++){
  const p=parseLine(lines[i]),x={arm:p[8],group:JSON.stringify([Number(p[0])<=3,Number(p[2])>=200]),visit:Number(p[9]),purchase:Number(p[10])};
  if(!['0','1'].includes(p[9])||x.purchase>x.visit)throw Error('invalid observed funnel row '+i);
  (i%5===0?held:training).push(x);
 }
 const fit=fitFunnel(training);
 const totals={n:0,visit:0,purchase:0,predictedVisit:0,predictedPurchase:0,visitBrier:0,brier:0,logLoss:0};
 for(const x of held){
  const p=fit.predict({arm:x.arm,group:x.group}),q=Math.max(1e-12,Math.min(1-1e-12,p.purchase));
  totals.n++;totals.visit+=x.visit;totals.purchase+=x.purchase;
  totals.predictedVisit+=p.visit;totals.predictedPurchase+=p.purchase;
  totals.visitBrier+=(x.visit-p.visit)**2;totals.brier+=(x.purchase-p.purchase)**2;
  totals.logLoss-=x.purchase*Math.log(q)+(1-x.purchase)*Math.log(1-q);
 }
 const n=totals.n;
 return {classification:'RETROSPECTIVE_MECHANISM_TEST_REUSED_HOLDOUT',trainingRows:training.length,holdoutRows:n,
  candidate:{visitRate:totals.predictedVisit/n,observedVisitRate:totals.visit/n,purchaseRate:totals.predictedPurchase/n,
   observedPurchaseRate:totals.purchase/n,brier:totals.brier/n,visitBrier:totals.visitBrier/n,logLoss:totals.logLoss/n},
  baseline:baseline.totals,worldModelCapabilityVerified:false};
}
module.exports={run};
if(require.main===module)console.log(JSON.stringify(run(require('node:fs').readFileSync(process.argv[2],'utf8')),null,2));
