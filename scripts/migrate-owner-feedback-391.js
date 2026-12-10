'use strict';
const assert=require('node:assert/strict');
const {makeProof,count,batchSize}=require('../functions/ownerFeedbackRelease');
const url='https://my-portal-agent.netlify.app/api/agent-ideas/owner-feedback/release-391';
let stage='guard';
async function post(body){return fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(120000)})}
async function main(){
 assert.equal(process.env.GITHUB_REPOSITORY,'nomuonji/my-portal');assert.equal(process.env.GITHUB_REF,'refs/heads/main');
 assert.equal(process.env.OWNER_FEEDBACK_RELEASE,'approved-391');
 stage='auth-denial';assert.equal((await post({})).status,403);
 let offset=0,processed=0,inserted=0,sourceHash=null;
 do{
  stage='batch-'+offset;
  const response=await post(makeProof(n=>process.env[n],offset)),r=await response.json().catch(()=>({}));
  if(!response.ok||r.verified!==true){console.error('OWNER_FEEDBACK_BATCH_ERROR HTTP='+response.status+' stage='+String(r.stage||'response').replace(/[^a-z-]/g,'').slice(0,40));throw Error('BATCH_FAILED')}
  assert.equal(r.offset,offset);assert.equal(r.processed,Math.min(batchSize,count-offset));assert.equal(r.aiScoresPreserved,true);
  assert.match(r.sourceHash,/^[a-f0-9]{64}$/);if(sourceHash)assert.equal(r.sourceHash,sourceHash);sourceHash=r.sourceHash;
  assert.ok(Number.isInteger(r.inserted)&&r.inserted>=0&&r.inserted<=r.processed);
  processed+=r.processed;inserted+=r.inserted;
  const next=processed<count?processed:null;assert.equal(r.nextOffset,next);offset=next;
  console.log('OWNER_FEEDBACK_BATCH_VERIFIED '+JSON.stringify({processed,inserted}));
 }while(offset!==null);
 assert.equal(processed,count);
 console.log('OWNER_FEEDBACK_VERIFIED '+JSON.stringify({requested:count,verified:processed,inserted,aiScoresPreserved:true}));
}
main().catch(()=>{console.error('OWNER_FEEDBACK_RELEASE_FAILED stage='+stage);process.exitCode=1});
