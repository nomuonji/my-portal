'use strict';
const crypto=require('node:crypto');
const graph=require('./dojoEvidenceGraph');
const types=['depends_on','contributes_to','supersedes'];
const hash=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0,24);
function acyclic(edges,label){
 const by=new Map();for(const [a,b] of edges){if(!by.has(a))by.set(a,[]);by.get(a).push(b);}
 const visiting=new Set(),done=new Set();
 function walk(k){if(visiting.has(k))throw Error(label+' cycle');if(done.has(k))return;visiting.add(k);for(const n of by.get(k)||[])walk(n);visiting.delete(k);done.add(k);}
 for(const k of by.keys())walk(k);
}
function validateProblems(s){
 const ids=new Set(s.problems.map(p=>p.id)),relations=s.problemRelations||[];
 if(relations.length>300)throw Error('Problem relation capacity exceeded');
 for(const e of relations){if(!ids.has(e.sourceId)||!ids.has(e.targetId)||e.sourceId===e.targetId||!types.includes(e.relation))throw Error('Invalid problem relation');}
 // Parent completion already requires child completion, so include these edges.
 const hierarchy=s.problems.filter(p=>p.parentId).map(p=>[p.parentId,p.id]);
 acyclic([...hierarchy,...relations.filter(e=>e.relation==='depends_on').map(e=>[e.sourceId,e.targetId])],'Prerequisite');
 acyclic([...hierarchy.map(([a,b])=>[b,a]),...relations.filter(e=>e.relation==='contributes_to').map(e=>[e.sourceId,e.targetId])],'Contribution');
 acyclic(relations.filter(e=>e.relation==='supersedes').map(e=>[e.sourceId,e.targetId]),'Supersession');
 for(const p of s.problems.filter(p=>p.status==='resolved'))if(unmetDependencies(s,p.id).length)throw Error('Resolved problem has unresolved prerequisite; reopen first');
}
function unmetDependencies(s,id){
 const store=require('./improvementStore');
 const path=new Set(store.pathOf(s,id).map(p=>p.id));
 return (s.problemRelations||[]).filter(e=>e.relation==='depends_on'&&path.has(e.sourceId)).map(e=>store.problem(s,e.targetId)).filter(p=>p.status!=='resolved');
}
async function relation(input){
 const st=require('./improvementStore');
 return st.mutate(input,async(s,ref,tx)=>{
  const a=st.problem(s,input.sourceId),b=st.problem(s,input.targetId);
  if(!types.includes(input.relation)||a.id===b.id)throw Error('Invalid relation');
  const key=hash([a.id,b.id,input.relation]),prior=(s.problemRelations||[]).find(e=>e.id===key);
  if(input.remove===true&&!prior)throw Error('Relation not found');
  if(input.remove!==true&&prior)throw Error('Relation already exists');
  const item={id:key,sourceId:a.id,targetId:b.id,relation:input.relation,rationale:st.str(input.reason,2000),sourceRefs:st.refs(input.sourceRefs),status:'proposed',createdAt:st.now()};
  s.problemRelations=[...(s.problemRelations||[]).filter(e=>e.id!==key),...(input.remove===true?[]:[item])];
  const seq=++s.sequence;tx.set(ref.collection('improvementHistory').doc(String(seq)),{sequence:seq,kind:'problem_relation',problemId:a.id,before:prior||null,after:input.remove===true?null:item,reason:item.rationale,createdAt:st.now()});return {relation:item};
 });
}
async function restructure(input){
 const st=require('./improvementStore');
 return st.mutate(input,async(s,ref,tx)=>{
  const changes=input.moves;if(!Array.isArray(changes)||!changes.length||changes.length>20)throw Error('Specify 1-20 explicit moves');
  const seen=new Set(),before=[],after=[];
  for(const m of changes){
   const p=st.problem(s,m.problemId),parent=m.parentId?st.problem(s,m.parentId):null;
   if(seen.has(p.id))throw Error('Duplicate move');seen.add(p.id);
   if(p.status==='resolved'||st.pathOf(s,p.id).some(n=>n.status==='resolved')||(parent&&st.pathOf(s,parent.id).some(n=>n.status==='resolved')))throw Error('Reopen resolved branches before restructuring');
   before.push({id:p.id,parentId:p.parentId,path:st.pathOf(s,p.id).map(n=>n.id)});
   after.push({id:p.id,parentId:parent?.id||null});
  }
  // Moving the active section itself would change the research contract's context.
  if(s.sectionProblemId&&before.some(m=>st.pathOf(s,s.sectionProblemId).some(n=>n.id===m.id)))throw Error('Move focus to a different reviewed section before restructuring its ancestors');
  for(const m of after){const p=st.problem(s,m.id);p.parentId=m.parentId;p.updatedAt=st.now();}
  const seq=++s.sequence;
  tx.set(ref.collection('improvementHistory').doc(String(seq)),{sequence:seq,kind:'problem_restructure',problemId:s.sectionProblemId||after[0].id,before,after,reason:st.str(input.reason,2000),createdAt:st.now()});
  return {moves:after};
 });
}
async function hypothesisRelation(input){
 const st=require('./improvementStore');
 return st.mutate(input,async(s,ref,tx)=>{
  const a=st.id(input.sourceId),b=st.id(input.targetId);
  const records=[];
  for(const key of [a,b]){const snap=await tx.get(ref.collection('improvementHypotheses').doc(key));if(!snap.exists)throw Error('Local hypothesis missing; use existing dojo relation API for dojo hypotheses');records.push(snap.data());}
  const known=s.hypothesisRelations||[];
  const result=graph.validateEdges([{sourceId:a,targetId:b,relation:input.relation,rationale:input.reason,evidenceIds:st.refs(input.evidenceRefs)}],records,known)[0];
  if(known.some(e=>e.id===result.id))throw Error('Hypothesis relation already exists');
  if(known.length>=300)throw Error('Hypothesis relation capacity exceeded');
  s.hypothesisRelations=[...known,result];
  const seq=++s.sequence;tx.set(ref.collection('improvementHistory').doc(String(seq)),{sequence:seq,kind:'hypothesis_relation',problemId:records[0].problemId,relation:result,createdAt:st.now()});
  return {relation:result};
 });
}
async function plan(input){
 const st=require('./improvementStore'),brief=await st.resume(input),ctx=await st.get(input),s=ctx.improvement;
 if(ctx.revision!==brief.revision)throw Error('Context changed during planning; retry');
 if(s.mode!=='active'||!s.sectionProblemId)return {brief,candidates:[],note:'Select and activate a reviewed section first'};
 const section=st.problem(s,s.sectionProblemId),desc=s.problems.filter(p=>st.pathOf(s,p.id).some(n=>n.id===section.id));
 const blockers=new Map();
 const candidates=desc.filter(p=>!['resolved','parked','blocked'].includes(p.status)&&!st.pathOf(s,p.id).some(n=>['resolved','parked','blocked'].includes(n.status))).map(p=>{
  const missing=unmetDependencies(s,p.id);
  for(const m of missing)blockers.set(m.id,{id:m.id,title:m.title,status:m.status,requiredBy:p.id,insideSection:desc.some(x=>x.id===m.id)});
  return {id:p.id,title:p.title,criteria:p.criteria,blockedBy:missing.map(n=>n.id),recentAttempts:brief.recentAttempts.filter(a=>a.problemId===p.id).map(a=>({id:a.id,outcome:a.outcome,operationKey:a.operationKey,conditions:a.conditions})),current:p.id===s.activeProblemId,nextAction:p.nextAction};
 });
 const ref=st.db().collection('contexts').doc(st.id(input.contextId));
 const hs=(await ref.collection('improvementHypotheses').orderBy('sequence','desc').limit(101).get()).docs.map(d=>d.data());
 const localHypotheses=hs.filter(h=>desc.some(p=>p.id===h.problemId));
 const last=await ref.get();if(last.data().revision!==ctx.revision)throw Error('Context changed during planning; retry');
 return {brief,candidates:candidates.filter(p=>!p.blockedBy.length),blockedCandidates:candidates.filter(p=>p.blockedBy.length),prerequisites:[...blockers.values()],localHypotheses:localHypotheses.slice(0,100),hypothesisHistoryIncomplete:hs.length>100,hypothesisRelations:s.hypothesisRelations||[],note:'No ranking of creative merit is automated. Select a discriminating test of competing explanations, compare failures and constraints. Do not move the parent contract merely to bypass a blocked action; explicitly review an external prerequisite. Linked dojo hypotheses and trials are read from their canonical tools.'};
}
async function reviewLegacy(input){
 const st=require('./improvementStore');
 return st.mutate(input,async(s,ref,tx)=>{
  if(s.mode!=='shadow'||!s.migration)throw Error('Only shadow imported contracts can be reviewed here');
  const p=st.problem(s,s.sectionProblemId),c=p.criteria.find(x=>x.id===input.criterionId);
  if(!c?.reviewRequired)throw Error('No ambiguous criterion to review');
  const before={...c};
  if(typeof input.requiresHuman!=='boolean')throw Error('Explicit classification required');
  c.requiresHuman=input.requiresHuman;delete c.reviewRequired;
  const seq=++s.sequence;tx.set(ref.collection('improvementHistory').doc(String(seq)),{sequence:seq,kind:'legacy_criteria_review',problemId:p.id,before,after:c,reason:st.str(input.reason,2000),createdAt:st.now()});
  return {criterion:c};
 });
}
module.exports={types,validateProblems,unmetDependencies,relation,restructure,hypothesisRelation,plan,reviewLegacy};
