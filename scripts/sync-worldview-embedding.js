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
 stage='probe-private-model';
 const probe=await store.get(uid,{kind:'evidence',limit:1});
 if(!probe.initialized)throw Error('SELF_MODEL_NOT_INITIALIZED');
 if(!probe.items.length)throw Error('SELF_MODEL_NO_EVIDENCE');
 stage='read-private-evidence';
 const input=await store.embeddingInput(uid);
 stage='embedding';
 // Python receives only the evidence pipe and a narrowly allowlisted environment.
 // Never give downloaded model code the deployment/database credentials.
 const childEnv={};
 for(const k of ['PATH','HOME','USER','LANG','LC_ALL','TMPDIR','RUNNER_TEMP','SYSTEMROOT','LD_LIBRARY_PATH','GITHUB_ACTIONS','GITHUB_REPOSITORY','GITHUB_REF','GITHUB_EVENT_NAME','VIRTUAL_ENV'])if(process.env[k])childEnv[k]=process.env[k];
 Object.assign(childEnv,{HF_HUB_DISABLE_TELEMETRY:'1',DO_NOT_TRACK:'1',TOKENIZERS_PARALLELISM:'false',OMP_NUM_THREADS:'4',PYTHONNOUSERSITE:'1'});
 const child=spawnSync('python',['scripts/worldview_embedding.py','actions-sync'],{env:childEnv,input:JSON.stringify(input),encoding:'utf8',maxBuffer:32*1024*1024,timeout:12*60*1000,stdio:['pipe','pipe','pipe']});
 // Do not print child stderr/stdout, private input, index or exception details.
 if(child.error||child.status!==0)throw Error('EMBEDDING_PROCESS_FAILED');
 const index=JSON.parse(child.stdout);
 stage='save-private-index';
 const receipt=await store.saveEmbeddingIndex(uid,index);
 stage='verify';
 const read=await store.getEmbeddingIndex(uid);
 if(read.status!=='ready'||read.index.sourceRevision!==receipt.sourceRevision||read.index.rows.length!==receipt.count||read.recordCount!==receipt.recordCount)throw Error('READBACK_MISMATCH');
 console.log('SELF_MODEL_EMBEDDING_VERIFIED revision='+receipt.sourceRevision+' records='+receipt.recordCount+' chunks='+receipt.count+' dimension='+receipt.dimension);
}
// Never emit raw exception messages, URLs, stack traces or credentials in public CI.
function safeFailure(err){
 const known=new Set(['TRUSTED_RUNNER_REQUIRED','SELF_MODEL_NOT_INITIALIZED','SELF_MODEL_NO_EVIDENCE','SELF_MODEL_CAPACITY','SELF_MODEL_EMBEDDING_CAPACITY','SELF_MODEL_EMBEDDING_SOURCE_COUNT','SELF_MODEL_EMBEDDING_SHARDS','SELF_MODEL_FORBIDDEN','SELF_MODEL_REVISION_CONFLICT','SELF_MODEL_EMBEDDING_INVALID','EMBEDDING_PROCESS_FAILED','READBACK_MISMATCH']);
 const codes=new Set(['SQLITE_BUSY','SQLITE_LOCKED','SQLITE_ERROR','SQLITE_READONLY','SQLITE_AUTH','SQLITE_CONSTRAINT','SQLITE_IOERR','SQLITE_CANTOPEN','SQLITE_MISUSE','SQLITE_PROTOCOL','ECONNREFUSED','ECONNRESET','ETIMEDOUT','ENOTFOUND','EAI_AGAIN','UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET','MODULE_NOT_FOUND','ERR_REQUIRE_ESM','ERR_INVALID_ARG_TYPE','ERR_INVALID_URL','UNAUTHENTICATED','PERMISSION_DENIED','FAILED_PRECONDITION','UNAVAILABLE','DEADLINE_EXCEEDED']);
 const raw=err?.code??err?.cause?.code;
 if(known.has(err?.message))return err.message;
 if(codes.has(raw))return raw;
 if(Number.isInteger(raw)&&raw>=0&&raw<=16)return 'GRPC_'+raw;
 if([400,401,403,404,409,429,500,502,503,504].includes(err?.status))return 'HTTP_'+err.status;
 if(err instanceof TypeError)return 'TYPE_ERROR';
 return 'UNCLASSIFIED';
}
main().catch(err=>{const backend=process.env.PORTAL_DB_BACKEND==='turso'?'turso':process.env.PORTAL_DB_BACKEND==='firestore'?'firestore':'default';console.error('SELF_MODEL_EMBEDDING_FAILED stage='+stage+' backend='+backend+' code='+safeFailure(err));process.exitCode=1;}).finally(async()=>{if(app)await deleteApp(app).catch(()=>{});});
