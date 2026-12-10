'use strict';
const {getDocumentDb,FieldPath}=require('./documentDb');
const {projectConditions,checkConditions}=require('./contextConditions');
const {createHash}=require('node:crypto');
const db=()=>getDocumentDb(process.env.AGENT_IDEAS_DATABASE_ID||'(default)');
const key=(v,name)=>{if(typeof v!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,159}$/.test(v))throw Error('Invalid '+name);return v};
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const text=(v,n,name)=>{if(typeof v!=='string'||!v.trim()||v.length>n)throw Error('Invalid '+name);return v.trim()};
const iso=v=>v?.toDate?.()?.toISOString?.()||v||null;
const score=v=>{if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>1)throw Error('Invalid score');return v};
function pair(v,a,b){if(!v)return null;const x=score(v[a]),y=score(v[b]);return {[a]:x,[b]:y,margin:Math.round((x-y)*1e8)/1e8}}
function root(database,id){return database.collection('explorationCandidatePools').doc(key(id,'contextId'))}
async function contextExists(database,id,reader=ref=>ref.get()){
 const doc=await reader(database.collection('contexts').doc(key(id,'contextId')));
 if(!doc.exists||id==='private-agent-context')throw Error('Context unavailable');
 return doc;
}
async function contextSet(database,id,reader=ref=>ref.get(),activeOnly=false){
 const doc=await contextExists(database,id,reader);
 if(doc.data().status==='archived'||(activeOnly&&doc.data().status==='paused'))throw Error('Context unavailable');
 const set=projectConditions({...doc.data(),id});
 if(!set||set.status!=='ready')throw Error('Current condition set unavailable');
 return set;
}
async function conditionsGet(input){return contextSet(db(),input.contextId)}
// A canonical reference is supplied explicitly, never inferred from fuzzy titles.
function identityKey(ref){return hash(text(ref,1000,'canonicalRef'))}
function identityDoc(database,id){return database.collection('explorationCandidateIdentities').doc(key(id,'identityId'))}
async function identityLink(input,{database=db()}={}){
 if(input.confirm!==true)throw Error('confirm=true required');
 const contextId=key(input.contextId,'contextId'),candidateId=key(input.candidateId,'candidateId');
 const canonicalRef=text(input.canonicalRef,1000,'canonicalRef'),identityId=identityKey(canonicalRef);
 const candidateRef=root(database,contextId).collection('candidates').doc(candidateId);
 const identity=identityDoc(database,identityId),scope=identity.collection('scopes').doc(contextId);
 return database.runTransaction(async tx=>{
  const [c,i,s]=await Promise.all([tx.get(candidateRef),tx.get(identity),tx.get(scope)]);
  if(!c.exists||c.data().kind==='control')throw Error('Candidate unavailable');
  if(c.data().identityId&&c.data().identityId!==identityId)throw Error('Candidate already linked to another identity');
  if(i.exists&&i.data().canonicalRef!==canonicalRef)throw Error('Identity collision');
  if(s.exists&&s.data().candidateId!==candidateId)throw Error('Identity already mapped to candidate '+s.data().candidateId);
  if(c.data().identityId===identityId&&i.exists&&s.exists)return {identityId,contextId,candidateId,inserted:false};
  if(!i.exists)tx.set(identity,{identityId,canonicalRef,createdAt:new Date().toISOString()});
  if(!s.exists)tx.set(scope,{contextId,candidateId});
  tx.set(candidateRef,{...c.data(),identityId});
  return {identityId,contextId,candidateId,inserted:true};
 });
}
async function identityGet(input,{database=db()}={}){
 if(Boolean(input.identityId)===Boolean(input.canonicalRef))throw Error('Supply exactly one identityId or canonicalRef');
 const id=input.identityId?key(input.identityId,'identityId'):identityKey(input.canonicalRef),ref=identityDoc(database,id),s=await ref.get();
 if(!s.exists)return {found:false,identityId:id,identity:null,scopes:[],nextCursor:null};
 const limit=Math.min(Math.max(Number(input.limit)||20,1),50);
 let q=ref.collection('scopes').orderBy(FieldPath.documentId());
 if(input.cursor){const c=JSON.parse(Buffer.from(input.cursor,'base64url').toString('utf8'));if(c.identityId!==id)throw Error('Invalid cursor');q=q.startAfter(key(c.contextId,'contextId'))}
 const scopes=await q.limit(limit+1).get(),docs=scopes.docs.slice(0,limit),last=docs.at(-1);
 return {found:true,identityId:id,identity:s.data(),scopes:docs.map(d=>d.data()),nextCursor:scopes.docs.length>limit?Buffer.from(JSON.stringify({identityId:id,contextId:last.id})).toString('base64url'):null};
}
const runDoc=(pool,id)=>pool.collection('runs').doc(key(id,'runId'));
function checkRun(snap,revision){
 if(!snap.exists||snap.data().status!=='open')throw Error('Exploration run not open');
 if(snap.data().conditionRevision!==revision)throw Error('Run condition revision differs');
 return snap.data();
}
async function runStart(input,{database=db()}={}){
 if(input.confirm!==true)throw Error('confirm=true required');
 const id=key(input.runId,'runId'),pool=root(database,input.contextId),ref=runDoc(pool,id);
 const objective=text(input.objective,1000,'objective');
 const methodRefs=(input.methodRefs||[]).map(v=>text(v,200,'methodRef'));
 if(methodRefs.length>15||new Set(methodRefs).size!==methodRefs.length)throw Error('Invalid method references');
 const requestHash=hash({id,objective,methodRefs,expectedRevision:input.expectedRevision});
 return database.runTransaction(async tx=>{
  const [p,r]=await Promise.all([tx.get(pool),tx.get(ref)]);
  if(r.exists){const old=r.data();if(old.requestHash!==requestHash)throw Error('Run ID conflict');return {run:old,inserted:false}}
  const set=await contextSet(database,input.contextId,q=>tx.get(q),true);
  if(set.revision!==input.expectedRevision)throw Error('Condition revision changed');
  const previous=p.exists?p.data():{};
  if(previous.openRunId)throw Error('Another exploration run is open');
  const run={id,status:'open',objective,methodRefs,conditionRevision:set.revision,startedAt:new Date().toISOString(),finishedAt:null,evaluationCount:0,pendingRankCount:0,requestHash};
  tx.set(ref,run);tx.set(pool,{...previous,openRunId:id});
  return {run,inserted:true};
 });
}
async function runFinish(input,{database=db()}={}){
 if(input.confirm!==true)throw Error('confirm=true required');
 const id=key(input.runId,'runId'),pool=root(database,input.contextId),ref=runDoc(pool,id);
 const outcome=input.outcome;if(!['candidate_review','no_qualifying_candidate','blocked','interrupted'].includes(outcome))throw Error('Invalid outcome');
 const summary=text(input.summary,3000,'summary'),nextAction=text(input.nextAction,1000,'nextAction');
 const finishHash=hash({outcome,summary,nextAction});
 return database.runTransaction(async tx=>{
  const [p,r]=await Promise.all([tx.get(pool),tx.get(ref)]);
  if(!r.exists)throw Error('Run not found');
  const old=r.data();
  if(old.status==='finished'){if(old.finishHash!==finishHash)throw Error('Finish conflict');return {run:old,updated:false}}
  if(!p.exists||p.data().openRunId!==id||old.status!=='open')throw Error('Run ownership mismatch');
  if(outcome==='candidate_review'&&!old.evaluationCount)throw Error('Candidate review requires recorded evaluation');
  const run={...old,status:'finished',finishedAt:new Date().toISOString(),pendingRankCountAtFinish:old.pendingRankCount||0,outcome,summary,nextAction,finishHash};
  tx.set(ref,run);tx.set(pool,{...p.data(),openRunId:null});
  return {run,updated:true};
 });
}
async function runList(input,{database=db()}={}){
 const pool=root(database,input.contextId);
 // Access to old run evidence does not depend on the current condition revision.
 await contextExists(database,input.contextId);
 const limit=Math.min(Math.max(Number(input.limit)||20,1),50);
 let q=pool.collection('runs').orderBy('startedAt','desc').orderBy(FieldPath.documentId(),'desc');
 if(input.cursor){const c=JSON.parse(Buffer.from(input.cursor,'base64url').toString('utf8'));if(c.contextId!==input.contextId)throw Error('Invalid cursor');q=q.startAfter(c.at,key(c.id,'runId'))}
 const [p,s]=await Promise.all([pool.get(),q.limit(limit+1).get()]);
 const docs=s.docs.slice(0,limit),last=docs.at(-1);
 return {openRunId:p.exists?p.data().openRunId||null:null,items:docs.map(d=>{const {requestHash,finishHash,...v}=d.data();return v}),nextCursor:s.docs.length>limit?Buffer.from(JSON.stringify({contextId:input.contextId,at:last.data().startedAt,id:last.id})).toString('base64url'):null};
}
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
 return {candidateId,evaluationId,...(input.runId?{runId:key(input.runId,'runId')}:{ }),...(input.canonicalRef?{canonicalRef:text(input.canonicalRef,1000,'canonicalRef')}:{ }),title,kind:'candidate',model:input.model?text(input.model,160,'model'):null,overall,conditions,axes,evidence,sourceUrls:refs,conditionRevision:set.revision,conditionSnapshot:set.items.filter(c=>overall||input.assessment===true||seen.has(c.id)),evidenceCheck,evaluatedAt:input.evaluatedAt?text(input.evaluatedAt,100,'evaluatedAt'):null,provenance:'caller-reported',verdict,failure:input.failure?text(input.failure,500,'failure'):null};
}
async function writeRow(database,contextId,row,{expectedRevision=null,reservedRequestHash=null}={}){
 const pool=root(database,contextId),candidateRef=pool.collection('candidates').doc(key(row.candidateId,'candidateId')),evaluationRef=candidateRef.collection('evaluations').doc(key(row.evaluationId,'evaluationId'));
 const payloadHash=hash(row);
 return database.runTransaction(async tx=>{
  // Both backends require reads before writes. Reject stale condition writes in the transaction.
  const reservationRef=candidateRef.collection('rankRequests').doc(row.evaluationId);
  const [candidate,existing,reservation]=await Promise.all([tx.get(candidateRef),tx.get(evaluationRef),tx.get(reservationRef)]);
  if(existing.exists){if(existing.data().payloadHash!==payloadHash)throw Error('Evaluation ID conflict');return {candidateId:row.candidateId,evaluationId:row.evaluationId,inserted:false}}
  if(reservedRequestHash){
   const held=reservation.exists?reservation.data():null;
   if(!held||held.status!=='pending'||held.requestHash!==reservedRequestHash||row.requestHash!==reservedRequestHash||held.runId!==(row.runId||null)||held.conditionRevision!==row.conditionRevision)throw Error('Rank reservation mismatch');
  }else if(reservation.exists)throw Error('Evaluation ID reserved for provider request');
  if(expectedRevision!==null){const set=await contextSet(database,contextId,ref=>tx.get(ref));if(set.revision!==expectedRevision)throw Error('Condition revision changed')}
  const runRef=row.runId?runDoc(pool,row.runId):null;
  const runSnap=runRef?await tx.get(runRef):null;
  const run=runRef?(reservedRequestHash?(runSnap.exists&&runSnap.data().conditionRevision===row.conditionRevision&&['open','finished'].includes(runSnap.data().status)?runSnap.data():null):checkRun(runSnap,row.conditionRevision)):null;
  if(runRef&&!run)throw Error('Reserved run unavailable');
  const lateResult=Boolean(run&&run.status==='finished');
  const previous=candidate.exists?candidate.data():{};
  if(previous.kind==='control'&&row.kind!=='control')throw Error('Research control cannot become a business candidate');
  const identityId=row.canonicalRef?identityKey(row.canonicalRef):previous.identityId||null;
  let identity=null,scope=null,identitySnap=null,scopeSnap=null;
  if(row.canonicalRef){
   if(row.kind==='control')throw Error('Control cannot be linked');
   if(previous.identityId&&previous.identityId!==identityId)throw Error('Candidate already linked to another identity');
   identity=identityDoc(database,identityId);scope=identity.collection('scopes').doc(key(contextId,'contextId'));
   [identitySnap,scopeSnap]=await Promise.all([tx.get(identity),tx.get(scope)]);
   if(identitySnap.exists&&identitySnap.data().canonicalRef!==row.canonicalRef)throw Error('Identity collision');
   if(scopeSnap.exists&&scopeSnap.data().candidateId!==row.candidateId)throw Error('Identity already mapped to candidate '+scopeSnap.data().candidateId);
  }
  const recordedAt=row.recordedAt||new Date().toISOString();
  const previousLatest=previous.latestOverall;
  const updateOverall=!!row.overall&&(!previousLatest||String(recordedAt)>=String(previousLatest.recordedAt));
  const latestOverall=updateOverall?{...row.overall,recordedAt,evaluationId:row.evaluationId,conditionRevision:row.conditionRevision,model:row.model,verdict:row.verdict}:previousLatest||null;
  const latest=String(recordedAt)>=String(previous.updatedAt||'');
  if(identity&&!identitySnap.exists)tx.set(identity,{identityId,canonicalRef:row.canonicalRef,createdAt:recordedAt});
  if(scope&&!scopeSnap.exists)tx.set(scope,{contextId,candidateId:row.candidateId});
  tx.set(evaluationRef,{...row,recordedAt,payloadHash,...(lateResult?{lateResult:true}:{})});
  if(reservedRequestHash)tx.set(reservationRef,{...reservation.data(),status:'completed',completedAt:recordedAt});
  if(runRef&&!lateResult)tx.set(runRef,{...run,evaluationCount:(run.evaluationCount||0)+1,...(reservedRequestHash?{pendingRankCount:Math.max(0,(run.pendingRankCount||0)-1)}:{})});
  tx.set(candidateRef,{...(previous.latestHumanFeedback?{latestHumanFeedback:previous.latestHumanFeedback,humanFeedbackCount:previous.humanFeedbackCount||0}:{}),id:row.candidateId,...(identityId?{identityId}:{}),title:latest?row.title:previous.title,kind:row.kind,createdAt:previous.createdAt||recordedAt,updatedAt:latest?recordedAt:previous.updatedAt,latestOverall,latestSubmitSort:latestOverall?.submit??-1,evaluationCount:(previous.evaluationCount||0)+1,conditionScoreCount:(previous.conditionScoreCount||0)+row.conditions.length,latestVerdict:latest?row.verdict:previous.latestVerdict,latestAxes:row.axes&&latest?row.axes:previous.latestAxes||null,sourceEventId:latest?row.sourceEventId||null:previous.sourceEventId||null});
  return {candidateId:row.candidateId,evaluationId:row.evaluationId,inserted:true};
 });
}
// Rank one explicit condition or the overall submission gate. Only the caller's
// attested public payload is sent. Stored candidate evidence and private condition
// wording stay in Portal. Each provider result (including failure) is preserved.
async function rank(input,{database=db(),decision=require('./cloudDecision')}={}){
 if(input.confirm!==true)throw Error('confirm=true required');
 const candidateId=key(input.candidateId,'candidateId'),evaluationId=key(input.evaluationId,'evaluationId');
 const title=text(input.title,300,'title'),evidence=text(input.evidence,16000,'evidence');
 const conditionId=input.conditionId||null;
 const payload=input.rank;
 if(!decision.validate(payload))throw Error('Invalid or unsanitized public rank payload');
 const labels=conditionId?['met','not_met']:['submit','reject'];
 if(payload.candidates.length!==2||labels.some(id=>!payload.candidates.some(c=>c.id===id)))throw Error('Expected pair of decision labels');
 const runId=input.runId?key(input.runId,'runId'):null;
 const canonicalRef=input.canonicalRef?text(input.canonicalRef,1000,'canonicalRef'):null;
 const requestHash=hash({candidateId,evaluationId,conditionId,expectedRevision:input.expectedRevision,title,evidence,payload,...(runId?{runId}:{}),...(canonicalRef?{canonicalRef}:{})});
 const contextId=key(input.contextId,'contextId'),pool=root(database,contextId),candidateRef=pool.collection('candidates').doc(candidateId);
 const ref=candidateRef.collection('evaluations').doc(evaluationId),reservationRef=candidateRef.collection('rankRequests').doc(evaluationId);
 // Reserve the ID and canonical identity in a single database transaction BEFORE calling the provider.
 // An uncertain/crashed dispatch is never automatically retried under the same ID.
 const reservation=await database.runTransaction(async tx=>{
  const [old,held,c]=await Promise.all([tx.get(ref),tx.get(reservationRef),tx.get(candidateRef)]);
  if(old.exists){if(old.data().requestHash!==requestHash)throw Error('Evaluation ID conflict');return {status:'completed',result:old.data().providerResult}}
  if(held.exists){if(held.data().requestHash!==requestHash)throw Error('Evaluation ID conflict');return {status:'pending',reservedAt:held.data().reservedAt}}
  const set=await contextSet(database,contextId,q=>tx.get(q));
  if(input.expectedRevision!==set.revision)throw Error('Condition revision changed');
  if(conditionId&&!set.items.some(x=>x.id===conditionId))throw Error('Unknown condition');
  const runRef=runId?runDoc(pool,runId):null,run=runRef?checkRun(await tx.get(runRef),set.revision):null;
  const reservedAt=new Date().toISOString(),previous=c.exists?c.data():null;
  if(previous?.kind==='control')throw Error('Research control cannot be ranked as a business candidate');
  let identity=null,scope=null,i=null,s=null,identityId=null;
  if(canonicalRef){
   identityId=identityKey(canonicalRef);identity=identityDoc(database,identityId);scope=identity.collection('scopes').doc(contextId);
   [i,s]=await Promise.all([tx.get(identity),tx.get(scope)]);
   if(previous?.kind==='control')throw Error('Control cannot be linked');
   if(previous?.identityId&&previous.identityId!==identityId)throw Error('Candidate already linked to another identity');
   if(i.exists&&i.data().canonicalRef!==canonicalRef)throw Error('Identity collision');
   if(s.exists&&s.data().candidateId!==candidateId)throw Error('Identity already mapped to candidate '+s.data().candidateId);
  }
  if(identity&&!i.exists)tx.set(identity,{identityId,canonicalRef,createdAt:reservedAt});
  if(scope&&!s.exists)tx.set(scope,{contextId,candidateId});
  if(identity)tx.set(candidateRef,{...(previous||{id:candidateId,title,kind:'candidate',createdAt:reservedAt,updatedAt:reservedAt,latestOverall:null,latestSubmitSort:-1,evaluationCount:0,conditionScoreCount:0,latestVerdict:'unverified'}),identityId});
  tx.set(reservationRef,{requestHash,status:'pending',reservedAt,runId,conditionRevision:set.revision});
  if(runRef)tx.set(runRef,{...run,pendingRankCount:(run.pendingRankCount||0)+1});
  return {status:'reserved',set};
 });
 if(reservation.status==='completed')return {candidateId,evaluationId,inserted:false,status:'completed',result:reservation.result};
 if(reservation.status==='pending')return {candidateId,evaluationId,inserted:false,status:'pending',reservedAt:reservation.reservedAt,result:null};
 const set=reservation.set;
 let result;
 try{result=await decision.rank(payload)}catch{result={mode:'unavailable',reason:'PROVIDER_EXCEPTION',results:[]}}
 const scores=new Map((Array.isArray(result?.results)?result.results:[]).map(c=>[c.id,c.score]));
 const complete=result?.mode==='advisory'&&labels.every(id=>typeof scores.get(id)==='number'&&Number.isFinite(scores.get(id))&&scores.get(id)>=0&&scores.get(id)<=1);
 const overall=complete&&!conditionId?pair({submit:scores.get('submit'),reject:scores.get('reject')},'submit','reject'):null;
 const conditions=complete&&conditionId?[{id:conditionId,...pair({met:scores.get('met'),notMet:scores.get('not_met')},'met','notMet')}]:[];
 result=result||{mode:'unavailable',reason:'EMPTY_PROVIDER_RESULT',results:[]};
 const row={candidateId,evaluationId,...(runId?{runId}:{}),...(canonicalRef?{canonicalRef}:{}),title,kind:'candidate',model:result.model||null,overall,conditions,axes:null,evidence,conditionRevision:set.revision,conditionSnapshot:set.items.filter(c=>!conditionId||c.id===conditionId),evaluatedAt:new Date().toISOString(),provenance:'provider-result',verdict:'unverified',failure:complete?null:result.reason||'INCOMPLETE_PROVIDER_RESULT',providerResult:result,requestHash,publicRankInput:payload};
 // The immutable snapshot is valid as a historical record even if the Context
 // changes while a provider request is in flight. No result is an approval.
 const saved=await writeRow(database,input.contextId,row,{reservedRequestHash:requestHash});
 return {...saved,status:'completed',result};
}
async function record(input){const database=db(),set=await contextSet(database,input.contextId);const row=validateRecord(input,set);return writeRow(database,input.contextId,row,{expectedRevision:set.revision})}
// Human judgments are an independent, append-only history, never AI evaluations.
async function feedbackRecord(input,{database=db(),source='owner-chat'}={}){
 if(input.confirm!==true)throw Error('confirm=true required');
 const contextId=key(input.contextId,'contextId'),feedbackId=key(input.feedbackId,'feedbackId');
 if(!Array.isArray(input.candidateIds)||!input.candidateIds.length||input.candidateIds.length>50)throw Error('Expected 1–50 explicit candidate IDs');
 const ids=input.candidateIds.map(id=>key(id,'candidateId')).sort();
 if(new Set(ids).size!==ids.length)throw Error('Duplicate candidate ID');
 if(!['pass','fail','partial','withdrawn'].includes(input.verdict))throw Error('Invalid human verdict');
 const userWords=text(input.userWords,2000,'userWords');
 const sourceEventId=input.sourceEventId?key(input.sourceEventId,'sourceEventId'):null;
 const observedAt=input.observedAt?new Date(input.observedAt).toISOString():null;
 if(observedAt&&observedAt>new Date().toISOString())throw Error('Future feedback time');
 const payload={feedbackId,verdict:input.verdict,userWords,source,sourceEventId,observedAt,scope:input.batch===true||ids.length>1?'explicit_batch':'individual'};
 const payloadHash=hash(payload),pool=root(database,contextId);
 const refs=ids.map(id=>pool.collection('candidates').doc(id));
 return database.runTransaction(async tx=>{
  await contextExists(database,contextId,ref=>tx.get(ref));
  const snapshots=await Promise.all(refs.map(ref=>tx.get(ref)));
  const historyRefs=refs.map(ref=>ref.collection('humanFeedback').doc(feedbackId));
  const histories=await Promise.all(historyRefs.map(ref=>tx.get(ref)));
  for(let i=0;i<ids.length;i++){
   if(!snapshots[i].exists||snapshots[i].data().kind==='control')throw Error('Candidate unavailable: '+ids[i]);
   if(histories[i].exists&&histories[i].data().payloadHash!==payloadHash)throw Error('Human feedback ID conflict');
  }
  const recordedAt=new Date().toISOString(),effectiveAt=observedAt||recordedAt;
  // Historical import must not attribute a later AI re-score to an earlier owner judgment.
  const historical=await Promise.all(refs.map(async(ref,i)=>{
   const old=snapshots[i].data();
   if(histories[i].exists||!observedAt||String(old.updatedAt||'')<=effectiveAt)return null;
   const s=await tx.get(ref.collection('evaluations').orderBy('recordedAt','desc').limit(100));
   return s.docs.map(d=>d.data()).filter(v=>v.recordedAt&&v.recordedAt<=effectiveAt).sort((a,b)=>String(b.recordedAt).localeCompare(String(a.recordedAt))||String(b.evaluationId).localeCompare(String(a.evaluationId)));
  }));
  let inserted=0;
  for(let i=0;i<ids.length;i++){
   if(histories[i].exists)continue;
   const old=snapshots[i].data(),past=historical[i],overallRow=past?.find(v=>v.overall),axesRow=past?.find(v=>v.axes);
   const aiAtFeedback=past===null?(old.latestOverall||null):overallRow?{...overallRow.overall,recordedAt:overallRow.recordedAt,evaluationId:overallRow.evaluationId,conditionRevision:overallRow.conditionRevision??null,model:overallRow.model??null,verdict:overallRow.verdict??null}:null;
   const row={...payload,candidateId:ids[i],recordedAt,effectiveAt,aiAtFeedback,axesAtFeedback:past===null?(old.latestAxes||null):axesRow?.axes||null,aiSnapshotSource:past===null?'candidate_projection':overallRow?'historical_evaluation':'historical_unavailable'};
   tx.set(historyRefs[i],{...row,payloadHash});
   const latest=old.latestHumanFeedback;
   const newer=!latest||effectiveAt>=latest.effectiveAt;
   tx.set(refs[i],{...old,latestHumanFeedback:newer?row:latest,humanFeedbackCount:(old.humanFeedbackCount||0)+1});
   inserted++;
  }
  return {contextId,feedbackId,requested:ids.length,inserted,candidateIds:ids};
 });
}
async function feedbackList(input,{database=db()}={}){
 await contextExists(database,input.contextId);
 const ref=root(database,input.contextId).collection('candidates').doc(key(input.candidateId,'candidateId'));
 const d=await ref.get();if(!d.exists||d.data().kind==='control')throw Error('Candidate unavailable');
 const limit=Math.min(Math.max(Number(input.limit)||20,1),50);
 let q=ref.collection('humanFeedback').orderBy('effectiveAt','desc').orderBy(FieldPath.documentId(),'desc');
 if(input.cursor){const c=JSON.parse(Buffer.from(input.cursor,'base64url').toString('utf8'));if(c.contextId!==input.contextId||c.candidateId!==input.candidateId)throw Error('Invalid cursor');q=q.startAfter(c.at,key(c.id,'feedbackId'))}
 const snap=await q.limit(limit+1).get(),docs=snap.docs.slice(0,limit),last=docs.at(-1);
 return {items:docs.map(d=>{const {payloadHash,...row}=d.data();return row}),nextCursor:snap.docs.length>limit?Buffer.from(JSON.stringify({contextId:input.contextId,candidateId:input.candidateId,at:last.data().effectiveAt,id:last.id})).toString('base64url'):null};
}
async function list(input,{database=db()}={}){
 await contextExists(database,input.contextId);const pool=root(database,input.contextId),limit=Math.min(Math.max(Number(input.limit)||20,1),50);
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
async function get(input,{database=db()}={}){
 await contextExists(database,input.contextId);const ref=root(database,input.contextId).collection('candidates').doc(key(input.candidateId,'candidateId')),d=await ref.get();if(!d.exists)throw Error('Candidate not found');
 const limit=Math.min(Math.max(Number(input.limit)||20,1),30);let q=ref.collection('evaluations').orderBy('recordedAt','desc').orderBy(FieldPath.documentId(),'desc');
 if(input.cursor){const c=JSON.parse(Buffer.from(input.cursor,'base64url').toString('utf8'));if(c.id!==input.candidateId||c.contextId!==input.contextId)throw Error('Invalid cursor');q=q.startAfter(c.at,key(c.eval,'evaluationId'))}
 const s=await q.limit(limit+1).get(),docs=s.docs.slice(0,limit),last=docs.at(-1);
 return {candidate:d.data(),evaluations:docs.map(x=>{const {payloadHash,...v}=x.data();return v}),nextCursor:s.docs.length>limit?Buffer.from(JSON.stringify({id:input.candidateId,contextId:input.contextId,at:last.data().recordedAt,eval:last.id})).toString('base64url'):null};
}
module.exports={conditionsGet,record,rank,list,get,validateRecord,writeRow,runStart,runFinish,runList,identityLink,identityGet,feedbackRecord,feedbackList};
