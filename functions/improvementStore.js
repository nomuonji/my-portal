// Structured problem state is owned by its Context; attempts are separate immutable-history records.
const crypto=require('node:crypto');
const {getDocumentDb}=require('./documentDb');
const db=()=>getDocumentDb(process.env.AGENT_IDEAS_DATABASE_ID||'(default)');
const statuses=['open','investigating','validating','blocked','parked','resolved','reopened','superseded'];
const outcomes=['effective','partial','ineffective','inconclusive','abandoned'];
const id=(v)=>{if(typeof v!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_.()-]{0,159}$/.test(v))throw Error('Invalid identifier');return v;};
const str=(v,n=2000)=>{if(typeof v!=='string'||!v.trim()||v.length>n)throw Error('Required text or length invalid');return v.trim();};
const refs=(v=[])=>{if(!Array.isArray(v)||v.length>50)throw Error('Invalid references');return [...new Set(v.map(x=>str(x,500)))];};
const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
const legacyDigest=d=>hash(JSON.stringify([d.currentState||'',d.nextActions||'']));
const norm=v=>str(v,1000).normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
const now=()=>new Date().toISOString();
const stateOf=d=>d.improvement||{schemaVersion:1,mode:'shadow',activeProblemId:null,sectionProblemId:null,problems:[],sequence:0};
const problem=(s,k)=>{const p=s.problems.find(x=>x.id===id(k));if(!p)throw Error('Problem not found');return p;};
function pathOf(s,k){const result=[],seen=new Set();while(k){if(seen.has(k))throw Error('Problem cycle');seen.add(k);const p=problem(s,k);result.unshift(p);k=p.parentId;}return result;}
function validate(s){
 require('./improvementGraph').validateProblems(s);
 if(!['shadow','active'].includes(s.mode)||s.problems.length>100)throw Error('Invalid problem state or capacity; split Context deliberately');
 if(new Set(s.problems.map(p=>p.id)).size!==s.problems.length)throw Error('Duplicate problem ID');
 for(const p of s.problems){pathOf(s,p.id);if(!statuses.includes(p.status))throw Error('Invalid status');if(p.status==='resolved'&&s.problems.some(x=>x.parentId===p.id&&!require('./improvementGraph').childSatisfied(s,x)))throw Error('Unresolved child');}
 if(s.activeProblemId&&pathOf(s,s.activeProblemId).some(p=>['resolved','parked','blocked','superseded'].includes(p.status)))throw Error('Active path cannot be resolved, parked or blocked');
 if(s.activeProblemId&&(!s.sectionProblemId||!pathOf(s,s.activeProblemId).some(p=>p.id===s.sectionProblemId)))throw Error('Focus must be inside the research section');
 if(s.mode==='active'&&!s.problems.length)throw Error('No problems to activate');
 if(Buffer.byteLength(JSON.stringify(s))>250000)throw Error('Problem state capacity exceeded; split Context deliberately');
 return s;
}
function position(s){if(!s||s.mode!=='active')return null;
 if(!s.activeProblemId&&!s.sectionProblemId)return {activePath:'',pathLabels:[],current:'',goal:'',exit:'',next:'',explicit:false};
 const path=pathOf(s,s.activeProblemId||s.sectionProblemId),leaf=path.at(-1),section=problem(s,s.sectionProblemId||leaf.id);
 return {activePath:path.map(p=>p.id).join(' > '),pathLabels:path.map(p=>p.title),current:leaf.title,goal:section.goal,exit:section.criteria.map(c=>c.text).join(' / '),next:leaf.nextAction||'',explicit:true,problemOrigin:section.origin,problemStatus:leaf.status,sectionProblemId:section.id};
}
function makeProblem(input){
 const criteria=input.criteria;
 if(!Array.isArray(criteria)||!criteria.length||criteria.length>20)throw Error('At least one explicit resolution criterion required');
 const normalized=criteria.map(c=>({id:id(c.id),text:str(c.text,2000),requiresHuman:c.requiresHuman===true}));
 if(new Set(normalized.map(c=>c.id)).size!==normalized.length)throw Error('Duplicate criteria');
 return {id:id(input.id),parentId:input.parentId?id(input.parentId):null,title:str(input.title,220),origin:str(input.origin,3000),goal:str(input.goal,2000),criteria:normalized,status:'open',nextAction:input.nextAction?str(input.nextAction,2000):'',sourceRefs:refs(input.sourceRefs),constraints:refs(input.constraints),resolution:null,createdAt:now(),updatedAt:now()};
}
// Return the parent contract at the operation boundary, not another ledger or a stop gate.
function continuation(s,sectionId){
 if(s.mode!=='active'||!sectionId)return null;
 const section=problem(s,sectionId),path=pathOf(s,sectionId);
 const inactive=path.find(p=>['parked','blocked','superseded','resolved'].includes(p.status));
 const focus=s.sectionProblemId===sectionId&&s.activeProblemId?problem(s,s.activeProblemId):null;
 const resolved=section.status==='resolved';
 return {sectionId,sectionStatus:section.status,sectionGoal:section.goal,
  unresolvedCriteria:resolved?[]:section.criteria.map(c=>({id:c.id,text:c.text,requiresHuman:c.requiresHuman===true})),
  currentProblemId:focus?.id||null,recordedNextAction:focus?.nextAction||null,
  decision:resolved?'section_resolved_check_requested_scope':inactive?'section_inactive_check_actual_constraints':'parent_unresolved_choose_next_operation',
  note:resolved?'Only this section is resolved; check the requested scope before ending.':inactive?'Respect the recorded state and actual constraints; do not reopen or change scope without evidence.':'This operation ended, not the request. Use the recorded parent criteria and observed result to select and execute the next useful authorized action if available. The recorded next action is a hint, not proof of feasibility or novelty. No extra read or status write is required.'};
}
async function mutate(input,action){
 if(input.confirm!==true)throw Error('confirm=true required');
 if(!Number.isInteger(input.expectedRevision)||input.expectedRevision<1)throw Error('expectedRevision required');
 const contextId=id(input.contextId),database=db(),ref=database.collection('contexts').doc(contextId);
 return database.runTransaction(async tx=>{
  const snap=await tx.get(ref);if(!snap.exists)throw Error('Context not found');
  const d=snap.data();if(d.status==='archived')throw Error('Archived Context');
  if(d.revision!==input.expectedRevision)throw Error('Context revision conflict');
  const cross=require('./improvementCrossGraph'),snapshot=await cross.load(tx,contextId);
  const s=JSON.parse(JSON.stringify(stateOf(d))),result=await action(s,ref,tx,snapshot);
  validate(s);const next={...d,improvement:s,revision:d.revision+1,updatedAt:now()};cross.validateMutation(snapshot,contextId,next);tx.set(ref,next);
  return {contextId,revision:d.revision+1,...result,improvement:s};
 });
}
async function get(input){
 const snap=await db().collection('contexts').doc(id(input.contextId)).get();
 if(!snap.exists)throw Error('Context not found');
 const d=snap.data();return {contextId:snap.id,revision:d.revision,improvement:stateOf(d),position:position(d.improvement)};
}
async function addProblem(input){return mutate(input,async(s,ref,tx)=>{
 const p=makeProblem(input.problem||{});if(s.problems.some(x=>x.id===p.id))throw Error('Problem already exists');
 if(p.parentId&&pathOf(s,p.parentId).some(x=>['resolved','superseded'].includes(x.status)))throw Error('Reopen resolved parent before adding child');
 s.problems.push(p);const seq=++s.sequence;tx.set(ref.collection('improvementHistory').doc(String(seq)),{sequence:seq,kind:'problem_added',problemId:p.id,problem:p,createdAt:now()});return {problem:p};
});}
async function changeProblem(input){return mutate(input,async(s,ref,tx)=>{
 const p=problem(s,input.problemId),reason=str(input.reason,2000);
 const before={status:p.status,resolution:p.resolution,nextAction:p.nextAction,activeProblemId:s.activeProblemId,sectionProblemId:s.sectionProblemId||null};
 if(input.status!==undefined){
  if(!statuses.includes(input.status))throw Error('Invalid status');
  if(input.status==='superseded'||p.status==='superseded')throw Error('Superseded problems are historical; use restructure and replacement lineage');
  if(p.status==='resolved'&&input.status!=='reopened')throw Error('Resolved problem must be explicitly reopened');
  if(input.status==='reopened'&&p.status!=='resolved')throw Error('Only resolved problem can reopen');
  if(input.status==='resolved'){
   if(require('./improvementGraph').unmetDependencies(s,p.id).length)throw Error('Unresolved prerequisite');
   if(!p.criteria.length)throw Error('Resolution criteria are not defined');
   if(!Array.isArray(input.evidence)||input.evidence.length!==p.criteria.length)throw Error('Every criterion requires evidence');
   const evidence=[];
   for(const c of p.criteria){
    const e=input.evidence.find(x=>x.criterionId===c.id);
    if(!e||!refs(e.refs).length)throw Error('Missing criterion evidence: '+c.id);
    // Human-required criteria must reference an actual rated artifact, never an agent assertion.
    const attemptRef=ref.collection('improvementAttempts').doc(id(e.attemptId));
    const attempt=await tx.get(attemptRef);
    const a=attempt.exists?await projectAttempt(attempt.data(),db(),tx):null;
    if(!a||a.status!=='finished'||a.outcome!=='effective'||!pathOf(s,a.problemId).some(x=>x.id===p.id))throw Error('Criterion needs a finished effective attempt for this problem: '+c.id);
    if(!(a.sectionProblemId===p.id&&a.targetCriterionIds?.includes(c.id))&&!(a.problemId===p.id&&a.localCriterionIds?.includes(c.id)))throw Error('Attempt was not linked to this criterion before execution: '+c.id);
    if(refs(e.refs).some(r=>!a.evidenceRefs.includes(r)))throw Error('Resolution evidence must be part of the finished attempt');
    const humanRatings=[];
    if(c.requiresHuman){
     const linked=new Set(pathOf(s,p.id).flatMap(n=>(n.links||[]).filter(l=>l.kind==='dojo').map(l=>l.id)));
     const trialRefs=refs(e.refs).filter(r=>r.startsWith('dojo-trial:'));
     if(!trialRefs.length)throw Error('Human criterion requires a canonical rated dojo trial');
     for(const r of trialRefs){
      if(!a.evidenceRefs.includes(r))throw Error('Rated trial must be linked to the finished attempt');
      const parts=r.split(':');if(parts.length!==3||!linked.has(parts[1])||!/^T-\d+$/.test(parts[2]))throw Error('Trial is not from a linked dojo');
      const snap=await tx.get(db().collection('explorationBaseTrials').doc(id(parts[1])+'__'+parts[2]));
      const trial=snap.exists?snap.data():null;
      if(!trial||trial.baseId!==parts[1]||trial.id!==parts[2]||trial.status!=='rated'||trial.verdict!=='pass'||!trial.userWords||!trial.ratedAt)throw Error('No actual passing user rating: '+r);
      humanRatings.push({ref:r,ratedAt:trial.ratedAt,version:trial.version??null});
     }
    }
    evidence.push({criterionId:c.id,attemptId:a.id,refs:refs(e.refs),finding:str(e.finding,2000),humanRatings});
   }
   p.resolution={evidence,reason,resolvedAt:now()};
  }else if(input.status==='reopened'){p.resolution=null;}
  p.status=input.status;
 }
 if(input.nextAction!==undefined)p.nextAction=input.nextAction?str(input.nextAction,2000):'';
 if(input.focus===true){
  const path=pathOf(s,p.id),sectionId=input.sectionProblemId||s.sectionProblemId||p.id;
  if(!path.some(x=>x.id===sectionId))throw Error('Explicit sectionProblemId required for a different section');
  if(!problem(s,sectionId).criteria.length)throw Error('Section resolution criteria are not defined');
  s.activeProblemId=p.id;s.sectionProblemId=sectionId;
 }
 if(input.focus===false&&s.activeProblemId===p.id){s.activeProblemId=null;if(s.sectionProblemId===p.id&&['resolved','parked','blocked','superseded'].includes(p.status))s.sectionProblemId=null;}
 if(s.sectionProblemId===p.id&&['resolved','parked','blocked','superseded'].includes(p.status)&&!s.activeProblemId)s.sectionProblemId=null;
 p.updatedAt=now();
 const seq=++s.sequence;
 tx.set(ref.collection('improvementHistory').doc(String(seq)),{sequence:seq,kind:'problem_change',problemId:p.id,before,after:{status:p.status,resolution:p.resolution,nextAction:p.nextAction,activeProblemId:s.activeProblemId,sectionProblemId:s.sectionProblemId||null},reason,createdAt:now()});
 return {...(input.status==='resolved'&&before.sectionProblemId?{continuation:continuation(s,before.sectionProblemId)}:{}),problem:p};
});}
async function activate(input){return mutate(input,async(s,ref,tx)=>{
 if(s.mode==='active')throw Error('Already active');
 if(s.migration){const snap=await tx.get(ref);if(s.migration.contentDigest!==legacyDigest(snap.data()))throw Error('Legacy state changed since migration; reconcile before activation');}
 if(!s.activeProblemId)throw Error('Select an active problem before activation');
 if(s.migration&&problem(s,s.sectionProblemId).criteria.some(c=>c.reviewRequired))throw Error('Ambiguous legacy evaluation contract; review before activation');
 const migrationEvidence=refs(input.migrationEvidence);if(!migrationEvidence.length)throw Error('Migration verification references required');
 const seq=++s.sequence;
 tx.set(ref.collection('improvementHistory').doc(String(seq)),{sequence:seq,kind:'activation',problemId:s.activeProblemId,migrationEvidence,reason:str(input.reason,2000),createdAt:now()});
 s.mode='active';s.activationSequence=seq;return {};
});}
function checkRelevance(s,input){
 const p=problem(s,input.problemId);
 const path=pathOf(s,p.id);
 if(require('./improvementGraph').unmetDependencies(s,p.id).length)throw Error('Unresolved prerequisite; work on prerequisite instead');
 if(path.some(x=>['resolved','parked','blocked','superseded'].includes(x.status)))throw Error('Problem is not actionable');
 const sectionProblemId=s.mode==='active'?s.sectionProblemId:(input.sectionProblemId||p.id);
 if(!sectionProblemId||!path.some(x=>x.id===sectionProblemId))throw Error('Operation is outside the active research section; explicitly review and move the section first');
 const section=problem(s,sectionProblemId);
 const targetCriterionIds=refs(input.targetCriterionIds);
 if(!targetCriterionIds.length||targetCriterionIds.some(k=>!section.criteria.some(c=>c.id===k)))throw Error('Name the section resolution criteria this action tests');
 const relevance=str(input.relevance,2000);
 const localCriterionIds=refs(input.localCriterionIds);if(localCriterionIds.some(k=>!p.criteria.some(c=>c.id===k)))throw Error('Unknown local resolution criterion');
 return {sectionProblemId,targetCriterionIds,localCriterionIds,relevance};
}
// Same-condition matches are review candidates, not proof of semantic equivalence.
// A bounded read uses the existing attempt ledger; no new index or persistence.
function conditionOverlapCandidates(rows,{problemId,conditions,targetCriterionIds,operationHash}){
 if(conditions.length<60)return [];
 return rows.filter(a=>a.problemId===problemId&&a.operationHash!==operationHash&&a.conditions===conditions&&
  (a.targetCriterionIds||[]).some(k=>targetCriterionIds.includes(k))).slice(0,3);
}
async function conditionOverlap(ref,database,tx,input,link,operationHash,conditions){
 if(conditions.length<60)return [];
 const q=ref.collection('improvementAttempts').where('sectionProblemId','==',link.sectionProblemId).orderBy('sequence','desc').limit(20);
 const snapshot=await (tx?tx.get(q):q.get());
 const matches=conditionOverlapCandidates(snapshot.docs.map(x=>x.data()),{problemId:input.problemId,conditions,targetCriterionIds:link.targetCriterionIds,operationHash});
 return Promise.all(matches.map(a=>projectAttempt(a,database,tx)));
}
async function checkAction(input){
 const contextId=id(input.contextId),ref=db().collection('contexts').doc(contextId),snap=await ref.get();
 if(!snap.exists)throw Error('Context not found');
 const state=stateOf(snap.data()),link=checkRelevance(state,input);
 const cross=require('./improvementCrossGraph'),crossSnapshot=await cross.read(contextId);await cross.assertAction(crossSnapshot,contextId,input.problemId);
 if(crossSnapshot.docs.has(contextId)&&crossSnapshot.docs.get(contextId).revision!==snap.data().revision)throw Error('Context changed during check; retry');
 const operation=norm(input.operationKey),conditions=norm(input.conditions),operationHash=hash(link.sectionProblemId+'|'+operation);
 const pointer=await ref.collection('improvementAttemptKeys').doc(operationHash).get();
 const prior=pointer.exists?await priorAttempt(ref,pointer.data(),db()):null;
 const candidates=prior?[]:await conditionOverlap(ref,db(),null,input,link,operationHash,conditions);
 return {contextId,revision:snap.data().revision,crossGraphRevision:crossSnapshot.data.revision,section:problem(state,link.sectionProblemId),link,previousAttempt:prior||null,repeated:Boolean(prior),sameConditions:Boolean(prior&&prior.fingerprint===hash(operationHash+'|'+conditions)),requiresRetryReason:Boolean(prior)||candidates.length>0,canStart:!prior||prior.status==='finished',conditionOverlapCandidates:candidates,conditionOverlapCoverage:prior?'exact_operation':conditions.length<60?'short_conditions_skipped':'recent_section_20',note:'Exact operation matches are confirmed. Same detailed conditions and overlapping criteria are review candidates, not semantic proof. Supply a retry reason explaining changed operation or justified replication; other semantic duplicates still require judgment.'};
}
async function startAttempt(input){return mutate(input,async(s,ref,tx,crossSnapshot)=>{
 const p=problem(s,input.problemId);if(pathOf(s,p.id).some(x=>['resolved','parked','blocked','superseded'].includes(x.status)))throw Error('Problem is not actionable');
 const link=checkRelevance(s,input);await require('./improvementCrossGraph').assertAction(crossSnapshot,ref.id,p.id);
 const operation=norm(input.operationKey),conditions=norm(input.conditions),operationHash=hash(link.sectionProblemId+'|'+operation);
 const pointer=ref.collection('improvementAttemptKeys').doc(operationHash),old=await tx.get(pointer);
 const attemptId=id(input.attemptId),attempt=ref.collection('improvementAttempts').doc(attemptId),existing=await tx.get(attempt);
 if(existing.exists)throw Error('Attempt ID already exists; read existing attempt');
 if(old.exists){
  const prior=old.data(),actual=await priorAttempt(ref,prior,db(),tx);
  if(actual.status!=='finished')throw Error('Same operation already running or source unavailable: '+prior.attemptId);
  if(!input.retryReason)throw Error('Repeated operation; inspect '+prior.attemptId+' and supply changed conditions or justified replication');
 }
 if(!old.exists){
  const candidates=await conditionOverlap(ref,db(),tx,input,link,operationHash,conditions);
  if(candidates.length&&!input.retryReason)throw Error('Potential repeated operation under the same detailed conditions; inspect '+candidates.map(a=>a.id).join(', ')+' and supply retryReason explaining the distinct intervention or justified replication');
 }
 const hypothesisRef=await verifyHypothesis(s,p,ref,tx,input.hypothesisRef);
 const researchDesign=require('./improvementResearch').design(input.researchDesign);
 const a={id:attemptId,problemId:p.id,originalPath:pathOf(s,p.id).map(n=>n.id),...link,hypothesisRef,...(researchDesign?{researchDesign}:{}),sequence:++s.sequence,operationKey:operation,conditions,operationHash,fingerprint:hash(operationHash+'|'+conditions),action:str(input.action,3000),expectedEffect:str(input.expectedEffect,2000),retryReason:input.retryReason?str(input.retryReason,2000):'',previousAttemptId:old.exists?old.data().attemptId:null,sourceRefs:refs(input.sourceRefs),status:'running',createdAt:now()};
 tx.set(attempt,a);tx.set(pointer,{attemptId,open:true,fingerprint:a.fingerprint});return {attempt:a};
});}
async function finishAttempt(input){return mutate(input,async(s,ref,tx)=>{
 const attempt=ref.collection('improvementAttempts').doc(id(input.attemptId)),snap=await tx.get(attempt);
 if(!snap.exists)throw Error('Attempt not found');
 const a=snap.data();if(a.kind==='dojo_run_ref')throw Error('Finish the canonical dojo run; use native assessment for criterion evidence');if(a.status!=='running')throw Error('Attempt already finished');
 if(!outcomes.includes(input.outcome))throw Error('Invalid attempt outcome');
 const evidenceRefs=refs(input.evidenceRefs);if(!evidenceRefs.length)throw Error('Attempt evidence required');
 const pointer=ref.collection('improvementAttemptKeys').doc(a.operationHash),old=await tx.get(pointer);
 if(!old.exists||old.data().attemptId!==a.id||!old.data().open)throw Error('Attempt pointer conflict');
 const researchObservation=require('./improvementResearch').observe(a.researchDesign,input.researchObservation,evidenceRefs,input.outcome);
 const result={...a,status:'finished',outcome:input.outcome,result:str(input.result,4000),evidenceRefs,...(researchObservation?{researchObservation}:{}),finishedAt:now()};
 const seq=++s.sequence;tx.set(attempt,result);tx.set(pointer,{attemptId:a.id,open:false,fingerprint:a.fingerprint});tx.set(ref.collection('improvementHistory').doc(String(seq)),{sequence:seq,kind:'attempt_finished',problemId:a.problemId,attemptId:a.id,outcome:result.outcome,createdAt:now()});return {continuation:continuation(s,a.sectionProblemId),attempt:result};
});}
async function attempts(input){
 const contextId=id(input.contextId),ref=db().collection('contexts').doc(contextId);
 const snap=await ref.get();if(!snap.exists)throw Error('Context not found');
 if(input.attemptId){const a=await ref.collection('improvementAttempts').doc(id(input.attemptId)).get();if(!a.exists)throw Error('Attempt not found');return {item:await projectAttempt(a.data(),db())};}
 const limit=Math.min(Math.max(Number(input.limit)||20,1),100);
 let q=ref.collection('improvementAttempts');if(input.problemId)q=q.where('problemId','==',id(input.problemId));
 if(input.sectionProblemId)q=q.where('sectionProblemId','==',id(input.sectionProblemId));
 if(input.beforeSequence!==undefined){if(!Number.isInteger(input.beforeSequence)||input.beforeSequence<1)throw Error('Invalid cursor');q=q.where('sequence','<',input.beforeSequence);}
 const rows=(await q.orderBy('sequence','desc').limit(limit+1).get()).docs.map(x=>x.data());
 return {items:await Promise.all(rows.slice(0,limit).map(a=>projectAttempt(a,db()))),nextBeforeSequence:rows.length>limit?rows[limit-1].sequence:null};
}
async function defineCriteria(input){return mutate(input,async(s,ref,tx)=>{
 const p=problem(s,input.problemId);
 if(p.criteria.length)throw Error('Existing criteria cannot be silently replaced');
 const updated=makeProblem({...p,criteria:input.criteria});
 p.criteria=updated.criteria;p.updatedAt=now();
 const seq=++s.sequence;
 tx.set(ref.collection('improvementHistory').doc(String(seq)),{sequence:seq,kind:'criteria_defined',problemId:p.id,criteria:p.criteria,reason:str(input.reason,2000),createdAt:now()});
 return {problem:p};
});}
async function previewLegacy(input){
 const snap=await db().collection('contexts').doc(id(input.contextId)).get();
 if(!snap.exists)throw Error('Context not found');
 return require('./improvementMigration').preview(snap.data());
}
async function importLegacy(input){return mutate(input,async(s,ref,tx)=>{
 if(s.problems.length||s.mode!=='shadow')throw Error('Import requires an empty shadow state');
 const snap=await tx.get(ref),old=snap.data(),plan=require('./improvementMigration').preview(old);
 if(plan.digest!==input.digest)throw Error('Legacy source changed; preview again');
 const selected=plan.problems.find(x=>x.id===plan.activeProblemId);
 selected.nextAction=str(input.nextAction,2000);
 s.problems=plan.problems.map(p=>({...p,createdAt:now(),updatedAt:now()}));
 s.activeProblemId=plan.activeProblemId;s.sectionProblemId=plan.sectionProblemId;
 s.constraints=[...(plan.legacyBoundary?[plan.legacyBoundary]:[]),...(plan.legacyParked?['旧保留事項：'+plan.legacyParked]:[]),...refs(input.sectionConstraints)];
 s.migration={sourceRevision:old.revision,digest:plan.digest,contentDigest:legacyDigest(old),source:'legacy Context text preserved',importedAt:now()};
 const section=problem(s,s.sectionProblemId);
 // Historical summaries are imported with explicit provenance, never represented as preregistered runs.
 const historical=input.historicalAttempts||[];
 if(!Array.isArray(historical)||historical.length>30)throw Error('Invalid historical attempts');
 const keys=new Set(),ids=new Set();
 for(const raw of historical){
  const p=problem(s,raw.problemId||selected.id);
  if(!pathOf(s,p.id).some(x=>x.id===section.id))throw Error('Historical attempt outside section');
  const operation=norm(raw.operationKey),conditions=norm(raw.conditions),operationHash=hash(section.id+'|'+operation);
  const attemptId=id(raw.attemptId),evidenceRefs=refs(raw.evidenceRefs);
  if(ids.has(attemptId)||keys.has(operationHash)||!evidenceRefs.length||!outcomes.includes(raw.outcome))throw Error('Duplicate or invalid historical attempt');
  ids.add(attemptId);keys.add(operationHash);
  const a={id:attemptId,problemId:p.id,sectionProblemId:section.id,targetCriterionIds:[],operationKey:operation,conditions,operationHash,fingerprint:hash(operationHash+'|'+conditions),action:str(raw.action,3000),result:str(raw.result,4000),outcome:raw.outcome,evidenceRefs,sourceRefs:evidenceRefs,status:'finished',historical:true,sequence:++s.sequence,createdAt:now(),finishedAt:now()};
  tx.set(ref.collection('improvementAttempts').doc(attemptId),a);
  tx.set(ref.collection('improvementAttemptKeys').doc(operationHash),{attemptId,open:false,fingerprint:a.fingerprint});
 }
 const seq=++s.sequence;tx.set(ref.collection('improvementHistory').doc(String(seq)),{sequence:seq,kind:'legacy_import',problemId:section.id,migration:s.migration,reason:str(input.reason,2000),createdAt:now()});
 return {importedProblems:s.problems.length,importedAttempts:historical.length};
});}
async function rollbackActivation(input){return mutate(input,async(s,ref,tx)=>{
 if(s.mode!=='active'||s.sequence!==s.activationSequence)throw Error('Rollback requires reconciliation after subsequent structured writes');
 s.mode='shadow';const seq=++s.sequence;
 tx.set(ref.collection('improvementHistory').doc(String(seq)),{sequence:seq,kind:'activation_rollback',problemId:s.activeProblemId,reason:str(input.reason,2000),createdAt:now()});
 return {};
});}
async function history(input){
 const ref=db().collection('contexts').doc(id(input.contextId)),snap=await ref.get();
 if(!snap.exists)throw Error('Context not found');
 const limit=Math.min(Math.max(Number(input.limit)||20,1),100);
 let q=ref.collection('improvementHistory');
 if(input.beforeSequence!==undefined){if(!Number.isInteger(input.beforeSequence)||input.beforeSequence<1)throw Error('Invalid cursor');q=q.where('sequence','<',input.beforeSequence);}
 const rows=(await q.orderBy('sequence','desc').limit(limit+1).get()).docs.map(x=>x.data());
 return {items:rows.slice(0,limit),nextBeforeSequence:rows.length>limit?rows[limit-1].sequence:null};
}
async function link(input){return mutate(input,async(s,ref,tx)=>{
 const p=problem(s,input.problemId);
 const collections={dojo:'explorationBases',memory:'agentMemories',workItem:'memos/agent-control/workItems'};
 const kind=input.kind,linkedId=id(input.linkId);
 if(!Object.hasOwn(collections,kind))throw Error('Invalid link kind');
 const target=await tx.get(db().collection(collections[kind]).doc(linkedId));
 if(!target.exists)throw Error('Canonical target not found');
 if((p.links||[]).some(l=>l.kind===kind&&l.id===linkedId))throw Error('Link already exists');
 if((p.links||[]).length>=50)throw Error('Link capacity exceeded');
 const link={kind,id:linkedId,reason:str(input.reason,2000),linkedAt:now()};
 p.links=[...(p.links||[]),link];p.updatedAt=now();
 const seq=++s.sequence;tx.set(ref.collection('improvementHistory').doc(String(seq)),{sequence:seq,kind:'link_added',problemId:p.id,link,createdAt:now()});
 return {link};
});}
async function linkedRecords(input){
 const ctx=await get(input),p=problem(ctx.improvement,input.problemId),links=pathOf(ctx.improvement,p.id).flatMap(n=>n.links||[]);
 const items=[];
 for(const l of links){
  const collections={dojo:'explorationBases',memory:'agentMemories',workItem:'memos/agent-control/workItems'};
  const snap=await db().collection(collections[l.kind]).doc(l.id).get();
  if(!snap.exists){items.push({...l,available:false});continue;}
  const d=snap.data();
  if(l.kind==='dojo')items.push({...l,available:true,title:d.title,status:d.status,revision:d.revision,method:d.method?.bodyRef||null,outcomeRevision:d.outcome?.revision||null,openRunId:d.openRunId||null,loop:d.loop||null,readTool:'exploration_base_get'});
  else items.push({...l,available:true,title:d.title,status:d.status,readTool:l.kind==='memory'?'agent_memory_get':'work_item_get'});
 }
 return {contextId:ctx.contextId,problemId:p.id,items,note:'References only; existing dojo hypotheses, trials, ratings, release gates, and Work Item state remain canonical.'};
}
async function resolutionCheck(input){
 const ctx=await get(input),p=problem(ctx.improvement,input.problemId),issues=[];
 if(p.status!=='resolved')return {status:p.status,issues,verified:false};
 for(const evidence of p.resolution?.evidence||[]){
  for(const rating of evidence.humanRatings||[]){
   const [,baseId,trialId]=rating.ref.split(':');
   const snap=await db().collection('explorationBaseTrials').doc(id(baseId)+'__'+id(trialId)).get();
   const trial=snap.exists?snap.data():null;
   if(!trial||trial.verdict!=='pass'||trial.status!=='rated'||trial.ratedAt!==rating.ratedAt)issues.push({ref:rating.ref,reason:'Canonical rating changed or unavailable; review and reopen if needed'});
  }
 }
 return {status:p.status,issues,verified:issues.length===0,note:'Reference freshness check, not a new quality evaluation.'};
}
const hypothesisStatuses=['proposed','testing','supported','contradicted','inconclusive','retired'];
async function verifyHypothesis(s,p,ref,tx,value){
 if(!value)return null;
 const parts=str(value,500).split(':');
 if(parts[0]==='local'&&parts.length===2){
  const snap=await tx.get(ref.collection('improvementHypotheses').doc(id(parts[1])));
  const h=snap.exists?snap.data():null;
  if(!h||!pathOf(s,p.id).some(n=>n.id===h.problemId)||['retired','contradicted'].includes(h.status))throw Error('No active local hypothesis for this problem');
  return value;
 }
 if(parts[0]==='dojo-hypothesis'&&parts.length===3){
  const linked=pathOf(s,p.id).some(n=>(n.links||[]).some(l=>l.kind==='dojo'&&l.id===parts[1]));
  if(!linked||!/^H-\d+$/.test(parts[2]))throw Error('Hypothesis must be from a linked dojo');
  const snap=await tx.get(db().collection('explorationBaseItems').doc(id(parts[1])+'__'+parts[2]));
  if(!snap.exists||snap.data().kind!=='hypothesis'||['retired','rejected'].includes(snap.data().status))throw Error('No active canonical dojo hypothesis');
  return value;
 }
 throw Error('Unknown hypothesis reference');
}
async function addHypothesis(input){return mutate(input,async(s,ref,tx)=>{
 const p=problem(s,input.problemId),h=input.hypothesis||{},hypothesisId=id(h.id);
 const target=ref.collection('improvementHypotheses').doc(hypothesisId),snap=await tx.get(target);
 if(snap.exists)throw Error('Hypothesis already exists');
 const record={id:hypothesisId,problemId:p.id,claim:str(h.claim,2000),mechanism:str(h.mechanism,2000),prediction:str(h.prediction,2000),falsifier:str(h.falsifier,2000),sourceRefs:refs(h.sourceRefs),status:'proposed',sequence:++s.sequence,createdAt:now(),updatedAt:now()};
 tx.set(target,record);return {hypothesis:record};
});}
async function changeHypothesis(input){return mutate(input,async(s,ref,tx)=>{
 const target=ref.collection('improvementHypotheses').doc(id(input.hypothesisId)),snap=await tx.get(target);
 if(!snap.exists)throw Error('Hypothesis not found');const h=snap.data();
 if(!hypothesisStatuses.includes(input.status)||input.status==='proposed')throw Error('Invalid hypothesis status');
 if(h.status==='retired')throw Error('Retired hypothesis is historical; create a new claim with provenance');
 const evidenceIds=refs(input.attemptIds);
 if(['supported','contradicted','inconclusive'].includes(input.status)&&!evidenceIds.length)throw Error('Hypothesis verdict requires finished attempts');
 for(const a of evidenceIds){
  const snap=await tx.get(ref.collection('improvementAttempts').doc(id(a)));
  if(!snap.exists||snap.data().status!=='finished'||snap.data().hypothesisRef!=='local:'+h.id)throw Error('Attempt did not test this hypothesis');
  const tested=snap.data();if(tested.researchObservation&&input.status==='supported'&&tested.researchObservation.verdict!=='supported')throw Error('Research observation does not support this hypothesis');
 }
 const reason=str(input.reason,2000),seq=++s.sequence;
 const result={...h,status:input.status,attemptIds:evidenceIds,reason,updatedAt:now()};
 tx.set(target,result);tx.set(ref.collection('improvementHistory').doc(String(seq)),{sequence:seq,kind:'hypothesis_change',problemId:h.problemId,hypothesisId:h.id,before:h.status,after:result.status,attemptIds:evidenceIds,reason,createdAt:now()});
 return {hypothesis:result};
});}
async function hypotheses(input){
 const ref=db().collection('contexts').doc(id(input.contextId)),snap=await ref.get();if(!snap.exists)throw Error('Context not found');
 let q=ref.collection('improvementHypotheses');if(input.problemId)q=q.where('problemId','==',id(input.problemId));
 if(input.beforeSequence!==undefined){if(!Number.isInteger(input.beforeSequence)||input.beforeSequence<1)throw Error('Invalid cursor');q=q.where('sequence','<',input.beforeSequence);}
 const limit=Math.min(Math.max(Number(input.limit)||20,1),100),rows=(await q.orderBy('sequence','desc').limit(limit+1).get()).docs.map(x=>x.data());
 return {items:rows.slice(0,limit),nextBeforeSequence:rows.length>limit?rows[limit-1].sequence:null};
}
async function resume(input){
 const ref=db().collection('contexts').doc(id(input.contextId)),snap=await ref.get();
 if(!snap.exists)throw Error('Context not found');
 const d=snap.data(),s=stateOf(d);
 if(s.mode!=='active')return {contextId:snap.id,revision:d.revision,mode:s.mode,note:'Legacy Context is still canonical; shadow data is migration-only.'};
 if(!s.activeProblemId&&!s.sectionProblemId)return {contextId:snap.id,revision:d.revision,mode:s.mode,activeProblemId:null,openProblems:s.problems.filter(p=>p.status!=='resolved').map(p=>({id:p.id,title:p.title,status:p.status})),note:'No current focus; explicitly select an unresolved section.'};
 const path=pathOf(s,s.activeProblemId||s.sectionProblemId),section=problem(s,s.sectionProblemId),leaf=path.at(-1);
 const descendants=s.problems.filter(p=>pathOf(s,p.id).some(n=>n.id===section.id));
 const limit=Math.min(Math.max(Number(input.limit)||20,1),50);
 const rows=(await ref.collection('improvementAttempts').where('sectionProblemId','==',section.id).orderBy('sequence','desc').limit(limit+1).get()).docs.map(x=>x.data());
 const recentAttempts=(await Promise.all(rows.slice(0,limit).map(a=>projectAttempt(a,db())))).map(a=>({id:a.id,problemId:a.problemId,operationKey:a.operationKey,conditions:a.conditions,status:a.status,outcome:a.outcome||null,result:(a.result||a.expectedEffect||'').slice(0,600),previousAttemptId:a.previousAttemptId||null,evidenceRefs:a.evidenceRefs||[],historical:a.historical===true,kind:a.kind||'local',nativeRef:a.nativeRef||null,nativeVerdicts:a.nativeVerdicts||null,researchDesign:a.researchDesign?{mode:a.researchDesign.mode,objective:a.researchDesign.objective||null}:null,researchObservation:a.researchObservation?{verdict:a.researchObservation.verdict,coverage:a.researchObservation.coverage||null}:null}));
 const openCriteria=section.criteria.map(c=>({...c,resolved:section.status==='resolved'&&Boolean(section.resolution?.evidence?.some(e=>e.criterionId===c.id))}));
 return {contextId:snap.id,revision:d.revision,mode:s.mode,path:path.map(p=>({id:p.id,title:p.title,status:p.status})),section:{id:section.id,title:section.title,origin:section.origin,goal:section.goal,criteria:openCriteria,status:section.status},current:{id:leaf.id,title:leaf.title,origin:leaf.origin,nextAction:leaf.nextAction},constraints:[...(s.constraints||[]),...path.flatMap(p=>p.constraints||[])],contextDecisions:d.decisions||'',problemRelations:(s.problemRelations||[]).filter(e=>descendants.some(p=>p.id===e.sourceId||p.id===e.targetId)),subproblems:descendants.filter(p=>p.id!==section.id).map(p=>({id:p.id,parentId:p.parentId,title:p.title,status:p.status})),recentAttempts,historyIncomplete:rows.length>limit,historyBeforeSequence:rows.length>limit?rows[limit-1].sequence:null,links:path.flatMap(p=>p.links||[]),note:'Use this parent contract before choosing an action. Compare semantic equivalents in attempt history; exact-key checks alone do not establish novelty. Read canonical linked records as needed. Do not treat attempt completion as problem resolution.'};
}
// The native run owns its own lifecycle, verdicts and artifacts. The generic record is only
// the precommitted problem/criterion/operation binding and a separate criterion assessment.
const readDoc=(ref,tx)=>tx?tx.get(ref):ref.get();
const nativeRunRef=(database,native)=>database.collection('explorationBaseRuns').doc(id(native.baseId)+'__'+id(native.runId));
async function projectAttempt(a,database=db(),tx=null){
 if(a.kind!=='dojo_run_ref')return a;
 const snap=await readDoc(nativeRunRef(database,a.nativeRef),tx),run=snap.exists?snap.data():null;
 if(!run||run.id!==a.nativeRef.runId||run.baseId!==a.nativeRef.baseId||run.improvementBinding?.attemptId!==a.id)return {...a,status:'unavailable',outcome:null,result:'Canonical dojo run unavailable'};
 const assessment=a.assessment||null;
 return {...a,status:run.status==='open'?'running':['finished','abandoned'].includes(run.status)?'finished':'unavailable',outcome:run.status==='abandoned'?'abandoned':run.status==='finished'?assessment?.outcome||null:null,
  result:assessment?.result||run.summary||run.objective||'',evidenceRefs:assessment?.evidenceRefs||['dojo-run:'+run.baseId+':'+run.id],nativeStatus:run.status,nativeVerdicts:run.verdicts||[],nativeNegativeVerdicts:run.negativeVerdicts||[],finishedAt:run.finishedAt||null};
}
async function priorAttempt(ref,pointer,database,tx=null){
 const snap=await readDoc(ref.collection('improvementAttempts').doc(id(pointer.attemptId)),tx);
 if(!snap.exists)throw Error('Attempt index points to missing record; reconcile before retry');
 return projectAttempt(snap.data(),database,tx);
}
async function bindNativeRun(tx,database,run,binding){
 const contextId=id(binding.contextId),ref=database.collection('contexts').doc(contextId),snap=await tx.get(ref);
 if(!snap.exists)throw Error('Binding Context not found');
 const d=snap.data();if(d.status==='archived'||d.improvement?.mode!=='active')throw Error('Binding requires active structured Context');
 if(!Number.isInteger(binding.expectedRevision)||binding.expectedRevision!==d.revision)throw Error('Context revision conflict');
 const s=JSON.parse(JSON.stringify(d.improvement)),p=problem(s,binding.problemId),link=checkRelevance(s,binding);
 if(!pathOf(s,p.id).some(n=>(n.links||[]).some(l=>l.kind==='dojo'&&l.id===run.baseId)))throw Error('Native dojo must be linked to selected problem');
 const cross=require('./improvementCrossGraph'),snapshot=await cross.load(tx,contextId,undefined,database);
 await cross.assertAction(snapshot,contextId,p.id);
 const operation=norm(binding.operationKey),conditions=norm(binding.conditions),operationHash=hash(link.sectionProblemId+'|'+operation);
 const pointer=ref.collection('improvementAttemptKeys').doc(operationHash),old=await tx.get(pointer);
 if(old.exists){
  const prior=await priorAttempt(ref,old.data(),database,tx);
  if(prior.status!=='finished')throw Error('Same operation already running or source unavailable: '+prior.id);
  if(!binding.retryReason)throw Error('Repeated operation; inspect '+prior.id+' and supply changed conditions or justified replication');
 }
 if(!old.exists){
  const candidates=await conditionOverlap(ref,database,tx,binding,link,operationHash,conditions);
  if(candidates.length&&!binding.retryReason)throw Error('Potential repeated operation under the same detailed conditions; inspect '+candidates.map(a=>a.id).join(', ')+' and supply retryReason explaining the distinct intervention or justified replication');
 }
 const attemptId='dojo-'+hash(run.baseId+'|'+run.id).slice(0,32),attempt=ref.collection('improvementAttempts').doc(attemptId);
 if((await tx.get(attempt)).exists)throw Error('Native run binding already exists');
 const a={id:attemptId,kind:'dojo_run_ref',nativeRef:{baseId:run.baseId,runId:run.id},problemId:p.id,originalPath:pathOf(s,p.id).map(n=>n.id),...link,sequence:++s.sequence,operationKey:operation,conditions,operationHash,fingerprint:hash(operationHash+'|'+conditions),action:run.objective,expectedEffect:str(binding.expectedEffect,2000),retryReason:binding.retryReason?str(binding.retryReason,2000):'',previousAttemptId:old.exists?old.data().attemptId:null,sourceRefs:refs(binding.sourceRefs),createdAt:now()};
 validate(s);const next={...d,improvement:s,revision:d.revision+1,updatedAt:now()};cross.validateMutation(snapshot,contextId,next);
 tx.set(attempt,a);tx.set(pointer,{attemptId,open:true,kind:'dojo_run_ref',fingerprint:a.fingerprint});tx.set(ref,next);
 return {contextId,problemId:p.id,sectionProblemId:link.sectionProblemId,attemptId,contextRevision:next.revision,targetCriterionIds:link.targetCriterionIds};
}
async function assessNative(input){return mutate(input,async(s,ref,tx)=>{
 const target=ref.collection('improvementAttempts').doc(id(input.attemptId)),snap=await tx.get(target);
 if(!snap.exists||snap.data().kind!=='dojo_run_ref')throw Error('Native attempt reference not found');
 const a=snap.data();if(a.assessment)throw Error('Native criterion assessment already recorded');
 const actual=await projectAttempt(a,db(),tx);if(actual.nativeStatus!=='finished')throw Error('Canonical dojo run must finish before assessment');
 if(!outcomes.includes(input.outcome)||input.outcome==='abandoned')throw Error('Invalid criterion assessment');
 const evidenceRefs=refs(input.evidenceRefs),runRef='dojo-run:'+a.nativeRef.baseId+':'+a.nativeRef.runId;
 if(!evidenceRefs.includes(runRef))throw Error('Canonical run evidence reference required');
 for(const r of evidenceRefs.filter(r=>r.startsWith('dojo-trial:'))){
  const [,baseId,trialId]=r.split(':');if(baseId!==a.nativeRef.baseId||!/^T-\d+$/.test(trialId))throw Error('Trial must belong to the bound run');
  const trial=await tx.get(db().collection('explorationBaseTrials').doc(id(baseId)+'__'+id(trialId)));
  if(!trial.exists||trial.data().runId!==a.nativeRef.runId||trial.data().baseId!==baseId)throw Error('Trial must belong to the bound run');
 }
 const assessment={outcome:input.outcome,result:str(input.result,4000),evidenceRefs,assessedAt:now()};
 const seq=++s.sequence;tx.set(target,{...a,assessment});tx.set(ref.collection('improvementHistory').doc(String(seq)),{sequence:seq,kind:'native_criterion_assessment',problemId:a.problemId,attemptId:a.id,assessment,createdAt:now()});
 return {continuation:continuation(s,a.sectionProblemId),attempt:{...actual,...assessment,assessment},note:'Criterion interpretation only; canonical dojo run, verdicts and ratings unchanged.'};
});}
module.exports={conditionOverlapCandidates,bindNativeRun,projectAttempt,assessNative,mutate,problem,db,id,str,refs,now,stateOf,resume,addHypothesis,changeHypothesis,hypotheses,hypothesisStatuses,link,linkedRecords,resolutionCheck,get,addProblem,changeProblem,activate,startAttempt,finishAttempt,attempts,position,validate,makeProblem,pathOf,statuses,outcomes,checkAction,checkRelevance,defineCriteria,previewLegacy,importLegacy,rollbackActivation,history};
