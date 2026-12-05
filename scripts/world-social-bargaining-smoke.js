'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {runSocial}=require('../functions/worldSocialEngine');
const {replaySocial}=require('../functions/worldSocialReplay');
const {packet}=require('../functions/worldSocialCommand');
const {benchmark}=require('./world-social-ultimatum-benchmark');
const pass={kind:'pass'};
const scenario=()=>({seed:7,rounds:2,bargaining:'ultimatum',actors:[
 {id:'a',goal:'retain resources',voice:'direct',balance:100,modelRefs:[]},
 {id:'b',goal:'choose whether to agree',voice:'brief',balance:0,modelRefs:[]},
 {id:'c',goal:'observe own affairs',voice:'brief',balance:0,modelRefs:[]}],
 facts:[],relations:[{from:'a',to:'b',kind:'peer'},{from:'b',to:'c',kind:'peer'}],institutions:[]});
async function play(reply){
 return runSocial(scenario(),{provider:v=>{
   if(v.round===0&&v.actor.id==='a')return {kind:'offer',to:'b',pot:100,share:20};
   if(v.round===1&&v.actor.id==='b')return reply===null?pass:{kind:'respond',offerId:v.pendingOffers[0].id,accept:reply};
   return pass;
 }});
}
test('acceptance, costly rejection and expiry settle different worlds and preserve escrow accounting',async()=>{
 const a=await play(true),b=await play(false),c=await play(null);
 assert.deepEqual(a.actors.map(x=>x.actor.balance),[80,20,0]);assert.equal(a.forfeited,0);
 for(const r of [b,c]){assert.deepEqual(r.actors.map(x=>x.actor.balance),[0,0,0]);assert.equal(r.forfeited,100);}
 assert.ok(a.events.some(e=>e.kind==='offer-accepted'));assert.ok(b.events.some(e=>e.kind==='offer-rejected'));assert.ok(c.events.some(e=>e.kind==='offer-expired'));
 for(const r of [a,b,c]){
   assert.equal(r.pendingOffers.length,0);
   assert.deepEqual(await replaySocial({scenario:r.scenario,actions:r.actionJournal}),r);
 }
});
test('offer view is private, next-round-only, recipient-only; reject attempts to spend unopened resources',async()=>{
 const views={};const r=await runSocial(scenario(),{provider:v=>{
  views[v.round+v.actor.id]=v;
  if(v.round===0&&v.actor.id==='a')return {kind:'offer',to:'b',pot:100,share:20};
  if(v.round===0&&v.actor.id==='b')return {kind:'respond',offerId:'offer:0:a',accept:true};
  if(v.round===1&&v.actor.id==='c')return {kind:'respond',offerId:'offer:0:a',accept:true};
  if(v.round===1&&v.actor.id==='b')return {kind:'transfer',to:'c',amount:20};
  return pass;
 }});
 assert.deepEqual(views['0b'].pendingOffers,[]);assert.equal(views['1b'].pendingOffers[0].share,20);
 assert.deepEqual(views['1c'].pendingOffers,[]);assert.ok(!JSON.stringify(views['1c']).includes('offer:0:a'));
 assert.equal(r.events.filter(e=>e.kind==='rejected').length,2);
 assert.equal(r.events.filter(e=>e.kind==='transfer-denied').length,1);
 assert.equal(r.forfeited,100);
});
test('bargaining opt-in, bounded pot, no final-round offers, and conditional provider contract',async()=>{
 for(const change of [s=>delete s.bargaining,s=>s.rounds=1]){
   const s=scenario();change(s);
   const r=await runSocial(s,{provider:v=>v.actor.id==='a'&&v.round===0?{kind:'offer',to:'b',pot:100,share:20}:pass});
   assert.equal(r.events.filter(e=>e.kind==='rejected').length,1);
 }
 const r=await runSocial(scenario(),{provider:v=>v.actor.id==='a'&&v.round===0?{kind:'offer',to:'b',pot:101,share:20}:pass});
 assert.equal(r.events.filter(e=>e.kind==='offer-denied').length,1);
 assert.equal(r.actors[0].actor.balance,100);
 assert.ok(packet({bargaining:'ultimatum'}).actionShapes.some(a=>a.kind==='respond'));
 assert.ok(!packet({}).actionShapes.some(a=>a.kind==='respond'));
});
test('observed benchmark counts positive-offer rejections and does not claim world validation',()=>{
 const r=benchmark([{offer:10,accept:0},{offer:20,accept:0},{offer:50,accept:1},{offer:50,accept:1}]);
 assert.equal(r.rejectedPositive,2);assert.equal(r.brier.material,.5);
 assert.equal(r.worldModelCapabilityVerified,false);
 assert.throws(()=>benchmark([{offer:110,accept:1},{offer:20,accept:0},{offer:30,accept:1}]),/invalid ultimatum/);
});

test('prefix views retain full scenario horizon and agree with live actor views',async()=>{
 const s=scenario();s.rounds=3;
 const views={};const r=await runSocial(s,{provider:v=>{
   views[v.round+v.actor.id]=v;
   if(v.round===0&&v.actor.id==='a')return {kind:'offer',to:'b',pot:100,share:20};
   if(v.round===1&&v.actor.id==='b')return {kind:'respond',offerId:v.pendingOffers[0].id,accept:true};
   return pass;
 }});
 for(let round=0;round<s.rounds;round++){
   const actions=r.actionJournal.filter(x=>x.round<round);
   for(const a of s.actors){
     const p=await replaySocial({scenario:s,actions},{actorId:a.id,round});
     assert.equal(p.view.roundsRemaining,s.rounds-round);
     assert.deepEqual(p.view,views[round+a.id]);
   }
 }
});
