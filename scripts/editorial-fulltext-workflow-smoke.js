'use strict';
const assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {handle,AUD,WORKFLOW,BASE}=require('../functions/editorialFulltextWorkflow');
const {trustedClaims}=require('../functions/editorialWorkflowAuth');
const {policyDigestOf}=require('../functions/fulltextEditorialFirestoreDraft');
const {fulltextEditorialRank}=require('../functions/cloudDecision');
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
function setup(mode='score_only',patch={}){
 const {data,db}=fixtures(),id=identity(fullText),input={...id,fullText,nonSensitive:true};
 const a={state:'approved',freeOnly:true,isolation:'owner_reserved_disjoint_daily_lane',approvalRef:'fixture-only',dailyLaneIsolationEvidence:'fixture-only',providerMaxTokensIndependentlyBounded:true,callerId:WORKFLOW,policyVersion:'fixture-policy',rubricVersion,dailyReservedInputTokens:33000,maximumProviderInputTokensPerCall:15000,decisionMode:mode,
  ...(mode==='qualified_gate'?{coveragePolicy:'accept_exact_request_with_conservative_bound',calibrationRef:'SYNTHETIC TEST ONLY',maximumReaderValueRisk:.2}:{}),validUntilMs:Date.now()+600000,...patch};
 const pin=policyDigestOf(allocationId,a),pkey='my46FulltextPreviewProof/'+hash(JSON.stringify(Object.values(id)));
 data.set('my46FulltextAllocation/'+allocationId,a);
 data.set(pkey,{state:'approved_exact_preview',callerId:WORKFLOW,identity:id,policyVersion:a.policyVersion,policyDigest:pin,rubricVersion,publicationIntended:true,verifiedNonSensitive:true,validUntilMs:a.validUntilMs});
 let calls=0, wire;
 const deps={mode,allocationId,auth:async b=>b==='synthetic.token'?claims:null,getDb:()=>db,
  rank:(args,port)=>fulltextEditorialRank(args,{...port,configProvider:()=>({account:'fake-account',token:'fake-token'}),fetcher:async(_url,r)=>{
   calls++;wire=JSON.parse(r.body);
   assert.equal(wire.state.article,fullText);assert.equal(r.redirect,'error');
   return {ok:true,json:async()=>({success:true,result:{model:'clef-flash',answers:{c0:{type:'noul',noul:.85},c1:{type:'noul',noul:.4}},usage:{input_tokens:600,output_tokens:0}}})};}})};
 return {deps,data,id,input,a,pkey,calls:()=>calls,wire:()=>wire};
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
 console.log('Fulltext route checks passed: distinct identity, hard bounds, exact draft, quota, scoring, explicit qualification, dedupe, policy invalidation and readback');
})().catch(e=>{console.error(e);process.exitCode=1;});
