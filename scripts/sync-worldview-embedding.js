'use strict';
const {makeProof}=require('../functions/selfModelEmbeddingRelease');
const base='https://my-portal-agent.netlify.app/api/agent-ideas/self-model/embedding-sync/';
async function call(action){
 const body='{}';const response=await fetch(base+action,{method:'POST',headers:{'Content-Type':'application/json',...makeProof(n=>process.env[n],action,body)},body,redirect:'error',signal:AbortSignal.timeout(90000)});
 const data=await response.json().catch(()=>({}));
 if(!response.ok)throw Error(/^SELF_MODEL_[A-Z_]+$/.test(data.error||'')?data.error:'HTTP_'+response.status);
 return data;
}
async function main(){
 if(process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_REPOSITORY!=='nomuonji/my-portal'||process.env.GITHUB_REF!=='refs/heads/main')throw Error('TRUSTED_RUNNER_REQUIRED');
 let status;
 for(let i=0;i<40;i++){try{const s=await call('status');if(s.schemaVersion===3){status=s;break;}}catch{}await new Promise(r=>setTimeout(r,10000));}
 if(!status)throw Error('DEPLOYMENT_NOT_READY');
 if(!status.configured)throw Error('SELF_MODEL_EMBEDDING_SETUP_REQUIRED');
 const result=await call('sync');
 if(!result.verified||!Number.isInteger(result.recordCount)||!Number.isInteger(result.count)||result.dimension!==768)throw Error('READBACK_MISMATCH');
 console.log('SELF_MODEL_EMBEDDING_VERIFIED revision='+result.sourceRevision+' records='+result.recordCount+' chunks='+result.count+' dimension='+result.dimension);
}
main().catch(e=>{console.error('SELF_MODEL_EMBEDDING_FAILED code='+(/^(SELF_MODEL_[A-Z_]+|HTTP_[1-5][0-9][0-9]|DEPLOYMENT_NOT_READY|TRUSTED_RUNNER_REQUIRED|READBACK_MISMATCH)$/.test(e.message)?e.message:'UNCLASSIFIED'));process.exitCode=1;});
