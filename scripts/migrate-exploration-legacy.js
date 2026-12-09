'use strict';
// Existing release signing credential, not direct database credentials.
const assert=require('node:assert/strict');
const {makeProof,expected}=require('../functions/explorationLegacyRelease');
const url='https://my-portal-agent.netlify.app/api/agent-ideas/exploration-legacy/release';
let stage='release-guard';
function checkCounts(r){for(const k of Object.keys(expected))assert.equal(r[k],expected[k],k)}
async function post(body){
 const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(120000)});
 const data=await r.json().catch(()=>({}));
 if(!r.ok||data.verified!==true){const code=typeof data.stage==='string'&&/^[a-z-]{1,60}$/.test(data.stage)?data.stage:'response';throw Error('HTTP_'+r.status+'_'+code)}
 return data;
}
async function main(){
 assert.equal(process.env.GITHUB_REPOSITORY,'nomuonji/my-portal');
 assert.equal(process.env.GITHUB_REF,'refs/heads/main');
 assert.equal(process.env.EXPLORATION_LEGACY_MIGRATION,'approved-v1');
 stage='auth-denial';
 const denied=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',redirect:'error',signal:AbortSignal.timeout(30000)});
 assert.equal(denied.status,403);
 const call=input=>post(makeProof(n=>process.env[n],input));
 stage='preview';
 const preview=await call({action:'preview'});checkCounts(preview);
 assert.match(preview.sourceHash,/^[a-f0-9]{64}$/);
 console.log('EXPLORATION_LEGACY_PREVIEW_VERIFIED '+JSON.stringify(expected));
 let offset=0,processed=0,inserted=0,conditions=0,unknownModel=0,unknownRevision=0;
 do{
  stage='batch-'+offset;
  const r=await call({action:'batch',offset,sourceHash:preview.sourceHash});
  assert.equal(r.sourceHash,preview.sourceHash);assert.equal(r.offset,offset);assert.equal(r.processed,Math.min(10,125-offset));
  assert.ok(Number.isInteger(r.inserted)&&r.inserted>=0&&r.inserted<=r.processed);
  for(const k of ['conditions','unknownModel','unknownRevision'])assert.ok(Number.isInteger(r[k])&&r[k]>=0);
  processed+=r.processed;inserted+=r.inserted;conditions+=r.conditions;unknownModel+=r.unknownModel;unknownRevision+=r.unknownRevision;
  const next=offset+r.processed<125?offset+r.processed:null;assert.equal(r.nextOffset,next);offset=next;
  console.log('EXPLORATION_LEGACY_BATCH_VERIFIED '+JSON.stringify({processed,inserted,conditions}));
 }while(offset!==null);
 stage='finalize';
 const done=await call({action:'finalize',sourceHash:preview.sourceHash});checkCounts(done);
 assert.equal(done.sourceHash,preview.sourceHash);assert.equal(done.sourceUnchanged,true);assert.equal(processed,125);assert.equal(conditions,384);
 console.log('EXPLORATION_LEGACY_VERIFIED '+JSON.stringify({inserted,processed,candidates:done.candidateCount,controls:done.controlCount,evaluations:done.evaluationCount,conditions,unknownModel,unknownRevision,sourceUnchanged:true,catalogTasks:done.catalogTasks}));
}
if(require.main===module)main().catch(e=>{const code=typeof e?.message==='string'&&/^HTTP_\d{3}_[a-z-]{1,60}$/.test(e.message)?e.message:'CHECK_FAILED';console.error('EXPLORATION_LEGACY_MIGRATION_FAILED stage='+stage+' code='+code+'; safe to resume with same IDs');process.exitCode=1});
module.exports={main};
