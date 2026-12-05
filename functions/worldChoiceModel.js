'use strict';
// Conditional choice among two competing products. The logit is a noisy
// relative-utility model, not an estimate of whether a person buys at all.
function sigmoid(x){return x>=0?1/(1+Math.exp(-x)):Math.exp(x)/(1+Math.exp(x));}
function validate(r){
 if(!r||!Number.isFinite(r.priceGap)||!Number.isFinite(r.loyalty)||r.loyalty<0||r.loyalty>1)throw Error('invalid choice features');
}
function fitLogit(features,labels){
 if(!Array.isArray(features)||features.length<2||!Array.isArray(labels)||labels.length!==features.length||!Array.isArray(features[0])||features[0].length<1||features[0].length>20)throw Error('invalid logit training');
 const d=features[0].length;
 const valid=v=>Array.isArray(v)&&v.length===d&&v[0]===1&&v.every(Number.isFinite);
 if(!features.every(valid)||!labels.every(v=>[0,1].includes(v)))throw Error('invalid logit observation');
 const x=features,w=Array(d).fill(0);
 // Preserve the fixed optimizer used in the competitive-choice experiment.
 for(let k=0;k<2000;k++){
  const g=w.map(()=>0);
  for(let i=0;i<x.length;i++){
   const residual=sigmoid(x[i].reduce((s,v,j)=>s+v*w[j],0))-labels[i];
   for(let j=0;j<w.length;j++)g[j]+=residual*x[i][j];
  }
  for(let j=0;j<w.length;j++)w[j]-=.2*(g[j]/x.length+(j===0?0:.001*w[j]));
 }
 return {coefficients:w.slice(),predict(v){if(!valid(v))throw Error('invalid logit features');return sigmoid(v.reduce((s,x,j)=>s+x*w[j],0));}};
}
function fitChoice(rows,mode='joint'){
 if(!['joint','loyalty','price'].includes(mode)||!Array.isArray(rows)||rows.length<2)throw Error('invalid choice training');
 for(const r of rows){validate(r);if(![0,1].includes(r.chosen))throw Error('invalid choice observation');}
 const feature=r=>[1,...(mode==='price'?[]:[2*r.loyalty-1]),...(mode==='loyalty'?[]:[r.priceGap])];
 const fit=fitLogit(rows.map(feature),rows.map(r=>r.chosen));
 return {mode,coefficients:fit.coefficients,predict(r){validate(r);return fit.predict(feature(r));}};
}
module.exports={fitChoice,fitLogit};
