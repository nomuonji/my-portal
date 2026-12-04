'use strict';
// Release runner needs only the existing signing key, not direct Turso credentials.
const {makeProof}=require('../functions/selfModelRelease');
const url='https://my-portal-agent.netlify.app/api/agent-ideas/self-model/release-initialize';
async function main(){
 const denied=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',redirect:'error',signal:AbortSignal.timeout(30000)});
 if(denied.status!==403)throw Error('UNSIGNED_RELEASE_REQUEST_NOT_DENIED');
 const proof=makeProof(n=>process.env[n]);
 const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(proof),redirect:'error',signal:AbortSignal.timeout(90000)});
 const data=await response.json().catch(()=>({}));
 if(!response.ok||data.verified!==true){
  const code=typeof data.error==='string'&&/^[A-Za-z0-9_/-]{1,80}$/.test(data.error)?data.error:'NOT_VERIFIED';
  const stage=typeof data.stage==='string'&&/^[a-z-]{1,80}$/.test(data.stage)?data.stage:'server-response';
  console.error('SELF_MODEL_MIGRATION_FAILED stage='+stage+' code='+code+' HTTP='+response.status);
  process.exitCode=1;return;
 }
 if(!Number.isInteger(data.revision)||!Number.isInteger(data.count)||!data.counts||Object.entries(data.counts).some(([k,v])=>!['axis','evidence','observation','trajectory','role_model','role_aspect','hypothesis','tension','unknown','exploration'].includes(k)||!Number.isInteger(v)||v<0)||Object.values(data.counts).reduce((a,b)=>a+b,0)!==data.count){throw Error('BAD_RECEIPT');}
 console.log('SELF_MODEL_MIGRATION_VERIFIED revision='+data.revision+' records='+data.count+' counts='+JSON.stringify(data.counts));
}
main().catch(()=>{console.error('SELF_MODEL_MIGRATION_FAILED stage=release-request code=REQUEST_FAILED');process.exitCode=1;});
