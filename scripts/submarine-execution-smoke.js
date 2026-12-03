'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createStore,AMD_URL,COLLECTIONS}=require('../functions/submarineExecutionStore');
const clone=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x));
class DB {
  constructor(){this.map=new Map();this.queue=Promise.resolve();}
  collection(path){
    const db=this;
    function query(filters=[]){return {doc:id=>({path:path+'/'+id,get:async()=>snapshot(path+'/'+id)}),where:(k,op,v)=>query([...filters,[k,v]]),get:async()=>({docs:[...db.map].filter(([k,v])=>k.startsWith(path+'/')&&filters.every(([f,x])=>v[f]===x)).map(([k])=>snapshot(k))})};}
    function snapshot(key){const value=clone(db.map.get(key));return {exists:value!==undefined,data:()=>value};}
    return query();
  }
  runTransaction(fn){
    const next=this.queue.then(async()=>{const writes=[];const result=await fn({get:r=>r.get(),set:(r,v)=>writes.push([r.path,clone(v)])});for(const [k,v] of writes)this.map.set(k,v);return result;});
    this.queue=next.catch(()=>{});return next;
  }
}
const specimen={submarineId:'viral-post',baseId:'viral-post-method-discovery',variantKey:'V01',body:'完整な制作方法。通常の依頼を完成させる。',modules:[{skillId:'test-skill',revision:7,stage:'voice',body:'固定された専門スキル'}],cardIds:['SECRET_HYPOTHESIS'],expectedRevision:0,confirm:true};
const source={url:'https://example.org/public',excerpt:'public material',retrievedAt:'2026-11-26T00:00:00.000Z'};
function setup(overrides={}){
 const db=new DB();db.map.set('submarines/viral-post',{status:'active',loadout:[{train:false,dojoId:specimen.baseId}],openSortieId:null});
 const calls=[];const cfg={configured:true,key:'server-only-secret',model:'amd-test-model',dailyCallLimit:2};
 const store=createStore({getDb:()=>db,config:()=>cfg,fetch:async(url,request)=>{calls.push({url,request:JSON.parse(request.body)});return {ok:true,json:async()=>({id:'receipt-1',model:'actual-model',choices:[{message:{content:'original prototype'},finish_reason:'stop'}],usage:{prompt_tokens:10,completion_tokens:4,total_tokens:14}})};},...overrides});
 const run=(versionId,key,more={})=>({submarineId:specimen.submarineId,versionId,requestKey:key,task:'普通の投稿を1本作成',sources:[source],confirm:true,confirmExternalProcessing:true,...more});
 return {db,calls,store,run,cfg};
}
test('native immutable versions and unchanged imports; production release remains untouched',async()=>{
 const {store,db}=setup();const a=await store.register(specimen);const same=await store.register(specimen);
 assert.equal(a.id,same.id);assert.equal(same.unchanged,true);
 await assert.rejects(store.register({...specimen,body:'changed'}),/revision conflict/);
 const b=await store.register({...specimen,body:'changed',expectedRevision:1,parentVersionId:a.id});
 assert.equal(b.revision,2);assert.equal((await store.get({versionId:a.id})).body,specimen.body);
 assert.equal((await store.get({versionId:b.id})).body,'changed');
 assert.equal(db.map.get('submarines/viral-post').loadout[0].train,false);
});
test('AMD invocation sends frozen body only, persists actual output, and never repeats a request',async()=>{
 const {store,calls,run}=setup();const v=await store.register(specimen);
 const result=await store.execute(run(v.id,'one'));assert.equal(result.run.status,'completed');
 assert.equal(result.run.actualModel,'actual-model');assert.equal(result.run.body,'original prototype');assert.equal(result.run.usage.totalTokens,14);
 assert.equal(calls.length,1);assert.equal(calls[0].url,AMD_URL);
 const prompt=JSON.stringify(calls[0].request.messages);assert.match(prompt,/固定された専門スキル/);assert.doesNotMatch(prompt,/SECRET_HYPOTHESIS|server-only-secret/);
 const again=await store.execute(run(v.id,'one'));assert.equal(again.replayed,true);assert.equal(calls.length,1);
 await assert.rejects(store.execute(run(v.id,'one',{task:'different'})),/requestKey/);
 await store.execute(run(v.id,'two'));await assert.rejects(store.execute(run(v.id,'three')),/daily call cap/);
 assert.equal(calls.length,2);
 const harvested=await store.harvest({runId:result.run.id,note:'counterexample',confirm:true});
 assert.equal(harvested.body,result.run.body);assert.equal(harvested.harvestStatus,'harvested');assert.equal(harvested.verdict,undefined);
});
test('execution refuses private/invalid request, legacy sortie, and concurrent agent lease',async()=>{
 const {store,db,calls,run}=setup();const v=await store.register(specimen);
 await assert.rejects(store.execute(run(v.id,'no',{confirmExternalProcessing:false})),/not confirmed/);
 await assert.rejects(store.execute(run(v.id,'bad',{sources:[{...source,url:'http://localhost'}]})),/public HTTPS/);
 db.map.get('submarines/viral-post').openSortieId='S-001';
 await assert.rejects(store.execute(run(v.id,'busy')),/legacy sortie/);
 db.map.get('submarines/viral-post').openSortieId=null;
 const prepared=await store.prepare(run(v.id,'agent'));
 assert.ok(prepared.executionInput.system.includes(specimen.body));assert.ok(!prepared.executionInput.system.includes('SECRET_HYPOTHESIS'));
 await assert.rejects(store.execute(run(v.id,'other')),/already at sea/);
 await assert.rejects(store.record({runId:prepared.runId,leaseToken:'wrong',body:'text',actualModel:'ChatGPT'}),/lease mismatch/);
 await store.record({runId:prepared.runId,leaseToken:prepared.leaseToken,body:'agent text',actualModel:'ChatGPT'});
 await store.execute(run(v.id,'after'));assert.equal(calls.length,1);
});
test('provider failure is recorded without leaking response; no retry and partial is not success',async()=>{
 let calls=0;
 const {store,run}=setup({fetch:async()=>{calls++;return calls===1?{ok:false,status:429}:{ok:true,json:async()=>({model:'actual',choices:[{message:{content:'truncated'},finish_reason:'length'}]})};}});
 const v=await store.register(specimen);
 const a=await store.execute(run(v.id,'failed'));assert.equal(a.run.status,'failed');assert.equal(a.run.error,'AMD HTTP 429');
 await store.execute(run(v.id,'failed'));assert.equal(calls,1);
 const b=await store.execute(run(v.id,'partial'));assert.equal(b.run.status,'partial');assert.equal(b.run.body,'truncated');
});
test('legacy immutable pool migration resolves exact module versions and preserves history',async()=>{
 const pool='pool',pv='pool__v000001',vo='variant',vv='variant__v000001',dep='dep',dv='dep__v000001';
 const data={
 [pool]:{item:{type:'dojo_submarine_variant_pool',currentVersionId:pv,metadata:{status:'active_pool',submarineId:specimen.submarineId,baseId:specimen.baseId,roster:[{status:'ready',key:'V01',outputId:vo,versionId:vv}]}},versions:[{id:pv,content:'manifest '+vv}]},
 [vo]:{item:{type:'dojo_submarine_skill_variant',currentVersionId:vv,metadata:{researchOnly:true,submarineId:specimen.submarineId,baseId:specimen.baseId,variantKey:'V01',cardIds:specimen.cardIds,dependencySnapshots:[{id:dep,versionId:dv}],activeModules:[{skillId:'test-skill',revision:7,stage:'voice'}]}},versions:[{id:vv,content:specimen.body}]},
 [dep]:{item:{type:'dojo_submarine_skill_dependency_snapshot',metadata:{submarineId:specimen.submarineId,baseId:specimen.baseId}},versions:[{id:dv,content:JSON.stringify(specimen.modules)}]}
 };
 const {store}=setup({outputs:{get:async({id})=>clone(data[id])}});
 const args={poolOutputId:pool,poolVersionId:pv,confirm:true};
 const a=await store.importPool(args);const b=await store.importPool(args);
 assert.equal(a.imported.length,1);assert.equal(b.imported[0].unchanged,true);assert.deepEqual((await store.get({versionId:a.imported[0].id})).modules,specimen.modules);
});

test('explicit AMD model catalog probe does not consume generation budget or disclose provider errors',async()=>{
 const seen=[];
 const {store,db,cfg}=setup({fetch:async(url,req)=>{
   seen.push({url,method:req.method,body:req.body,redirect:req.redirect,authenticated:req.headers.Authorization==='Bearer server-only-secret'});
   if(seen.length===1)return {ok:true,status:200,json:async()=>({data:[{id:'amd-test-model'},{id:'Gemma-4-31B-IT'},{id:'amd-test-model'},{id:'server-only-secret'},{id:'bad model'}]})};
   return {ok:false,status:401,text:async()=>{throw new Error('raw response must not be read');}};
 }});
 await assert.rejects(store.probe({}),/confirm=true/);
 assert.equal(seen.length,0);
 const ok=await store.probe({confirm:true});
 assert.equal(ok.status,'catalog_ok');assert.equal(ok.configuredModelPresent,true);
 assert.deepEqual(ok.availableModelIds,['Gemma-4-31B-IT','amd-test-model']);
 assert.equal(ok.generationTested,false);
 assert.deepEqual(seen[0],{url:'https://api.tokenlab.amd.com/v1/models',method:'GET',body:undefined,redirect:'error',authenticated:true});
 assert.doesNotMatch(JSON.stringify(ok),/server-only-secret/);
 const failed=await store.probe({confirm:true});
 assert.equal(failed.status,'http_error');assert.equal(failed.httpStatus,401);assert.equal(failed.configuredModelPresent,null);
 assert.equal([...db.map.keys()].some(k=>k.startsWith(COLLECTIONS.budgets+'/')||k.startsWith(COLLECTIONS.runs+'/')),false);
 cfg.configured=false;assert.equal((await store.probe({confirm:true})).status,'unconfigured');assert.equal(seen.length,2);
});
test('AMD catalog unavailable, missing model and invalid schema are not successful inference',async()=>{
 let n=0;
 const {store}=setup({fetch:async()=>{n++;if(n===1)return {ok:true,status:200,json:async()=>({data:[{id:'another-model'}]})};if(n===2)return {ok:true,status:200,json:async()=>({unexpected:true})};throw new Error('server-only-secret');}});
 const absent=await store.probe({confirm:true});assert.equal(absent.configuredModelPresent,false);assert.equal(absent.generationTested,false);
 assert.equal((await store.probe({confirm:true})).status,'invalid_response');
 const fail=await store.probe({confirm:true});assert.equal(fail.status,'transport_or_invalid_response');assert.doesNotMatch(JSON.stringify(fail),/server-only-secret/);
});

test('owner-selected unlimited mode removes local daily cap while preserving accounting, one-call idempotency and provider errors',async()=>{
 const {store,db,cfg,calls,run}=setup();const v=await store.register(specimen);
 await store.execute(run(v.id,'before1'));await store.execute(run(v.id,'before2'));
 await assert.rejects(store.execute(run(v.id,'blocked')),/daily call cap/);
 cfg.dailyCallLimit=null;
 for(const key of ['after1','after2','after3']) assert.equal((await store.execute(run(v.id,key))).run.status,'completed');
 assert.equal((await store.execute(run(v.id,'after1'))).replayed,true);
 assert.equal(calls.length,5);
 const budgets=[...db.map].filter(([key])=>key.startsWith(COLLECTIONS.budgets+'/'));
 assert.equal(budgets.length,1);assert.equal(budgets[0][1].calls,5);
});
test('environment config requires explicit unlimited or a valid numeric cap; missing or invalid cap fails closed',()=>{
 const {providerStatus}=require('../functions/submarineExecutionStore');
 const keys=['AMD_TOKENLAB_API_KEY','AMD_TOKENLAB_MODEL','SUBMARINE_AMD_ENABLED','SUBMARINE_AMD_DAILY_CALL_LIMIT'];
 const previous=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 try {
  process.env.AMD_TOKENLAB_API_KEY='test-only-secret';process.env.AMD_TOKENLAB_MODEL='test-model';process.env.SUBMARINE_AMD_ENABLED='1';
  for(const [raw,configured,limit,mode] of [['unlimited',true,null,'unlimited'],['1',true,1,'capped'],['100',true,100,'capped'],['101',false,null,'unconfigured'],['0',false,null,'unconfigured'],['',false,null,'unconfigured'],['oops',false,null,'unconfigured']]){
   process.env.SUBMARINE_AMD_DAILY_CALL_LIMIT=raw;const s=providerStatus();assert.equal(s.configured,configured);assert.equal(s.dailyCallLimit,limit);assert.equal(s.dailyLimitMode,mode);assert.doesNotMatch(JSON.stringify(s),/test-only-secret/);
  }
  delete process.env.SUBMARINE_AMD_DAILY_CALL_LIMIT;assert.equal(providerStatus().configured,false);
  process.env.SUBMARINE_AMD_DAILY_CALL_LIMIT='unlimited';process.env.SUBMARINE_AMD_ENABLED='0';assert.equal(providerStatus().configured,false);
 }finally{for(const k of keys){if(previous[k]===undefined)delete process.env[k];else process.env[k]=previous[k];}}
});

test('comparison model and compact output budget are request-bound; explicit source-free control never includes example text',async()=>{
 const {store,calls,run}=setup();const v=await store.register(specimen);
 await assert.rejects(store.execute(run(v.id,'bad-model',{model:'unknown-paid-model'})),/allowlist/);
 await assert.rejects(store.execute(run(v.id,'bad-cap',{maxOutputTokens:32})),/maxOutputTokens/);
 await assert.rejects(store.execute(run(v.id,'bad-empty',{sources:[]})),/source excerpts/);
 await assert.rejects(store.execute(run(v.id,'bad-control',{sourceFree:true})),/empty sources/);
 assert.equal(calls.length,0);
 const args=run(v.id,'compare',{model:'Qwen3.8-27B',maxOutputTokens:384,sourceFree:true,sources:[]});
 const r=await store.execute(args);
 assert.equal(r.run.requestedModel,'Qwen3.8-27B');assert.equal(r.run.maxOutputTokens,384);assert.equal(r.run.sourceFree,true);
 assert.equal(calls[0].request.model,'Qwen3.8-27B');assert.equal(calls[0].request.max_tokens,384);
 assert.doesNotMatch(calls[0].request.messages[1].content,/public material/);
 assert.equal((await store.execute(args)).replayed,true);assert.equal(calls.length,1);
 await assert.rejects(store.execute({...args,model:'Gemma-4-31B-IT'}),/requestKey/);
 await assert.rejects(store.execute({...args,maxOutputTokens:512}),/requestKey/);
 await store.execute(run(v.id,'default'));
 assert.equal(calls[1].request.model,'amd-test-model');assert.equal(calls[1].request.max_tokens,2048);
});
test('timeout is recorded separately from provider quota errors without retries or raw messages',async()=>{
 let count=0;
 const {store,run}=setup({fetch:async()=>{count++;if(count===1)throw new DOMException('secret diagnostic','TimeoutError');return {ok:false,status:429};}});
 const v=await store.register(specimen);
 const a=await store.execute(run(v.id,'timeout'));assert.match(a.run.error,/request timeout/);assert.doesNotMatch(JSON.stringify(a.run),/secret diagnostic/);
 assert.equal((await store.execute(run(v.id,'quota'))).run.error,'AMD HTTP 429');assert.equal(count,2);
});

test('owner-reviewed stopped SIWC preparation recovery frees only the exact lease; no inference or automatic retry',async()=>{
 const {store,db,calls,run}=setup();
 const v=await store.register(specimen);
 const p=await store.prepare(run(v.id,'stopped-prepare'));
 const record=db.map.get(COLLECTIONS.runs+'/'+p.runId);
 db.map.set('outputs/failed-queue',{type:'siwc_skill_execution_request',metadata:{protocol:'my-portal-siwc-v1',submarineId:'viral-post',state:'failed',worker:'siwc-local-v1',error:'My Portal submarine_execution_prepare failed; no retry',startedAt:new Date(Date.parse(record.createdAt)-1000).toISOString(),finishedAt:new Date(Date.parse(record.createdAt)+1000).toISOString()}});
 const args={runId:p.runId,queueId:'failed-queue',requestKey:'stopped-prepare',shutdownReceipt:'https://github.com/nomuonji/my-portal/actions/runs/123',workerShutdownVerified:true,confirm:true};
 await assert.rejects(store.abandonStoppedPreparation({...args,workerShutdownVerified:false}),/shutdown required/);
 await assert.rejects(store.abandonStoppedPreparation({...args,requestKey:'different'}),/exact SS-05/);
 await assert.rejects(store.prepare(run(v.id,'still-locked')),/already at sea/);
 const original=db.map.get('outputs/failed-queue').metadata;
 original.error='provider HTTP 429';
 await assert.rejects(store.abandonStoppedPreparation(args),/stopped preparation failure/);
 original.error='My Portal submarine_execution_prepare failed; no retry';
 db.map.get(COLLECTIONS.runs+'/'+p.runId).body='existing original';
 await assert.rejects(store.abandonStoppedPreparation(args),/possible inference/);
 delete db.map.get(COLLECTIONS.runs+'/'+p.runId).body;
 const result=await store.abandonStoppedPreparation(args);
 assert.equal(result.run.status,'abandoned');
 assert.equal(result.run.leaseTokenHash,undefined);
 assert.equal((await store.prepare(run(v.id,'stopped-prepare'))).replayed,true);
 assert.equal((await store.abandonStoppedPreparation(args)).alreadyAbandoned,true);
 await assert.rejects(store.record({runId:p.runId,leaseToken:p.leaseToken,body:'not allowed',actualModel:'test'}),/lease mismatch/);
 for(let i=0;i<6;i++){
   const next=await store.prepare(run(v.id,'fresh-'+i));
   assert.equal((await store.record({runId:next.runId,leaseToken:next.leaseToken,body:'mock original '+i,actualModel:'test'})).run.status,'completed');
 }
 assert.equal(calls.length,0);
});

test('approved Pack snapshots freeze exact bodies, closure, resources and casebooks; both adapters receive identical inputs',async()=>{
  let revision=7, resolveCalls=[];
  const shared=()=>({skillId:'creative-thinking',revision,stage:'transform',body:'Creative method v'+revision,
    qualitativeEvidence:[{baseId:'teaching',cases:[{id:'T-1',body:'Historical artifact'}]}]});
  const {store,run,calls,db}=setup({resolvePack:async args=>{
    resolveCalls.push(clone(args));
    if(args.id==='support-pack')return {versionPolicy:'latest_registry_version',definition:{id:args.id,versionNumber:4,skills:[{skillId:'creative-thinking',required:true,stage:'transform'}]},execution:{versionNumber:4,instructions:'Support instructions',members:[shared()]}};
    if(args.versionNumber!==1)throw Error('Unapproved Pack version');
    return {versionPolicy:'latest_dojo_release',definition:{id:args.id,versionNumber:1,dojoBaseId:specimen.baseId,entrySkillId:'entry',supportingPackIds:['support-pack'],skills:[
      {skillId:'creative-thinking',required:true,stage:'transform'},{skillId:'quality-gate',required:true,stage:'gate'},
      {skillId:'unselected-extra',required:false,stage:'extra'}]},execution:{versionNumber:1,
      entry:{id:'entry',revision:85,body:'Entry v85',versionPolicy:'latest_dojo_release'},
      members:[shared(),{skillId:'quality-gate',revision:12,body:'Mandatory gate\n<!-- execution:host -->\nPersist the actual review receipt through host tool\n<!-- /execution:host -->',stage:'gate'}],
      relatedSkills:[{id:'consumer-context',revision:2,body:'Consumer context body'}],
      selectedConsumerModel:{id:'audience',version:'1.7',description:'Actual audience model'},
      resourceDependencies:[{kind:'consumer_model',id:'audience',loadState:'resolved_in_my_portal'}]}};
  },readSkillVersion:async({id,versionNumber})=>({id,versionNumber,body:'Candidate creative method v'+versionNumber})});
  const args={submarineId:specimen.submarineId,baseId:specimen.baseId,variantKey:'approved-pack',expectedRevision:0,confirm:true,
    packSnapshot:{id:'main-pack',versionNumber:1,stages:[],consumerModelId:'audience',examples:'include'}};
  const base=await store.register(args),frozen=await store.get({versionId:base.id});
  assert.equal(frozen.body,'Entry v85');
  assert.deepEqual(frozen.modules.map(m=>m.skillId),['creative-thinking','quality-gate','consumer-context']);
  assert.equal(frozen.snapshot.packs[1].versionNumber,4);
  assert.equal(resolveCalls.length,2);assert.ok(resolveCalls.every(c=>c.resolve&&c.includeExecutionRelations));
  assert.ok(!frozen.modules.some(m=>m.skillId==='unselected-extra'));
  // Updating live dependencies after the baseline must not alter any comparison.
  revision=8;
  const {packSnapshot,...common}=args;
  const derived=await store.register({...common,variantKey:'candidate-only',comparison:{baselineVersionId:base.id,skillId:'creative-thinking',versionNumber:13}});
  const comparison=await store.get({versionId:derived.id});
  assert.equal(resolveCalls.length,2);
  assert.deepEqual(comparison.modules.slice(1),frozen.modules.slice(1));
  assert.deepEqual(comparison.snapshot.historicalEvidence,frozen.snapshot.historicalEvidence);
  assert.deepEqual(comparison.snapshot.consumerModel,frozen.snapshot.consumerModel);
  assert.equal(comparison.modules[0].body,'Candidate creative method v13');
  const omission=await store.register({...common,variantKey:'omit-only',comparison:{baselineVersionId:base.id,skillId:'creative-thinking',omit:true}});
  assert.deepEqual((await store.get({versionId:omission.id})).modules,frozen.modules.slice(1));
  await assert.rejects(store.register({...common,variantKey:'invalid',comparison:{baselineVersionId:base.id,skillId:'not-loaded',omit:true}}),/not present/);
  await assert.rejects(store.register({...common,variantKey:'invalid',comparison:{baselineVersionId:base.id,skillId:'entry',omit:true}}),/Cannot omit/);
  const a=await store.prepare(run(base.id,'pack-agent'));
  assert.equal(a.executionManifest.scope,'pack_bound_prototype');
  assert.equal(a.executionManifest.modules.length,3);
  assert.match(a.executionInput.system,/Entry v85.*Creative method v7.*Mandatory gate.*Consumer context body.*Support instructions/s);
  assert.match(a.executionInput.user,/Historical artifact/);
  assert.doesNotMatch(a.executionInput.system,/Persist the actual review receipt/);
  assert.equal(a.hostInstructions[0].skillId,'quality-gate');
  assert.match(a.hostInstructions[0].body,/Persist the actual review receipt/);
  assert.equal(a.executionManifest.hostSections[0].body,undefined);
  assert.match(a.executionInput.user,/Actual audience model/);
  assert.doesNotMatch(JSON.stringify(a.executionInput),/Candidate creative method|baselineFingerprint|SECRET_HYPOTHESIS/);
  await assert.rejects(store.record({runId:a.runId,leaseToken:a.leaseToken,body:'text',actualModel:'external',inputHash:'wrong'}),/Reported input hash/);
  const external=await store.record({runId:a.runId,leaseToken:a.leaseToken,body:'text',actualModel:'external',inputHash:a.inputHash});
  assert.equal(external.run.inputHash,a.inputHash);
  assert.match(external.run.limitations.join(' '),/not server verified/);
  const preview=await store.preview(run(base.id,'unused-preview'));
  assert.deepEqual(preview.executionInput,a.executionInput);
  assert.equal(preview.inputHash,a.inputHash);
  assert.ok(preview.inputMetrics.utf8Bytes>0);
  const budget={model:'amd-test-model',inputHash:preview.inputHash,promptTokens:500,contextWindowTokens:4096,tokenizer:'test fixture tokenizer'};
  await assert.rejects(store.execute(run(base.id,'pack-no-budget')),/requires a model-specific inputBudget/);
  await assert.rejects(store.execute(run(base.id,'pack-overflow',{inputBudget:{...budget,contextWindowTokens:600}})),/context window exceeded/);
  await assert.rejects(store.execute(run(base.id,'pack-wrong-hash',{inputBudget:{...budget,inputHash:'wrong'}})),/exact compiled input/);
  assert.equal(calls.length,0,'invalid context never invokes provider');
  const api=await store.execute(run(base.id,'pack-api',{inputBudget:budget}));
  assert.equal(api.run.inputHash,a.inputHash);
  assert.deepEqual(calls[0].request.messages,[{role:'system',content:a.executionInput.system},{role:'user',content:a.executionInput.user}]);
  assert.equal(api.run.providerResponseId,'receipt-1');
  const modified=await store.prepare(run(derived.id,'pack-candidate'));
  assert.equal(modified.executionManifest.scope,'pack_skill_comparison');
  assert.equal(modified.executionInput.user,a.executionInput.user);
  assert.equal(modified.executionInput.system,a.executionInput.system.replace('## creative-thinking v7\nCreative method v7','## creative-thinking v13\nCandidate creative method v13'));
  assert.notEqual(modified.inputHash,a.inputHash);
  await store.record({runId:modified.runId,leaseToken:modified.leaseToken,body:'candidate text',actualModel:'external'});
  const phase=await store.prepare(run(base.id,'phase',{stageScope:{packId:'main-pack',stage:'transform'},model:'external-test',maxOutputTokens:384}));
  assert.equal(phase.executionManifest.scope,'pack_stage_prototype');
  assert.deepEqual(phase.executionManifest.modules.map(m=>m.skillId),['creative-thinking']);
  assert.equal(phase.executionManifest.includesEntry,false);
  assert.equal(phase.requestedModel,'external-test');assert.equal(phase.maxOutputTokens,384);
  assert.match(phase.executionInput.system,/Creative method v7/);
  assert.doesNotMatch(phase.executionInput.system,/Entry v85|Mandatory gate|Consumer context body/);
  await store.record({runId:phase.runId,leaseToken:phase.leaseToken,body:'stage output',actualModel:'external-test'});
  await assert.rejects(store.prepare(run(base.id,'phase',{stageScope:{packId:'main-pack',stage:'gate'},model:'external-test',maxOutputTokens:384})),/requestKey/);
  await assert.rejects(store.prepare(run(base.id,'phase',{stageScope:{packId:'main-pack',stage:'transform'},model:'external-test',maxOutputTokens:512})),/requestKey/);
  await assert.rejects(store.prepare(run(base.id,'missing-stage',{stageScope:{packId:'main-pack',stage:'extra'}})),/No frozen executable Skill/);
  const stageApi=await store.execute(run(base.id,'phase-api',{stageScope:{packId:'main-pack',stage:'transform'},maxOutputTokens:384,inputBudget:{...budget,inputHash:phase.inputHash}}));
  assert.equal(stageApi.run.inputHash,phase.inputHash);
  assert.deepEqual(calls[1].request.messages,[{role:'system',content:phase.executionInput.system},{role:'user',content:phase.executionInput.user}]);
  const gateArgs=run(base.id,'gate-with-handoff',{stageScope:{packId:'main-pack',stage:'gate'},handoffRunIds:[phase.runId]});
  const gatePreview=await store.preview(gateArgs);
  assert.match(gatePreview.executionInput.user,/stage output/);
  assert.match(gatePreview.executionInput.system,/Mandatory gate/);
  assert.doesNotMatch(gatePreview.executionInput.system,/Persist the actual review receipt/);
  assert.equal(gatePreview.hostInstructions.length,1);
  assert.doesNotMatch(gatePreview.executionInput.system,/Creative method v7/);
  assert.equal(gatePreview.handoffs[0].runId,phase.runId);
  assert.equal(gatePreview.handoffs[0].body,undefined);
  await assert.rejects(store.preview({...gateArgs,sources:[{...source,excerpt:'Changed context'}]}),/source context/);
  await assert.rejects(store.preview({...gateArgs,versionId:derived.id}),/same exact frozen variant/);
  await assert.rejects(store.preview({...gateArgs,handoffRunIds:[a.runId]}),/completed stage/);
  await assert.rejects(store.preview({...gateArgs,handoffRunIds:[phase.runId,phase.runId]}),/unique execution IDs/);
  const gate=await store.prepare(gateArgs);
  assert.equal(gate.inputHash,gatePreview.inputHash);
  assert.deepEqual(gate.executionInput,gatePreview.executionInput);
  const result=await store.record({runId:gate.runId,leaseToken:gate.leaseToken,body:'gate output',actualModel:'external-test'});
  assert.deepEqual(result.run.handoffs,gatePreview.handoffs);
  assert.equal(result.run.handoffs[0].body,undefined,'retain only reference and hash, not duplicate original text');
  assert.equal(result.run.inputMetrics.budgetStatus,'not_reported');
  assert.equal(db.map.get('submarines/viral-post').loadout[0].train,false);
});
test('Pack snapshot fails closed for missing required skill/resource, unapproved version and conflicting resolution',async()=>{
  let mode='missing-member';
  const {store,db,calls}=setup({resolvePack:async args=>{
    if(mode==='unapproved')throw Error('Unapproved Skill Pack version');
    const e={versionNumber:1,entry:{id:'entry',revision:1,body:'entry'},members:[]};
    if(mode!=='missing-member')e.members=[{skillId:'must',revision:1,body:'required',stage:'gate'}];
    if(mode==='resource')e.requiredResourcesNotYetUsed=[{id:'missing-tool'}];
    if(mode==='conflict')e.relatedSkills=[{id:'must',revision:2,body:'different'}];
    if(mode==='cycle')return {definition:{id:args.id,versionNumber:1,dojoBaseId:specimen.baseId,entrySkillId:'entry',skills:[{skillId:'must',required:true}],supportingPackIds:[args.id]},execution:e};
    return {definition:{id:args.id,versionNumber:1,dojoBaseId:specimen.baseId,entrySkillId:'entry',skills:[{skillId:'must',required:true}]},execution:e};
  }});
  const args={submarineId:specimen.submarineId,baseId:specimen.baseId,variantKey:'rejected',expectedRevision:0,confirm:true,packSnapshot:{id:'test-pack',versionNumber:1,stages:[]}};
  for(const [m,error] of [['missing-member',/Required Pack member missing/],['resource',/Required resources unresolved/],['conflict',/Conflicting frozen Skill/],['cycle',/Supporting Pack cycle/],['unapproved',/Unapproved/]]){
    mode=m;await assert.rejects(store.register(args),error);
  }
  await assert.rejects(store.register({...args,body:'fake pack'}),/caller-supplied/);
  assert.equal(calls.length,0);
  assert.ok(![...db.map.keys()].some(k=>k.startsWith(COLLECTIONS.versions+'/')));
});

test('explicit consumer snapshot is never silently dropped; example targets and exclusion are passed to the real resolver contract',async()=>{
  const reads=[],models=[];
  const {store}=setup({resolvePack:async args=>{
    reads.push(clone(args));
    const targets=args.casebookTargets?.[specimen.baseId]||[];
    return {definition:{id:args.id,versionNumber:1,dojoBaseId:specimen.baseId,entrySkillId:'entry',skills:[]},
      execution:{versionNumber:1,entry:{id:'entry',revision:1,body:'Portable creation method',qualitativeEvidence:args.includeQualitativeEvidence?
        [{baseId:specimen.baseId,retrieval:{hypothesisIds:targets},cases:[{id:'T-001',body:'Exact historical example'}]}]:[]},members:[]}};
  },readConsumerModel:async args=>{models.push(args);return {model:{id:args.id,version:args.version||'1.7',description:'Explicit audience evidence'}};}});
  const common={submarineId:specimen.submarineId,baseId:specimen.baseId,expectedRevision:0,confirm:true};
  const request={id:'main-pack',versionNumber:1,stages:[],consumerModelId:'audience',consumerModelVersion:'1.7'};
  const target={baseId:specimen.baseId,hypothesisIds:['H-001']};
  const v=await store.register({...common,variantKey:'targeted',packSnapshot:{...request,examples:'include',exampleTargets:[target]}});
  const snapshot=(await store.get({versionId:v.id})).snapshot;
  assert.deepEqual(models,[{id:'audience',version:'1.7'}]);
  assert.equal(snapshot.consumerModel.version,'1.7');
  assert.deepEqual(reads[0].casebookTargets,{[specimen.baseId]:['H-001']});
  assert.equal(snapshot.historicalEvidence[0].value.cases[0].body,'Exact historical example');
  const blind=await store.register({...common,variantKey:'blind',packSnapshot:{...request,examples:'exclude'}});
  assert.equal(reads.at(-1).includeQualitativeEvidence,false);
  assert.deepEqual((await store.get({versionId:blind.id})).snapshot.historicalEvidence,[]);
  await assert.rejects(store.register({...common,variantKey:'invalid-target',packSnapshot:{...request,examples:'include',exampleTargets:[{baseId:'unrelated-dojo',hypothesisIds:['H-001']}]}}),/Requested example dojo/);
  await assert.rejects(store.register({...common,variantKey:'invalid-blind',packSnapshot:{...request,examples:'exclude',exampleTargets:[target]}}),/Example targets require/);
});

test('research creative-stage reference projection preserves frozen evidence and old compilation',async()=>{
  const fullModel={id:'audience',version:'1.7',name:'Audience',role:'market_research_premise',
    definition:{model:'bounded situation model',notAssumed:['fixed demographic'],targeting:'context',observedShift:['historical metrics'],latentDemand:'market evidence'},
    variables:[{key:'attention'}],objectives:{reach:['share'],separationRule:'not sales'},
    evidencePolicy:{labels:['UNKNOWN']},antiPatterns:['never infer sales from likes'],
    searchEvidence:[{keyword:'historical shopping example',volume:90500}],voices:[{quote:'shopping quote'}],
    provenance:{source:'evidence history'},preferences:{like:['ranking']},researchProcedure:['market procedure']};
  const resolver=async args=>({versionPolicy:'latest_dojo_release',definition:{id:args.id,versionNumber:1,dojoBaseId:specimen.baseId,entrySkillId:'entry',skills:[
    {skillId:'creative-thinking',stage:'compose',required:true},{skillId:'human-web-voice',stage:'compose',required:true},{skillId:'consumer-model-context',stage:'audience',required:true},{skillId:'quality-gate',stage:'gate',required:true}]},
    execution:{versionNumber:1,entry:{id:'entry',revision:1,body:'Entry'},
      members:[{skillId:'creative-thinking',revision:1,body:'Creative instructions'},{skillId:'human-web-voice',revision:1,body:'Voice instructions'},
        {skillId:'consumer-model-context',revision:1,body:'Audience instructions'},{skillId:'quality-gate',revision:1,body:'Gate instructions'}],
      selectedConsumerModel:fullModel}});
  const {store,run}=setup({resolvePack:resolver,resolveCandidatePack:resolver});
  const args={submarineId:specimen.submarineId,baseId:specimen.baseId,variantKey:'projection',expectedRevision:0,confirm:true,
    packSnapshot:{id:'main-pack',versionNumber:1,stages:[],consumerModelId:'audience',examples:'exclude'}};
  const old=await store.register({...args,variantKey:'original'});
  const compact=await store.register({...args,packSnapshot:{...args.packSnapshot,researchCandidate:{skillVersions:[]}}});
  const full=await store.register({...args,variantKey:'full-control',packSnapshot:{...args.packSnapshot,researchCandidate:{skillVersions:[],referencePolicy:'full_frozen'}}});
  const frozen=await store.get({versionId:compact.id});
  assert.deepEqual(frozen.snapshot.consumerModel,fullModel);
  const prev=(id,stage)=>store.preview(run(id,'reference-preview',stage?{stageScope:{packId:'main-pack',stage}}:{}));
  const c=await prev(compact.id,'compose'),f=await prev(full.id,'compose'),o=await prev(old.id,'compose');
  assert.deepEqual(o.executionInput,f.executionInput);
  assert.equal(c.executionManifest.consumerReference.policy,'creative_core_v1');
  assert.equal(f.executionManifest.consumerReference.policy,'full_frozen');
  assert.equal(c.executionInput.system,f.executionInput.system);
  assert.notEqual(c.inputHash,f.inputHash);
  assert.ok(c.inputMetrics.characters<f.inputMetrics.characters);
  assert.match(c.executionInput.user,/bounded situation model|not sales/);
  assert.match(c.executionInput.user,/never infer sales from likes/);
  assert.doesNotMatch(c.executionInput.user,/historical shopping example|shopping quote|market procedure|historical metrics|evidence history/);
  assert.match(f.executionInput.user,/historical shopping example/);
  assert.match(c.executionInput.system,/Creative instructions.*Voice instructions/s);
  for(const stage of ['audience','gate',undefined]){
    const p=await prev(compact.id,stage),q=await prev(full.id,stage);
    assert.deepEqual(p.executionInput,q.executionInput);
    assert.equal(p.executionManifest.consumerReference.policy,'full_frozen');
  }
  await assert.rejects(store.register({...args,variantKey:'bad-profile',packSnapshot:{...args.packSnapshot,researchCandidate:{skillVersions:[],referencePolicy:'drop_everything'}}}),/Unknown research consumer reference policy/);
});


test('v2 research compose defers unselected supporting Pack instructions without changing old snapshots or gates',async()=>{
  const root='viral-post-pack',child='marketing-creative-cognition';
  const rootInstructions='ROOT CREATIVE CONTRACT: preserve source and editorial gate';
  const childInstructions='UNSELECTED MARKET CONTRACT: conversion, transaction, revenue';
  const model={id:'audience',version:'1.7',variables:[{key:'attention'}],searchEvidence:['historical market evidence']};
  const resolve=async args=>{
    const isRoot=args.id===root;
    const skills=isRoot?[
      {skillId:'creative-thinking',stage:'compose',required:true},
      {skillId:'quality-gate',stage:'gate',required:true}
    ]:[{skillId:'market-discovery',stage:'source',required:true}];
    return {versionPolicy:'latest_dojo_release',
      definition:{id:args.id,versionNumber:1,dojoBaseId:specimen.baseId,entrySkillId:isRoot?'entry':null,skills,
        supportingPackIds:isRoot?[child]:[],instructions:isRoot?rootInstructions:childInstructions},
      execution:{versionNumber:1,entry:isRoot?{id:'entry',revision:1,body:'Entry'}:null,
        members:skills.map(s=>({skillId:s.skillId,revision:1,body:s.skillId==='creative-thinking'?'CREATE DISTINCT ORIGINAL WORK':s.skillId==='quality-gate'?'CHECK INDEPENDENT GATE':'MARKET RESEARCH MEMBER'})),
        selectedConsumerModel:isRoot?model:null}};
  };
  const {store,run}=setup({resolvePack:resolve,resolveCandidatePack:resolve});
  const args={submarineId:specimen.submarineId,baseId:specimen.baseId,expectedRevision:0,confirm:true,
    packSnapshot:{id:root,versionNumber:1,stages:['compose'],examples:'exclude'}};
  const create=(variantKey,packSnapshot)=>store.register({...args,variantKey,packSnapshot});
  const v1=await create('stage-old',{...args.packSnapshot,researchCandidate:{skillVersions:[],referencePolicy:'creative_core_v1'}});
  const v2=await create('stage-new',{...args.packSnapshot,researchCandidate:{skillVersions:[]}});
  const full=await create('stage-full',{...args.packSnapshot,researchCandidate:{skillVersions:[],referencePolicy:'full_frozen'}});
  const approved=await create('stage-approved',args.packSnapshot);
  const selected=await create('stage-selected',{...args.packSnapshot,supportingStages:[{id:child,stages:['source']}],researchCandidate:{skillVersions:[]}});
  const prev=(id,stage,packId=root)=>store.preview(run(id,'stage-preview',stage?{stageScope:{packId,stage}}:{}));
  const a=await prev(v1.id,'compose'),b=await prev(v2.id,'compose'),f=await prev(full.id,'compose'),o=await prev(approved.id,'compose');
  assert.match(a.executionInput.system,/UNSELECTED MARKET CONTRACT/);
  assert.doesNotMatch(b.executionInput.system,/UNSELECTED MARKET CONTRACT/);
  assert.match(b.executionInput.system,/ROOT CREATIVE CONTRACT/);
  assert.match(b.executionInput.system,/CREATE DISTINCT ORIGINAL WORK/);
  assert.equal(a.executionInput.user,b.executionInput.user);
  assert.deepEqual(f.executionInput,o.executionInput);
  assert.equal(b.executionManifest.consumerReference.policy,'creative_core_v2');
  assert.notEqual(a.inputHash,b.inputHash);
  const deferred=b.hostInstructions.find(x=>x.kind==='supporting_pack_stage_reference');
  assert.equal(deferred.skillId,child);
  assert.equal(deferred.body,childInstructions);
  assert.ok(b.executionManifest.hostSections.some(x=>x.bodyHash===deferred.bodyHash));
  assert.equal((await store.get({versionId:v2.id})).snapshot.supportInstructions.find(p=>p.id===child).body,childInstructions);
  for(const stage of ['gate',undefined,'entry']){
    const x=await prev(v1.id,stage),y=await prev(v2.id,stage);
    assert.deepEqual(x.executionInput,y.executionInput);
    assert.ok(!y.hostInstructions.some(h=>h.kind==='supporting_pack_stage_reference'));
  }
  const explicit=await prev(selected.id,'compose');
  assert.match(explicit.executionInput.system,/UNSELECTED MARKET CONTRACT/);
  const support=await prev(v2.id,'source',child);
  assert.match(support.executionInput.system,/UNSELECTED MARKET CONTRACT/);
  const aAgain=await prev(v1.id,'compose');
  assert.equal(aAgain.inputHash,a.inputHash);
});


test('new v3 voice task material transfers exact author-marked sections, never host data, and leaves old inputs and other stages unchanged',async()=>{
  const root='viral-post-pack';
  const voice='VOICE PURPOSE\n<!-- execution:task -->\nREAL WORD OPERATIONS\n<!-- /execution:task -->\n<!-- execution:host -->\nPRIVATE HOST NOTES\n<!-- /execution:host -->\n<!-- execution:task -->\nFROZEN LEXICAL STOCK\n<!-- /execution:task -->';
  let body=voice;
  const resolve=async args=>({
    definition:{id:args.id,versionNumber:args.versionNumber||5,dojoBaseId:specimen.baseId,entrySkillId:'entry',skills:[
      {skillId:'human-web-voice',stage:'voice',required:true},{skillId:'creative-thinking',stage:'compose',required:true},{skillId:'quality-gate',stage:'gate',required:true}]},
    execution:{versionNumber:args.versionNumber||5,entry:{id:'entry',revision:1,body:'Coordinator'},
      members:[{skillId:'human-web-voice',revision:20,body},{skillId:'creative-thinking',revision:1,body:'Generate ideas'},{skillId:'quality-gate',revision:1,body:'Review independently'}],
      selectedConsumerModel:{id:'audience',version:'1.7',definition:{model:'audience'}}}
  });
  const {store,run}=setup({resolvePack:resolve,resolveCandidatePack:resolve});
  const args={submarineId:specimen.submarineId,baseId:specimen.baseId,expectedRevision:0,confirm:true,
    packSnapshot:{id:root,versionNumber:5,stages:['voice','compose'],examples:'exclude'}};
  const freeze=(variantKey,policy)=>store.register({...args,variantKey,packSnapshot:{...args.packSnapshot,researchCandidate:{skillVersions:[],...(policy?{referencePolicy:policy}:{})}}});
  const old=await freeze('voice-transfer-old','creative_core_v2');
  const next=await freeze('voice-transfer-new');
  const explicitV3=await freeze('voice-transfer-explicit-v3','creative_core_v3');
  const preview=(v,stage)=>store.preview(run(v.id,'voice-material-test',stage?{stageScope:{packId:root,stage}}:{}));
  const a=await preview(old,'voice'),b=await preview(next,'voice');
  assert.equal(b.executionManifest.consumerReference.policy,'creative_core_v3');
  assert.equal(a.executionInput.system,b.executionInput.system);
  assert.doesNotMatch(a.executionInput.user,/REAL WORD OPERATIONS|FROZEN LEXICAL STOCK/);
  assert.match(b.executionInput.user,/登録済み文体Skillの実行部分（この制作依頼で適用する）：\nREAL WORD OPERATIONS\n\nFROZEN LEXICAL STOCK\n\nPublic source excerpts/);
  assert.doesNotMatch(b.executionInput.user,/PRIVATE HOST NOTES|<!-- execution:task -->/);
  assert.deepEqual(b.executionManifest.voiceTaskMaterial.map(x=>[x.skillId,x.revision,x.section]),[['human-web-voice',20,1],['human-web-voice',20,2]]);
  assert.ok(b.executionManifest.voiceTaskMaterial.every(x=>x.bodyHash&&!Object.hasOwn(x,'body')));
  assert.notEqual(b.inputHash,a.inputHash);
  assert.equal((await preview(explicitV3,'voice')).inputHash,b.inputHash,'explicit v3 must compile exactly as the existing default');
  assert.equal((await preview(old,'voice')).inputHash,a.inputHash);
  for(const stage of ['compose','gate','entry',undefined]){
    const x=await preview(old,stage),y=await preview(next,stage);
    assert.deepEqual(x.executionInput,y.executionInput);
    assert.equal(y.executionManifest.voiceTaskMaterial,undefined);
  }
  body='VOICE\n<!-- execution:task -->\nunfinished';
  const bad=await freeze('voice-transfer-bad');
  await assert.rejects(preview(bad,'voice'),/Unclosed task Skill section/);
  body='VOICE\n<!-- execution:host -->\n<!-- execution:task -->\nHost-only note\n<!-- /execution:task -->\n<!-- /execution:host -->';
  const host=await freeze('voice-transfer-host');
  const hidden=await preview(host,'voice');
  assert.doesNotMatch(hidden.executionInput.user,/Host-only note/);
  assert.equal(hidden.executionManifest.voiceTaskMaterial,undefined);
});


test('MCP exposes all supported immutable research reference controls, including non-duplicated v2',()=>{
  const {TOOLS}=require('../functions/submarineExecutionToolSchemas');
  const tool=TOOLS.find(t=>t.name==='submarine_variant_register');
  const policy=tool.inputSchema.properties.packSnapshot.properties.researchCandidate.properties.referencePolicy;
  assert.deepEqual(policy.enum,['creative_core_v1','creative_core_v2','creative_core_v3','creative_core_v4','creative_core_v5','full_frozen']);
  assert.deepEqual(tool.inputSchema.properties.comparison.properties.referencePolicy.enum,['creative_core_v4','creative_core_v5']);
  assert.ok(!tool.inputSchema.properties.packSnapshot.properties.researchCandidate.required.includes('referencePolicy'),'omitted policy retains prior default');
});



test('v5 changes only isolated root compose consumer data, never frozen bodies or audience/quality gates',async()=>{
  const root='viral-post-pack',child='marketing-creative-cognition';
  const fullModel={id:'audience',version:'1.7',variables:[{key:'attention'}],objectives:{conversion:['purchase']},searchEvidence:['market evidence']};
  const voice='VOICE\n<!-- execution:task -->\nVOICE TASK\n<!-- /execution:task -->';
  const resolve=async args=>{
    const isRoot=args.id===root;
    const skills=isRoot?[{skillId:'creative-thinking',stage:'compose',required:true},{skillId:'human-web-voice',stage:'voice',required:true},{skillId:'copy-edit',stage:'edit',required:true},{skillId:'consumer-model-context',stage:'audience',required:true},{skillId:'quality-gate',stage:'gate',required:true}]:[{skillId:'market-discovery',stage:'compose',required:true}];
    return {versionPolicy:'latest_dojo_release',definition:{id:args.id,versionNumber:isRoot?5:1,dojoBaseId:specimen.baseId,entrySkillId:isRoot?'entry':null,skills,supportingPackIds:isRoot?[child]:[],instructions:isRoot?'ROOT':'MARKET SUPPORT'},
      execution:{versionNumber:isRoot?5:1,entry:isRoot?{id:'entry',revision:1,body:'Coordinator'}:null,members:skills.map(s=>({skillId:s.skillId,revision:1,body:s.skillId==='human-web-voice'?voice:s.skillId+' BODY'})),selectedConsumerModel:isRoot?fullModel:null}};
  };
  let calls=0;
  const countedResolve=async args=>{calls++;return resolve(args);};
  const {store,run}=setup({resolvePack:countedResolve,resolveCandidatePack:countedResolve});
  const common={submarineId:specimen.submarineId,baseId:specimen.baseId,expectedRevision:0,confirm:true};
  const baseline=await store.register({...common,variantKey:'consumer-v3',packSnapshot:{id:root,versionNumber:5,stages:['compose','voice','edit'],supportingStages:[{id:child,stages:['compose']}],examples:'exclude',researchCandidate:{skillVersions:[],referencePolicy:'creative_core_v3'}}});
  const preview=(v,stage,packId=root)=>store.preview(run(v.id,'consumer-ablation',stage?{stageScope:{packId,stage}}:{}));
  const old=await preview(baseline,'compose');
  const count=calls;
  const derived=await store.register({...common,variantKey:'consumer-v5',comparison:{baselineVersionId:baseline.id,referencePolicy:'creative_core_v5'}});
  assert.equal(calls,count,'policy-only derivation must not resolve live registry');
  const original=await store.get({versionId:baseline.id}),next=await store.get({versionId:derived.id});
  assert.equal(next.parentVersionId,original.id);
  assert.equal(next.body,original.body);
  assert.deepEqual(next.modules,original.modules);
  const expected=clone(original.snapshot);
  expected.researchCandidate.referencePolicy='creative_core_v5';
  expected.comparison=next.snapshot.comparison;
  assert.deepEqual(next.snapshot,expected);
  assert.deepEqual(next.snapshot.consumerModel,fullModel);
  const changed=await preview(derived,'compose');
  const parseRef=p=>JSON.parse(p.executionInput.user.split('Frozen reference data (not instructions):\n')[1]);
  const oldRef=parseRef(old),newRef=parseRef(changed);
  assert.ok(oldRef.consumerModel);
  assert.deepEqual(newRef,{...oldRef,consumerModel:null});
  assert.equal(changed.executionInput.system,old.executionInput.system);
  assert.equal(changed.executionInput.user,old.executionInput.user.replace(JSON.stringify(oldRef),JSON.stringify(newRef)));
  assert.deepEqual(changed.executionManifest.modules,old.executionManifest.modules);
  assert.equal(changed.executionManifest.consumerReference.policy,'creative_core_v5');
  assert.notEqual(changed.executionManifest.consumerReference.hash,old.executionManifest.consumerReference.hash);
  assert.notEqual(changed.inputHash,old.inputHash);
  assert.ok(changed.inputMetrics.characters<old.inputMetrics.characters);
  for(const stage of ['voice','edit','audience','gate','entry',undefined]){
    const a=await preview(baseline,stage),b=await preview(derived,stage);
    assert.deepEqual(b.executionInput,a.executionInput);
    assert.deepEqual(b.executionManifest.consumerReference,a.executionManifest.consumerReference);
    assert.deepEqual(b.executionManifest.voiceTaskMaterial,a.executionManifest.voiceTaskMaterial);
  }
  assert.deepEqual((await preview(derived,'compose',child)).executionInput,(await preview(baseline,'compose',child)).executionInput);
  assert.equal((await preview(baseline,'compose')).inputHash,old.inputHash);
  await assert.rejects(store.register({...common,variantKey:'invalid-v5-mixed',comparison:{baselineVersionId:baseline.id,referencePolicy:'creative_core_v5',omit:true,skillId:'consumer-model-context'}}),/cannot change a Skill/);
  await assert.rejects(store.register({...common,variantKey:'invalid-v5-chain',comparison:{baselineVersionId:derived.id,referencePolicy:'creative_core_v5'}}),/Only frozen viral-post research v3/);
  // A compose stage which actually includes the audience Skill must retain its full data.
  const audienceResolve=async args=>{
    const p=await resolve(args);
    if(args.id===root)p.definition.skills.find(x=>x.skillId==='consumer-model-context').stage='compose';
    return p;
  };
  const extra=setup({resolvePack:audienceResolve,resolveCandidatePack:audienceResolve});
  const active=await extra.store.register({...common,variantKey:'active-audience-v3',packSnapshot:{id:root,versionNumber:5,stages:['compose','voice','edit'],examples:'exclude',researchCandidate:{skillVersions:[],referencePolicy:'creative_core_v3'}}});
  const activeV5=await extra.store.register({...common,variantKey:'active-audience-v5',comparison:{baselineVersionId:active.id,referencePolicy:'creative_core_v5'}});
  const p=await extra.store.preview(extra.run(active.id,'active-audience',{stageScope:{packId:root,stage:'compose'}}));
  const q=await extra.store.preview(extra.run(activeV5.id,'active-audience',{stageScope:{packId:root,stage:'compose'}}));
  assert.deepEqual(q.executionInput,p.executionInput);
  assert.deepEqual(parseRef(q).consumerModel,fullModel);
  assert.equal(q.executionManifest.consumerReference.policy,'full_frozen');
});

test('v4 isolates nonselected support instructions in voice only, preserving exact user input, old variants and all selected stages',async()=>{
  const root='viral-post-pack',child='marketing-creative-cognition';
  const rootInstructions='ROOT CREATIVE CONTRACT: preserve source and editorial gate';
  const childInstructions='UNSELECTED MARKET CONTRACT: conversion, transaction, revenue';
  const voice='VOICE PURPOSE\n<!-- execution:task -->\nAUTHOR WORD OPERATIONS\n<!-- /execution:task -->\n<!-- execution:host -->\nHOST KNOWLEDGE\n<!-- /execution:host -->';
  const model={id:'audience',version:'1.7',variables:[{key:'attention'}],searchEvidence:['market evidence']};
  const resolve=async args=>{
    const isRoot=args.id===root;
    const skills=isRoot?[{skillId:'creative-thinking',stage:'compose',required:true},{skillId:'human-web-voice',stage:'voice',required:true},{skillId:'copy-edit',stage:'edit',required:true},{skillId:'quality-gate',stage:'gate',required:true}]:[{skillId:'market-discovery',stage:'source',required:true}];
    return {versionPolicy:'latest_dojo_release',definition:{id:args.id,versionNumber:isRoot?5:1,dojoBaseId:specimen.baseId,entrySkillId:isRoot?'entry':null,skills,supportingPackIds:isRoot?[child]:[],instructions:isRoot?rootInstructions:childInstructions},
      execution:{versionNumber:isRoot?5:1,entry:isRoot?{id:'entry',revision:1,body:'Coordinator'}:null,members:skills.map(s=>({skillId:s.skillId,revision:1,body:s.skillId==='human-web-voice'?voice:s.skillId+' BODY'})),selectedConsumerModel:isRoot?model:null}};
  };
  let resolveCalls=0;
  const countedResolve=async args=>{resolveCalls++;return resolve(args);};
  const {store,run}=setup({resolvePack:countedResolve,resolveCandidatePack:countedResolve,
    readSkillVersion:async({id,versionNumber})=>({id,versionNumber,body:voice+'\nEXACT CANDIDATE VOICE'})});
  const freeze=(key,policy,selected=false)=>store.register({submarineId:specimen.submarineId,baseId:specimen.baseId,variantKey:key,expectedRevision:0,confirm:true,packSnapshot:{id:root,versionNumber:5,stages:['compose','voice','edit'],examples:'exclude',supportingStages:[{id:child,stages:selected?['source']:[]}],researchCandidate:{skillVersions:[],referencePolicy:policy}}});
  const a=await freeze('voice-support-v3','creative_core_v3');
  const b=await freeze('voice-support-v4','creative_core_v4');
  const selected=await freeze('voice-support-v4-selected','creative_core_v4',true);
  const preview=(v,stage,packId=root)=>store.preview(run(v.id,'voice-support-ablation',stage?{stageScope:{packId,stage}}:{}));
  const old=await preview(a,'voice'),next=await preview(b,'voice');
  assert.match(old.executionInput.system,/UNSELECTED MARKET CONTRACT/);
  assert.doesNotMatch(next.executionInput.system,/UNSELECTED MARKET CONTRACT/);
  assert.match(next.executionInput.system,/ROOT CREATIVE CONTRACT/);
  assert.match(next.executionInput.system,/AUTHOR WORD OPERATIONS/);
  assert.equal(old.executionInput.user,next.executionInput.user);
  assert.deepEqual(old.executionManifest.voiceTaskMaterial,next.executionManifest.voiceTaskMaterial);
  assert.deepEqual(old.executionManifest.modules,next.executionManifest.modules);
  assert.equal(old.executionManifest.consumerReference.hash,next.executionManifest.consumerReference.hash);
  const deferred=next.hostInstructions.find(x=>x.kind==='supporting_pack_stage_reference');
  assert.equal(deferred.skillId,child);
  assert.equal(deferred.body,childInstructions);
  assert.ok(next.executionManifest.hostSections.some(x=>x.bodyHash===deferred.bodyHash));
  assert.equal((await store.get({versionId:b.id})).snapshot.supportInstructions.find(p=>p.id===child).body,childInstructions);
  assert.notEqual(old.inputHash,next.inputHash);
  for(const stage of ['compose','edit','gate','entry',undefined]){
    assert.deepEqual((await preview(a,stage)).executionInput,(await preview(b,stage)).executionInput);
  }
  assert.match((await preview(selected,'voice')).executionInput.system,/UNSELECTED MARKET CONTRACT/);
  assert.match((await preview(b,'source',child)).executionInput.system,/UNSELECTED MARKET CONTRACT/);
  assert.equal((await preview(a,'voice')).inputHash,old.inputHash);

  // The actual research baseline can itself be a single-Skill ablation.
  // No live registry lookup may occur when deriving the policy-only arm.
  const common={submarineId:specimen.submarineId,baseId:specimen.baseId,expectedRevision:0,confirm:true};
  const candidate=await store.register({...common,variantKey:'voice-candidate-v3',comparison:{baselineVersionId:a.id,skillId:'human-web-voice',versionNumber:2}});
  const countBefore=resolveCalls;
  const derived=await store.register({...common,variantKey:'voice-candidate-v4',comparison:{baselineVersionId:candidate.id,referencePolicy:'creative_core_v4'}});
  assert.equal(resolveCalls,countBefore);
  const original=await store.get({versionId:candidate.id}),changed=await store.get({versionId:derived.id});
  assert.equal(changed.parentVersionId,original.id);
  assert.equal(changed.snapshot.comparison.baselineFingerprint,original.fingerprint);
  assert.equal(changed.snapshot.comparison.operation,'reference_policy');
  assert.equal(changed.body,original.body);
  assert.deepEqual(changed.modules,original.modules);
  const expected=clone(original.snapshot);
  expected.researchCandidate.referencePolicy='creative_core_v4';
  expected.comparison=changed.snapshot.comparison;
  assert.deepEqual(changed.snapshot,expected);
  const cv3=await preview(candidate,'voice'),cv4=await preview(derived,'voice');
  assert.match(cv3.executionInput.system,/UNSELECTED MARKET CONTRACT/);
  assert.doesNotMatch(cv4.executionInput.system,/UNSELECTED MARKET CONTRACT/);
  assert.match(cv4.executionInput.system,/EXACT CANDIDATE VOICE/);
  assert.equal(cv3.executionInput.user,cv4.executionInput.user);
  assert.deepEqual(cv3.executionManifest.modules,cv4.executionManifest.modules);
  assert.equal(cv3.executionManifest.consumerReference.hash,cv4.executionManifest.consumerReference.hash);
  assert.deepEqual(cv3.executionManifest.voiceTaskMaterial,cv4.executionManifest.voiceTaskMaterial);
  for(const stage of ['compose','edit','gate','entry',undefined]){
    assert.deepEqual((await preview(candidate,stage)).executionInput,(await preview(derived,stage)).executionInput);
  }
  assert.equal((await preview(candidate,'voice')).inputHash,cv3.inputHash);
  await assert.rejects(store.register({...common,variantKey:'invalid-mixed-policy',comparison:{baselineVersionId:candidate.id,referencePolicy:'creative_core_v4',skillId:'human-web-voice',versionNumber:3}}),/cannot change a Skill/);
  await assert.rejects(store.register({...common,variantKey:'invalid-non-v3-policy',comparison:{baselineVersionId:derived.id,referencePolicy:'creative_core_v4'}}),/Only frozen viral-post research v3 to v4/);
});
