'use strict';

// A model reviews the meaning of a candidate against its sources. This module
// enforces the review contract and preserves decisions; it cannot infer intent.
const {getDocumentDb,FieldValue}=require('./documentDb');
const db=()=>getDocumentDb(process.env.AGENT_IDEAS_DATABASE_ID||'(default)');
const collection='metaStrategyProposals';
const str=(v,n)=>typeof v==='string'?v.trim().slice(0,n):'';
const idOK=id=>typeof id==='string'&&/^meta-[a-f0-9]{30}$/.test(id);
const verdicts=['standalone','covered','completed','out_of_scope','needs_context'];
const basisTypes=['user_request','owner_state','artifact','decision','observed_need'];
const assessmentValues={
  loss:['severe','material','minor','unknown'],gain:['high','medium','low','unknown'],
  confidence:['verified','partial','hypothesis'],effort:['small','medium','large','unknown'],
  dependency:['ready','actionable','blocked']
};
function assessmentOK(a){
  return !!a&&Object.entries(assessmentValues).every(([k,values])=>values.includes(a[k]))&&
    typeof a.rationale==='string'&&a.rationale.trim().length>=12;
}
// Compare observed loss first, then expected gain at its stated confidence.
// A blocked dependency is excluded before comparison. Direct requests take precedence.
function comparePriority(a,b,requested,priority){
  const x=a.scopeReview.assessment,y=b.scopeReview.assessment;
  const loss=v=>v.confidence==='hypothesis'?4:
    ({severe:v.confidence==='verified'?0:1,material:v.confidence==='verified'?2:3,minor:4,unknown:4})[v.loss];
  const gain=v=>({verified:{high:0,medium:1,low:3,unknown:5},
    partial:{high:1,medium:2,low:4,unknown:5},
    hypothesis:{high:3,medium:4,low:5,unknown:6}})[v.confidence][v.gain];
  const effort=v=>['small','medium','large','unknown'].indexOf(v.effort);
  const dependency=v=>v.dependency==='ready'?0:1;
  return requested(b)-requested(a)||loss(x)-loss(y)||gain(x)-gain(y)||
    dependency(x)-dependency(y)||effort(x)-effort(y)||
    priority.indexOf(a.priority)-priority.indexOf(b.priority);
}
const isTodo=p=>['todo','todo-human'].includes(p.category)||p.origin==='全体タスク候補の整理';
function state(p,byId,now=Date.now()){
  if(p.status!=='new')return null;
  const r=p.scopeReview;
  // A verified deliverable stays resolved until the proposal is revised or reviewed again.
  if(r?.verdict==='completed'&&r.proposalRevision===p.revision)return 'completed';
  const age=now-Date.parse(r?.reviewedAt);
  if(r?.verdict==='standalone'&&!assessmentOK(r.assessment))return 'unreviewed';
  if(!r||r.proposalRevision!==p.revision||!Number.isFinite(age)||age<0||age>=7*86400000)
    return 'unreviewed';
  if(r.verdict==='covered'){
    const parent=byId.get(r.parentId);
    const parentAge=now-Date.parse(parent?.scopeReview?.reviewedAt);
    if(!parent||parent.revision!==r.parentRevision||!['new','considering','accepted'].includes(parent.status)||
        (parent.status==='new'&&(parent.scopeReview?.verdict!=='standalone'||
          parent.scopeReview.proposalRevision!==parent.revision||
          !Number.isFinite(parentAge)||parentAge<0||parentAge>=7*86400000)))return 'unreviewed';
  }
  return verdicts.includes(r.verdict)?r.verdict:'unreviewed';
}
function validate(input){
  const verdict=input.verdict;
  const goal=str(input.goal,700),boundary=str(input.boundary,700);
  const alternative=str(input.alternative,700),reason=str(input.reason,1000);
  if(!idOK(input.id)||!Number.isInteger(input.expectedRevision)||input.expectedRevision<1||
      !verdicts.includes(verdict)||!goal||!boundary||!alternative||!reason)
    throw Error('A proposal revision and concrete scope comparison are required');
  const basis=(Array.isArray(input.basis)?input.basis:[]).slice(0,5).map(b=>({
    type:b.type,observation:str(b.observation,700),ref:str(b.ref,1000)
  }));
  if(!basis.length||basis.some(b=>!basisTypes.includes(b.type)||!b.observation||!b.ref))
    throw Error('Source observations and references are required');
  const kinds=new Set(basis.map(b=>b.type));
  if(verdict!=='needs_context' && (kinds.size<2 || ![...kinds].some(k=>['owner_state','artifact'].includes(k))))
    throw Error('Check both intent and actual work or artifacts before deciding scope');
  if(verdict==='standalone'&&!['user_request','decision','observed_need'].some(k=>kinds.has(k)))
    throw Error('A documented need or decision is required for a standalone task');
  if(verdict==='completed'&&(!kinds.has('artifact')||!['user_request','owner_state'].some(k=>kinds.has(k))))
    throw Error('Completed scope requires the actual deliverable and its requested or owned scope');
  if(verdict==='out_of_scope'&&!['user_request','decision'].some(k=>kinds.has(k)))
    throw Error('An explicit user decision or request is required to exclude scope');
  if(verdict==='covered'&&(!idOK(input.parentId)||input.parentId===input.id||!Number.isInteger(input.parentRevision)))
    throw Error('A different, current parent proposal is required');
  let assessment;
  if(verdict==='standalone'){
    if(!assessmentOK(input.assessment))
      throw Error('Standalone review requires loss, gain, confidence, effort, dependency and rationale');
    const a=input.assessment;
    assessment=Object.fromEntries([...Object.keys(assessmentValues),'rationale'].map(k=>[k,str(a[k],1000)]));
  }else if(input.assessment)throw Error('Only standalone proposals can be prioritized');
  let refinement;
  if(input.refinement){
    if(verdict!=='standalone')throw Error('Only standalone proposals can be refined');
    const r=input.refinement;
    refinement={title:str(r.title,180),summary:str(r.summary,2800),reason:str(r.reason,2500),nextStep:str(r.nextStep,1200)};
    if(refinement.title.length<8||refinement.summary.length<20||!refinement.reason||!refinement.nextStep)
      throw Error('A complete refined deliverable is required');
  }
  return {verdict,goal,boundary,alternative,reason,basis,assessment,refinement};
}
async function review(input={}){
  const v=validate(input),database=db(),ref=database.collection(collection).doc(input.id);
  await database.runTransaction(async tx=>{
    const snap=await tx.get(ref),old=snap.exists&&snap.data();
    if(!old||!isTodo(old)||old.status!=='new'||old.revision!==input.expectedRevision)
      throw Error('Refresh: only an unchanged undecided TODO can be reviewed');
    if(v.verdict==='covered'){
      const parentSnap=await tx.get(database.collection(collection).doc(input.parentId));
      const p=parentSnap.exists&&parentSnap.data();
      const age=Date.now()-Date.parse(p?.scopeReview?.reviewedAt);
      if(!p||!isTodo(p)||p.revision!==input.parentRevision||!['new','considering','accepted'].includes(p.status)||
          p.scopeReview&&['covered','out_of_scope','needs_context'].includes(p.scopeReview.verdict)||
          (p.status==='new'&&(p.scopeReview?.verdict!=='standalone'||p.scopeReview.proposalRevision!==p.revision||
            !Number.isFinite(age)||age<0||age>=7*86400000)))
        throw Error('Refresh and confirm the covering parent first');
    }
    const next=old.revision+1,at=new Date().toISOString();
    const need=v.basis.find(b=>['user_request','decision','observed_need'].includes(b.type));
    const gap=v.basis.find(b=>['owner_state','artifact'].includes(b.type));
    const entry=(label,b)=>({label,observation:b.observation,checkedAt:at,
      url:/^https?:\/\//i.test(b.ref)?b.ref:''});
    const evidence=v.verdict==='standalone'&&need&&gap?
      [entry('必要性',need),entry('現状',gap),...(need.type==='user_request'?[entry('本人依頼',need)]:[])]:null;
    const previous=v.refinement||evidence?{title:old.title,summary:old.summary,reason:old.reason,
      nextStep:old.nextStep,evidence:old.evidence||[]}:null;
    const review={verdict:v.verdict,goal:v.goal,boundary:v.boundary,alternative:v.alternative,reason:v.reason,
      basis:v.basis,...(v.assessment?{assessment:v.assessment}:{}),reviewedAt:at,proposalRevision:next,
      ...(v.verdict==='covered'?{parentId:input.parentId,parentRevision:input.parentRevision}:{}),
      ...(previous?{previous}:{})};
    const history=[...(old.scopeReviewHistory||[]),...(old.scopeReview?[old.scopeReview]:[])].slice(-5);
    tx.update(ref,{...(v.refinement||{}),...(evidence?{evidence}:{}),scopeReview:review,scopeReviewHistory:history,
      revision:next,updatedAt:FieldValue.serverTimestamp()});
  });
  return require('./metaStrategyStore').get({id:input.id});
}
module.exports={review,state,validate,comparePriority,assessmentOK};
