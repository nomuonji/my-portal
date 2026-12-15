'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{generateKeyPairSync,sign}=require('node:crypto');
const {AUD,WORKFLOW,authenticate,handle}=require('../functions/editorialWorkflowAuth');
const {editorialRank}=require('../functions/cloudDecision');
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const jwk={...publicKey.export({format:'jwk'}),kid:'test-key',alg:'RS256',use:'sig'};
const now=()=>1700000000000,t=now()/1000;
const claims={iss:'https://token.actions.githubusercontent.com',aud:AUD,sub:'repo:nomuonji/keywords:ref:refs/heads/main',repository:'nomuonji/keywords',repository_id:'1082746444',repository_owner_id:'63096515',ref:'refs/heads/main',ref_type:'branch',workflow_ref:WORKFLOW,runner_environment:'github-hosted',event_name:'push',run_id:'123',run_attempt:'1',iat:t,nbf:t,exp:t+300};
const token=(p=claims,h={alg:'RS256',kid:'test-key'})=>{const data=[h,p].map(v=>Buffer.from(JSON.stringify(v)).toString('base64url')).join('.');return data+'.'+sign('RSA-SHA256',Buffer.from(data),privateKey).toString('base64url');};
const authDeps={now,keyProvider:async()=>jwk};
test('only signed trusted exact repository IDs, main workflow, audience, event and fresh time pass',async()=>{
 assert.equal((await authenticate(token(),authDeps)).run_id,'123');
 for(const patch of [{aud:'wrong'},{iss:'https://evil.example'},{repository_id:'1'},{repository_owner_id:'2'},{workflow_ref:'other'},{ref:'refs/heads/dev'},{event_name:'pull_request'},{job_workflow_ref:'other'},{exp:t-1},{iat:t-1000},{sub:'other'},{runner_environment:'self-hosted'}])assert.equal(await authenticate(token({...claims,...patch}),authDeps),null);
 assert.equal(await authenticate(token(claims,{alg:'none',kid:'test-key'}),authDeps),null);
 const p=token().split('.');p[2]=Buffer.alloc(256).toString('base64url');assert.equal(await authenticate(p.join('.'),authDeps),null);
});
test('no unauthorized provider calls, narrow payload, no credentials in response',async()=>{
 let calls=0;
 const req=(authorization,body)=>new Request('https://portal.example/internal/editorial-triage',{method:'POST',headers:{authorization,'content-type':'application/json'},body:JSON.stringify(body)});
 const rank=async args=>{calls++;return {mode:'advisory',results:args.excerpts.map(()=>({valueRisk:.8,claimRisk:.2}))}};
 assert.equal((await handle(req('Bearer bad',{nonSensitive:true,excerpts:['x']}),{auth:async()=>null,rank})).status,401);assert.equal(calls,0);
 assert.equal((await handle(req('Bearer '+token(),{nonSensitive:true,excerpts:['a'.repeat(17000)]}),{auth:async()=>claims,rank})).status,400);assert.equal(calls,0);
 assert.equal((await handle(req('Bearer '+token(),{nonSensitive:true,excerpts:['example']}),{auth:async()=>claims,rank})).status,200);assert.equal(calls,1);
});
test('fixed two-risk editorial transport shares free guard and rejects arbitrary model/extra fields',async()=>{
 let calls=0;const deps={configProvider:()=>({account:'a'.repeat(32),token:'fixture'}),fetcher:async(url,opt)=>{
  calls++;const p=JSON.parse(opt.body);assert.equal(p.model,'clef-flash');assert.deepEqual(Object.keys(p.questions),['c0','c1']);assert.deepEqual(Object.keys(p.state),['page0']);return Response.json({success:true,result:{model:'clef-flash',answers:{c0:{type:'noul',noul:.8},c1:{type:'noul',noul:.2}},usage:{input_tokens:200,output_tokens:0}}});}};
 for(const p of [{nonSensitive:false,excerpts:['public']},{nonSensitive:true,excerpts:['email x@example.com']},{nonSensitive:true,excerpts:['public'],model:'other'},{nonSensitive:true,excerpts:['x'.repeat(1801)]}])assert.equal((await editorialRank(p,deps)).mode,'unavailable');
 assert.equal(calls,0);const r=await editorialRank({nonSensitive:true,excerpts:['Public article excerpt']},deps);assert.deepEqual(r.results,[{valueRisk:.2,claimRisk:.2}]);assert.equal(r.rubricVersion,'reader-value-v3');assert.equal(calls,1);assert.equal(r.estimatedNeurons,.691);
});
