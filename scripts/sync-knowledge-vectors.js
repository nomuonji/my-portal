'use strict';
const {spawnSync}=require('node:child_process');
const {randomBytes}=require('node:crypto');
const {request}=require('./sync-worldview-embedding');
const {makeProof}=require('../functions/knowledgeVectorRelease');
const read=n=>process.env[n];
async function call(action,payload={}){
 const body=JSON.stringify(payload);
 let response;
 for(let i=0;i<3;i++){
  try{response=await request(action,body,makeProof(read,action,body));break;}
  catch(e){if(i===2)throw Error('NETWORK_UNAVAILABLE');await new Promise(r=>setTimeout(r,1000));}
 }
 if(response.status!==200)throw Error(/^KNOWLEDGE_VECTOR_[A-Z_]+$/.test(response.data?.error)?response.data.error:'HTTP_'+response.status);
 return response.data;
}
async function main(){
 if(process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_REPOSITORY!=='nomuonji/my-portal'||process.env.GITHUB_REF!=='refs/heads/main'||!['push','workflow_dispatch'].includes(process.env.GITHUB_EVENT_NAME))throw Error('TRUSTED_RUNNER_REQUIRED');
 let ready=false;for(let i=0;i<36;i++){try{const unsigned=await request('knowledge-status','{}');if(unsigned.status===403){const s=await call('knowledge-status');if(['ready','missing'].includes(s.status)){ready=true;break;}}}catch{}await new Promise(r=>setTimeout(r,10000));}
 if(!ready)throw Error('DEPLOYMENT_NOT_READY');
 const generation=randomBytes(16).toString('hex'),source=await call('knowledge-prepare',{generation});
 if(source.generation!==generation||source.count!==source.rows.length||source.shards!==Math.ceil(source.count/48))throw Error('SOURCE_COVERAGE');
 const wanted=new Set(source.rows.map(r=>r.sha256)),prior=Object.create(null);
 if(source.prior){
  for(let i=0;i<source.prior.shards;i++){const s=await call('knowledge-prior',{generation:source.prior.generation,ordinal:i});if(s.ordinal!==i)throw Error('PRIOR_MISMATCH');for(const row of s.rows)if(wanted.has(row.sha256))prior[row.sha256]=row.vector;}
 }
 const childEnv={};for(const k of ['PATH','HOME','USER','LANG','LC_ALL','TMPDIR','RUNNER_TEMP','SYSTEMROOT','LD_LIBRARY_PATH','VIRTUAL_ENV'])if(process.env[k])childEnv[k]=process.env[k];
 Object.assign(childEnv,{HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1',HF_HUB_DISABLE_TELEMETRY:'1',DO_NOT_TRACK:'1',TOKENIZERS_PARALLELISM:'false',OMP_NUM_THREADS:'4',PYTHONNOUSERSITE:'1'});
 const child=spawnSync('python',['scripts/knowledge_vector_embed.py'],{env:childEnv,input:JSON.stringify({rows:source.rows,prior}),encoding:'utf8',maxBuffer:16*1024*1024,timeout:25*60*1000,stdio:['pipe','pipe','pipe']});
 if(child.error||child.status!==0)throw Error('EMBEDDING_PROCESS_FAILED');
 const result=JSON.parse(child.stdout);
 if(result.rows.length!==source.count||!Number.isInteger(result.computed)||result.computed<0||result.computed>source.count)throw Error('SOURCE_COVERAGE');
 for(let i=0;i<source.shards;i++){
  const rows=result.rows.slice(i*48,(i+1)*48);
  const ack=await call('knowledge-batch',{generation,ordinal:i,rows});
  if(ack.ordinal!==i||ack.count!==rows.length)throw Error('UPLOAD_MISMATCH');
 }
 const receipt=await call('knowledge-finalize',{generation,canaries:result.canaries}),verified=await call('knowledge-status');
 if(receipt.generation!==generation||verified.generation!==generation||verified.count!==source.count||verified.dimension!==768)throw Error('READBACK_MISMATCH');
 console.log('KNOWLEDGE_VECTOR_VERIFIED count='+verified.count+' computed='+result.computed+' memory='+Number(verified.coverage.memoryIndexed)+' attempts='+Number(verified.coverage.attemptIndexed)+' catalog='+Number(verified.coverage.catalogIndexed)+' memory_more='+Boolean(verified.coverage.memoryMore)+' attempt_more='+Boolean(verified.coverage.attemptMore));
}
main().catch(e=>{console.error('KNOWLEDGE_VECTOR_FAILED '+(/^[A-Z_0-9]+$/.test(e.message)?e.message:'RUNTIME'));process.exitCode=1;});
