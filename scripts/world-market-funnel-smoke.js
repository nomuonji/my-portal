'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {fitFunnel}=require('../functions/worldMarketFunnel');
test('treatment affects visits, conditional purchase is shared, multiplication respects reach',()=>{
 const rows=[];
 for(let i=0;i<100;i++){rows.push({arm:'a',group:'g',visit:1,purchase:i%2});rows.push({arm:'b',group:'g',visit:0,purchase:0});}
 const fit=fitFunnel(rows),a=fit.predict({arm:'a',group:'g'}),b=fit.predict({arm:'b',group:'g'});
 assert.equal(a.visit,1);assert.equal(a.purchaseGivenVisit,.5);assert.equal(a.purchase,.5);
 assert.equal(b.visit,0);assert.equal(b.purchaseGivenVisit,.5);assert.equal(b.purchase,0);
 assert.throws(()=>fit.predict({arm:'unknown',group:'g'}),/unknown intervention/);
 assert.deepEqual(fit.predict({arm:'a',group:'g',visit:0,purchase:0}),a);
});
test('reject impossible observed purchase without visit and missing visitor evidence',()=>{
 assert.throws(()=>fitFunnel([{arm:'a',group:'g',visit:0,purchase:1}]),/invalid observed funnel/);
 assert.throws(()=>fitFunnel([{arm:'a',group:'g',visit:0,purchase:0}]),/no observed visitors/);
});
