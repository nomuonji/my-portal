'use strict';
// Trusted main calls the fixed owner-verified operation inside the production
// runtime. DB credentials never need to be used by the Actions worker.
const {ACTION,BODY,makeProof}=require('../functions/guideV88Archive');
const {request}=require('./sync-worldview-embedding');
async function main(){
 if(process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_REPOSITORY!=='nomuonji/my-portal'||process.env.GITHUB_REF!=='refs/heads/main'||process.env.GITHUB_EVENT_NAME!=='push'||process.env.RETIRE_VERIFIED_GUIDE_V88!=='1')throw Error('TRUSTED_RUNNER_REQUIRED');
 const env=n=>process.env[n];
 let denied=false;
 for(let i=0;i<30;i++){
  // No mutation without proof. While the preceding production deploy is
  // still active, the signed action may be rejected by the old route.
  const unsigned=await request(ACTION,BODY);
  if(unsigned.status!==403)throw Error('UNSIGNED_ARCHIVE_NOT_DENIED');
  denied=true;
  const response=await request(ACTION,BODY,makeProof(env));
  if(response.status===200){
   const r=response.data;
   if(r.verified!==true||r.targets!==2||!Number.isInteger(r.changed)||r.changed<0||r.changed>2||!Number.isInteger(r.removedObservationChars))throw Error('ARCHIVE_RECEIPT_MISMATCH');
   console.log(JSON.stringify(r));return;
  }
  if(response.status!==403)throw Error(/^ARCHIVE_[A-Z_]+$/.test(response.data?.error)?response.data.error:'ARCHIVE_HTTP_'+response.status);
  await new Promise(r=>setTimeout(r,10000));
 }
 throw Error(denied?'ARCHIVE_DEPLOYMENT_NOT_READY':'ARCHIVE_AUTH_NOT_VERIFIED');
}
if(require.main===module)main().catch(e=>{console.error('Guide v88 archive failed:',/^[A-Z_0-9]+$/.test(e.message)?e.message:'ARCHIVE_RUNTIME');process.exitCode=1;});
