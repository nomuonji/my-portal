'use strict';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {assertTweetsWriterCompletion}=require('../functions/routineJobStore');
const {RUNNER_SLOTS,MAX_JOBS_PER_TICK,candidate,validateSlots,validateCapacity,slotLoadsFor,jst,validatedInstructions,isStalledRun,STALLED_RUN_MS,latestClosedSlot,slotOutcome,runs}
 =require('../functions/routineJobStore');

test('Writer completion requires matching receipts or verified full inventory',()=>{
 const run={id:'writer-run',jobId:'tweets-draft-replenishment'};
 const result={newDraftIds:['a','b'],newDraftCount:2,publishedCount:0,
   trackedBatches:[{writerRoutineRunId:'writer-run',verifiedDraftIds:['a','b']}]};
 assert.doesNotThrow(()=>assertTweetsWriterCompletion(run,result));
 for(const patch of [{newDraftCount:3},{newDraftIds:['a','a']},{publishedCount:1},
   {trackedBatches:[{writerRoutineRunId:'other',verifiedDraftIds:['a','b']}]},
   {trackedBatches:[{writerRoutineRunId:'writer-run',verifiedDraftIds:['a']}]}]) {
   assert.throws(()=>assertTweetsWriterCompletion(run,{...result,...patch}));
 }
 const empty={newDraftIds:[],newDraftCount:0,trackedBatches:[],publishedCount:0};
 assert.throws(()=>assertTweetsWriterCompletion(run,empty));
 assert.throws(()=>assertTweetsWriterCompletion(run,{...empty,noOp:true,inventoryVerified:true,shortageCount:1}));
 assert.doesNotThrow(()=>assertTweetsWriterCompletion(run,{...empty,noOp:true,inventoryVerified:true,shortageCount:0}));
 assert.doesNotThrow(()=>assertTweetsWriterCompletion({jobId:'unrelated'},{}));
});

test('abandoned claims are identified without treating their artifacts as proven failed',()=>{
 const startedAt='2026-11-24T11:30:42.390Z';
 const now=Date.parse(startedAt);
 const running={status:'running',startedAt};
 assert.equal(STALLED_RUN_MS,3*60*60*1000);
 assert.equal(isStalledRun(running,now+STALLED_RUN_MS),false);
 assert.equal(isStalledRun(running,now+STALLED_RUN_MS+1),true);
 assert.equal(isStalledRun({...running,status:'completed'},now+STALLED_RUN_MS+1),false);
 assert.equal(isStalledRun({...running,status:'failed'},now+STALLED_RUN_MS+1),false);
 assert.equal(isStalledRun({...running,startedAt:'invalid'},now+STALLED_RUN_MS+1),false);
 assert.equal(isStalledRun({...running,startedAt:'2026-11-25T11:30:42.390Z'},now+STALLED_RUN_MS+1),false);
});
test('oversized routine instructions fail closed rather than truncating finish/readback rules',()=>{
 assert.equal(validatedInstructions('  finish verified  '),'finish verified');
 assert.equal(validatedInstructions('x'.repeat(12000)).length,12000);
 assert.throws(()=>validatedInstructions('x'.repeat(12001)),/exceed 12000/);
});
test('six real ChatGPT wake-ups, 3 jobs maximum each',()=>{
 assert.deepEqual(RUNNER_SLOTS,['04:30','08:30','10:30','14:30','16:30','20:30']);
 assert.equal(MAX_JOBS_PER_TICK,3);
 assert.deepEqual(validateSlots(['16:30','04:30','16:30']),['04:30','16:30']);
 assert.throws(()=>validateSlots(['04:30','99:30']),/Invalid slot/);
});
test('existing 16:30 capacity full; other slots can still be used',()=>{
 const jobs=[
  {id:'tweets-draft-replenishment',status:'active',slots:['04:30','10:30','16:30']},
  {id:'personal-discovery-curation',status:'active',slots:['04:30','10:30','16:30']},
  {id:'meta-personal-strategy-discovery',status:'active',slots:['16:30']},
 ];
 const summary=slotLoadsFor(jobs);
 assert.deepEqual([summary['04:30'].active,summary['08:30'].active,summary['10:30'].active,summary['14:30'].active,summary['16:30'].active,summary['20:30'].active],[2,0,2,0,3,0]);
 assert.throws(()=>validateCapacity({id:'new-job',status:'active',slots:['16:30']},jobs),/16:30 is full/);
 assert.doesNotThrow(()=>validateCapacity({id:'new-job',status:'active',slots:['08:30','14:30','20:30']},jobs));
 assert.doesNotThrow(()=>validateCapacity({id:'new-job',status:'paused',slots:['16:30']},jobs));
 assert.doesNotThrow(()=>validateCapacity({id:'meta-personal-strategy-discovery',status:'active',slots:['16:30']},jobs));
});
test('no unsupported slot can silently run without scheduled wake-up',()=>{
 assert.throws(()=>validateCapacity({id:'new-job',status:'active',slots:['18:00']},[]),/No ChatGPT runner/);
});
test('early ChatGPT wake-ups use the scheduled slot idempotently, not no-op',()=>{
 const writer={id:'tweets-draft-replenishment',status:'active',slots:['04:30','10:30','14:30','20:30']};
 for (const [earlyTime,onTime,slot] of [
  ['2026-11-22T19:25:00Z','2026-11-22T19:30:00Z','04:30'],
  ['2026-11-23T01:26:00Z','2026-11-23T01:30:00Z','10:30'],
  ['2026-11-23T05:27:00Z','2026-11-23T05:30:00Z','14:30'],
  ['2026-11-23T11:25:00Z','2026-11-23T11:30:00Z','20:30'],
 ]) {
  const early=candidate(writer,jst(earlyTime));
  assert.equal(early.slotKey,'2026-11-23@'+slot);
  assert.deepEqual(early,candidate(writer,jst(onTime)));
 }
 const prep={id:'tweets-editorial-brief-preparation',status:'active',slots:['08:30','16:30']};
 assert.equal(candidate(prep,jst('2026-11-22T23:26:00Z')).slotKey,'2026-11-23@08:30');
 assert.equal(candidate(prep,jst('2026-11-23T07:27:00Z')).slotKey,'2026-11-23@16:30');
 assert.equal(candidate({id:'writer',status:'active',slots:['20:30']},jst('2026-11-23T11:19:00Z')),null);
});
test('due window accepts ten minutes early and closes after 120 minutes',()=>{
 const job={id:'writer',status:'active',slots:['10:30']};
 assert.deepEqual(jst('2026-10-17T01:35:00.000Z'),{day:'2026-10-17',minute:635});
 assert.equal(candidate(job,jst('2026-10-17T01:19:00Z')),null);
 assert.equal(candidate(job,jst('2026-10-17T01:20:00Z')).slotKey,'2026-10-17@10:30');
 assert.equal(candidate(job,jst('2026-10-17T01:29:00Z')).slotKey,'2026-10-17@10:30');
 assert.equal(candidate(job,jst('2026-10-17T01:35:00Z')).slotKey,'2026-10-17@10:30');
 assert.equal(candidate(job,jst('2026-10-17T03:00:00Z')).slotKey,'2026-10-17@10:30');
 assert.equal(candidate(job,jst('2026-10-17T03:30:00Z')),null);
});
test('early upcoming slot wins over earlier slot within the two-hour after-window',()=>{
 const job={id:'writer',status:'active',slots:['08:30','10:30']};
 assert.equal(candidate(job,jst('2026-11-23T01:25:00Z')).slotKey,'2026-11-23@10:30');
});
test('different JST dates produce distinct idempotent run ids',()=>{
 const job={id:'personal-discovery-curation',status:'active',slots:['04:30']};
 const first=candidate(job,jst('2026-10-16T19:40:00Z'));
 const second=candidate(job,jst('2026-10-17T19:40:00Z'));
 assert.equal(first.slotKey,'2026-10-17@04:30');
 assert.equal(second.slotKey,'2026-10-18@04:30');
 assert.notEqual(first.runId,second.runId);
});
test('portfolio coverage checks every active job by closed slot rather than recent frequent-job rows',()=>{
 const now=Date.parse('2026-12-06T10:40:00Z');
 const make=(id,slots)=>({id,status:'active',slots,updatedAt:'2026-12-01T00:00:00Z'});
 const writer=latestClosedSlot(make('writer',['04:30','10:30','14:30','20:30']),now);
 const research=latestClosedSlot(make('research',['16:30']),now);
 assert.equal(writer.runId,'writer--20261206--1430');
 assert.equal(research.runId,'research--20261206--1630');
 assert.equal(slotOutcome(research,null,now).recordStatus,'not_recorded');
 assert.equal(slotOutcome(writer,{status:'running',startedAt:'2026-12-06T05:34:00Z'},now).stalled,true);
 assert.equal(slotOutcome(writer,{status:'failed',result:{reconciledAfterStall:true}},now).resultUnverified,true);
 assert.equal(latestClosedSlot({...make('paused',['16:30']),status:'paused'},now),null);
});
test('coverage distinguishes open windows, recent config changes and absent historical claims',()=>{
 const job={id:'research',status:'active',slots:['16:30'],updatedAt:'2026-12-01T00:00:00Z'};
 assert.equal(latestClosedSlot(job,Date.parse('2026-12-06T09:29:00Z')).slotKey,'2026-12-05@16:30');
 assert.equal(latestClosedSlot(job,Date.parse('2026-12-06T09:30:00Z')).slotKey,'2026-12-06@16:30');
 const changed=latestClosedSlot({...job,updatedAt:'2026-12-06T08:00:00Z'},Date.parse('2026-12-06T10:40:00Z'));
 assert.equal(slotOutcome(changed,null,0).recordStatus,'not_recorded_configuration_uncertain');
 const unknown=latestClosedSlot({...job,updatedAt:undefined},Date.parse('2026-12-06T10:40:00Z'));
 assert.equal(slotOutcome(unknown,null,0).recordStatus,'not_recorded_configuration_uncertain');
});

test('legacy unfiltered run request obtains each active job outcome without scanning per-job history',async()=>{
 const now=Date.parse('2026-12-06T10:40:00Z');
 const writer={id:'writer',status:'active',slots:['04:30','10:30','14:30','20:30'],updatedAt:'2026-12-01T00:00:00Z'};
 const research={...writer,id:'research',slots:['16:30']};
 const prep={...research,id:'prep'};
 const doc=x=>({id:x.id,data:()=>x});
 const recent={id:'writer--20261206--1430',jobId:'writer',status:'failed',startedAt:'2026-12-06T05:34:00Z',result:{reconciledAfterStall:true}};
 const directReads=[];
 let activeQueries=0;
 const database={collection(path){
  if(path.endsWith('/routineJobs'))return {where(){activeQueries++;return {limit(){return {get:async()=>({docs:[writer,research,prep].map(doc)})}}}}};
  if(!path.endsWith('/routineJobRuns'))throw Error('unexpected collection '+path);
  return {orderBy(){return {limit(){return {get:async()=>({docs:[doc(recent)]})}}}},
   doc(id){directReads.push(id);return {get:async()=>{
    if(id===recent.id)return {exists:true,data:()=>recent};
    if(id.startsWith('prep--'))throw Error('unavailable');
    return {exists:false};
   }}}
  };
 }};
 const result=await runs({limit:12},database,now);
 assert.deepEqual(result.items.map(x=>x.id),[recent.id]);
 assert.deepEqual(result.coverage.items.map(x=>[x.jobId,x.recordStatus]),[['writer','failed'],['research','not_recorded'],['prep','read_unavailable']]);
 assert.equal(result.coverage.items[0].resultUnverified,true);
 assert.equal(result.coverage.complete,false);
 assert.deepEqual(directReads,['writer--20261206--1430','research--20261206--1630','prep--20261206--1630']);
 assert.equal(activeQueries,1);
 assert.equal((await runs({limit:12,includeCoverage:false},database,now)).coverage,undefined);
 assert.equal((await runs({jobId:'writer',limit:12},database,now)).coverage,undefined);
 assert.equal(activeQueries,1);
});

test('Writer grant requires current active scheduled claim and expires after five minutes', () => {
  const {isTweetsWriterClaim}=require('../functions/routineJobStore');
  const now=Date.parse('2026-12-12T11:31:00Z');
  const run={id:'tweets-draft-replenishment--20261212--2030',jobId:'tweets-draft-replenishment',agent:'chatgpt-routine-worker',runnerId:'chatgpt-scheduled-routine-jobs',status:'running',jobRevision:62,startedAt:new Date(now-60000).toISOString()};
  const job={status:'active',revision:62};
  assert.equal(isTweetsWriterClaim(run,job,now),true);
  for(const patch of [{status:'completed'},{status:'failed'},{agent:'other'},{runnerId:'other'},{jobId:'other'},{id:'bad'},{jobRevision:61},{startedAt:new Date(now+1).toISOString()},{startedAt:new Date(now-300000).toISOString()}])assert.equal(isTweetsWriterClaim({...run,...patch},job,now),false);
  assert.equal(isTweetsWriterClaim(run,{...job,status:'paused'},now),false);
  assert.equal(isTweetsWriterClaim(run,{...job,revision:63},now),false);
});


test('Manual Writer grant is distinct from a scheduled claim and fails closed', () => {
  const {isTweetsWriterClaim}=require('../functions/routineJobStore');
  const now=Date.parse('2026-12-13T16:50:00Z');
  const job={status:'active',revision:66};
  const run={id:'tweets-draft-replenishment--20261214--manual',slotKey:'2026-12-14@manual',jobId:'tweets-draft-replenishment',agent:'chatgpt-manual-writer',runnerId:'chatgpt-interactive',executionMode:'manual-owner-request',status:'running',jobRevision:66,startedAt:new Date(now-1000).toISOString()};
  assert.equal(isTweetsWriterClaim(run,job,now),true);
  for(const patch of [{status:'completed'},{status:'failed'},{agent:'chatgpt-routine-worker'},{runnerId:'chatgpt-scheduled-routine-jobs'},{executionMode:undefined},{id:'tweets-draft-replenishment--20261213--manual'},{slotKey:'2026-12-14@0430'},{jobRevision:65},{startedAt:new Date(now-300000).toISOString()}])assert.equal(isTweetsWriterClaim({...run,...patch},job,now),false);
  assert.equal(isTweetsWriterClaim(run,{...job,status:'paused'},now),false);
  assert.equal(candidate({...job,id:run.jobId,slots:['04:30']},jst(now)),null);
});

test('Two owner-requested refills on the same date have independent idempotent claims', () => {
  const {manualWriterSlot,isTweetsWriterClaim}=require('../functions/routineJobStore');
  const now=Date.parse('2026-12-13T17:05:00Z'),local=jst(now);
  const job={id:'tweets-draft-replenishment',status:'active',revision:66};
  const agent='chatgpt-manual-writer',runnerId='chatgpt-interactive';
  const slot=(key)=>manualWriterSlot(key,local,job,agent,runnerId);
  const one=slot('2026-12-14@manualaa0001'),two=slot('2026-12-14@manualaa0002');
  assert.notEqual(one.runId,two.runId);
  assert.deepEqual(one,slot(one.slotKey));
  for(const s of [one,two]){
    const run={id:s.runId,slotKey:s.slotKey,jobId:job.id,agent,runnerId,executionMode:'manual-owner-request',status:'running',jobRevision:66,startedAt:new Date(now-1000).toISOString()};
    assert.equal(isTweetsWriterClaim(run,job,now),true);
    assert.equal(isTweetsWriterClaim({...run,status:'completed'},job,now),false);
    assert.equal(isTweetsWriterClaim({...run,slotKey:'2026-12-14@manualzz0000'},job,now),false);
  }
  assert.throws(()=>slot('2026-12-13@manualaa0001'),/not authorized/);
  assert.throws(()=>manualWriterSlot(one.slotKey,local,job,'other',runnerId),/not authorized/);
  assert.equal(slot('2026-12-14@manualabc'),null);
  assert.equal(candidate({...job,slots:['04:30']},local),null);
});

test('scheduled Tweets generation belongs only to the ChatGPT task, not the GitHub Relay', () => {
  const {isScheduledTweetsWriter,isTweetsWriterClaim}=require('../functions/routineJobStore');
  const now=Date.parse('2026-12-25T05:31:00Z');
  const job={id:'tweets-draft-replenishment',status:'active',revision:81};
  const run={id:'tweets-draft-replenishment--20261225--1430',jobId:job.id,
    agent:'chatgpt-routine-worker',runnerId:'chatgpt-scheduled-routine-jobs',
    status:'running',jobRevision:81,startedAt:new Date(now-1000).toISOString()};
  assert.equal(isScheduledTweetsWriter(run.agent,run.runnerId),true);
  assert.equal(isTweetsWriterClaim(run,job,now),true);
  const relay={...run,agent:'github-actions-writer',runnerId:'tweets-buzz-harness-relay'};
  assert.equal(isScheduledTweetsWriter(relay.agent,relay.runnerId),false);
  assert.equal(isTweetsWriterClaim(relay,job,now),false);
  assert.equal(isTweetsWriterClaim({...run,runnerId:relay.runnerId},job,now),false);
  assert.equal(isTweetsWriterClaim({...run,startedAt:new Date(now-300000).toISOString()},job,now),false);
});

