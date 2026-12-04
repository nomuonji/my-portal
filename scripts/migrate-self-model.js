'use strict';
// One-shot, owner-authorized release migration. No personal content or credentials in logs.
const {isDeepStrictEqual}=require('node:util');
const {cert,initializeApp}=require('firebase-admin/app');
const {getAuth}=require('firebase-admin/auth');
const {getDocumentDb}=require('../functions/documentDb');
const model=require('../functions/selfModelStore');
const {LEGACY,seedFromLegacy}=require('../functions/selfModelSchema');
const check=(condition,code)=>{if(!condition)throw new Error(code);};
let stage='environment';
async function main(){
 check(String(process.env.PORTAL_DB_BACKEND||'').trim().toLowerCase()==='turso','DB_BACKEND');
 check(process.env.TURSO_DATABASE_URL&&process.env.TURSO_AUTH_TOKEN&&process.env.FIREBASE_SERVICE_ACCOUNT_JSON,'RELEASE_ENV');
 stage='firebase-initialization';
 const app=initializeApp({credential:cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON))});
 stage='owner-resolution';
 const uid=await model.owner(getAuth(app));
 const database=getDocumentDb(process.env.AGENT_IDEAS_DATABASE_ID||'(default)');
 stage='initial-model-read';
 const before=await model.get(uid,{limit:100});
 if(before.initialized){
  console.log('SELF_MODEL_ALREADY_INITIALIZED revision='+before.revision+' records='+before.recordCount);
  return;
 }
 stage='source-read';
 const sourceRef=database.collection('contexts').doc(LEGACY),source=await sourceRef.get();
 check(source.exists,'MIGRATION_SOURCE_MISSING');
 stage='seed-validation';
 const raw=source.data(),seed=seedFromLegacy(JSON.parse(raw.currentState));
 stage='migration-transaction';
 const result=await model.migrate(uid);
 stage='record-readback';
 const actual=[];let cursor,revision;
 do{const page=await model.get(uid,{cursor,limit:100});check(page.initialized,'READBACK_MISSING');if(revision!==undefined)check(page.revision===revision,'READBACK_CONCURRENT');revision=page.revision;actual.push(...page.items);cursor=page.nextCursor;}while(cursor);
 check(result.count===seed.length&&actual.length===seed.length,'RECORD_COUNT');
 const byId=new Map(actual.map(r=>[r.id,r]));
 for(const r of seed){const saved=byId.get(r.id);check(saved&&saved.kind===r.kind&&isDeepStrictEqual(saved.data,r.data),'RECORD_MISMATCH');}
 stage='pointer-readback';
 const sourceAfter=(await sourceRef.get()).data();
 check(sourceAfter.revision===raw.revision+1&&sourceAfter.currentState==='自己モデルに移行済み','POINTER_READBACK');
 const counts={};for(const r of actual)counts[r.kind]=(counts[r.kind]||0)+1;
 console.log('SELF_MODEL_MIGRATION_VERIFIED revision='+revision+' records='+actual.length+' counts='+JSON.stringify(counts));
}
main().catch(e=>{const msg=String(e?.message||'');const code=/^(SELF_MODEL_[A-Z_]+|DB_BACKEND|RELEASE_ENV|MIGRATION_SOURCE_MISSING|READBACK_MISSING|READBACK_CONCURRENT|RECORD_COUNT|RECORD_MISMATCH|POINTER_READBACK)$/.test(msg)?msg:msg==='Configured X research owner could not be verified.'?'OWNER_VERIFICATION_FAILED':/^[a-zA-Z0-9_/-]{1,80}$/.test(String(e?.code||''))?String(e.code):'UNCLASSIFIED';console.error('SELF_MODEL_MIGRATION_FAILED stage='+stage+' code='+code);process.exitCode=1;});
