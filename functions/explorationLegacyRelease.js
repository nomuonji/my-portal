'use strict';
// Fixed legacy history, domain-separated proof. No arbitrary Context or payload writes.
const {createHmac,createHash,timingSafeEqual}=require('node:crypto');
const {createAuthConfig}=require('./mcpAuthConfig');
const ACTION='my-portal:exploration-legacy-release:v1';
const scope='alchemy-system';
const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
function valid(body){
 if(!body||!['preview','batch','finalize'].includes(body.action))return false;
 if(!Number.isInteger(body.offset)||body.offset<0||body.offset>124||body.offset%10!==0)return false;
 if(body.action!=='batch'&&body.offset!==0)return false;
 return body.action==='preview'?body.sourceHash==='':typeof body.sourceHash==='string'&&/^[a-f0-9]{64}$/.test(body.sourceHash);
}
function sign(key,b){return createHmac('sha256',key).update(ACTION+'\n'+JSON.stringify([b.action,b.offset,b.sourceHash,b.timestamp])).digest('hex')}
function makeProof(env,input,now=Date.now()){
 const b={action:input.action,offset:input.offset??0,sourceHash:input.sourceHash??'',timestamp:String(now)};
 if(!valid(b))throw Error('INVALID_MIGRATION_REQUEST');
 return {...b,signature:sign(createAuthConfig(env).signingKey(),b)};
}
function verifyProof(env,b,now=Date.now()){
 const key=createAuthConfig(env).configuredSigningKey();
 if(!key||!valid(b)||Object.keys(b).sort().join(',')!=='action,offset,signature,sourceHash,timestamp'||typeof b.timestamp!=='string'||!/^\d{13}$/.test(b.timestamp)||Math.abs(now-Number(b.timestamp))>120000||typeof b.signature!=='string'||!/^[a-f0-9]{64}$/.test(b.signature))return false;
 return timingSafeEqual(Buffer.from(sign(key,b),'hex'),Buffer.from(b.signature,'hex'));
}
function fail(stage){const e=Error('EXPLORATION_LEGACY_UNVERIFIED');e.stage=stage;throw e}
const expected={candidateCount:110,controlCount:3,evaluationCount:125,conditionCount:384};
function reviewedPlan(events,parser=require('./explorationLegacyImport').parseLegacy){
 const selected=events.filter(e=>{const n=Number(e.summary?.match(/^Clef候補保存\s*(\d+)/)?.[1]);return n>=1&&n<=29}).sort((a,b)=>String(a.id).localeCompare(String(b.id)));
 const plan=parser(selected);
 const counts={candidateCount:plan.candidateCount,controlCount:plan.controlCount,evaluationCount:plan.rows.length,conditionCount:plan.conditionCount};
 if(selected.length!==31||plan.issues.length||Object.keys(expected).some(k=>counts[k]!==expected[k])||new Set(plan.rows.map(x=>x.evaluationId)).size!==125)fail('source-inventory');
 return {plan,counts,sourceHash:digest(selected.map(e=>({id:e.id,summary:e.summary,detail:e.detail,createdAt:e.createdAt})))};
}
function verifyRow(row,candidate,evaluation){
 if(!candidate.exists||!evaluation.exists)fail('readback-missing');
 const v=evaluation.data(),c=candidate.data();
 if(v.payloadHash!==digest(row)||c.kind!==row.kind)fail('readback-hash');
 // DB serialization may change object key order, but all values must match.
 if(!Object.keys(row).every(k=>require('node:util').isDeepStrictEqual(v[k],row[k])))fail('readback-field');
 return {conditionCount:v.conditions.length,unknownModel:Number(v.model===null),unknownRevision:Number(v.conditionRevision===null)};
}
async function execute(input,{database,registry=require('./contextRegistry'),store=require('./explorationCandidateStore')}={}){
 if(!valid(input))fail('invalid-request');
 let stage='backend';
 try{
  const db=database||require('./documentDb').getDocumentDb(process.env.AGENT_IDEAS_DATABASE_ID||'(default)');
  stage='source-read';
  const h=await registry.listEvents({contextId:scope,limit:100});
  if(h.count>=100)fail('source-window');
  const {plan,counts,sourceHash}=reviewedPlan(h.items);
  if(input.action==='preview'){
   stage='current-conditions';await store.conditionsGet({contextId:scope});
   return {verified:true,action:'preview',...counts,sourceHash};
  }
  if(sourceHash!==input.sourceHash)fail('source-changed');
  const pool=db.collection('explorationCandidatePools').doc(scope);
  if(input.action==='batch'){
   const batch=plan.rows.slice(input.offset,input.offset+10);let inserted=0,conditions=0,unknownModel=0,unknownRevision=0;
   stage='write';
   for(const row of batch){
    const r=await store.writeRow(db,scope,row);inserted+=Number(r.inserted===true);
   }
   stage='readback';
   for(const row of batch){
    const c=pool.collection('candidates').doc(row.candidateId);
    const [candidate,evaluation]=await Promise.all([c.get(),c.collection('evaluations').doc(row.evaluationId).get()]);
    const v=verifyRow(row,candidate,evaluation);conditions+=v.conditionCount;unknownModel+=v.unknownModel;unknownRevision+=v.unknownRevision;
   }
   return {verified:true,action:'batch',sourceHash,offset:input.offset,processed:batch.length,inserted,conditions,unknownModel,unknownRevision,nextOffset:input.offset+batch.length<125?input.offset+batch.length:null};
  }
  stage='candidate-projections';
  const expectedRows=new Map();
  for(const row of plan.rows){const e=expectedRows.get(row.candidateId)||{kind:row.kind,evals:0,conditions:0};e.evals++;e.conditions+=row.conditions.length;expectedRows.set(row.candidateId,e)}
  const candidates=await pool.collection('candidates').limit(500).get();
  const actual=new Map(candidates.docs.map(d=>[d.id,d.data()]));
  for(const [id,e] of expectedRows){const v=actual.get(id);if(!v||v.kind!==e.kind||v.evaluationCount<e.evals||v.conditionScoreCount<e.conditions)fail('candidate-projection-mismatch')}
  stage='catalog';
  const catalog=await require('./explorationCenter').list();
  if(catalog.items.find(t=>t.contextId===scope)?.status!=='active')fail('catalog-state');
  return {verified:true,action:'finalize',...counts,sourceHash,sourceUnchanged:true,catalogTasks:catalog.counts.tasks};
 }catch(e){if(e?.stage)throw e;fail(stage)}
}
module.exports={makeProof,verifyProof,reviewedPlan,verifyRow,execute,expected};
