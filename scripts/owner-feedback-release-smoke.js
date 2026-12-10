'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const release=require('../functions/ownerFeedbackRelease');
const env=n=>n==='AGENT_IDEAS_MCP_SIGNING_KEY'?'synthetic-test-key-'.repeat(4):'';
test('fixed release proof is purpose-bound and rejects arbitrary owner data or stale requests',()=>{
 const now=1800000000000,p=release.makeProof(env,10,now);
 assert.equal(release.verifyProof(env,p,now),true);
 assert.equal(release.verifyProof(env,{...p,offset:20},now),false);
 assert.equal(release.verifyProof(env,{...p,userWords:'fake'},now),false);
 assert.equal(release.verifyProof(env,p,now+120001),false);
 assert.equal(release.verifyProof(()=>'',p,now),false);
 for(const x of [-10,1,150])assert.throws(()=>release.makeProof(env,x,now));
});
test('fixed 142-ID source and batch write/readback do not accept controls or mutate scores',async()=>{
 const ids=Array.from({length:142},(_,i)=>'id-'+i);
 const e={id:release.eventId,contextId:release.contextId,createdAt:'2026-01-01T00:00:00.000Z',detail:JSON.stringify({scope:'explicit_batch',verdict:'fail',excludeControls:true,candidateIds:ids,userWords:'synthetic owner evaluation'})};
 const registry={listEvents:async()=>({items:[e]})},rows=new Map();
 const store={
  get:async({candidateId})=>({candidate:{kind:'candidate',evaluationCount:1,latestOverall:{submit:.7},latestHumanFeedback:rows.get(candidateId)||null}}),
  feedbackRecord:async input=>{assert.equal(input.verdict,'fail');assert.equal(input.sourceEventId,e.id);assert.deepEqual(input.candidateIds,ids.slice(140));for(const candidateId of input.candidateIds)rows.set(candidateId,{...input,scope:'explicit_batch',effectiveAt:input.observedAt});return {requested:input.candidateIds.length,inserted:input.candidateIds.length}},
  feedbackList:async({candidateId})=>({items:[rows.get(candidateId)]})
 };
 const result=await release.execute(140,{registry,store});
 assert.equal(result.processed,2);assert.equal(result.nextOffset,null);assert.equal(result.aiScoresPreserved,true);
 assert.throws(()=>release.source({...e,detail:JSON.stringify({...JSON.parse(e.detail),candidateIds:ids.slice(1)})}),/UNVERIFIED/);
 await assert.rejects(release.execute(140,{registry,store:{...store,feedbackList:async()=>({items:[]})}}),/UNVERIFIED/);
});
