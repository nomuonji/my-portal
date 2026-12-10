'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {validateRecord,writeRow}=require('../functions/explorationCandidateStore');
const set={contextId:'scope',status:'ready',revision:4,items:[{id:'C-01',kind:'required',text:'Evidence'}]};
const valid={candidateId:'alpha',evaluationId:'e1',title:'Candidate',expectedRevision:4,evidence:'Not verified',overall:{submit:.7,reject:.2},conditions:[{id:'C-01',met:.2,notMet:.6}],confirm:true};
test('record validation enforces actual score ranges, current conditions and no auto-approval',()=>{
 const row=validateRecord(valid,set);
 assert.equal(row.overall.margin,.5);assert.equal(row.conditions[0].margin,-.4);assert.deepEqual(row.conditionSnapshot,set.items);
 for(const x of [{expectedRevision:3},{verdict:'approved'},{overall:{submit:2,reject:.2}},{conditions:[{id:'C-02',met:.2,notMet:.6}]},{conditions:[...valid.conditions,...valid.conditions]},{confirm:false},{sourceUrls:['javascript:alert(1)']}])assert.throws(()=>validateRecord({...valid,...x},set));
 assert.equal(validateRecord({...valid,overall:undefined,conditions:[],failure:'UNAVAILABLE'},set).overall,null);
});
function fake(){
 const docs=new Map();let tail=Promise.resolve();
 class Ref{
  constructor(path){this.path=path;this.id=path.split('/').at(-1)}
  collection(name){return new Ref(this.path+'/'+name)}
  doc(id){return new Ref(this.path+'/'+id)}
  get(){if(this.n!=null){const rows=[...docs.keys()].filter(p=>p.startsWith(this.path+'/')&&p.split('/').length===this.path.split('/').length+1).slice(0,this.n).map(p=>({id:p.split('/').at(-1),data:()=>docs.get(p)}));return Promise.resolve({docs:rows})}return Promise.resolve({exists:docs.has(this.path),data:()=>docs.get(this.path)})}
  orderBy(){return this}
  limit(n){this.n=n;return this}
 }
 return {docs,collection:name=>new Ref(name),runTransaction:fn=>{const result=tail.then(async()=>{const pending=[];const value=await fn({get:r=>r.get(),set:(r,v)=>pending.push([r.path,v])});for(const [p,v] of pending)docs.set(p,v);return value});tail=result.catch(()=>{});return result}};
}
test('separate rows and exact idempotency: re-evaluation updates projection without erasing evidence',async()=>{
 const db=fake(),r=validateRecord(valid,set);
 const a={...r,recordedAt:'2026-12-09T00:00:00Z'};
 assert.equal((await writeRow(db,'scope',a)).inserted,true);
 assert.equal((await writeRow(db,'scope',a)).inserted,false);
 await assert.rejects(writeRow(db,'scope',{...a,evidence:'changed'}),/conflict/);
 const b={...a,evaluationId:'e2',overall:{submit:.1,reject:.8,margin:-.7},recordedAt:'2026-12-10T00:00:00Z'};
 await writeRow(db,'scope',b);
 const path='explorationCandidatePools/scope/candidates/alpha';
 assert.equal(db.docs.get(path).evaluationCount,2);assert.equal(db.docs.get(path).latestOverall.submit,.1);
 assert.equal(db.docs.get(path+'/evaluations/e1').overall.submit,.7);
 assert.equal(db.docs.get(path+'/evaluations/e2').overall.submit,.1);
 await writeRow(db,'scope',{...a,evaluationId:'e3',overall:null,conditions:[],recordedAt:'2026-12-11T00:00:00Z'});
 assert.equal(db.docs.get(path).latestOverall.submit,.1);
 assert.equal(db.docs.get(path).evaluationCount,3);
});

test('score-free condition assessment distinguishes missing evidence from explicit pass',()=>{
 const input={...valid,overall:undefined,conditions:[],assessment:true,judgments:[{id:'C-01',result:'pass'}]};
 assert.equal(validateRecord(input,set).evidenceCheck.status,'incomplete');
 const row=validateRecord({...input,judgments:[{id:'C-01',result:'pass',evidence:'observed source'}]},set);
 assert.equal(row.evidenceCheck.status,'pass');
 assert.equal(row.verdict,'unverified');
 assert.equal(row.overall,null);
});
test('rank binds revision, sends only public abstraction, persists provider results and failures',async()=>{
 const {rank}=require('../functions/explorationCandidateStore');
 const db=fake();
 db.docs.set('contexts/scope',{revision:4,status:'active',decisions:'## 条件一覧｜test\n- C-01｜必須｜private wording'});
 const payload={nonSensitive:true,task:'Assess public evidence',criterion:'Evidence exists',candidates:[{id:'met',description:'Evidence found'},{id:'not_met',description:'Evidence not found'}]};
 const input={contextId:'scope',candidateId:'alpha',evaluationId:'rank1',title:'Private title',expectedRevision:4,conditionId:'C-01',evidence:'private evidence',rank:payload,confirm:true};
 let count=0;
 const decision={validate:require('../functions/cloudDecision').validate,rank:async p=>{count++;assert.deepEqual(p,payload);return {mode:'advisory',model:'clef',results:[{id:'met',score:.2},{id:'not_met',score:.6}]}}};
 const deps={database:db,decision};
 await assert.rejects(rank({...input,expectedRevision:3},deps),/revision/);
 await assert.rejects(rank({...input,conditionId:'X-01'},deps),/Unknown/);
 assert.equal(count,0);
 assert.equal((await rank(input,deps)).inserted,true);
 assert.equal((await rank(input,deps)).inserted,false);
 assert.equal(count,1);
 const path='explorationCandidatePools/scope/candidates/alpha/evaluations/';
 const saved=db.docs.get(path+'rank1');
 assert.equal(saved.conditions[0].margin,-.4);
 assert.equal(saved.conditionSnapshot[0].text,'private wording');
 assert.equal(saved.overall,null);
 await rank({...input,evaluationId:'rank2'},{database:db,decision:{...decision,rank:async()=>({mode:'unavailable',reason:'LIMIT',results:[]})}});
 assert.equal(db.docs.get(path+'rank2').failure,'LIMIT');
 assert.deepEqual(db.docs.get(path+'rank2').conditions,[]);
});

test('generic run is exclusive, revision-pinned, counts only actual new evaluations, and closes idempotently',async()=>{
 const {runStart,runFinish}=require('../functions/explorationCandidateStore'),database=fake();
 database.docs.set('contexts/scope',{revision:4,status:'active',decisions:'## 条件一覧｜test\n- C-01｜必須｜private wording'});
 const start={contextId:'scope',runId:'run1',expectedRevision:4,objective:'Find real candidates',confirm:true};
 await assert.rejects(runStart({...start,expectedRevision:3},{database}),/revision/);
 assert.equal((await runStart(start,{database})).inserted,true);
 assert.equal((await runStart(start,{database})).inserted,false);
 await assert.rejects(runStart({...start,runId:'run2'},{database}),/Another/);
 const finish={contextId:'scope',runId:'run1',outcome:'candidate_review',summary:'Review required',nextAction:'Check evidence',confirm:true};
 await assert.rejects(runFinish(finish,{database}),/requires recorded evaluation/);
 const row=validateRecord({...valid,runId:'run1'},set);
 await writeRow(database,'scope',row);
 await writeRow(database,'scope',row);
 assert.equal(database.docs.get('explorationCandidatePools/scope/runs/run1').evaluationCount,1);
 await assert.rejects(writeRow(database,'scope',{...row,evaluationId:'e2',conditionRevision:5}),/revision differs/);
 assert.equal((await runFinish(finish,{database})).updated,true);
 assert.equal((await runFinish(finish,{database})).updated,false);
 await assert.rejects(runFinish({...finish,summary:'Changed'},{database}),/Finish conflict/);
 await assert.rejects(writeRow(database,'scope',{...row,evaluationId:'e3'}),/not open/);
 assert.equal((await runStart({...start,runId:'run2'},{database})).inserted,true);
});

test('canonical identity links scopes without rewriting evaluations or allowing duplicate same-scope identities',async()=>{
 const {identityLink}=require('../functions/explorationCandidateStore'),database=fake();
 const row=validateRecord(valid,set);
 await writeRow(database,'scope',row);
 await writeRow(database,'other',row);
 await writeRow(database,'scope',{...row,candidateId:'duplicate'});
 const p='explorationCandidatePools/scope/candidates/alpha';
 const before=JSON.stringify(database.docs.get(p+'/evaluations/e1'));
 const a={contextId:'scope',candidateId:'alpha',canonicalRef:'catalog:abc123',confirm:true};
 const linked=await identityLink(a,{database});
 assert.equal(linked.inserted,true);
 assert.equal((await identityLink(a,{database})).inserted,false);
 assert.equal((await identityLink({...a,contextId:'other'},{database})).identityId,linked.identityId);
 await assert.rejects(identityLink({...a,candidateId:'duplicate'},{database}),/already mapped/);
 await assert.rejects(identityLink({...a,canonicalRef:'catalog:xyz'},{database}),/already linked/);
 await writeRow(database,'scope',{...row,evaluationId:'e2'});
 assert.equal(database.docs.get(p).identityId,linked.identityId);
 assert.equal(JSON.stringify(database.docs.get(p+'/evaluations/e1')),before);
 assert.equal(database.docs.get('explorationCandidateIdentities/'+linked.identityId+'/scopes/other').candidateId,'alpha');
});

test('new evaluations reserve canonical reference atomically across scopes; duplicate scope is rejected before any write',async()=>{
 const database=fake(),row=validateRecord({...valid,canonicalRef:'catalog:shared'},set);
 await writeRow(database,'scope',row);
 await writeRow(database,'other',row);
 const path='explorationCandidatePools/scope/candidates/alpha',id=database.docs.get(path).identityId;
 assert.equal(database.docs.get('explorationCandidatePools/other/candidates/alpha').identityId,id);
 const snapshot=JSON.stringify([...database.docs]);
 await assert.rejects(writeRow(database,'scope',{...row,candidateId:'duplicate'}),/already mapped/);
 assert.equal(JSON.stringify([...database.docs]),snapshot);
 await assert.rejects(writeRow(database,'scope',{...row,canonicalRef:'catalog:other',evaluationId:'e2'}),/already linked/);
 assert.equal(JSON.stringify([...database.docs]),snapshot);
});

const activeContext={revision:4,status:'active',decisions:'## 条件一覧｜test\n- C-01｜必須｜private wording'};
const rankPayload={nonSensitive:true,task:'Assess public evidence',criterion:'Evidence exists',candidates:[{id:'met',description:'Evidence found'},{id:'not_met',description:'Evidence not found'}]};
const pendingInput={contextId:'scope',candidateId:'alpha',evaluationId:'overlap',title:'Candidate',expectedRevision:4,conditionId:'C-01',evidence:'private evidence',rank:rankPayload,confirm:true};
const providerResponse={mode:'advisory',model:'clef',results:[{id:'met',score:.8},{id:'not_met',score:.1}]};
function delayedProvider(){
 let release,entered,calls=0;const started=new Promise(r=>{entered=r}),response=new Promise(r=>{release=r});
 return {started,release:()=>release(providerResponse),get calls(){return calls},decision:{validate:require('../functions/cloudDecision').validate,rank:async()=>{calls++;entered();return response}}};
}
test('overlapping rank retries reserve before provider call and retrieve completed result even after archival',async()=>{
 const {rank}=require('../functions/explorationCandidateStore'),database=fake(),p=delayedProvider();
 database.docs.set('contexts/scope',activeContext);
 const deps={database,decision:p.decision},first=rank(pendingInput,deps);
 await p.started;
 const second=await rank(pendingInput,deps);
 assert.equal(second.status,'pending');assert.equal(second.result,null);assert.equal(p.calls,1);
 await assert.rejects(rank({...pendingInput,evidence:'different'},deps),/conflict/);
 await assert.rejects(writeRow(database,'scope',validateRecord({...valid,evaluationId:'overlap'},set)),/reserved/);
 database.docs.set('contexts/scope',{status:'archived',revision:5,decisions:''});
 p.release();assert.equal((await first).inserted,true);
 const retry=await rank(pendingInput,deps);
 assert.equal(retry.status,'completed');assert.deepEqual(retry.result,providerResponse);assert.equal(p.calls,1);
 await assert.rejects(rank({...pendingInput,evaluationId:'new'},deps),/Context unavailable/);
});
test('interruption preserves a returned provider result without altering the finished run or new run',async()=>{
 const {rank,runStart,runFinish}=require('../functions/explorationCandidateStore'),database=fake(),p=delayedProvider();
 database.docs.set('contexts/scope',activeContext);
 const start={contextId:'scope',runId:'run1',expectedRevision:4,objective:'Explore',confirm:true};
 await runStart(start,{database});
 const pending=rank({...pendingInput,runId:'run1'},{database,decision:p.decision});
 await p.started;
 const ended=await runFinish({contextId:'scope',runId:'run1',outcome:'interrupted',summary:'Interrupted',nextAction:'Read late results',confirm:true},{database});
 assert.equal(ended.run.pendingRankCountAtFinish,1);
 const runPath='explorationCandidatePools/scope/runs/run1',before=JSON.stringify(database.docs.get(runPath));
 await runStart({...start,runId:'run2'},{database});
 p.release();assert.equal((await pending).inserted,true);
 const e=database.docs.get('explorationCandidatePools/scope/candidates/alpha/evaluations/overlap');
 assert.equal(e.lateResult,true);assert.equal(e.conditions[0].met,.8);assert.equal(e.runId,'run1');
 assert.equal(JSON.stringify(database.docs.get(runPath)),before);
 assert.equal(database.docs.get('explorationCandidatePools/scope/runs/run2').evaluationCount,0);
});
test('historical list and detail are readable after conditions removed or archive, new ranking remains forbidden',async()=>{
 const {list,get,rank}=require('../functions/explorationCandidateStore'),database=fake();
 const old=process.env.PORTAL_DB_BACKEND;process.env.PORTAL_DB_BACKEND='turso';
 try{
  await writeRow(database,'scope',validateRecord(valid,set));
  for(const status of ['active','archived']){
   database.docs.set('contexts/scope',{status,revision:8,decisions:''});
   assert.equal((await list({contextId:'scope'},{database})).items[0].id,'alpha');
   const detail=await get({contextId:'scope',candidateId:'alpha'},{database});
   assert.equal(detail.evaluations[0].conditionRevision,4);
   assert.equal(detail.evaluations[0].conditionSnapshot[0].text,'Evidence');
  }
  database.docs.set('contexts/private-agent-context',activeContext);
  await assert.rejects(list({contextId:'private-agent-context'},{database}),/Context unavailable/);
 }finally{if(old===undefined)delete process.env.PORTAL_DB_BACKEND;else process.env.PORTAL_DB_BACKEND=old}
});
test('provider exceptions are preserved as unavailable and reservation completes',async()=>{
 const {rank}=require('../functions/explorationCandidateStore'),database=fake();
 database.docs.set('contexts/scope',activeContext);
 const decision={validate:require('../functions/cloudDecision').validate,rank:async()=>{throw Error('network')}};
 const r=await rank(pendingInput,{database,decision});
 assert.equal(r.result.reason,'PROVIDER_EXCEPTION');assert.equal(r.status,'completed');
 const e=database.docs.get('explorationCandidatePools/scope/candidates/alpha/evaluations/overlap');
 assert.equal(e.failure,'PROVIDER_EXCEPTION');assert.equal(e.overall,null);
});

test('retired import has no callable migration, but persisted original scores, controls and unknown provenance stay readable',async()=>{
 const store=require('../functions/explorationCandidateStore'), tools=require('../functions/explorationCandidateToolSchemas'),database=fake();
 assert.equal(store.migrate,undefined);assert.equal(tools.handlers.exploration_candidate_migrate_legacy,undefined);assert.equal(tools.TOOLS.some(t=>t.name==='exploration_candidate_migrate_legacy'),false);
 const prior=process.env.PORTAL_DB_BACKEND;process.env.PORTAL_DB_BACKEND='turso';
 try{
  database.docs.set('contexts/alchemy-system',{status:'archived',revision:8,decisions:''});
  const path='explorationCandidatePools/alchemy-system/candidates/',original={id:'historical',title:'Historical result',kind:'candidate',evaluationCount:2,sourceEventId:'source-01',latestOverall:{submit:.0447,reject:.0154,conditionRevision:null,model:null}};
  const one={candidateId:'historical',evaluationId:'first',overall:{submit:.5958,reject:.0389},conditions:[],conditionRevision:null,model:null,sourceEventId:'source-01',provenance:'legacy-event'},two={...one,evaluationId:'second',overall:{submit:.0447,reject:.0154}};
  database.docs.set(path+'historical',original);database.docs.set(path+'historical/evaluations/first',one);database.docs.set(path+'historical/evaluations/second',two);database.docs.set(path+'control',{id:'control',title:'Control',kind:'control',evaluationCount:1});
  const detail=await store.get({contextId:'alchemy-system',candidateId:'historical'},{database});assert.deepEqual(detail.candidate,original);assert.deepEqual(detail.evaluations,[one,two]);
  assert.deepEqual((await store.list({contextId:'alchemy-system'},{database})).items.map(t=>t.id),['historical']);assert.deepEqual((await store.list({contextId:'alchemy-system',includeControls:true},{database})).items.map(t=>t.id),['historical','control']);
  assert.deepEqual(database.docs.get(path+'historical/evaluations/first'),one);
 }finally{if(prior===undefined)delete process.env.PORTAL_DB_BACKEND;else process.env.PORTAL_DB_BACKEND=prior}
});

test('owner feedback is exact, immutable, independent of AI scores, and not lost on re-evaluation',async()=>{
 const {feedbackRecord,feedbackList}=require('../functions/explorationCandidateStore'),database=fake();
 database.docs.set('contexts/scope',activeContext);
 const row=validateRecord(valid,set),path='explorationCandidatePools/scope/candidates/alpha';
 await writeRow(database,'scope',row);
 await writeRow(database,'scope',{...row,candidateId:'beta'});
 const original=JSON.stringify(database.docs.get(path+'/evaluations/e1'));
 const input={contextId:'scope',candidateIds:['alpha','beta'],feedbackId:'batch1',verdict:'fail',userWords:'No comparative advantage',batch:true,confirm:true};
 assert.equal((await feedbackRecord(input,{database})).inserted,2);
 assert.equal((await feedbackRecord(input,{database})).inserted,0);
 await assert.rejects(feedbackRecord({...input,userWords:'different'},{database}),/conflict/);
 await assert.rejects(feedbackRecord({...input,feedbackId:'bad',candidateIds:['alpha','missing']},{database}),/unavailable/);
 assert.equal(database.docs.get(path+'/humanFeedback/bad'),undefined);
 assert.equal(database.docs.get(path).latestHumanFeedback.verdict,'fail');
 assert.equal(database.docs.get(path).latestHumanFeedback.aiAtFeedback.submit,.7);
 assert.equal(database.docs.get(path).latestOverall.submit,.7);
 await writeRow(database,'scope',{...row,evaluationId:'e2',overall:{submit:.8,reject:.1,margin:.7}});
 assert.equal(database.docs.get(path).latestHumanFeedback.verdict,'fail');
 assert.equal(database.docs.get(path).humanFeedbackCount,1);
 assert.equal(JSON.stringify(database.docs.get(path+'/evaluations/e1')),original);
 const oldBackend=process.env.PORTAL_DB_BACKEND;process.env.PORTAL_DB_BACKEND='turso';
 try{assert.equal((await feedbackList({contextId:'scope',candidateId:'alpha'},{database})).items[0].userWords,input.userWords)}
 finally{if(oldBackend===undefined)delete process.env.PORTAL_DB_BACKEND;else process.env.PORTAL_DB_BACKEND=oldBackend}
 const later={...input,candidateIds:['alpha'],feedbackId:'individual2',verdict:'pass',userWords:'Now useful',batch:false};
 await feedbackRecord(later,{database});
 assert.equal(database.docs.get(path).latestHumanFeedback.verdict,'pass');
 await feedbackRecord({...input,candidateIds:['alpha'],feedbackId:'older',observedAt:'2026-01-01T00:00:00Z'},{database});
 assert.equal(database.docs.get(path).latestHumanFeedback.verdict,'pass');
 assert.equal(database.docs.get(path).humanFeedbackCount,3);
 assert.equal(database.docs.get('explorationCandidatePools/scope/candidates/beta').latestHumanFeedback.verdict,'fail');
 await writeRow(database,'scope',{...row,candidateId:'new'});
 assert.equal(database.docs.get('explorationCandidatePools/scope/candidates/new').latestHumanFeedback,undefined);
});

test('historical owner feedback captures the old score, not a later re-rank',async()=>{
 const {feedbackRecord}=require('../functions/explorationCandidateStore'),database=fake();
 database.docs.set('contexts/scope',activeContext);
 const row=validateRecord(valid,set),path='explorationCandidatePools/scope/candidates/alpha';
 await writeRow(database,'scope',{...row,recordedAt:'2026-01-01T00:00:00.000Z'});
 await writeRow(database,'scope',{...row,evaluationId:'new-score',recordedAt:'2026-01-03T00:00:00.000Z',overall:{submit:.04,reject:.88,margin:-.84}});
 await feedbackRecord({contextId:'scope',candidateIds:['alpha'],feedbackId:'historical1',verdict:'fail',userWords:'Not an edge',observedAt:'2026-01-02T00:00:00.000Z',confirm:true},{database});
 assert.equal(database.docs.get(path).latestHumanFeedback.aiAtFeedback.submit,.7);
 assert.equal(database.docs.get(path).latestOverall.submit,.04);
 assert.equal(database.docs.get(path).latestHumanFeedback.aiSnapshotSource,'historical_evaluation');
});

test('non-final research stays excluded and cannot be converted by record or rank',async()=>{
 const store=require('../functions/explorationCandidateStore'),database=fake(),path='explorationCandidatePools/scope/candidates/alpha';
 database.docs.set('contexts/scope',activeContext);
 const row=validateRecord(valid,set);
 await writeRow(database,'scope',row);
 database.docs.set(path,{...database.docs.get(path),kind:'control',classification:'non_final_research'});
 const before=JSON.stringify([...database.docs]);let calls=0;
 await assert.rejects(writeRow(database,'scope',{...row,evaluationId:'new'}),/cannot become a business candidate/);
 await assert.rejects(store.rank(pendingInput,{database,decision:{validate:require('../functions/cloudDecision').validate,rank:async()=>{calls++;return providerResponse}}}),/cannot be ranked as a business candidate/);
 assert.equal(calls,0);assert.equal(JSON.stringify([...database.docs]),before);
 const old=process.env.PORTAL_DB_BACKEND;process.env.PORTAL_DB_BACKEND='turso';
 try{
  assert.equal((await store.list({contextId:'scope'},{database})).items.length,0);
  assert.equal((await store.list({contextId:'scope',includeControls:true},{database})).items[0].classification,'non_final_research');
  assert.equal((await store.get({contextId:'scope',candidateId:'alpha'},{database})).evaluations.length,1);
 }finally{if(old===undefined)delete process.env.PORTAL_DB_BACKEND;else process.env.PORTAL_DB_BACKEND=old}
});
