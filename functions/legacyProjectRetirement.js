'use strict';
// One original at a time, only with exact verified archival receipt and
// no operational dependency. Historical IDs remain evidence, never authority.
const {createHash}=require('node:crypto');
const scopes=require('./executionScopes');
const {getDocumentDb}=require('./documentDb');
const WORK_ITEM='Q4VbKTsNasuLib3G7xxy',WORK_PATH='memos/agent-control/workItems';
const fail=s=>{throw Error('Legacy Project retirement: '+s);};
const norm=x=>Array.isArray(x)?x.map(norm):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,norm(x[k])])):x;
const digest=x=>createHash('sha256').update(JSON.stringify(norm(x)),'utf8').digest('hex');
const archived=new Set(['archived','done','cancelled','closed','decommissioned','independent','completed']);
function receipt(m,id){
 const a=m?.archiveLocation;
 if(!a?.verified||a.verifiedCount!==11||a.database!=='my-portal-retired-vault'||a.table!=='retired_records'||a.sourceCollection!=='projects'||!Array.isArray(a.verifiedRecords)||a.verifiedRecords.length!==11)fail('complete archive proof required');
 const records=a.verifiedRecords;
 if(new Set(records.map(x=>x.id)).size!==11||records.some(x=>!x.match||typeof x.id!=='string'||!/^final-pre-cutover\/\d{4}-\d{2}-\d{2}T/.test(x.revision)||!/^\w{64}$/.test(x.sha256)||!/^[0-9a-f]{64}$/.test(x.sha256)))fail('invalid archive receipt');
 const item=records.find(x=>x.id===id);if(!item)fail('source is not in the verified archive');
 return item;
}
function verifyOriginal(m,id,source){
 const a=receipt(m,id);
 if(m.referenceRetirementVerified!==true||m.originalRetirementApproved!==true||m.directWriteRulePR?.status!=='live_verified')fail('live reference and direct-write freeze proof required');
 if(source?.id!==id||a.revision!=='final-pre-cutover/'+source.updatedAt||digest(source)!==a.sha256)fail('source no longer equals verified archive');
 return a;
}
const collections=[
 ['workItems',WORK_PATH],['managerJobs','memos/agent-control/managerJobs'],['managerRuns','memos/agent-control/managerRuns'],['organizations','memos/agent-control/organizations'],
 ['contexts','contexts'],['explorationBases','explorationBases'],['submarines','submarines'],['spaces','spaces'],['ideas','ideas'],['agentIdeas','agent_ideas']
];
function active(kind,row){return kind==='managerRuns'?['ready','running'].includes(row.status):!archived.has(row.status);}
async function assertNoDependencies(id,db,tx){
 // Exact indexed membership, not broad graph expansion or a truncated global scan.
 for(const [kind,path] of collections){
  const col=db.collection(path);
  for(const [field,op] of [['projectId','=='],['projectIds','array-contains']]){
   const snap=await tx.get(col.where(field,op,id).limit(1001));
   if(snap.docs.length>1000)fail('incomplete dependency scan: '+kind);
   if(snap.docs.some(d=>active(kind,d.data())))fail('live dependency in '+kind);
  }
 }
}
async function retire(id,db,serialize){
 // No non-atomic cross-database source deletion.
 if(getDocumentDb(process.env.AGENT_IDEAS_DATABASE_ID||'(default)')!==db)fail('cross-database retirement is not atomic');
 return db.runTransaction(async tx=>{
  const workRef=db.collection(WORK_PATH).doc(WORK_ITEM),work=await tx.get(workRef);
  if(!work.exists)fail('migration receipt missing');
  const w=work.data(),m=w.metadata?.structuralMemoryMigration;
  const sourceRef=db.collection('projects').doc(id),snapshot=await tx.get(sourceRef);
  if(!snapshot.exists)fail('original not found');
  const source=serialize(snapshot),a=verifyOriginal(m,id,source);
  const graph=await scopes.loadGraph(db,tx);
  if(graph.status!=='loaded')fail('structural graph unavailable');
  const mapped=graph.legacyScopes.filter(s=>s.ref==='project:'+s.legacyProjectId).map(s=>s.legacyProjectId).sort();
  const backed=m.archiveLocation.verifiedRecords.map(x=>x.id).sort();
  if(JSON.stringify(mapped)!==JSON.stringify(backed))fail('archive directory does not match structural aliases');
  await assertNoDependencies(id,db,tx);
  const retired=[...new Set([...(m.retiredProjectIds||[]),id])].sort();
  tx.delete(sourceRef);
  tx.update(workRef,{metadata:{...w.metadata,structuralMemoryMigration:{...m,retiredProjectIds:retired}},revision:Number(w.revision||1)+1});
  return {collection:'projects',retired:id,archive:{database:m.archiveLocation.database,table:m.archiveLocation.table,sourceCollection:'projects',sourceId:id,sourceRevision:a.revision,snapshotKind:'final_pre_cutover_backup',sha256:a.sha256},remaining:11-retired.length};
 });
}
async function historical(id,db){
 const work=await db.collection(WORK_PATH).doc(WORK_ITEM).get();
 const m=work.exists?work.data().metadata?.structuralMemoryMigration:null;
 if(!m?.retiredProjectIds?.includes(id))return null;
 const a=receipt(m,id);
 return {id,historical:true,archived:true,archive:{database:m.archiveLocation.database,table:m.archiveLocation.table,sourceCollection:'projects',sourceId:id,sourceRevision:a.revision,snapshotKind:'final_pre_cutover_backup',sha256:a.sha256},note:'Live Project directory record retired. Resolve typed entity via world_map_get detail=structure; full historical source is in the verified retirement vault.'};
}
module.exports={digest,receipt,verifyOriginal,assertNoDependencies,retire,historical};
