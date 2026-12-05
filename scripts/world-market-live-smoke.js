'use strict';
// Direct DB mode requires actual DB credentials. Release mode uses existing signing
// configuration, then performs the same fixed checks inside the deployed runtime.
const {makeProof}=require('../functions/worldMarketRelease');
const url='https://my-portal-agent.netlify.app/api/agent-ideas/world-market/release-verify';
async function main(){
  let result;
  if(process.argv.includes('--release')){
    const post=body=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(60000)});
    const denied=await post({});
    if(denied.status!==403)throw Error('UNSIGNED_RELEASE_NOT_DENIED');
    const response=await post(makeProof(n=>process.env[n]));
    if(!response.ok)throw Error('SERVER_VERIFICATION_FAILED_HTTP_'+response.status);
    result=await response.json();
  }else result=await require('../functions/worldMarketLiveSmoke').verifyLive();
  if(result.verified!==true||result.checks!==5||result.label!=='SYNTHETIC_UNCALIBRATED')throw Error('INVALID_VERIFICATION_RECEIPT');
  console.log('PASS: live pinned current/historical versions, wrong revision, contrast and missing version; no writes');
}
main().then(()=>process.exit(0),e=>{console.error('Live market smoke failed:',/^[A-Z0-9_]+$/.test(e.message)?e.message:'CHECK_FAILED');process.exit(1);});
