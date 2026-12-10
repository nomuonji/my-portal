'use strict';
// Release-only transfer of one explicit, immutable private owner feedback event.
// No caller-selected Context, candidate IDs, feedback text, or verdict.
const {createHmac,createHash,timingSafeEqual}=require('node:crypto');
const {createAuthConfig}=require('./mcpAuthConfig');
const {isDeepStrictEqual}=require('node:util');
const contextId='alchemy-system',eventId='f06bf48bedf00cb7a12aca8b45ffd35948c89ba88e9ae2b4323b18ac3285b23c',feedbackId='owner-batch-20261210-1943';
const ACTION='my-portal:owner-feedback-release-391:v1',count=142,batchSize=10;
const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const valid=b=>b&&Number.isInteger(b.offset)&&b.offset>=0&&b.offset<count&&b.offset%batchSize===0&&typeof b.timestamp==='string'&&/^\d{13}$/.test(b.timestamp);
const sign=(key,b)=>createHmac('sha256',key).update(ACTION+'\n'+JSON.stringify([b.offset,b.timestamp])).digest('hex');
function makeProof(env,offset,now=Date.now()){
 const b={offset,timestamp:String(now)};
 if(!valid(b))throw Error('INVALID_FEEDBACK_RELEASE_REQUEST');
 return {...b,signature:sign(createAuthConfig(env).signingKey(),b)};
}
function verifyProof(env,b,now=Date.now()){
 const key=createAuthConfig(env).configuredSigningKey();
 return !!(key&&valid(b)&&Object.keys(b).sort().join(',')==='offset,signature,timestamp'&&Math.abs(now-Number(b.timestamp))<=120000&&typeof b.signature==='string'&&/^[a-f0-9]{64}$/.test(b.signature)&&timingSafeEqual(Buffer.from(sign(key,b),'hex'),Buffer.from(b.signature,'hex')));
}
function fail(stage){const e=Error('OWNER_FEEDBACK_RELEASE_UNVERIFIED');e.stage=stage;throw e}
function source(e){
 if(e?.id!==eventId||e.contextId!==contextId||typeof e.createdAt!=='string')fail('source');
 let p;try{p=JSON.parse(e.detail)}catch{fail('source')}
 if(p.scope!=='explicit_batch'||p.verdict!=='fail'||p.excludeControls!==true||!Array.isArray(p.candidateIds)||p.candidateIds.length!==count||new Set(p.candidateIds).size!==count||!p.candidateIds.every(x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,159}$/.test(x))||typeof p.userWords!=='string'||!p.userWords.trim())fail('source');
 return {...p,observedAt:new Date(e.createdAt).toISOString(),sourceHash:digest([e.id,e.detail,e.createdAt])};
}
async function execute(offset,{registry=require('./contextRegistry'),store=require('./explorationCandidateStore')}={}){
 if(!Number.isInteger(offset)||offset<0||offset>=count||offset%batchSize!==0)fail('offset');
 let stage='source';
 try{
  const e=(await registry.listEvents({contextId,eventId})).items[0],p=source(e);
  const candidateIds=p.candidateIds.slice(offset,offset+batchSize);
  stage='preflight';
  const prior=await Promise.all(candidateIds.map(candidateId=>store.get({contextId,candidateId,limit:1})));
  if(prior.some(x=>x.candidate?.kind==='control'||!x.candidate))fail('preflight');
  stage='write';
  const result=await store.feedbackRecord({contextId,candidateIds,feedbackId,verdict:'fail',userWords:p.userWords,sourceEventId:eventId,observedAt:p.observedAt,batch:true,confirm:true});
  if(result.requested!==candidateIds.length||result.inserted<0||result.inserted>result.requested)fail('write');
  stage='readback';
  for(let i=0;i<candidateIds.length;i++){
   const candidateId=candidateIds[i];
   const [history,after]=await Promise.all([store.feedbackList({contextId,candidateId,limit:50}),store.get({contextId,candidateId,limit:1})]);
   const f=history.items.find(x=>x.feedbackId===feedbackId);
   const latest=after.candidate.latestHumanFeedback;
   if(!f||f.verdict!=='fail'||f.userWords!==p.userWords||f.sourceEventId!==eventId||f.observedAt!==p.observedAt||f.scope!=='explicit_batch'||!latest||!(latest.feedbackId===feedbackId&&latest.verdict==='fail'||latest.effectiveAt>=p.observedAt))fail('readback');
   if(!isDeepStrictEqual(after.candidate.latestOverall,prior[i].candidate.latestOverall)||after.candidate.evaluationCount!==prior[i].candidate.evaluationCount)fail('concurrent-ai-change');
  }
  const again=source((await registry.listEvents({contextId,eventId})).items[0]);
  if(again.sourceHash!==p.sourceHash)fail('source-changed');
  return {verified:true,sourceHash:p.sourceHash,offset,processed:candidateIds.length,inserted:result.inserted,nextOffset:offset+candidateIds.length<count?offset+candidateIds.length:null,aiScoresPreserved:true};
 }catch(e){if(e?.stage)throw e;fail(stage)}
}
module.exports={makeProof,verifyProof,execute,source,count,batchSize,contextId,eventId,feedbackId};
