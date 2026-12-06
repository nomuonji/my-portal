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
function refs(uid){const modelId=digest(uid);const database=db();return {database,modelId,model:database.collection('selfModels').doc(modelId),records:database.collection('selfModelRecords'),shards:database.collection('selfModelEmbeddingShards'),staging:database.collection('selfModelEmbeddingStaging'),events:database.collection('selfModelEvents'),legacy:database.collection('contexts').doc(LEGACY)};}
const recordRef=(r,id)=>r.records.doc(r.modelId+'-'+id);
const eventRef=(r,key)=>r.events.doc(r.modelId+'-'+digest(key));
const own=(doc,uid,r)=>doc.ownerId===uid&&doc.modelId===r.modelId;
function safeRecord(doc){const d=doc.data();return {id:d.id,kind:d.kind,data:d.data,revision:d.revision,updatedAt:iso(d.updatedAt)};}
// Caller must already have passed the shared MCP bearer and secure-signing checks.
async function mcpOwner(authAdmin,auth){if(!['access','access-key'].includes(auth?.kind)||!auth.clientId)err('SELF_MODEL_FORBIDDEN',403);return owner(authAdmin);}
async function migrate(uid){
 const r=refs(uid);return r.database.runTransaction(async tx=>{
  const m=await tx.get(r.model),legacy=await tx.get(r.legacy);
  if(m.exists){if(!own(m.data(),uid,r))err('SELF_MODEL_FORBIDDEN',403);return {initialized:true,revision:m.data().revision,count:m.data().recordCount,reused:true};}
  if(!legacy.exists)err('SELF_MODEL_SOURCE_MISSING',409);
  const raw=legacy.data();if(raw.selfModelErased===true)err('SELF_MODEL_SOURCE_ERASED',409);let state;try{state=JSON.parse(raw.currentState);}catch{err('SELF_MODEL_MIGRATION_SCHEMA',409);}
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
 const r=refs(uid),m=await r.model.get();if(!m.exists){const source=await r.legacy.get();return {initialized:false,revision:0,items:[],migrationAvailable:source.exists&&source.data().selfModelErased!==true,erased:source.data()?.selfModelErased===true};}if(!own(m.data(),uid,r))err('SELF_MODEL_FORBIDDEN',403);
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
  const m=await tx.get(r.model),prior=await tx.get(event);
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
 const snap=await q.limit(limit+1).get(),items=snap.docs.filter(d=>own(d.data(),uid,r)).slice(0,limit).map(doc=>{const d=doc.data();return {kind:d.kind,revision:d.revisionAfter,reason:d.reason||'初期移行',actor:d.actor||'migration',createdAt:iso(d.createdAt),changes:d.kind==='migration'?d.recordIds?.length||0:d.kind==='remove'?d.before?.length||0:d.after?.length||0};});
 return {items,nextBefore:snap.docs.length>limit?items.at(-1)?.revision:null};
}

// Read a complete, consistent export in the owner's browser only. No external destinations.
async function readOwned(tx,collection,r,uid,limit=2000){
 const snap=await tx.get(collection.where('modelId','==',r.modelId).limit(limit+1));
 if(snap.docs.length>limit)err('SELF_MODEL_CAPACITY',409);
 if(snap.docs.some(d=>!own(d.data(),uid,r)))err('SELF_MODEL_FORBIDDEN',403);
 return snap.docs;
}
async function legacyEvents(tx,r){
 const snap=await tx.get(r.database.collection('contextEvents').where('contextId','==',LEGACY).limit(2001));
 if(snap.docs.length>2000)err('SELF_MODEL_CAPACITY',409);
 return snap.docs;
}
function omitIdentity(d){const {ownerId,modelId,...rest}=d;return rest;}
async function exportModel(uid){
 const r=refs(uid);
 return r.database.runTransaction(async tx=>{
  const m=await tx.get(r.model);if(!m.exists||!own(m.data(),uid,r))err('SELF_MODEL_NOT_INITIALIZED',409);
  const records=await readOwned(tx,r.records,r,uid),events=await readOwned(tx,r.events,r,uid),old=await legacyEvents(tx,r);
  return {schemaVersion:1,exportedAt:new Date().toISOString(),revision:m.data().revision,records:records.map(safeRecord),events:events.map(d=>omitIdentity(d.data())),legacyEvents:old.map(d=>({id:d.id,...d.data()})),note:'Private owner export. External backups are outside this export.'};
 });
}
// Remove from the current model without misrepresenting retained audit history as erased.
// The owner must remove dependent references or records in the same operation.
async function removeRecords(uid,input={}){
 const {ids,expectedRevision,reason,idempotencyKey}=input;
 check(Array.isArray(ids)&&ids.length>=1&&ids.length<=30&&ids.every(idOk)&&new Set(ids).size===ids.length&&Number.isInteger(expectedRevision)&&expectedRevision>=1&&typeof reason==='string'&&reason.trim().length>0&&reason.length<=600&&typeof idempotencyKey==='string'&&idempotencyKey.length>=8&&idempotencyKey.length<=160);
 const r=refs(uid),event=eventRef(r,idempotencyKey),requestDigest=digest({ids,expectedRevision,reason,op:'remove'});
 return r.database.runTransaction(async tx=>{
  const m=await tx.get(r.model),prior=await tx.get(event);
  if(!m.exists||!own(m.data(),uid,r))err('SELF_MODEL_NOT_INITIALIZED',409);
  if(prior.exists){if(!own(prior.data(),uid,r)||prior.data().requestDigest!==requestDigest)err('SELF_MODEL_IDEMPOTENCY_CONFLICT',409);return {revision:prior.data().revisionAfter,reused:true,historyRetained:true};}
  if(m.data().revision!==expectedRevision)err('SELF_MODEL_REVISION_CONFLICT',409);
  const old=await allRecords(tx,r,uid),chosen=new Set(ids),before=old.filter(x=>chosen.has(x.id)),remain=old.filter(x=>!chosen.has(x.id));check(before.length===ids.length,'SELF_MODEL_REFERENCE');
  validateLinks(remain);
  const revision=expectedRevision+1,now=stamp();
  const shards=await readOwned(tx,r.shards,r,uid,100);
  const staging=await readOwned(tx,r.staging,r,uid,100);
  for(const d of [...shards,...staging])tx.delete(d.ref);
  for(const id of ids)tx.delete(recordRef(r,id));
  tx.set(event,{modelId:r.modelId,ownerId:uid,kind:'remove',actor:'owner-ui',reason,requestDigest,revisionBefore:expectedRevision,revisionAfter:revision,before,after:[],createdAt:now});
  tx.update(r.model,{revision,recordCount:remain.length,updatedAt:now,embeddingIndex:null,embeddingManifest:null});
  return {revision,recordCount:remain.length,historyRetained:true};
 });
}
// Owner-only explicit complete erasure of the active model, its audit history, legacy events,
// and any retired grant records. Never invoked by deployment or agents. External backups are not in scope.
async function erase(uid,input={}){
 check(input.confirmation==='ERASE SELF MODEL'&&Number.isInteger(input.expectedRevision)&&input.expectedRevision>=1);
 const r=refs(uid);
 return r.database.runTransaction(async tx=>{
  const m=await tx.get(r.model),legacy=await tx.get(r.legacy);
  if(!m.exists||!own(m.data(),uid,r))err('SELF_MODEL_NOT_INITIALIZED',409);
  if(m.data().revision!==input.expectedRevision)err('SELF_MODEL_REVISION_CONFLICT',409);
  const records=await readOwned(tx,r.records,r,uid),events=await readOwned(tx,r.events,r,uid),retiredGrants=await readOwned(tx,r.database.collection('selfModelGrants'),r,uid),shards=await readOwned(tx,r.shards,r,uid,100),staging=await readOwned(tx,r.staging,r,uid,100),old=await legacyEvents(tx,r);
  // Do not partially erase if the backend would exceed its atomic write limit.
  const size=records.length+events.length+retiredGrants.length+shards.length+staging.length+old.length+2;
  if(size>450&&require('./documentDb').backend()!=='turso')err('SELF_MODEL_CAPACITY',409);
  for(const d of [...records,...events,...retiredGrants,...shards,...staging,...old])tx.delete(d.ref);
  tx.delete(r.model);
  if(legacy.exists)tx.set(r.legacy,{title:'自己モデル',summary:'本人がデータを消去済み',purpose:'自己理解の探索',decisions:'',currentState:'消去済み',nextActions:'',domains:['self-model'],projectIds:[],status:'active',revision:Number(legacy.data().revision||0)+1,selfModelErased:true,updatedAt:stamp()});
  return {erased:true,records:records.length,events:events.length+old.length,externalBackupsNotCovered:true};
 });
}
async function createEmpty(uid,input={}){
 check(input.confirm===true);const r=refs(uid);
 return r.database.runTransaction(async tx=>{
  const m=await tx.get(r.model),legacy=await tx.get(r.legacy);
  if(m.exists)err('SELF_MODEL_ALREADY_INITIALIZED',409);
  if(legacy.exists&&legacy.data().selfModelErased!==true)err('SELF_MODEL_MIGRATION_REQUIRED',409);
  const now=stamp();tx.set(r.model,{modelId:r.modelId,ownerId:uid,schemaVersion:1,revision:1,recordCount:0,createdAt:now,updatedAt:now});return {initialized:true,revision:1,recordCount:0};
 });
}
async function vector(uid){
 const r=refs(uid);return r.database.runTransaction(async tx=>{
  const m=await tx.get(r.model);if(!m.exists||!own(m.data(),uid,r))err('SELF_MODEL_NOT_INITIALIZED',409);
  const rows=await allRecords(tx,r,uid),superseded=new Set(rows.map(x=>x.data.supersedes).filter(Boolean)),active=rows.filter(x=>!superseded.has(x.id));
  const axes=active.filter(x=>x.kind==='axis').sort((a,b)=>(a.data.axisKey||a.id).localeCompare(b.data.axisKey||b.id));
  const dimensions=axes.map(a=>({axisId:a.id,axisKey:a.data.axisKey||a.id,definitionVersion:a.data.version,type:a.data.type,scale:a.data.scale||null}));
  const projections={};
  for(const aspect of ['position','aspiration','importance']){
   const values=axes.map(a=>{const v=active.filter(x=>x.kind==='observation'&&x.data.axisId===a.id&&x.data.axisVersion===a.data.version&&x.data.aspect===aspect);
    if(v.length!==1||v[0].data.valueState!=='numeric')return null;
    return v[0].data.value;});
   projections[aspect]={values,mask:values.map(v=>v!==null),coverage:axes.length?values.filter(v=>v!==null).length/axes.length:0};
  }
  return {schemaVersion:1,modelRevision:m.data().revision,dimensionSignature:digest(dimensions),dimensions,projections,note:'Numeric observations only. Missing and competing observations remain null. No external embedding, no total score.'};
 });
}


async function initializeVerified(uid){
 const r=refs(uid);let stage='source-read';
 try{
  const source=await r.legacy.get(),before=await r.model.get();
  if(!source.exists)err('SELF_MODEL_SOURCE_MISSING',409);
  let raw=source.data(),seed;
  if(before.exists){
   if(!own(before.data(),uid,r))err('SELF_MODEL_FORBIDDEN',403);
   const e=await eventRef(r,'migration-v2').get();
   if(!e.exists||!own(e.data(),uid,r))err('SELF_MODEL_MIGRATION_RECEIPT_MISSING',409);
   const receipt=e.data(),snapshot=receipt.legacySnapshot;
   if(!snapshot||digest(snapshot.currentState)!==receipt.sourceDigest)err('SELF_MODEL_MIGRATION_RECEIPT_INVALID',409);
   raw={...snapshot,revision:receipt.sourceRevision};
   if(before.data().revision!==1)return {verified:false,alreadyInitialized:true,revision:before.data().revision,count:before.data().recordCount};
  }
  stage='seed-validation';seed=seedFromLegacy(JSON.parse(raw.currentState));
  stage='migration-transaction';const result=await migrate(uid);
  stage='record-readback';
  const actual=[];let cursor;
  do{const page=await get(uid,{cursor,limit:100});if(!page.initialized||page.revision!==result.revision)err('SELF_MODEL_READBACK_REVISION',409);actual.push(...page.items);cursor=page.nextCursor;}while(cursor);
  if(result.count!==seed.length||actual.length!==seed.length)err('SELF_MODEL_READBACK_COUNT',409);
  const byId=new Map(actual.map(x=>[x.id,x]));
  const {isDeepStrictEqual}=require('node:util');
  for(const item of seed){const saved=byId.get(item.id);if(!saved||saved.kind!==item.kind||!isDeepStrictEqual(saved.data,item.data))err('SELF_MODEL_READBACK_MISMATCH',409);}
  stage='pointer-readback';const after=(await r.legacy.get()).data();
  if(after.revision!==Number(raw.revision)+1||after.currentState!=='自己モデルに移行済み')err('SELF_MODEL_POINTER_MISMATCH',409);
  const counts={};for(const item of actual)counts[item.kind]=(counts[item.kind]||0)+1;
  return {verified:true,revision:result.revision,count:actual.length,counts,reused:result.reused};
 }catch(e){const msg=String(e?.message||'');const code=/^SELF_MODEL_[A-Z_]+$/.test(msg)?msg:/^[A-Za-z0-9_/-]{1,80}$/.test(String(e?.code||''))?String(e.code):'SELF_MODEL_UNCLASSIFIED';throw Object.assign(Error(code),{stage,status:Number(e?.status)||500});}
}


// Private derived index, sharded in the existing document store. No source text is persisted.
async function completeEmbeddingRecords(tx,r,uid,m){
 const docs=await readOwned(tx,r.records,r,uid);
 if(docs.length!==m.recordCount)err('SELF_MODEL_EMBEDDING_SOURCE_COUNT',409);
 return docs.map(safeRecord).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
}
async function readEmbeddingShards(tx,r,uid,m){
 const helper=require('./selfModelEmbedding'),manifest=m.embeddingManifest;
 if(!manifest||manifest.schemaVersion!==2||!helper.sameModel(manifest.embedding))return null;
 const docs=await readOwned(tx,r.shards,r,uid,100);
 const shards=docs.map(d=>d.data()).sort((a,b)=>a.ordinal-b.ordinal);
 if(shards.length!==manifest.shardCount||shards.some((s,i)=>s.ordinal!==i||s.sourceRevision!==manifest.sourceRevision||!Array.isArray(s.rows)||s.rows.length>helper.SHARD_SIZE))err('SELF_MODEL_EMBEDDING_SHARDS',409);
 const rows=shards.flatMap(s=>s.rows);
 if(rows.length!==manifest.rowCount||new Set(rows.map(x=>x.recordId)).size!==manifest.recordCount)err('SELF_MODEL_EMBEDDING_SHARDS',409);
 return {schemaVersion:2,embedding:manifest.embedding,sourceRevision:manifest.sourceRevision,rows,canaries:manifest.canaries};
}
async function embeddingInput(uid){
 const r=refs(uid),helper=require('./selfModelEmbedding');
 return r.database.runTransaction(async tx=>{
  const snap=await tx.get(r.model);if(!snap.exists||!own(snap.data(),uid,r))err('SELF_MODEL_NOT_INITIALIZED',409);
  const m=snap.data(),records=await completeEmbeddingRecords(tx,r,uid,m),preparedChunks=helper.chunks(records,true);
  if(!preparedChunks.length||preparedChunks.length>helper.MAX_CHUNKS)err('SELF_MODEL_EMBEDDING_CAPACITY',409);
  return {source:{revision:m.revision,records,preparedChunks},prior:helper.prior(await readEmbeddingShards(tx,r,uid,m))};
 });
}
// Staged upload is not visible until full validation and atomic manifest publication.
// All chunks use one owner/revision/upload ID. A new begin discards abandoned transfers.
const UPLOAD_ROWS=16;
const uploadKey=(r,id,n)=>r.modelId+'-'+id+'-'+n;
function validUpload(id){check(typeof id==='string'&&/^[a-f0-9]{32}$/.test(id),'SELF_MODEL_EMBEDDING_INVALID');}
async function beginEmbeddingUpload(uid,input){
 const r=refs(uid),h=require('./selfModelEmbedding');
 validUpload(input.uploadId);check(Number.isInteger(input.sourceRevision)&&Number.isInteger(input.rowCount)&&input.rowCount>0&&input.rowCount<=h.MAX_CHUNKS&&h.sameModel(input.embedding)&&input.schemaVersion===2,'SELF_MODEL_EMBEDDING_INVALID');
 check(Array.isArray(input.canaries)&&input.canaries.length===h.CANARIES.length,'SELF_MODEL_EMBEDDING_INVALID');input.canaries.forEach(h.decode);
 return r.database.runTransaction(async tx=>{
  const snap=await tx.get(r.model);if(!snap.exists||!own(snap.data(),uid,r))err('SELF_MODEL_NOT_INITIALIZED',409);
  if(snap.data().revision!==input.sourceRevision)err('SELF_MODEL_REVISION_CONFLICT',409);
  const records=await completeEmbeddingRecords(tx,r,uid,snap.data());check(h.chunks(records).length===input.rowCount,'SELF_MODEL_EMBEDDING_INVALID');
  const old=await readOwned(tx,r.staging,r,uid,100);for(const d of old)tx.delete(d.ref);
  const count=Math.ceil(input.rowCount/UPLOAD_ROWS);
  tx.set(r.staging.doc(uploadKey(r,input.uploadId,'header')),{modelId:r.modelId,ownerId:uid,uploadId:input.uploadId,sourceRevision:input.sourceRevision,rowCount:input.rowCount,batchCount:count,embedding:input.embedding,canaries:input.canaries,createdAt:stamp()});
  return {batchSize:UPLOAD_ROWS,batchCount:count};
 });
}
async function uploadEmbeddingBatch(uid,input){
 const r=refs(uid),h=require('./selfModelEmbedding');validUpload(input.uploadId);
 check(Number.isInteger(input.ordinal)&&input.ordinal>=0&&Array.isArray(input.rows)&&input.rows.length>0&&input.rows.length<=UPLOAD_ROWS,'SELF_MODEL_EMBEDDING_INVALID');
 return r.database.runTransaction(async tx=>{
  const snap=await tx.get(r.model),header=await tx.get(r.staging.doc(uploadKey(r,input.uploadId,'header')));
  if(!snap.exists||!own(snap.data(),uid,r))err('SELF_MODEL_NOT_INITIALIZED',409);
  if(!header.exists||!own(header.data(),uid,r))err('SELF_MODEL_EMBEDDING_UPLOAD_MISSING',409);
  const m=header.data();if(snap.data().revision!==m.sourceRevision)err('SELF_MODEL_REVISION_CONFLICT',409);
  check(input.ordinal<m.batchCount&&input.rows.length===Math.min(UPLOAD_ROWS,m.rowCount-input.ordinal*UPLOAD_ROWS),'SELF_MODEL_EMBEDDING_INVALID');
  const records=await completeEmbeddingRecords(tx,r,uid,snap.data()),expected=h.chunks(records).slice(input.ordinal*UPLOAD_ROWS,(input.ordinal+1)*UPLOAD_ROWS);
  const rows=expected.map((x,i)=>{const v=input.rows[i];check(v&&Object.keys(x).every(k=>x[k]===v[k])&&Number.isFinite(v.x)&&Number.isFinite(v.y)&&Math.abs(v.x)<=4&&Math.abs(v.y)<=4,'SELF_MODEL_EMBEDDING_INVALID');h.decode(v.vector);return {...x,vector:v.vector,x:v.x,y:v.y};});
  tx.set(r.staging.doc(uploadKey(r,input.uploadId,input.ordinal)),{modelId:r.modelId,ownerId:uid,uploadId:input.uploadId,sourceRevision:m.sourceRevision,ordinal:input.ordinal,rows});
  return {ordinal:input.ordinal,count:rows.length};
 });
}
async function publishEmbedding(tx,r,uid,m,index,records,staging=[]){
 const h=require('./selfModelEmbedding');if(index?.sourceRevision!==m.revision)err('SELF_MODEL_REVISION_CONFLICT',409);
 const validated=h.validate(index,records,m.revision);
 const old=await readOwned(tx,r.shards,r,uid,100);
 const shardCount=Math.ceil(validated.rows.length/h.SHARD_SIZE),desired=new Set();
 for(let i=0;i<shardCount;i++){
  const id=r.modelId+'-'+i;desired.add(id);
  tx.set(r.shards.doc(id),{modelId:r.modelId,ownerId:uid,sourceRevision:m.revision,ordinal:i,rows:validated.rows.slice(i*h.SHARD_SIZE,(i+1)*h.SHARD_SIZE)});
 }
 for(const doc of old)if(!desired.has(doc.id))tx.delete(doc.ref);
 for(const doc of staging)tx.delete(doc.ref);
 tx.update(r.model,{embeddingIndex:null,embeddingManifest:{schemaVersion:2,embedding:validated.embedding,sourceRevision:m.revision,recordCount:records.length,rowCount:validated.rows.length,shardCount,canaries:validated.canaries}});
 return {sourceRevision:m.revision,count:validated.rows.length,recordCount:records.length,dimension:validated.embedding.dimension};
}
async function finalizeEmbeddingUpload(uid,input){
 const r=refs(uid);validUpload(input.uploadId);
 return r.database.runTransaction(async tx=>{
  const snap=await tx.get(r.model);if(!snap.exists||!own(snap.data(),uid,r))err('SELF_MODEL_NOT_INITIALIZED',409);
  const staging=await readOwned(tx,r.staging,r,uid,100),docs=staging.map(d=>d.data()).filter(d=>d.uploadId===input.uploadId);
  const h=docs.find(d=>d.ordinal===undefined);if(!h)err('SELF_MODEL_EMBEDDING_UPLOAD_MISSING',409);
  const batches=docs.filter(d=>Number.isInteger(d.ordinal)).sort((a,b)=>a.ordinal-b.ordinal);
  check(batches.length===h.batchCount&&batches.every((b,i)=>b.ordinal===i&&b.sourceRevision===h.sourceRevision),'SELF_MODEL_EMBEDDING_UPLOAD_INCOMPLETE');
  const records=await completeEmbeddingRecords(tx,r,uid,snap.data());
  const index={schemaVersion:2,embedding:h.embedding,sourceRevision:h.sourceRevision,canaries:h.canaries,rows:batches.flatMap(b=>b.rows)};
  return publishEmbedding(tx,r,uid,snap.data(),index,records,staging);
 });
}
async function saveEmbeddingIndex(uid,index){
 const r=refs(uid);return r.database.runTransaction(async tx=>{
  const snap=await tx.get(r.model);if(!snap.exists||!own(snap.data(),uid,r))err('SELF_MODEL_NOT_INITIALIZED',409);
  if(index?.sourceRevision!==snap.data().revision)err('SELF_MODEL_REVISION_CONFLICT',409);
  const records=await completeEmbeddingRecords(tx,r,uid,snap.data());
  return publishEmbedding(tx,r,uid,snap.data(),index,records);
 });
}
async function getEmbeddingIndex(uid){
 const r=refs(uid),helper=require('./selfModelEmbedding');
 return r.database.runTransaction(async tx=>{
  const snap=await tx.get(r.model);if(!snap.exists||!own(snap.data(),uid,r))err('SELF_MODEL_NOT_INITIALIZED',409);
  const m=snap.data(),manifest=m.embeddingManifest;
  if(!manifest||manifest.sourceRevision!==m.revision||manifest.schemaVersion!==2||!helper.sameModel(manifest.embedding))return {status:manifest||m.embeddingIndex?'stale':'missing',sourceRevision:m.revision};
  const index=await readEmbeddingShards(tx,r,uid,m),records=await completeEmbeddingRecords(tx,r,uid,m);
  if(!index||manifest.recordCount!==records.length)err('SELF_MODEL_EMBEDDING_SHARDS',409);
  const validated=helper.validate(index,records,m.revision);
  return {status:'ready',index:validated,recordCount:records.length,texts:Object.fromEntries(helper.chunks(records,true).map(x=>[x.id,x.text]))};
 });
}
module.exports={beginEmbeddingUpload,uploadEmbeddingBatch,finalizeEmbeddingUpload,embeddingInput,saveEmbeddingIndex,getEmbeddingIndex,owner,webOwner,mcpOwner,migrate,get,revise,observe,plan,history,exportModel,removeRecords,erase,createEmpty,vector,initializeVerified,clientHash};
