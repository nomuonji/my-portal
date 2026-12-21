'use strict';
const assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {handle,AUD,WORKFLOW,BASE}=require('../functions/editorialFulltextWorkflow');
const {trustedClaims}=require('../functions/editorialWorkflowAuth');
const {policyDigestOf}=require('../functions/fulltextEditorialFirestoreDraft');
const {fulltextEditorialRank}=require('../functions/cloudDecision');
const {resolveEvidence}=require('../functions/fulltextEditorialProofWriter');
const {localInputTokensUpperBound}=require('../functions/fulltextProviderCoverage');
const hash=s=>createHash('sha256').update(s).digest('hex');
const fixtures=()=>{const data=new Map(),snap=k=>({exists:data.has(k),data:()=>data.get(k)});
 const db={doc:k=>({k}),runTransaction:async f=>{const w=[];const r=await f({get:async x=>snap(x.k),set:(x,v)=>w.push([x.k,v]),create:(x,v)=>{assert.ok(!data.has(x.k));w.push([x.k,v]);}});w.forEach(([k,v])=>data.set(k,v));return r;}};
 return {data,db};
};
const allocationId='fixture-allocation',rubricVersion='clef-complete-rendered-article-v1';
const identity=fullText=>({taskId:'fixture',canonicalUrl:'https://example.invalid/a/',headSha:'a'.repeat(40),baseSha:'b'.repeat(40),renderTreeSha:'c'.repeat(40),fullSha:hash(fullText),fullTextUtf8Bytes:Buffer.byteLength(fullText)});
const fullText='今回は合成記事です。本文を文字単位で保持し、引用符 " と逆斜線 \\ も含めます。🙂 '.repeat(30).trim()+' 末尾。';
const signedScope={aud:AUD,workflow:WORKFLOW,events:['workflow_dispatch']};
const now=Math.floor(Date.now()/1000);
const claims={iss:'https://token.actions.githubusercontent.com',aud:AUD,repository:'nomuonji/keywords',repository_id:'1082746444',repository_owner_id:'63096515',ref:'refs/heads/main',ref_type:'branch',workflow_ref:WORKFLOW,runner_environment:'github-hosted',event_name:'workflow_dispatch',sub:'repo:nomuonji/keywords:ref:refs/heads/main',run_id:'1001',run_attempt:'1',exp:now+200,iat:now,nbf:now};
const req=(body,{path=BASE,authorization='Bearer synthetic.token',method='POST'}={})=>new Request('https://service.invalid'+path,{method,headers:{authorization,'content-type':'application/json'},body:method==='POST'?JSON.stringify(body):undefined});
function setup(mode='score_only',patch={},opts={}){
 const {data,db}=fixtures(),id=identity(fullText),input={...id,fullText,nonSensitive:true};
 const a={state:'approved',freeOnly:true,isolation:'owner_reserved_disjoint_daily_lane',approvalRef:'fixture-only',dailyLaneIsolationEvidence:'fixture-only',providerMaxTokensIndependentlyBounded:true,callerId:WORKFLOW,policyVersion:'fixture-policy',rubricVersion,dailyReservedInputTokens:33000,maximumProviderInputTokensPerCall:15000,decisionMode:mode,
  ...(mode==='qualified_gate'?{coveragePolicy:'accept_exact_request_with_conservative_bound',calibrationRef:'SYNTHETIC TEST ONLY',maximumReaderValueRisk:.2}:{}),validUntilMs:Date.now()+600000,...patch};
 const pin=policyDigestOf(allocationId,a),pkey='my46FulltextPreviewProof/'+hash(JSON.stringify(Object.values(id)));
 data.set('my46FulltextAllocation/'+allocationId,a);
 const sourceConfig={taskAuthorityId:'fixture-sites',captureIssuerId:'fixture-renderer',approvalIssuerId:'fixture-editor'};
 const until=a.validUntilMs,target={taskId:id.taskId,canonicalUrl:id.canonicalUrl,taskRevision:7};
 const canonical={authorityId:sourceConfig.taskAuthorityId,id:id.taskId,revision:7,eligible:true,repository:'nomuonji/fixture',
 headSha:id.headSha,baseSha:id.baseSha,targetUrls:[id.canonicalUrl],validUntilMs:until};
 const capture={issuerId:sourceConfig.captureIssuerId,protectedExactBuild:true,captureId:'cap1',repository:canonical.repository,taskRevision:7,
 identity:id,renderedHtmlSha:'f'.repeat(64),validUntilMs:until};
 const approval={issuerId:sourceConfig.approvalIssuerId,approvalId:'review1',status:'approved_external_clef_full_draft',
 privacyReviewCompleted:true,verifiedNonSensitive:true,publicationIntended:true,repository:canonical.repository,taskRevision:7,
 captureId:capture.captureId,renderedHtmlSha:capture.renderedHtmlSha,identity:id,policyDigest:pin,validUntilMs:until};
 const sources={task:canonical,capture,approval};
 const buildProof=()=>resolveEvidence({...target,taskRevision:sources.task.revision},sources.task,sources.capture,sources.approval,
 {callerId:WORKFLOW,policyVersion:a.policyVersion,rubricVersion,policyDigest:pin,validUntilMs:until},
 {...sourceConfig,scoringCallerId:WORKFLOW},Date.now());
 const fresh=buildProof(); if(fresh)data.set(pkey,opts.oldProof?{
 state:'approved_exact_preview',callerId:WORKFLOW,identity:id,policyVersion:a.policyVersion,policyDigest:pin,rubricVersion,
 publicationIntended:true,verifiedNonSensitive:true,validUntilMs:until}:fresh);
 let calls=0,wire,reads=0;
 const readProofSources=async()=>{reads++;opts.beforeRead?.(reads,sources,()=>data.set(pkey,buildProof()));return sources;};
 const deps={mode,allocationId,sourceConfig,readProofSources:opts.unwired?undefined:readProofSources,auth:async b=>b==='synthetic.token'?claims:null,getDb:()=>db,
  rank:(args,port)=>fulltextEditorialRank(args,{...port,configProvider:()=>({account:'fake-account',token:'fake-token'}),fetcher:async(_url,r)=>{
   calls++;wire=JSON.parse(r.body);
   assert.equal(wire.state.article,fullText);assert.equal(r.redirect,'error');
   return {ok:true,json:async()=>({success:true,result:{model:'clef-flash',answers:{c0:{type:'noul',noul:.85},c1:{type:'noul',noul:.4}},usage:{input_tokens:600,output_tokens:0}}})};}})};
 return {deps,data,id,input,a,pkey,sources,calls:()=>calls,wire:()=>wire,reads:()=>reads};
}
const expectFields=['taskId','canonicalUrl','headSha','baseSha','renderTreeSha','fullSha','fullTextUtf8Bytes','rubricVersion','policyVersion','policyDigest','requestSha'];
const lookup=receipt=>({receiptId:receipt.id,expected:Object.fromEntries(expectFields.map(k=>[k,receipt[k]]))});
(async()=>{
 assert.equal(trustedClaims(claims,Date.now(),signedScope),true);
 assert.equal(trustedClaims(claims),false);
 assert.equal(trustedClaims({...claims,event_name:'push'},Date.now(),signedScope),false);
 assert.equal(trustedClaims({...claims,job_workflow_ref:'other'},Date.now(),signedScope),false);
 const def=setup(), disabled=await handle(req(def.input),{...def.deps,mode:undefined});assert.equal(disabled.status,503);
 assert.equal((await handle(req(def.input,{authorization:''}),def.deps)).status,401);
 assert.equal((await handle(req(def.input,{method:'GET'}),def.deps)).status,405);
 assert.equal((await handle(req({...def.input,fullSha:'0'.repeat(64)}),def.deps)).status,400);
 const oversized='日'.repeat(4001);assert.equal((await handle(req({...identity(oversized),fullText:oversized,nonSensitive:true}),def.deps)).status,400);
 assert.equal(def.calls(),0); assert.equal([...def.data.keys()].filter(k=>k.includes('Reservation')).length,0);

 const res=await handle(req(def.input),def.deps), s=await res.json();
 assert.equal(res.status,200);assert.equal(s.mode,'full_draft_scored');assert.equal(s.releaseDecision,'hold');
 assert.equal(s.receipt.coverageProof,'exact_request_sent_provider_state_unattested');
 assert.equal(s.receipt.submittedUtf8Bytes,Buffer.byteLength(fullText));assert.ok(!JSON.stringify(s).includes(fullText));
 assert.equal((await handle(req(lookup(s.receipt),{path:BASE+'/receipt'}),def.deps)).status,200);
 assert.equal((await handle(req(def.input),def.deps)).status,429);assert.equal(def.calls(),1);
 const payload=def.wire(), limit=16384;
 const withState=n=>({...payload,state:{article:'a'.repeat(n)}});
 const ceiling=limit-1179-Buffer.byteLength(JSON.stringify({article:''}));
 assert.equal(localInputTokensUpperBound(withState(ceiling-1)),limit-1);
 assert.equal(localInputTokensUpperBound(withState(ceiling)),limit);
 assert.equal(localInputTokensUpperBound(withState(ceiling+1)),null);
 assert.equal(localInputTokensUpperBound({...payload,state:{article:'雪🙂"' }}),1179+Buffer.byteLength(JSON.stringify({article:'雪🙂"'}).normalize('NFC')));
 assert.equal(localInputTokensUpperBound({...payload,questions:{...payload.questions,x:{type:'noul',instructions:'extra'}}}),null);

 const gate=setup('qualified_gate'),r=await handle(req(gate.input),gate.deps), g=await r.json();
 assert.equal(r.status,200);assert.equal(g.releaseDecision,'pass');
 assert.equal((await handle(req(lookup(g.receipt),{path:BASE+'/receipt'}),gate.deps)).status,200);
 assert.equal((await handle(req({...lookup(g.receipt),expected:{...lookup(g.receipt).expected,headSha:'0'.repeat(40)}},{path:BASE+'/receipt'}),gate.deps)).status,404);
 gate.data.set('my46FulltextAllocation/'+allocationId,{...gate.a,maximumReaderValueRisk:.1});
 assert.equal((await handle(req(lookup(g.receipt),{path:BASE+'/receipt'}),gate.deps)).status,404);
 const noCalibration=setup('qualified_gate',{calibrationRef:''});assert.equal((await handle(req(noCalibration.input),noCalibration.deps)).status,503);assert.equal(noCalibration.calls(),0);
 const insufficient=setup('score_only',{maximumProviderInputTokensPerCall:500});assert.equal((await handle(req(insufficient.input),insufficient.deps)).status,429);assert.equal(insufficient.calls(),0);
 const strict=setup('qualified_gate',{maximumReaderValueRisk:.05});assert.equal((await (await handle(req(strict.input),strict.deps)).json()).releaseDecision,'hold');
 const old=setup('score_only',{}, {oldProof:true});
 assert.equal((await handle(req(old.input),old.deps)).status,503); assert.equal(old.calls(),0);assert.equal(old.reads(),0);
 const unwired=setup('score_only',{}, {unwired:true});
 assert.equal((await handle(req(unwired.input),unwired.deps)).status,503); assert.equal(unwired.calls(),0);
 for(const [when,change,providerCalls] of [
  [2,s=>{s.task={...s.task,revision:8};},0],
  [3,s=>{s.capture={...s.capture,protectedExactBuild:false};},0],
  [4,s=>{s.approval={...s.approval,verifiedNonSensitive:false};},1],
  [5,s=>{s.approval={...s.approval,approvalId:'revoked-after-write'};},1]
 ]){
  const stale=setup('score_only',{}, {beforeRead:(n,s)=>{if(n===when)change(s);}});
  const response=await handle(req(stale.input),stale.deps);
  assert.notEqual(response.status,200,'changed sources at stage '+when);
  assert.equal(stale.calls(),providerCalls);
 }
 const after=setup(), scored=await(await handle(req(after.input),after.deps)).json();
 after.sources.task={...after.sources.task,revision:8};
 assert.equal((await handle(req(lookup(scored.receipt),{path:BASE+'/receipt'}),after.deps)).status,404);
 const rotate=setup('score_only',{}, {beforeRead:(n,x,refresh)=>{if(n===3){
  x.task={...x.task,revision:8};x.capture={...x.capture,taskRevision:8};x.approval={...x.approval,taskRevision:8};refresh();
 }}});
 assert.notEqual((await handle(req(rotate.input),rotate.deps)).status,200);
 assert.equal(rotate.calls(),0);
 console.log('Fulltext route checks passed: distinct identity, hard bounds, exact draft, quota, scoring, explicit qualification, dedupe, policy invalidation and readback');
})().catch(e=>{console.error(e);process.exitCode=1;});
