'use strict';
const assert=require('node:assert/strict'),release=require('../functions/explorationCandidateClassificationRelease');
const url='https://my-portal-agent.netlify.app/api/agent-ideas/exploration-candidates/classification-release-20261211';
async function post(body){return fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(120000)})}
async function main(){
 assert.equal(process.env.GITHUB_REPOSITORY,'nomuonji/my-portal');assert.equal(process.env.GITHUB_REF,'refs/heads/main');assert.equal(process.env.CANDIDATE_CLASSIFICATION_RELEASE,'approved-20261211');
 assert.equal((await post({})).status,403);
 let offset=0,processed=0,changed=0,evaluations=0,sourceHash;
 do{
  const response=await post(release.makeProof(n=>process.env[n],offset)),r=await response.json().catch(()=>({}));
  if(!response.ok||r.verified!==true)throw Error('BATCH_UNVERIFIED offset='+offset+' status='+response.status);
  assert.equal(r.offset,offset);assert.equal(r.processed,Math.min(release.batchSize,release.count-offset));assert.ok(Number.isInteger(r.changed)&&r.changed>=0&&r.changed<=r.processed);
  assert.match(r.sourceHash,/^[a-f0-9]{64}$/);if(sourceHash)assert.equal(r.sourceHash,sourceHash);sourceHash=r.sourceHash;
  processed+=r.processed;changed+=r.changed;evaluations+=r.evaluations;const next=processed<release.count?processed:null;assert.equal(r.nextOffset,next);offset=next;
  console.log('CANDIDATE_CLASSIFICATION_BATCH_VERIFIED '+JSON.stringify({processed,changed,evaluations}));
 }while(offset!==null);
 assert.equal(processed,49);assert.equal(evaluations,57);
 console.log('CANDIDATE_CLASSIFICATION_VERIFIED '+JSON.stringify({processed,changed,evaluations}));
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
