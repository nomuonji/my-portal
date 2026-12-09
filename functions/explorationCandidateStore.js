'use strict';
const {getDocumentDb,FieldPath}=require('./documentDb');
const {projectConditions,checkConditions}=require('./contextConditions');
const {parseLegacy}=require('./explorationLegacyImport');
const {createHash}=require('node:crypto');
const db=()=>getDocumentDb(process.env.AGENT_IDEAS_DATABASE_ID||'(default)');
const key=(v,name)=>{if(typeof v!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,159}$/.test(v))throw Error('Invalid '+name);return v};
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const text=(v,n,name)=>{if(typeof v!=='string'||!v.trim()||v.length>n)throw Error('Invalid '+name);return v.trim()};
const iso=v=>v?.toDate?.()?.toISOString?.()||v||null;
const score=v=>{if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>1)throw Error('Invalid score');return v};
function pair(v,a,b){if(!v)return null;const x=score(v[a]),y=score(v[b]);return {[a]:x,[b]:y,margin:Math.round((x-y)*1e8)/1e8}}
function root(database,id){return database.collection('explorationCandidatePools').doc(key(id,'contextId'))}
async function contextSet(database,id,reader=ref=>ref.get()){
 const doc=await reader(database.collection('contexts').doc(key(id,'contextId')));
 if(!doc.exists||doc.data().status==='archived'||id==='private-agent-context')throw Error('Context unavailable');
 const set=projectConditions({...doc.data(),id});
 if(!set||set.status!=='ready')throw Error('Current condition set unavailable');
 return set;
}
async function conditionsGet(input){return contextSet(db(),input.contextId)}
function validateRecord(input,set){
 if(input.confirm!==true)throw Error('confirm=true required');
 if(input.expectedRevision!==set.revision)throw Error('Condition revision changed');
 const candidateId=key(input.candidateId,'candidateId'),evaluationId=key(input.evaluationId,'evaluationId');
 const title=text(input.title,300,'title'),evidence=text(input.evidence,16000,'evidence');
 const ids=new Set(set.items.map(x=>x.id)),seen=new Set();
 const conditions=(input.conditions||[]).map(c=>{if(!ids.has(c.id)||seen.has(c.id))throw Error('Unknown or duplicate condition');seen.add(c.id);return {id:c.id,...pair(c,'met','notMet')}});
 const overall=pair(input.overall,'submit','reject');
 if(!overall&&!conditions.length&&!input.failure&&input.assessment!==true)throw Error('Missing score, assessment or failure');
 const axes=input.axes??null;if(axes!==null&&(!Array.isArray(axes)||axes.length!==9||axes.some(v=>!Number.isInteger(v)||v<1||v>5)))throw Error('Invalid 9-axis diagnosis');
 const verdict=input.verdict||'unverified';if(!['unverified','not_adopted','not_applicable'].includes(verdict))throw Error('Research record cannot grant approval');
 const judgments=input.judgments??[];
 const evidenceCheck=input.assessment===true?checkConditions(set,{expectedRevision:set.revision,judgments}):null;
 if(judgments.length&&input.assessment!==true)throw Error('Judgments require assessment=true');
 const refs=(input.sourceUrls||[]).map(v=>{const u=new URL(v);if(!['https:','http:'].includes(u.protocol)||u.username||u.password||v.length>1000)throw Error('Invalid source URL');return v});
 return {candidateId,evaluationId,title,kind:'candidate',model:input.model?text(input.model,160,'model'):null,overall,conditions,axes,evidence,sourceUrls:refs,conditionRevision:set.revision,conditionSnapshot:set.items.filter(c=>overall||input.assessment===true||seen.has(c.id)),evidenceCheck,evaluatedAt:input.evaluatedAt?text(input.evaluatedAt,100,'evaluatedAt'):null,provenance:'caller-reported',verdict,failure:input.failure?text(input.failure,500,'failure'):null};
}
async function writeRow(database,contextId,row,{expectedRevision=null}={}){
 const pool=root(database,contextId),candidateRef=pool.collection('candidates').doc(key(row.candidateId,'candidateId')),evaluationRef=candidateRef.collection('evaluations').doc(key(row.evaluationId,'evaluationId'));
 const payloadHash=hash(row);
 return database.runTransaction(async tx=>{
  // Both backends require reads before writes. Reject stale condition writes in the transaction.
  const [candidate,existing]=await Promise.all([tx.get(candidateRef),tx.get(evaluationRef)]);
  if(existing.exists){if(existing.data().payloadHash!==payloadHash)throw Error('Evaluation ID conflict');return {candidateId:row.candidateId,evaluationId:row.evaluationId,inserted:false}}
  if(expectedRevision!==null){const set=await contextSet(database,contextId,ref=>tx.get(ref));if(set.revision!==expectedRevision)throw Error('Condition revision changed')}
  const previous=candidate.exists?candidate.data():{};
  const recordedAt=row.recordedAt||new Date().toISOString();
  const previousLatest=previous.latestOverall;
  const updateOverall=!!row.overall&&(!previousLatest||String(recordedAt)>=String(previousLatest.recordedAt));
  const latestOverall=updateOverall?{...row.overall,recordedAt,evaluationId:row.evaluationId,conditionRevision:row.conditionRevision,model:row.model,verdict:row.verdict}:previousLatest||null;
  const latest=String(recordedAt)>=String(previous.updatedAt||'');
  tx.set(evaluationRef,{...row,recordedAt,payloadHash});
  tx.set(candidateRef,{id:row.candidateId,title:latest?row.title:previous.title,kind:row.kind,createdAt:previous.createdAt||recordedAt,updatedAt:latest?recordedAt:previous.updatedAt,latestOverall,latestSubmitSort:latestOverall?.submit??-1,evaluationCount:(previous.evaluationCount||0)+1,conditionScoreCount:(previous.conditionScoreCount||0)+row.conditions.length,latestVerdict:latest?row.verdict:previous.latestVerdict,latestAxes:row.axes&&latest?row.axes:previous.latestAxes||null,sourceEventId:latest?row.sourceEventId||null:previous.sourceEventId||null});
  return {candidateId:row.candidateId,evaluationId:row.evaluationId,inserted:true};
 });
}
// Rank one explicit condition or the overall submission gate. Only the caller's
// attested public payload is sent. Stored candidate evidence and private condition
// wording stay in Portal. Each provider result (including failure) is preserved.
async function rank(input,{database=db(),decision=require('./cloudDecision')}={}){
 const set=await contextSet(database,input.contextId);
 if(input.expectedRevision!==set.revision)throw Error('Condition revision changed');
 if(input.confirm!==true)throw Error('confirm=true required');
 const candidateId=key(input.candidateId,'candidateId'),evaluationId=key(input.evaluationId,'evaluationId');
 const title=text(input.title,300,'title'),evidence=text(input.evidence,16000,'evidence');
 const conditionId=input.conditionId||null;
 if(conditionId&&!set.items.some(c=>c.id===conditionId))throw Error('Unknown condition');
 const payload=input.rank;
 if(!decision.validate(payload))throw Error('Invalid or unsanitized public rank payload');
 const labels=conditionId?['met','not_met']:['submit','reject'];
 if(payload.candidates.length!==2||labels.some(id=>!payload.candidates.some(c=>c.id===id)))throw Error('Expected pair of decision labels');
 const requestHash=hash({candidateId,evaluationId,conditionId,expectedRevision:input.expectedRevision,title,evidence,payload});
 const ref=root(database,input.contextId).collection('candidates').doc(candidateId).collection('evaluations').doc(evaluationId),old=await ref.get();
 if(old.exists){if(old.data().requestHash!==requestHash)throw Error('Evaluation ID conflict');return {candidateId,evaluationId,inserted:false,result:old.data().providerResult}}
 const result=await decision.rank(payload);
 const scores=new Map(result.results.map(c=>[c.id,c.score]));
 const complete=result.mode==='advisory'&&labels.every(id=>scores.has(id));
 const overall=complete&&!conditionId?pair({submit:scores.get('submit'),reject:scores.get('reject')},'submit','reject'):null;
 const conditions=complete&&conditionId?[{id:conditionId,...pair({met:scores.get('met'),notMet:scores.get('not_met')},'met','notMet')}]:[];
 const row={candidateId,evaluationId,title,kind:'candidate',model:result.model||null,overall,conditions,axes:null,evidence,conditionRevision:set.revision,conditionSnapshot:set.items.filter(c=>!conditionId||c.id===conditionId),evaluatedAt:new Date().toISOString(),provenance:'provider-result',verdict:'unverified',failure:complete?null:result.reason||'INCOMPLETE_PROVIDER_RESULT',providerResult:result,requestHash,publicRankInput:payload};
 // The immutable snapshot is valid as a historical record even if the Context
 // changes while a provider request is in flight. No result is an approval.
 const saved=await writeRow(database,input.contextId,row);
 return {...saved,result};
}
async function record(input){const database=db(),set=await contextSet(database,input.contextId);const row=validateRecord(input,set);return writeRow(database,input.contextId,row,{expectedRevision:set.revision})}
async function list(input){
 const database=db();await contextSet(database,input.contextId);const pool=root(database,input.contextId),limit=Math.min(Math.max(Number(input.limit)||20,1),50);
 const field=input.sort==='recent'?'updatedAt':'latestSubmitSort';
 const query=String(input.query||'').trim().toLowerCase().slice(0,300),includeControls=input.includeControls===true;
 let q=pool.collection('candidates').orderBy(field,'desc').orderBy(FieldPath.documentId(),'desc');
 if(input.cursor){const c=JSON.parse(Buffer.from(input.cursor,'base64url').toString('utf8'));if(c.field!==field||c.query!==query||c.includeControls!==includeControls||c.contextId!==input.contextId)throw Error('Invalid cursor');q=q.startAfter(c.value,key(c.id,'cursor id'))}
 // Bounded scan and explicit continuation even if a text-filtered page has no hits.
 const scanLimit=query||!includeControls?Math.max(100,limit+1):limit+1;
 const snap=await q.limit(scanLimit).get(),items=[];let scanned=0,last=null;
 for(const d of snap.docs){if(items.length>=limit)break;scanned++;last=d;const row=d.data();if((includeControls||row.kind!=='control')&&(!query||[d.id,row.title].some(v=>String(v).toLowerCase().includes(query))))items.push(row)}
 const more=scanned<snap.docs.length||snap.docs.length===scanLimit;
 return {items,scanned,sort:field,nextCursor:more&&last?Buffer.from(JSON.stringify({field,query,includeControls,contextId:input.contextId,value:last.data()[field],id:last.id})).toString('base64url'):null};
}
async function get(input){
 const database=db();await contextSet(database,input.contextId);const ref=root(database,input.contextId).collection('candidates').doc(key(input.candidateId,'candidateId')),d=await ref.get();if(!d.exists)throw Error('Candidate not found');
 const limit=Math.min(Math.max(Number(input.limit)||20,1),30);let q=ref.collection('evaluations').orderBy('recordedAt','desc').orderBy(FieldPath.documentId(),'desc');
 if(input.cursor){const c=JSON.parse(Buffer.from(input.cursor,'base64url').toString('utf8'));if(c.id!==input.candidateId||c.contextId!==input.contextId)throw Error('Invalid cursor');q=q.startAfter(c.at,key(c.eval,'evaluationId'))}
 const s=await q.limit(limit+1).get(),docs=s.docs.slice(0,limit),last=docs.at(-1);
 return {candidate:d.data(),evaluations:docs.map(x=>{const {payloadHash,...v}=x.data();return v}),nextCursor:s.docs.length>limit?Buffer.from(JSON.stringify({id:input.candidateId,contextId:input.contextId,at:last.data().recordedAt,eval:last.id})).toString('base64url'):null};
}
async function migrate(input){
 if(input.contextId!=='alchemy-system')throw Error('Only legacy alchemy log format supported');
 const database=db();await contextSet(database,input.contextId);
 // Read originals only for the explicit migration operation, never on normal listing.
 const history=await require('./contextRegistry').listEvents({contextId:input.contextId,limit:100});
 if(history.count>=100)throw Error('Legacy history window may be incomplete; exact event migration required');
 const plan=parseLegacy(history.items.filter(e=>{const n=Number(e.summary?.match(/^Clef候補保存\s*(\d+)/)?.[1]);return n>=1&&n<=29}));
 const summary={candidateCount:plan.candidateCount,controlCount:plan.controlCount,evaluationCount:plan.rows.length,conditionCount:plan.conditionCount,issues:plan.issues};
 if(input.confirm!==true)return summary;
 if(plan.issues.length||plan.candidateCount!==110||plan.controlCount!==3||plan.conditionCount!==384||plan.rows.length!==125)throw Error('Legacy inventory differs from reviewed migration counts');
 // Bounded, resumable writes. The cursor is the offset in the immutable reviewed ordering.
 const offset=Number(input.offset)||0;if(!Number.isInteger(offset)||offset<0||offset>=plan.rows.length)throw Error('Invalid offset');
 const batch=plan.rows.slice(offset,offset+10),out=[];
 for(const row of batch)out.push(await writeRow(database,input.contextId,row));
 return {...summary,inserted:out.filter(x=>x.inserted).length,processed:out.length,nextOffset:offset+batch.length<plan.rows.length?offset+batch.length:null};
}
module.exports={conditionsGet,record,rank,list,get,migrate,validateRecord,writeRow};
