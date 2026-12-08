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
// One SQL statement commits both changes, only if both exact raw snapshots
// are still present. Avoids the multi-request transaction stream entirely.
async function retire(db,targets=TARGETS){
 if(targets.length!==2||targets[0].id===targets[1].id)throw Error('Expected two distinct backup IDs');
 const select="SELECT document_id,data_json FROM portal_documents WHERE collection_path='agentMemories' AND document_id IN (?,?)";
 const args=targets.map(t=>t.id);
 let rows;
 try{rows=await db.all(select,...args);}catch{throw Error('ARCHIVE_READ_FAILED');}
 if(rows.length!==2)throw Error('Missing archive part; no write');
 const pairs=targets.map(t=>{
  const r=rows.find(row=>row.document_id===t.id);
  if(!r||typeof r.data_json!=='string')throw Error('Invalid archive row');
  const v=JSON.parse(r.data_json),patch=validate(v,t);
  return {id:t.id,raw:r.data_json,next:patch?JSON.stringify({...v,...patch}):r.data_json,changed:!!patch,removed:patch?t.chars-patch.observation.length:0};
 });
 const changed=pairs.filter(p=>p.changed).length;
 if(changed){
  const [a,b]=pairs;
  // The subquery is materialized before any rows are updated. Including the
  // collection in both predicates prevents matching any other collection.
  const sql="WITH matched AS MATERIALIZED (SELECT count(*) AS n FROM portal_documents WHERE collection_path='agentMemories' AND ((document_id=? AND data_json=?) OR (document_id=? AND data_json=?))) "+
   "UPDATE portal_documents SET data_json=CASE document_id WHEN ? THEN ? WHEN ? THEN ? END, updated_at=? "+
   "WHERE collection_path='agentMemories' AND document_id IN (?,?) AND (SELECT n FROM matched)=2 RETURNING document_id";
  let written;
  try{written=await db.all(sql,a.id,a.raw,b.id,b.raw,a.id,a.next,b.id,b.next,new Date().toISOString(),a.id,b.id);}catch{throw Error('ARCHIVE_ATOMIC_WRITE_FAILED');}
  if(written.length!==2)throw Error('ARCHIVE_CONCURRENT_CHANGE');
 }
 let verify;
 try{verify=await db.all(select,...args);}catch{throw Error('ARCHIVE_READBACK_FAILED');}
 if(verify.length!==2||pairs.some(p=>verify.find(r=>r.document_id===p.id)?.data_json!==p.next))throw Error('ARCHIVE_READBACK_MISMATCH');
 return {changed,removedObservationChars:pairs.reduce((n,p)=>n+p.removed,0)};
}
async function main(){
 if(process.env.GITHUB_REPOSITORY!=='nomuonji/my-portal'||process.env.GITHUB_REF!=='refs/heads/main'||process.env.GITHUB_EVENT_NAME!=='push'||process.env.RETIRE_VERIFIED_GUIDE_V88!=='1')throw Error('Trusted one-time main migration only');
 if(process.env.PORTAL_DB_BACKEND!=='turso')throw Error('Expected Turso, no write');
 const url=process.env.TURSO_DATABASE_URL,authToken=process.env.TURSO_AUTH_TOKEN||process.env.TURSO_DATABASE_AUTH_TOKEN;
 if(!url||!authToken)throw Error('Missing DB configuration');
 const {connect}=require('@tursodatabase/serverless');
 const database=connect({url,authToken});
 const result=await retire(database);
 console.log(JSON.stringify({verified:true,targets:TARGETS.length,...result}));
}
if(require.main===module)main().catch(e=>{console.error('Guide v88 archive failed:',e.message);process.exitCode=1;});
module.exports={digestEntry,retire,validate,replacement};
