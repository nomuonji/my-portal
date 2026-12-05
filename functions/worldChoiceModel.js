'use strict';
// Conditional choice among two competing products. The logit is a noisy
// relative-utility model, not an estimate of whether a person buys at all.
function sigmoid(x){return x>=0?1/(1+Math.exp(-x)):Math.exp(x)/(1+Math.exp(x));}
function validate(r){
 if(!r||!Number.isFinite(r.priceGap)||!Number.isFinite(r.loyalty)||r.loyalty<0||r.loyalty>1)throw Error('invalid choice features');
}
function fitChoice(rows,mode='joint'){
 if(!['joint','loyalty','price'].includes(mode)||!Array.isArray(rows)||rows.length<2)throw Error('invalid choice training');
 for(const r of rows){validate(r);if(![0,1].includes(r.chosen))throw Error('invalid choice observation');}
 const feature=r=>[1,...(mode==='price'?[]:[2*r.loyalty-1]),...(mode==='loyalty'?[]:[r.priceGap])];
 const x=rows.map(feature),w=Array(x[0].length).fill(0);
 // Fixed deterministic gradient descent, modest L2 only for non-intercept.
 // No hyperparameter selection on holdout.
 for(let k=0;k<2000;k++){
  const g=w.map(()=>0);
  for(let i=0;i<x.length;i++){
   const residual=sigmoid(x[i].reduce((s,v,j)=>s+v*w[j],0))-rows[i].chosen;
   for(let j=0;j<w.length;j++)g[j]+=residual*x[i][j];
  }
  for(let j=0;j<w.length;j++)w[j]-=.2*(g[j]/x.length+(j===0?0:.001*w[j]));
 }
 return {mode,coefficients:w.slice(),predict(r){validate(r);return sigmoid(feature(r).reduce((s,v,j)=>s+v*w[j],0));}};
}
module.exports={fitChoice};
