'use strict';
const {createHash}=require('node:crypto');
const SHA=/^[a-f0-9]{64}$/, GIT=/^[a-f0-9]{40}$/;
const ID=/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/;
const identityKeys=['taskId','canonicalUrl','headSha','baseSha','renderTreeSha','fullSha','fullTextUtf8Bytes'];
const hash=s=>createHash('sha256').update(s,'utf8').digest('hex');
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const same=(a,b)=>a&&b&&identityKeys.every(k=>a[k]===b[k]);
const int=n=>Number.isSafeInteger(n)&&n>=1;
const https=s=>{try{const u=new URL(s);return s.length<=2048&&s===u.href&&u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&!u.hash;}catch{return false;}};
const ref=x=>typeof x==='string'&&ID.test(x);
const identityOk=x=>exact(x,identityKeys)&&ref(x.taskId)&&https(x.canonicalUrl)&&
 [x.headSha,x.baseSha,x.renderTreeSha].every(y=>typeof y==='string'&&GIT.test(y))&&
 typeof x.fullSha==='string'&&SHA.test(x.fullSha)&&int(x.fullTextUtf8Bytes)&&x.fullTextUtf8Bytes>=180&&x.fullTextUtf8Bytes<=12000;
const idHash=x=>hash(JSON.stringify(identityKeys.map(k=>x[k])));
const valid=(x,t)=>Number.isSafeInteger(x?.validUntilMs)&&x.validUntilMs>t;
const RUBRIC='clef-complete-rendered-article-v1';
const proofKeys=['proofVersion','state','callerId','identity','taskRevision','repository','taskAuthorityId',
 'captureIssuerId','captureId','renderedHtmlSha','approvalIssuerId','approvalId','policyVersion',
 'policyDigest','rubricVersion','publicationIntended','verifiedNonSensitive','validUntilMs'];

function resolveEvidence(target,task,capture,approval,policy,config,t){
 if(!Number.isSafeInteger(t)||!exact(target,['taskId','taskRevision','canonicalUrl'])||
   !ref(target.taskId)||!int(target.taskRevision)||!https(target.canonicalUrl))return null;
 if(!valid(task,t)||task.authorityId!==config.taskAuthorityId||task.id!==target.taskId||
   task.revision!==target.taskRevision||task.eligible!==true||!Array.isArray(task.targetUrls)||
   !task.targetUrls.includes(target.canonicalUrl)||typeof task.repository!=='string'||
   !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(task.repository)||
   ![task.headSha,task.baseSha].every(x=>typeof x==='string'&&GIT.test(x)))return null;
 if(!valid(capture,t)||capture.issuerId!==config.captureIssuerId||
   capture.protectedExactBuild!==true||!ref(capture.captureId)||
   capture.repository!==task.repository||capture.taskRevision!==task.revision||
   !identityOk(capture.identity)||capture.identity.taskId!==target.taskId||
   capture.identity.canonicalUrl!==target.canonicalUrl||capture.identity.headSha!==task.headSha||
   capture.identity.baseSha!==task.baseSha||typeof capture.renderedHtmlSha!=='string'||!SHA.test(capture.renderedHtmlSha))return null;
 if(!valid(policy,t)||!ref(policy.policyVersion)||!SHA.test(policy.policyDigest??'')||
   policy.rubricVersion!==RUBRIC||policy.callerId!==config.scoringCallerId)return null;
 // The approval authority must already have authenticated the editor and
 // verified that the editorial/privacy decision applies to this entire draft,
 // not an excerpt, publication approval, raw boolean, or another capture.
 if(!valid(approval,t)||approval.issuerId!==config.approvalIssuerId||!ref(approval.approvalId)||
   approval.status!=='approved_external_clef_full_draft'||approval.privacyReviewCompleted!==true||
   approval.publicationIntended!==true||approval.verifiedNonSensitive!==true||
   approval.repository!==task.repository||approval.taskRevision!==task.revision||
   approval.captureId!==capture.captureId||approval.renderedHtmlSha!==capture.renderedHtmlSha||
   approval.policyDigest!==policy.policyDigest||!identityOk(approval.identity)||
   !same(approval.identity,capture.identity))return null;
 return {
   proofVersion:'my46-preview-proof-v2',
   state:'approved_exact_preview',callerId:config.scoringCallerId,identity:capture.identity,
   taskRevision:task.revision,repository:task.repository,taskAuthorityId:config.taskAuthorityId,
   captureIssuerId:config.captureIssuerId,captureId:capture.captureId,renderedHtmlSha:capture.renderedHtmlSha,
   approvalIssuerId:config.approvalIssuerId,approvalId:approval.approvalId,
   policyVersion:policy.policyVersion,policyDigest:policy.policyDigest,rubricVersion:policy.rubricVersion,
   publicationIntended:true,verifiedNonSensitive:true,
   validUntilMs:Math.min(task.validUntilMs,capture.validUntilMs,approval.validUntilMs,policy.validUntilMs),
 };
}
function proofMatchesCurrent(proof,current){
 return exact(proof,proofKeys)&&exact(current,proofKeys)&&
 proof.proofVersion==='my46-preview-proof-v2'&&current.proofVersion==='my46-preview-proof-v2'&&
 identityOk(proof.identity)&&identityOk(current.identity)&&same(proof.identity,current.identity)&&
 proofKeys.filter(k=>k!=='identity').every(k=>proof[k]===current[k]);
}

// Internal-only factory; there is no matching route or caller-controlled
// adapter. transact is the missing registered service authority. It must
// provide one trusted, current transaction snapshot of all three sources,
// the approved policy, and CAS for the proof doc; a transport that merely
// forwards self-asserted flags does not implement this dependency.
function proofDigestOf(proof){
 return exact(proof,proofKeys)&&proof.proofVersion==='my46-preview-proof-v2'&&identityOk(proof.identity)?
  hash(JSON.stringify(proofKeys.map(k=>k==='identity'?identityKeys.map(x=>proof.identity[x]):proof[k]))):null;
}
function validSourceConfig(config){
 return config&&[config.taskAuthorityId,config.captureIssuerId,config.approvalIssuerId].every(ref)&&
  config.captureIssuerId!==config.approvalIssuerId&&typeof config.scoringCallerId==='string'&&!!config.scoringCallerId.trim();
}
function buildFulltextPreviewProofWriter({transact,taskAuthorityId,captureIssuerId,approvalIssuerId,scoringCallerId,clock=Date.now}={}){
 const cfg={taskAuthorityId,captureIssuerId,approvalIssuerId,scoringCallerId};
 if(typeof transact!=='function'||!validSourceConfig(cfg))
  return async()=>({state:'hold',reason:'AUTHORITATIVE_PROOF_SOURCES_UNREGISTERED'});
 return async target=>{
  if(!exact(target,['taskId','taskRevision','canonicalUrl'])||!ref(target.taskId)||!int(target.taskRevision)||!https(target.canonicalUrl))
   return {state:'hold',reason:'INVALID_TASK_IDENTITY'};
  try{
   return await transact(async tx=>{
    const task=await tx.readCanonicalTask(target.taskId);
    const capture=await tx.readTrustedCapture(target);
    const approval=await tx.readExactEditorialApproval(target);
    const policy=await tx.readClefPolicy();
    const proof=resolveEvidence(target,task,capture,approval,policy,cfg,clock());
    if(!proof)return {state:'hold',reason:'NO_CURRENT_MATCHING_EDITORIAL_PROOF'};
    const key=idHash(proof.identity),prior=await tx.readProof(key);
    if(proofMatchesCurrent(prior,proof)&&valid(prior,clock())&&valid(proof,clock()))return {state:'proved',key,reused:true};
    if(prior&&(!same(prior.identity,proof.identity)||!int(prior.taskRevision)||prior.taskRevision>=proof.taskRevision))
     return {state:'hold',reason:'EXISTING_PROOF_CONFLICT'};
    // compareAndWrite must commit against the very same authority snapshot.
    // Check dates again after I/O, before durable write.
    if(!valid(proof,clock())||!await tx.compareAndWriteProof(key,prior,proof))
     return {state:'hold',reason:'PROOF_SNAPSHOT_OR_WRITE_CHANGED'};
    return {state:'proved',key,reused:false};
   });
  }catch{return {state:'hold',reason:'PROOF_AUTHORITY_UNAVAILABLE'};}
 };
}
module.exports={buildFulltextPreviewProofWriter,resolveEvidence,proofMatchesCurrent,proofDigestOf,validSourceConfig};
