'use strict';
const {getDocumentDb,FieldValue}=require('./documentDb');
const {resolveOwnerUid}=require('./xResearchMcp');
const {LEGACY,kinds,idOk,digest,cleanRecord,validateLinks,seedFromLegacy,projection,err,check}=require('./selfModelSchema');
const db=()=>getDocumentDb(process.env.AGENT_IDEAS_DATABASE_ID||'(default)');
const env=n=>{try{return process.env[n]||globalThis.Netlify?.env?.get(n)||'';}catch{return process.env[n]||'';}};
const stamp=()=>FieldValue.serverTimestamp();
const iso=v=>v?.toDate?.()?.toISOString?.()||(typeof v==='string'?v:null);
async function owner(auth){return resolveOwnerUid(auth,{ownerUid:env('SELF_MODEL_OWNER_UID')||env('X_RESEARCH_MCP_OWNER_UID'),ownerEmail:env('SELF_MODEL_OWNER_EMAIL')||env('X_RESEARCH_MCP_OWNER_EMAIL')});}
async function webOwner(auth,user){const uid=await owner(auth);if(!user?.uid||user.uid!==uid)err('SELF_MODEL_FORBIDDEN',403);return uid;}
function clientHash(clientId){check(typeof clientId==='string'&&clientId.length>0&&clientId.length<=4096);return digest(clientId);}
function refs(uid){const modelId=digest(uid);const database=db();return {database,modelId,model:database.collection('selfModels').doc(modelId),records:database.collection('selfModelRecords'),events:database.collection('selfModelEvents'),grants:database.collection('selfModelGrants'),legacy:database.collection('contexts').doc(LEGACY)};}
const recordRef=(r,id)=>r.records.doc(r.modelId+'-'+id);
const eventRef=(r,key)=>r.events.doc(r.modelId+'-'+digest(key));
const own=(doc,uid,r)=>doc.ownerId===uid&&doc.modelId===r.modelId;
function safeRecord(doc){const d=doc.data();return {id:d.id,kind:d.kind,data:d.data,revision:d.revision,updatedAt:iso(d.updatedAt)};}
async function mcpOwner(authAdmin,auth,access){if(auth?.kind!=='access'||!auth.clientId)err('SELF_MODEL_FORBIDDEN',403);const uid=await owner(authAdmin),r=refs(uid);const g=await r.grants.doc(r.modelId+'-'+clientHash(auth.clientId)).get();if(!g.exists||!own(g.data(),uid,r)||g.data().active!==true||!g.data().permissions?.includes(access))err('SELF_MODEL_CLIENT_APPROVAL_REQUIRED',403);return uid;}
function pairing(auth){if(auth?.kind!=='access'||!auth.clientId)err('SELF_MODEL_FORBIDDEN',403);return {clientFingerprint:clientHash(auth.clientId),instruction:'Open the owner-only Self Model UI and approve this client fingerprint explicitly.'};}
async function setGrant(uid,input){const {clientFingerprint,active,permissions}=input;if(!/^[a-f0-9]{64}$/.test(clientFingerprint)||typeof active!=='boolean'||!Array.isArray(permissions)||permissions.some(p=>!['read','write'].includes(p)))err('SELF_MODEL_INVALID');const r=refs(uid);await r.grants.doc(r.modelId+'-'+clientFingerprint).set({modelId:r.modelId,ownerId:uid,clientFingerprint,active,permissions:[...new Set(permissions)],updatedAt:stamp()});return {clientFingerprint,active,permissions};}
async function grants(uid){const r=refs(uid),snap=await r.grants.where('modelId','==',r.modelId).limit(100).get();return {items:snap.docs.filter(d=>own(d.data(),uid,r)).map(d=>({clientFingerprint:d.data().clientFingerprint,active:d.data().active,permissions:d.data().permissions}))};}
async function migrate(uid){
 const r=refs(uid);return r.database.runTransaction(async tx=>{
  const [m,legacy]=await Promise.all([tx.get(r.model),tx.get(r.legacy)]);
  if(m.exists){if(!own(m.data(),uid,r))err('SELF_MODEL_FORBIDDEN',403);return {initialized:true,revision:m.data().revision,count:m.data().recordCount,reused:true};}
  if(!legacy.exists)err('SELF_MODEL_SOURCE_MISSING',409);
  const raw=legacy.data();let state;try{state=JSON.parse(raw.currentState);}catch{err('SELF_MODEL_MIGRATION_SCHEMA',409);}
  const items=seedFromLegacy(state),now=stamp(),sourceRevision=raw.revision;
  // Preserve the exact old snapshot in protected events; no individual data in Git or generic Context projection.
  for(const item of items)tx.set(recordRef(r,item.id),{...item,modelId:r.modelId,ownerId:uid,revision:1,createdAt:now,updatedAt:now});
  tx.set(eventRef(r,'migration-v2'),{modelId:r.modelId,ownerId:uid,kind:'migration',revisionAfter:1,sourceRevision,sourceDigest:digest(raw.currentState),legacySnapshot:{title:raw.title,summary:raw.summary,purpose:raw.purpose,decisions:raw.decisions,currentState:raw.currentState,nextActions:raw.nextActions},recordIds:items.map(i=>i.id),createdAt:now});
  tx.set(r.model,{modelId:r.modelId,ownerId:uid,schemaVersion:1,revision:1,recordCount:items.length,sourceRevision,sourceDigest:digest(raw.currentState),createdAt:now,updatedAt:now});
  tx.update(r.legacy,{title:'自己モデル',summary:'本人の方向性を探索する専用モデルへの参照',purpose:'具体的な活動の発見と本人の判断による更新',decisions:'専用モデルが正本',currentState:'自己モデルに移行済み',nextActions:'専用画面と認可済みMCPを使用',revision:Number(sourceRevision)+1,updatedAt:now});
  return {initialized:true,revision:1,count:items.length,reused:false};
 });
}
async function get(uid,input={}){
 const r=refs(uid),m=await r.model.get();if(!m.exists)return {initialized:false,revision:0,items:[],migrationAvailable:(await r.legacy.get()).exists};if(!own(m.data(),uid,r))err('SELF_MODEL_FORBIDDEN',403);
 if(input.kind!==undefined&&!kinds.has(input.kind))err('SELF_MODEL_INVALID');
 const limit=Math.min(Math.max(Number(input.limit)||60,1),100);
 let query=r.records.where('modelId','==',r.modelId);if(input.kind)query=query.where('kind','==',input.kind);
 // Order by stable document id; opaque cursors never include personal data.
 query=query.orderBy('id');if(input.cursor){check(idOk(input.cursor));query=query.startAfter(input.cursor);}
 const snap=await query.limit(limit+1).get();const items=snap.docs.filter(d=>own(d.data(),uid,r)).slice(0,limit).map(safeRecord);
 return {initialized:true,revision:m.data().revision,recordCount:m.data().recordCount,items,nextCursor:snap.docs.length>limit?items.at(-1)?.id:null,updatedAt:iso(m.data().updatedAt)};
}
async function allRecords(tx,r,uid){const snap=await tx.get(r.records.where('modelId','==',r.modelId).limit(2001));if(snap.docs.length>2000)err('SELF_MODEL_CAPACITY',409);return snap.docs.filter(d=>own(d.data(),uid,r)).map(safeRecord);}
async function revise(uid,input={},actor='owner-ui'){
 const {expectedRevision,idempotencyKey,reason,operations}=input;check(Number.isInteger(expectedRevision)&&expectedRevision>=1&&typeof idempotencyKey==='string'&&idempotencyKey.length>=8&&idempotencyKey.length<=160&&typeof reason==='string'&&reason.trim().length>0&&reason.length<=600&&Array.isArray(operations)&&operations.length>=1&&operations.length<=30);
 const changes=operations.map(o=>{check(o&&o.op==='upsert');return cleanRecord(o.record);});check(new Set(changes.map(c=>c.id)).size===changes.length);
 const r=refs(uid),event=eventRef(r,idempotencyKey),requestDigest=digest({expectedRevision,reason,changes});
 return r.database.runTransaction(async tx=>{
  const [m,prior]=await Promise.all([tx.get(r.model),tx.get(event)]);
  if(!m.exists||!own(m.data(),uid,r))err('SELF_MODEL_NOT_INITIALIZED',409);
  if(prior.exists){if(!own(prior.data(),uid,r)||prior.data().requestDigest!==requestDigest)err('SELF_MODEL_IDEMPOTENCY_CONFLICT',409);return {revision:prior.data().revisionAfter,reused:true};}
  if(m.data().revision!==expectedRevision)err('SELF_MODEL_REVISION_CONFLICT',409);
  const old=await allRecords(tx,r,uid),map=new Map(old.map(x=>[x.id,x])),before=[];
  for(const c of changes){const p=map.get(c.id);if(p){check(p.kind===c.kind);if(['evidence','axis','observation','trajectory'].includes(c.kind))err('SELF_MODEL_IMMUTABLE_ADD_NEW_RECORD',409);before.push(p);}map.set(c.id,c);}
  validateLinks([...map.values()]);
  if(map.size>2000)err('SELF_MODEL_CAPACITY',409);
  const now=stamp(),revision=expectedRevision+1;
  for(const c of changes){const ref=recordRef(r,c.id);const previous=old.find(x=>x.id===c.id);if(previous)tx.update(ref,{data:c.data,revision:previous.revision+1,updatedAt:now});else tx.set(ref,{...c,modelId:r.modelId,ownerId:uid,revision:1,createdAt:now,updatedAt:now});}
  tx.set(event,{modelId:r.modelId,ownerId:uid,kind:'revision',requestDigest,revisionBefore:expectedRevision,revisionAfter:revision,actor,reason,before,after:changes,createdAt:now});
  tx.update(r.model,{revision,recordCount:map.size,updatedAt:now});return {revision,recordCount:map.size,reused:false};
 });
}
async function observe(uid,input,actor='owner-ui'){check(Array.isArray(input.records)&&input.records.every(r=>['evidence','observation','trajectory'].includes(r.kind)));return revise(uid,{...input,operations:input.records.map(record=>({op:'upsert',record}))},actor);}
async function plan(uid){const r=refs(uid);const m=await r.model.get();if(!m.exists||!own(m.data(),uid,r))err('SELF_MODEL_NOT_INITIALIZED',409);const snap=await r.records.where('modelId','==',r.modelId).limit(2001).get();if(snap.docs.length>2000)err('SELF_MODEL_CAPACITY',409);const p=projection(snap.docs.filter(d=>own(d.data(),uid,r)).map(safeRecord));return {revision:m.data().revision,questions:[...(p.unknown||[]),...(p.tension||[])].filter(r=>r.data.status!=='closed').map(r=>({id:r.id,question:r.data.question})),explorations:(p.exploration||[]).map(r=>({id:r.id,question:r.data.question,status:r.data.status})),instruction:'Compare distinct real cases, record the owner response, and keep unknowns unresolved until evidence exists. Do not export private model data.'};}
async function history(uid,input={}){
 const r=refs(uid),model=await r.model.get();if(!model.exists||!own(model.data(),uid,r))err('SELF_MODEL_NOT_INITIALIZED',409);
 const limit=Math.min(Math.max(Number(input.limit)||30,1),100);
 let q=r.events.where('modelId','==',r.modelId).orderBy('revisionAfter','desc');
 if(input.before!==undefined){check(Number.isInteger(input.before)&&input.before>0);q=q.startAfter(input.before);}
 const snap=await q.limit(limit+1).get(),items=snap.docs.filter(d=>own(d.data(),uid,r)).slice(0,limit).map(doc=>{const d=doc.data();return {kind:d.kind,revision:d.revisionAfter,reason:d.reason||'初期移行',actor:d.actor||'migration',createdAt:iso(d.createdAt),changes:d.kind==='migration'?d.recordIds?.length||0:d.after?.length||0};});
 return {items,nextBefore:snap.docs.length>limit?items.at(-1)?.revision:null};
}
module.exports={owner,webOwner,mcpOwner,pairing,setGrant,grants,migrate,get,revise,observe,plan,history,clientHash};
