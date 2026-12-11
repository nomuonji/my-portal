'use strict';
const {makeProof}=require('../functions/marketRealityRelease');
const url='https://my-portal-agent.netlify.app/api/document-db';
async function call(proof){
 return fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'market_reality_release_initialize',proof}),redirect:'error',signal:AbortSignal.timeout(90000)});
}
async function main(){
 const rejected=await call({});
 if(rejected.status!==403)throw Error('UNSIGNED_RELEASE_NOT_DENIED');
 const response=await call(makeProof(n=>process.env[n]));
 const data=await response.json().catch(()=>({}));
 if(!response.ok||data.verified!==true||!Number.isInteger(data.created)||!Number.isInteger(data.reused)||!Number.isInteger(data.rows)||data.created+data.reused<1||data.rows<1||!Number.isInteger(data.contextRevision)){
  console.error('MARKET_REALITY_MIGRATION_UNVERIFIED HTTP='+response.status);process.exitCode=1;return;
 }
 console.log('MARKET_REALITY_MIGRATION_VERIFIED reports='+(data.created+data.reused)+' rows='+data.rows+' created='+data.created+' reused='+data.reused+' contextRevision='+data.contextRevision);
}
main().catch(()=>{console.error('MARKET_REALITY_MIGRATION_REQUEST_FAILED');process.exitCode=1;});
