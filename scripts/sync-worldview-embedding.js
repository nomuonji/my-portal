'use strict';
// Trusted main only. Database credentials remain in Netlify's production runtime.
const {spawnSync}=require('node:child_process');
const {randomBytes}=require('node:crypto');
const {makeProof,LIMIT}=require('../functions/selfModelEmbeddingRelease');
const base='https://my-portal-agent.netlify.app/api/agent-ideas/self-model/embedding-sync/';
let stage='preflight';
const allowed=new Set(['SELF_MODEL_NOT_INITIALIZED','SELF_MODEL_EMBEDDING_CAPACITY','SELF_MODEL_EMBEDDING_SOURCE_COUNT','SELF_MODEL_EMBEDDING_SHARDS','SELF_MODEL_REVISION_CONFLICT','SELF_MODEL_EMBEDDING_INVALID','SELF_MODEL_FORBIDDEN','SELF_MODEL_CAPACITY','SELF_MODEL_EMBEDDING_FORBIDDEN','SELF_MODEL_EMBEDDING_UNAVAILABLE','SELF_MODEL_EMBEDDING_TRANSFER_CAPACITY','TRUSTED_RUNNER_REQUIRED','UNSIGNED_REQUEST_NOT_DENIED','DEPLOYMENT_NOT_READY','EMBEDDING_PROCESS_FAILED','READBACK_MISMATCH','SOURCE_COVERAGE_MISMATCH','SELF_MODEL_EMBEDDING_UPLOAD_MISSING','SELF_MODEL_EMBEDDING_UPLOAD_INCOMPLETE','NETWORK_TIMEOUT','NETWORK_CONNECT','NETWORK_RESET','NETWORK_OTHER','UPLOAD_RECEIPT_MISMATCH']);
async function call(action,payload={}){
 const raw=JSON.stringify(payload);
 if(Buffer.byteLength(raw)>LIMIT)throw Error('SELF_MODEL_EMBEDDING_TRANSFER_CAPACITY');
 let response;try{response=await fetch(base+action,{method:'POST',headers:{'Content-Type':'application/json',...makeProof(n=>process.env[n],action,raw)},body:raw,redirect:'error',signal:AbortSignal.timeout(90000)});}catch(e){const c=e?.cause?.code;throw Error(e?.name==='TimeoutError'||c==='UND_ERR_CONNECT_TIMEOUT'?'NETWORK_TIMEOUT':c==='ECONNRESET'||c==='UND_ERR_SOCKET'?'NETWORK_RESET':['ENOTFOUND','ECONNREFUSED','EAI_AGAIN'].includes(c)?'NETWORK_CONNECT':'NETWORK_OTHER');}
 const data=await response.json().catch(()=>({}));
 if(!response.ok)throw Error(allowed.has(data.error)?data.error:'HTTP_'+response.status);
 return data;
}
async function main(){
 if(process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_REPOSITORY!=='nomuonji/my-portal'||process.env.GITHUB_REF!=='refs/heads/main'||!['push','workflow_dispatch'].includes(process.env.GITHUB_EVENT_NAME))throw Error('TRUSTED_RUNNER_REQUIRED');
 stage='deployment-readiness';
 // The deployment and sync jobs can start concurrently. Require the exact protocol before any data transfer.
 let ready=false;
 for(let i=0;i<30;i++){
  try{const r=await call('status');if(r.schemaVersion===3&&r.available===true&&r.model==='google/embeddinggemma-2'){ready=true;break;}}catch{}
  await new Promise(resolve=>setTimeout(resolve,10000));
 }
 if(!ready)throw Error('DEPLOYMENT_NOT_READY');
 const denied=await fetch(base+'input',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}',redirect:'error',signal:AbortSignal.timeout(30000)});
 if(denied.status!==403)throw Error('UNSIGNED_REQUEST_NOT_DENIED');
 stage='read-private-records';
 const input=await call('input');
 const recordCount=input.source.records.length;
 if(!recordCount||new Set(input.source.preparedChunks.map(x=>x.recordId)).size!==recordCount)throw Error('SOURCE_COVERAGE_MISMATCH');
 stage='embedding';
 const childEnv={};
 for(const k of ['PATH','HOME','USER','LANG','LC_ALL','TMPDIR','RUNNER_TEMP','SYSTEMROOT','LD_LIBRARY_PATH','GITHUB_ACTIONS','GITHUB_REPOSITORY','GITHUB_REF','GITHUB_EVENT_NAME','VIRTUAL_ENV'])if(process.env[k])childEnv[k]=process.env[k];
 Object.assign(childEnv,{HF_HUB_DISABLE_TELEMETRY:'1',DO_NOT_TRACK:'1',TOKENIZERS_PARALLELISM:'false',OMP_NUM_THREADS:'4',PYTHONNOUSERSITE:'1'});
 const child=spawnSync('python',['scripts/worldview_embedding.py','actions-sync'],{env:childEnv,input:JSON.stringify(input),encoding:'utf8',maxBuffer:32*1024*1024,timeout:12*60*1000,stdio:['pipe','pipe','pipe']});
 if(child.error||child.status!==0)throw Error('EMBEDDING_PROCESS_FAILED');
 const index=JSON.parse(child.stdout);
 console.log('SELF_MODEL_EMBEDDING_COMPUTED records='+recordCount+' chunks='+index.rows.length);
 const uploadId=randomBytes(16).toString('hex');
 stage='begin-upload';const begin=await call('begin',{uploadId,sourceRevision:index.sourceRevision,schemaVersion:index.schemaVersion,embedding:index.embedding,canaries:index.canaries,rowCount:index.rows.length});
 if(begin.batchSize!==16||begin.batchCount!==Math.ceil(index.rows.length/16))throw Error('UPLOAD_RECEIPT_MISMATCH');
 for(let i=0;i<begin.batchCount;i++){
  stage='upload-batch-'+(i+1);
  const rows=index.rows.slice(i*16,(i+1)*16);
  const ack=await call('batch',{uploadId,ordinal:i,rows});
  if(ack.ordinal!==i||ack.count!==rows.length)throw Error('UPLOAD_RECEIPT_MISMATCH');
 }
 stage='finalize-upload';const receipt=await call('finalize',{uploadId});
 stage='verify';
 const read=await call('verify');
 if(read.status!=='ready'||read.sourceRevision!==receipt.sourceRevision||read.count!==receipt.count||read.recordCount!==recordCount||receipt.recordCount!==recordCount||read.dimension!==768)throw Error('READBACK_MISMATCH');
 console.log('SELF_MODEL_EMBEDDING_VERIFIED revision='+receipt.sourceRevision+' records='+receipt.recordCount+' chunks='+receipt.count+' dimension='+receipt.dimension);
}
main().catch(err=>{const code=allowed.has(err?.message)||/^HTTP_[1-5][0-9][0-9]$/.test(err?.message||'')?err.message:'UNCLASSIFIED';console.error('SELF_MODEL_EMBEDDING_FAILED stage='+stage+' code='+code);process.exitCode=1;});
