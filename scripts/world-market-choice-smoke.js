'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {fitChoice}=require('../functions/worldChoiceModel');
test('learned conditional utility reacts independently to relative price and existing loyalty',()=>{
 const rows=[];
 for(const loyalty of [.1,.9])for(const priceGap of [-1,1]){
   const successes=loyalty>.5?(priceGap>0?90:65):(priceGap>0?35:10);
   for(let i=0;i<100;i++)rows.push({loyalty,priceGap,chosen:Number(i<successes)});
 }
 const fit=fitChoice(rows,'joint');
 const p=(loyalty,priceGap)=>fit.predict({loyalty,priceGap});
 assert.ok(p(.9,1)>p(.9,-1));assert.ok(p(.9,1)>p(.1,1));
 assert.ok(p(.1,-1)<.25);assert.ok(p(.9,1)>.75);
 assert.equal(fit.predict({loyalty:.5,priceGap:0,chosen:1}),fit.predict({loyalty:.5,priceGap:0,chosen:0}));
 assert.equal(fitChoice(rows,'loyalty').predict({loyalty:.5,priceGap:1}),fitChoice(rows,'loyalty').predict({loyalty:.5,priceGap:-1}));
 assert.equal(fitChoice(rows,'price').predict({loyalty:.1,priceGap:0}),fitChoice(rows,'price').predict({loyalty:.9,priceGap:0}));
 assert.throws(()=>fit.predict({loyalty:1.1,priceGap:0}),/invalid choice features/);
 assert.throws(()=>fitChoice([{loyalty:.5,priceGap:0,chosen:2},{loyalty:.5,priceGap:0,chosen:0}]),/invalid choice observation/);
});
