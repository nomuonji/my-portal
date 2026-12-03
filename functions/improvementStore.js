// Structured problem state is owned by its Context; attempts are separate immutable-history records.
const crypto=require('node:crypto');
const {getDocumentDb}=require('./documentDb');
const db=()=>getDocumentDb(process.env.AGENT_IDEAS_DATABASE_ID||'(default)');
const statuses=['open','investigating','validating','blocked','parked','resolved','reopened'];
const outcomes=['effective','partial','ineffective','inconclusive','abandoned'];
const id=(v)=>{if(typeof v!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_.()-]{0,159}$/.test(v))throw Error('Invalid identifier');return v;};
const str=(v,n=2000)=>{if(typeof v!=='string'||!v.trim()||v.length>n)throw Error('Required text or length invalid');return v.trim();};
const refs=(v=[])=>{if(!Array.isArray(v)||v.length>50)throw Error('Invalid references');return [...new Set(v.map(x=>str(x,500)))];};
const hash=v=>crypto.createHash('sha256').update(v).digest('hex');
const norm=v=>str(v,1000).normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
const now=()=>new Date().toISOString();
const stateOf=d=>d.improvement||{schemaVersion:1,mode:'shadow',activeProblemId:null,problems:[],sequence:0};
const problem=(s,k)=>{const p=s.problems.find(x=>x.id===id(k));if(!p)throw Error('Problem not found');return p;};
function pathOf(s,k){const result=[],seen=new Set();while(k){if(seen.has(k))throw Error('Problem cycle');seen.add(k);const p=problem(s,k);result.unshift(p);k=p.parentId;}return result;}
function validate(s){
 if(!['shadow','active'].includes(s.mode)||s.problems.length>100)throw Error('Invalid problem state or capacity; split Context deliberately');
 if(new Set(s.problems.map(p=>p.id)).size!==s.problems.length)throw Error('Duplicate problem ID');
 for(const p of s.problems){pathOf(s,p.id);if(!statuses.includes(p.status))throw Error('Invalid status');if(p.status==='resolved'&&s.problems.some(x=>x.parentId===p.id&&x.status!=='resolved'))throw Error('Unresolved child');}
 if(s.activeProblemId&&pathOf(s,s.activeProblemId).some(p=>['resolved','parked','blocked'].includes(p.status)))throw Error('Active path cannot be resolved, parked or blocked');
 if(s.mode==='active'&&!s.problems.length)throw Error('No problems to activate');
 if(Buffer.byteLength(JSON.stringify(s))>250000)throw Error('Problem state capacity exceeded; split Context deliberately');
 return s;
}
function position(s){if(!s||s.mode!=='active')return null;
 if(!s.activeProblemId)return {activePath:'',pathLabels:[],current:'',goal:'',exit:'',next:'',explicit:false};
 const path=pathOf(s,s.activeProblemId),leaf=path.at(-1);
 return {activePath:path.map(p=>p.id).join(' > '),pathLabels:path.map(p=>p.title),current:leaf.title,goal:leaf.goal,exit:leaf.criteria.map(c=>c.text).join(' / '),next:leaf.nextAction||'',explicit:true,problemOrigin:leaf.origin,problemStatus:leaf.status};
}
function makeProblem(input){
 const criteria=input.criteria;
 if(!Array.isArray(criteria)||!criteria.length||criteria.length>20)throw Error('At least one explicit resolution criterion required');
 const normalized=criteria.map(c=>({id:id(c.id),text:str(c.text,2000),requiresHuman:c.requiresHuman===true}));
 if(new Set(normalized.map(c=>c.id)).size!==normalized.length)throw Error('Duplicate criteria');
 return {id:id(input.id),parentId:input.parentId?id(input.parentId):null,title:str(input.title,220),origin:str(input.origin,3000),goal:str(input.goal,2000),criteria:normalized,status:'open',nextAction:input.nextAction?str(input.nextAction,2000):'',sourceRefs:refs(input.sourceRefs),resolution:null,createdAt:now(),updatedAt:now()};
}
async function mutate(input,action){
 if(input.confirm!==true)throw Error('confirm=true required');
 if(!Number.isInteger(input.expectedRevision)||input.expectedRevision<1)throw Error('expectedRevision required');
 const contextId=id(input.contextId),database=db(),ref=database.collection('contexts').doc(contextId);
 return database.runTransaction(async tx=>{
  const snap=await tx.get(ref);if(!snap.exists)throw Error('Context not found');
  const d=snap.data();if(d.status==='archived')throw Error('Archived Context');
  if(d.revision!==input.expectedRevision)throw Error('Context revision conflict');
  const s=JSON.parse(JSON.stringify(stateOf(d))), result=await action(s,ref,tx);
  validate(s);tx.set(ref,{...d,improvement:s,revision:d.revision+1,updatedAt:now()});
  return {contextId,revision:d.revision+1,improvement:s,...result};
 });
}
async function get(input){
 const snap=await db().collection('contexts').doc(id(input.contextId)).get();
 if(!snap.exists)throw Error('Context not found');
 const d=snap.data();return {contextId:snap.id,revision:d.revision,improvement:stateOf(d),position:position(d.improvement)};
}
async function addProblem(input){return mutate(input,async s=>{
 const p=makeProblem(input.problem||{});if(s.problems.some(x=>x.id===p.id))throw Error('Problem already exists');
 if(p.parentId&&pathOf(s,p.parentId).some(x=>x.status==='resolved'))throw Error('Reopen resolved parent before adding child');
 s.problems.push(p);return {problem:p};
});}
async function changeProblem(input){return mutate(input,async(s,ref,tx)=>{
 const p=problem(s,input.problemId),reason=str(input.reason,2000);
 const before={status:p.status,resolution:p.resolution,nextAction:p.nextAction,activeProblemId:s.activeProblemId};
 if(input.status!==undefined){
  if(!statuses.includes(input.status))throw Error('Invalid status');
  if(p.status==='resolved'&&input.status!=='reopened')throw Error('Resolved problem must be explicitly reopened');
  if(input.status==='reopened'&&p.status!=='resolved')throw Error('Only resolved problem can reopen');
  if(input.status==='resolved'){
   if(!Array.isArray(input.evidence)||input.evidence.length!==p.criteria.length)throw Error('Every criterion requires evidence');
   const evidence=p.criteria.map(c=>{
    const e=input.evidence.find(x=>x.criterionId===c.id);
    if(!e||!refs(e.refs).length)throw Error('Missing criterion evidence: '+c.id);
    // Human-required criteria may not be auto-resolved by an agent assertion.
    if(c.requiresHuman)throw Error('Human-confirmed criterion requires an authorized evaluator integration; cannot auto-resolve');
    return {criterionId:c.id,refs:refs(e.refs),finding:str(e.finding,2000)};
   });
   p.resolution={evidence,reason,resolvedAt:now()};
  }else if(input.status==='reopened'){p.resolution=null;}
  p.status=input.status;
 }
 if(input.nextAction!==undefined)p.nextAction=input.nextAction?str(input.nextAction,2000):'';
 if(input.focus===true)s.activeProblemId=p.id;
 if(input.focus===false&&s.activeProblemId===p.id)s.activeProblemId=null;
 p.updatedAt=now();
 const seq=++s.sequence;
 tx.set(ref.collection('improvementHistory').doc(String(seq)),{sequence:seq,kind:'problem_change',problemId:p.id,before,after:{status:p.status,resolution:p.resolution,nextAction:p.nextAction,activeProblemId:s.activeProblemId},reason,createdAt:now()});
 return {problem:p};
});}
async function activate(input){return mutate(input,async(s,ref,tx)=>{
 if(s.mode==='active')throw Error('Already active');
 if(!s.activeProblemId)throw Error('Select an active problem before activation');
 const migrationEvidence=refs(input.migrationEvidence);if(!migrationEvidence.length)throw Error('Migration verification references required');
 const seq=++s.sequence;
 tx.set(ref.collection('improvementHistory').doc(String(seq)),{sequence:seq,kind:'activation',problemId:s.activeProblemId,migrationEvidence,reason:str(input.reason,2000),createdAt:now()});
 s.mode='active';return {};
});}
async function startAttempt(input){return mutate(input,async(s,ref,tx)=>{
 const p=problem(s,input.problemId);if(['resolved','parked','blocked'].includes(p.status))throw Error('Problem is not actionable');
 const operation=norm(input.operationKey),conditions=norm(input.conditions),operationHash=hash(p.id+'|'+operation);
 const pointer=ref.collection('improvementAttemptKeys').doc(operationHash),old=await tx.get(pointer);
 const attemptId=id(input.attemptId),attempt=ref.collection('improvementAttempts').doc(attemptId),existing=await tx.get(attempt);
 if(existing.exists)throw Error('Attempt ID already exists; read existing attempt');
 if(old.exists){
  const prior=old.data();
  if(prior.open)throw Error('Same operation already running: '+prior.attemptId);
  if(!input.retryReason)throw Error('Repeated operation; inspect '+prior.attemptId+' and supply changed conditions or justified replication');
 }
 const a={id:attemptId,problemId:p.id,sequence:++s.sequence,operationKey:operation,conditions,operationHash,fingerprint:hash(operationHash+'|'+conditions),action:str(input.action,3000),hypothesis:input.hypothesis?str(input.hypothesis,2000):'',expectedEffect:str(input.expectedEffect,2000),retryReason:input.retryReason?str(input.retryReason,2000):'',previousAttemptId:old.exists?old.data().attemptId:null,sourceRefs:refs(input.sourceRefs),status:'running',createdAt:now()};
 tx.set(attempt,a);tx.set(pointer,{attemptId,open:true,fingerprint:a.fingerprint});return {attempt:a};
});}
async function finishAttempt(input){return mutate(input,async(s,ref,tx)=>{
 const attempt=ref.collection('improvementAttempts').doc(id(input.attemptId)),snap=await tx.get(attempt);
 if(!snap.exists)throw Error('Attempt not found');
 const a=snap.data();if(a.status!=='running')throw Error('Attempt already finished');
 if(!outcomes.includes(input.outcome))throw Error('Invalid attempt outcome');
 const evidenceRefs=refs(input.evidenceRefs);if(!evidenceRefs.length)throw Error('Attempt evidence required');
 const pointer=ref.collection('improvementAttemptKeys').doc(a.operationHash),old=await tx.get(pointer);
 if(!old.exists||old.data().attemptId!==a.id||!old.data().open)throw Error('Attempt pointer conflict');
 const result={...a,status:'finished',outcome:input.outcome,result:str(input.result,4000),evidenceRefs,finishedAt:now()};
 tx.set(attempt,result);tx.set(pointer,{attemptId:a.id,open:false,fingerprint:a.fingerprint});return {attempt:result};
});}
async function attempts(input){
 const contextId=id(input.contextId),ref=db().collection('contexts').doc(contextId);
 const snap=await ref.get();if(!snap.exists)throw Error('Context not found');
 if(input.attemptId){const a=await ref.collection('improvementAttempts').doc(id(input.attemptId)).get();if(!a.exists)throw Error('Attempt not found');return {item:a.data()};}
 const limit=Math.min(Math.max(Number(input.limit)||20,1),100);
 let q=ref.collection('improvementAttempts');if(input.problemId)q=q.where('problemId','==',id(input.problemId));
 if(input.beforeSequence!==undefined){if(!Number.isInteger(input.beforeSequence)||input.beforeSequence<1)throw Error('Invalid cursor');q=q.where('sequence','<',input.beforeSequence);}
 const rows=(await q.orderBy('sequence','desc').limit(limit+1).get()).docs.map(x=>x.data());
 return {items:rows.slice(0,limit),nextBeforeSequence:rows.length>limit?rows[limit-1].sequence:null};
}
module.exports={get,addProblem,changeProblem,activate,startAttempt,finishAttempt,attempts,position,validate,makeProblem,pathOf,statuses,outcomes};
