'use strict';
// Fixed release action, no private record data in CI.
const {makeProof}=require('../functions/structuralProjectRelease');
const url='https://my-portal-agent.netlify.app/api/agent-ideas/structure/release-retire-references';
async function main(){
 const denied=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',redirect:'error',signal:AbortSignal.timeout(30000)});
 if(denied.status!==403)throw Error('UNSIGNED_RELEASE_REQUEST_NOT_DENIED');
 for(let batch=0;batch<12;batch++){
 const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(makeProof(n=>process.env[n])),redirect:'error',signal:AbortSignal.timeout(120000)});
 const data=await response.json().catch(()=>({}));
 if(!response.ok||!data.counts){console.error('STRUCTURAL_RETIREMENT_FAILED HTTP='+response.status+' code='+(/^[A-Z_]+$/.test(data.error||'')?data.error:'NO_RECEIPT'));process.exitCode=1;return;}
 console.log('STRUCTURAL_RETIREMENT_RECEIPT '+JSON.stringify({verified:data.verified===true,written:data.written,graphRevision:data.graphRevision,counts:data.counts}));
 if(data.verified===true)return;
 if(!Number.isInteger(data.written)||data.written===0){process.exitCode=1;return;}
 }
 console.error('STRUCTURAL_RETIREMENT_BATCH_LIMIT');process.exitCode=1;
}
main().catch(()=>{console.error('STRUCTURAL_RETIREMENT_REQUEST_FAILED');process.exitCode=1;});
