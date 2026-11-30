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
