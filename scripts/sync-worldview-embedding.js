'use strict';
// This script runs only on a trusted production Actions job with existing Netlify env.
const {spawnSync}=require('node:child_process');
const {initializeApp,cert,deleteApp}=require('firebase-admin/app');
const {getAuth}=require('firebase-admin/auth');
const {initializeFirestore}=require('firebase-admin/firestore');
const store=require('../functions/selfModelStore');
let stage='preflight',app;
async function main(){
 if(process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_REPOSITORY!=='nomuonji/my-portal'||process.env.GITHUB_REF!=='refs/heads/main'||!['push','workflow_dispatch'].includes(process.env.GITHUB_EVENT_NAME))throw Error('TRUSTED_RUNNER_REQUIRED');
 stage='owner-auth';
 const service=JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON||'');
 app=initializeApp({credential:cert(service),projectId:service.project_id});
 initializeFirestore(app,{preferRest:true});
 const uid=await store.owner(getAuth(app));
 stage='read-private-evidence';
 const input=await store.embeddingInput(uid);
 stage='embedding';
 // Python receives only the evidence pipe and a narrowly allowlisted environment.
 // Never give downloaded model code the deployment/database credentials.
 const childEnv={};
 for(const k of ['PATH','HOME','USER','LANG','LC_ALL','TMPDIR','RUNNER_TEMP','SYSTEMROOT','LD_LIBRARY_PATH','GITHUB_ACTIONS','GITHUB_REPOSITORY','GITHUB_REF','GITHUB_EVENT_NAME','VIRTUAL_ENV'])if(process.env[k])childEnv[k]=process.env[k];
 Object.assign(childEnv,{HF_HUB_DISABLE_TELEMETRY:'1',DO_NOT_TRACK:'1',TOKENIZERS_PARALLELISM:'false',OMP_NUM_THREADS:'4',PYTHONNOUSERSITE:'1'});
 const child=spawnSync('python',['scripts/worldview_embedding.py','actions-sync'],{env:childEnv,input:JSON.stringify(input),encoding:'utf8',maxBuffer:8*1024*1024,timeout:12*60*1000,stdio:['pipe','pipe','pipe']});
 // Do not print child stderr/stdout, private input, index or exception details.
 if(child.error||child.status!==0)throw Error('EMBEDDING_PROCESS_FAILED');
 const index=JSON.parse(child.stdout);
 stage='save-private-index';
 const receipt=await store.saveEmbeddingIndex(uid,index);
 stage='verify';
 const read=await store.getEmbeddingIndex(uid);
 if(read.status!=='ready'||read.index.sourceRevision!==receipt.sourceRevision||read.index.rows.length!==receipt.count)throw Error('READBACK_MISMATCH');
 console.log('SELF_MODEL_EMBEDDING_VERIFIED revision='+receipt.sourceRevision+' chunks='+receipt.count+' dimension='+receipt.dimension);
}
main().catch(()=>{console.error('SELF_MODEL_EMBEDDING_FAILED stage='+stage);process.exitCode=1;}).finally(async()=>{if(app)await deleteApp(app).catch(()=>{});});
