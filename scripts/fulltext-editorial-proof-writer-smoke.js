'use strict';
const assert=require('node:assert/strict');
const {buildFulltextPreviewProofWriter,proofMatchesCurrent}=require('../functions/fulltextEditorialProofWriter');
const now=Date.parse('2026-12-21T05:00:00Z'),validUntilMs=now+5000,repo='nomuonji/fixture';
const target={taskId:'task1',canonicalUrl:'https://fixture.invalid/a/',taskRevision:7};
const identity={taskId:target.taskId,canonicalUrl:target.canonicalUrl,headSha:'a'.repeat(40),baseSha:'b'.repeat(40),renderTreeSha:'c'.repeat(40),fullSha:'d'.repeat(64),fullTextUtf8Bytes:900};
const cfg={taskAuthorityId:'sites-operator-test',captureIssuerId:'protected-build-test',approvalIssuerId:'independent-editor-test',scoringCallerId:'reserved-workflow-for-test'};
const policy={policyVersion:'fixture-policy',policyDigest:'e'.repeat(64),rubricVersion:'clef-complete-rendered-article-v1',callerId:cfg.scoringCallerId,validUntilMs};
const task={authorityId:cfg.taskAuthorityId,id:target.taskId,revision:7,eligible:true,repository:repo,headSha:identity.headSha,baseSha:identity.baseSha,targetUrls:[target.canonicalUrl],validUntilMs};
const capture={issuerId:cfg.captureIssuerId,protectedExactBuild:true,captureId:'capture-1',repository:repo,taskRevision:7,identity,renderedHtmlSha:'f'.repeat(64),validUntilMs};
const approval={issuerId:cfg.approvalIssuerId,approvalId:'approval-7',status:'approved_external_clef_full_draft',
 privacyReviewCompleted:true,verifiedNonSensitive:true,publicationIntended:true,repository:repo,taskRevision:7,
 captureId:capture.captureId,renderedHtmlSha:capture.renderedHtmlSha,identity,policyDigest:policy.policyDigest,validUntilMs};
function setup(override={}){
 let prior=override.prior??null,writes=0;
 const {task:t=task,capture:c=capture,approval:a=approval,policy:p=policy}=override;
 const writer=buildFulltextPreviewProofWriter({...cfg,clock:override.clock??(()=>now),transact:async fn=>fn({
  readCanonicalTask:async()=>t,readTrustedCapture:async()=>c,readExactEditorialApproval:async()=>a,readClefPolicy:async()=>p,
  readProof:async()=>{override.afterRead?.();return prior;},compareAndWriteProof:async(_key,before,proof)=>{
   if(before!==prior||override.failCAS)return false;prior=proof;writes++;return true;
  }
 })});
 return {writer,proof:()=>prior,writes:()=>writes};
}
(async()=>{
 assert.equal((await buildFulltextPreviewProofWriter()(target)).reason,'AUTHORITATIVE_PROOF_SOURCES_UNREGISTERED');
 const s=setup(); assert.equal((await s.writer({...target,nonSensitive:true})).reason,'INVALID_TASK_IDENTITY');
 assert.equal((await s.writer(target)).state,'proved'); assert.equal(s.writes(),1);
 assert.equal(s.proof().taskRevision,7); assert.equal(s.proof().identity.fullSha,identity.fullSha);
 assert.equal(s.proof().approvalId,approval.approvalId);
 assert.equal((await s.writer(target)).reused,true);assert.equal(s.writes(),1);
 let mark=now;
 const exp=setup({prior:s.proof(),clock:()=>mark,afterRead:()=>{mark=validUntilMs;}});
 assert.equal((await exp.writer(target)).state,'hold');assert.equal(exp.writes(),0);
 assert.ok(!proofMatchesCurrent(s.proof(),{...s.proof(),taskRevision:8}));
 for(const bad of [
  {capture:{...capture,issuerId:'untrusted-pr-actor'}},{capture:{...capture,protectedExactBuild:false}},
  {capture:{...capture,identity:{...identity,renderTreeSha:'a'.repeat(40)}}},
  {task:{...task,revision:8}},{task:{...task,headSha:'1'.repeat(40)}},
  {approval:{...approval,issuerId:'untrusted-pr-actor'}},{approval:{...approval,taskRevision:6}},
  {approval:{...approval,identity:{...identity,fullSha:'3'.repeat(64)}}},
  {approval:{...approval,captureId:'other'}},{approval:{...approval,verifiedNonSensitive:false}},
  {approval:{...approval,status:'approved_cms_draft'}},{approval:{...approval,validUntilMs:now}},
  {policy:{...policy,policyDigest:'2'.repeat(64)}},{failCAS:true},
 ]){
   const f=setup(bad);assert.equal((await f.writer(target)).state,'hold');assert.equal(f.writes(),0);
 }
 console.log('Proof writer checks passed: valid exact evidence, duplicates, spoofing, stale credentials and revisions, altered policy/artifact, and CAS failure');
})().catch(e=>{console.error(e);process.exitCode=1;});
