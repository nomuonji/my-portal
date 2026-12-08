'use strict';
// One-time migration of the two verified, restore-only Guide v88 copies.
// D1 readback verified the complete original API projection and its content
// address BEFORE this migration. No private payload or credentials in code/logs.
const {createHash}=require('node:crypto');
const TARGETS=Object.freeze([
 {id:'14687dcb850b2d744dcfd1c05309b4a5da0d11e4047d2790876718863d81b8ed',part:1,chars:8531},
 {id:'f5c88f2b9cf609689d038f72921aa4f1c79591887a2eca96d130504f96d9fa48',part:2,chars:11453}
]);
const FIELDS=['kind','title','observation','inference','counterexamples','application','validation','domains','sourceUrls','materialIds','legacyEventIds','status','space'];
const digestEntry=v=>createHash('sha256').update(JSON.stringify(Object.fromEntries(FIELDS.map(k=>[k,v[k]])))).digest('hex');
function pointer(target){
 return {database:'my-portal-retired-vault',sourceCollection:'agentMemories',sourceId:target.id,sourceRevision:'1',snapshotKind:'api-archival-memory',originalEntrySha256:target.id,originalObservationChars:target.chars};
}
function replacement(target){
 return {status:'archived',observation:'D1保全済み：Agent Guide v88の旧復元用原文。現行指示として使用しない。archiveRefの原本を参照。',application:'復元時にD1 retired_recordsのarchiveRefと一致するpayloadを取得する。1/2と2/2の原文を照合し、現行Guideとは区別。',archiveRef:pointer(target)};
}
function validate(v,target){
 if(!v||v.kind!=='experience'||v.title!==`Agent Guide v88 原文バックアップ ${target.part}/2（再構成前）`||!Array.isArray(v.domains)||!v.domains.includes('guide-rollback'))throw Error('Unexpected backup record; no write');
 const patch=replacement(target);
 if(v.status==='archived'){
  if(v.observation!==patch.observation||v.application!==patch.application||Object.keys(patch.archiveRef).some(k=>v.archiveRef?.[k]!==patch.archiveRef[k]))throw Error('Unexpected archive pointer; no write');
  return null;
 }
 if(v.status!=='candidate'||v.archiveRef!==undefined||typeof v.observation!=='string'||v.observation.length!==target.chars||digestEntry(v)!==target.id)throw Error('Source differs from verified D1 content address; no write');
 return patch;
}
async function retire(database,targets=TARGETS){
 // Validate every target before staging even one update. No whole-collection
 // scan, deletes, or changes to content-addressed active experiment records.
 return database.runTransaction(async tx=>{
  const refs=targets.map(t=>database.collection('agentMemories').doc(t.id));
  const snapshots=[];
  // A remote libSQL transaction has a single request stream.
  for(const ref of refs)snapshots.push(await tx.get(ref));
  const patches=snapshots.map((snap,i)=>validate(snap.exists?snap.data():null,targets[i]));
  let changed=0,removed=0;
  patches.forEach((patch,i)=>{if(!patch)return;tx.update(refs[i],patch);changed++;removed+=targets[i].chars-patch.observation.length;});
  return {changed,removedObservationChars:removed};
 });
}
async function main(){
 if(process.env.GITHUB_REPOSITORY!=='nomuonji/my-portal'||process.env.GITHUB_REF!=='refs/heads/main'||process.env.GITHUB_EVENT_NAME!=='push'||process.env.RETIRE_VERIFIED_GUIDE_V88!=='1')throw Error('Trusted one-time main migration only');
 const {useTurso,getDocumentDb}=require('../functions/documentDb');
 if(!useTurso())throw Error('Expected Turso, no write');
 const database=getDocumentDb(process.env.AGENT_IDEAS_DATABASE_ID||'(default)');
 const result=await retire(database);
 for(const t of TARGETS){
  const s=await database.collection('agentMemories').doc(t.id).get();
  if(!s.exists||validate(s.data(),t)!==null)throw Error('Archive readback failed');
 }
 console.log(JSON.stringify({verified:true,targets:TARGETS.length,...result}));
}
if(require.main===module)main().catch(e=>{console.error('Guide v88 archive failed:',e.message);process.exitCode=1;});
module.exports={digestEntry,retire,validate,replacement};
