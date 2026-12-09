'use strict';
// One explicitly authorized release operation. No provider calls or credential logging.
const assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {getDocumentDb,useTurso}=require('../functions/documentDb');
const {parseLegacy}=require('../functions/explorationLegacyImport');
const store=require('../functions/explorationCandidateStore');
const contextRegistry=require('../functions/contextRegistry');
const scope='alchemy-system';
const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
async function source(){
 const h=await contextRegistry.listEvents({contextId:scope,limit:100});
 assert.ok(h.count<100,'Legacy source window incomplete');
 const events=h.items.filter(e=>{const n=Number(e.summary?.match(/^Clef候補保存\s*(\d+)/)?.[1]);return n>=1&&n<=29});
 const plan=parseLegacy(events);
 assert.deepEqual(plan.issues,[]);assert.equal(plan.candidateCount,110);assert.equal(plan.controlCount,3);assert.equal(plan.rows.length,125);assert.equal(plan.conditionCount,384);
 assert.equal(new Set(plan.rows.map(x=>x.evaluationId)).size,125);
 return {plan,sourceHash:digest(events.map(e=>({id:e.id,summary:e.summary,detail:e.detail,createdAt:e.createdAt})))};
}
async function main(){
 assert.equal(process.env.GITHUB_REPOSITORY,'nomuonji/my-portal');
 assert.equal(process.env.GITHUB_REF,'refs/heads/main');
 assert.equal(process.env.EXPLORATION_LEGACY_MIGRATION,'approved-v1');
 assert.ok(useTurso(),'Expected production Turso backend');
 const db=getDocumentDb(process.env.AGENT_IDEAS_DATABASE_ID||'(default)');
 const pool=db.collection('explorationCandidatePools').doc(scope);
 const before=await source(),preview=await store.migrate({contextId:scope});
 assert.equal(preview.evaluationCount,125);assert.deepEqual(preview.issues,[]);
 let offset=0,processed=0,inserted=0;
 do{
  const r=await store.migrate({contextId:scope,confirm:true,offset});
  assert.ok(r.processed>0&&r.processed<=10);processed+=r.processed;inserted+=r.inserted;offset=r.nextOffset;
 }while(offset!==null);
 assert.equal(processed,125);
 const ids=new Set(),candidates=new Set(),controls=new Set();let conditions=0,unknownModel=0,unknownRevision=0;
 for(const row of before.plan.rows){
  const candidate=pool.collection('candidates').doc(row.candidateId);
  const [c,e]=await Promise.all([candidate.get(),candidate.collection('evaluations').doc(row.evaluationId).get()]);
  assert.ok(c.exists&&e.exists,'Missing migrated record');
  const v=e.data();assert.equal(v.payloadHash,digest(row),'Payload hash mismatch');
  for(const k of Object.keys(row))assert.deepEqual(v[k],row[k],'Migrated field mismatch: '+k);
  assert.equal(c.data().kind,row.kind);
  ids.add(row.evaluationId);(row.kind==='control'?controls:candidates).add(row.candidateId);
  conditions+=v.conditions.length;unknownModel+=Number(v.model===null);unknownRevision+=Number(v.conditionRevision===null);
 }
 assert.equal(candidates.size,110);assert.equal(controls.size,3);assert.equal(ids.size,125);assert.equal(conditions,384);
 assert.equal((await source()).sourceHash,before.sourceHash,'Source history changed during migration');
 const catalog=await require('../functions/explorationCenter').list();
 assert.equal(catalog.items.find(t=>t.contextId===scope)?.status,'active');
 console.log('EXPLORATION_LEGACY_VERIFIED '+JSON.stringify({inserted,processed,candidates:candidates.size,controls:controls.size,evaluations:ids.size,conditions,unknownModel,unknownRevision,sourceUnchanged:true,catalogTasks:catalog.counts.tasks}));
}
if(require.main===module)main().catch(()=>{console.error('EXPLORATION_LEGACY_MIGRATION_FAILED; no secrets or source payload printed; safe to resume with same IDs');process.exitCode=1});
module.exports={source,main};
