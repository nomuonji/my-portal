'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const release=require('../functions/explorationCandidateClassificationRelease');
const env=n=>n==='AGENT_IDEAS_MCP_SIGNING_KEY'?'test-key-'.repeat(8):'';
test('release proof is fixed-purpose, exact-shape and short-lived',()=>{
 const now=1800000000000,p=release.makeProof(env,0,now);
 assert.ok(release.verifyProof(env,p,now));assert.ok(!release.verifyProof(env,{...p,offset:7},now));
 assert.ok(!release.verifyProof(env,{...p,candidateId:'different'},now));assert.ok(!release.verifyProof(env,p,now+120001));assert.ok(!release.verifyProof(()=>'',p,now));assert.throws(()=>release.makeProof(env,49,now));
});
function fixture(){
 const rows=Array.from({length:49},(_,i)=>({id:'test-'+i,evaluationCount:i<8?2:1}));
 const e={id:release.eventId,contextId:release.contextId,kind:'correction',detail:JSON.stringify({scope:'exclude_non_final_research',contextId:release.contextId,count:49,rows})};
 const candidates=new Map(rows.map(r=>[r.id,{...r,kind:'candidate',latestOverall:{submit:.3},title:r.id,updatedAt:'original'}]));
 const evaluations=new Map(rows.map(r=>[r.id,Array.from({length:r.evaluationCount},(_,i)=>({evaluationId:r.id+'-'+i,model:'@cf/cloudflare/clef-flash',provenance:'caller-reported',evidence:'original'}))]));
 const registry={listEvents:async()=>({items:[e]})},store={get:async({candidateId})=>({candidate:structuredClone(candidates.get(candidateId)),evaluations:structuredClone(evaluations.get(candidateId)),nextCursor:null})};
 const root={collection:()=>({doc:id=>({collection:()=>({doc:id=>({id})})})})};
 const database={...root,runTransaction:async fn=>{const pending=[];const r=await fn({get:async ref=>({exists:candidates.has(ref.id),data:()=>structuredClone(candidates.get(ref.id))}),set:(ref,value)=>pending.push([ref.id,value])});for(const [id,v] of pending)candidates.set(id,v);return r}};
 return {e,candidates,evaluations,registry,store,database};
}
test('only manifested records change projection; scores, histories and other candidates are retained; retry is idempotent',async()=>{
 const f=fixture();f.candidates.set('unrelated',{id:'unrelated',kind:'candidate'});
 const original=structuredClone(f.evaluations);
 const r=await release.execute(0,f);
 assert.equal(r.processed,7);assert.equal(r.changed,7);assert.equal(r.evaluations,14);
 assert.equal(f.candidates.get('test-0').kind,'control');assert.equal(f.candidates.get('test-0').classification,'non_final_research');
 assert.equal(f.candidates.get('test-0').latestOverall.submit,.3);assert.equal(f.candidates.get('test-0').updatedAt,'original');
 assert.deepEqual(f.evaluations,original);assert.equal(f.candidates.get('test-7').kind,'candidate');assert.equal(f.candidates.get('unrelated').kind,'candidate');
 assert.equal((await release.execute(0,f)).changed,0);
});
test('changed candidate or human feedback causes no batch writes; invalid manifest rejected',async()=>{
 const f=fixture();f.candidates.get('test-3').latestHumanFeedback={verdict:'fail'};
 await assert.rejects(release.execute(0,f),/CANDIDATE_CHANGED/);assert.equal(f.candidates.get('test-0').kind,'candidate');
 assert.throws(()=>release.manifest({...f.e,detail:JSON.stringify({...JSON.parse(f.e.detail),count:48})}),/INVALID_MANIFEST/);
});
