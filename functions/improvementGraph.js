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
function childSatisfied(s,p,seen=new Set()){
 if(p.status==='resolved')return true;
 if(p.status!=='superseded'||!p.replacementIds?.length||seen.has(p.id))return false;
 const next=new Set([...seen,p.id]);return p.replacementIds.every(k=>{const target=s.problems.find(x=>x.id===k);return target&&childSatisfied(s,target,next);});
}
function validateProblems(s){
 const ids=new Set(s.problems.map(p=>p.id)),relations=s.problemRelations||[];
 if(relations.length>300)throw Error('Problem relation capacity exceeded');
 for(const e of relations){if(!ids.has(e.sourceId)||!ids.has(e.targetId)||e.sourceId===e.targetId||!types.includes(e.relation))throw Error('Invalid problem relation');}
 // Parent completion already requires child completion, so include these edges.
 const hierarchy=s.problems.filter(p=>p.parentId).map(p=>[p.parentId,p.id]);
 const st=require('./improvementStore');
 for(const e of relations.filter(e=>e.relation==='depends_on'))if(st.pathOf(s,e.targetId).some(n=>n.id===e.sourceId))throw Error('Dependency on own descendant is redundant and would block its own work');
 acyclic([...hierarchy,...s.problems.flatMap(p=>(p.replacementIds||[]).map(k=>[p.id,k])),...relations.filter(e=>e.relation==='depends_on').flatMap(e=>s.problems.filter(p=>st.pathOf(s,p.id).some(n=>n.id===e.sourceId)).map(p=>[p.id,e.targetId]))],'Prerequisite');
 acyclic([...hierarchy.map(([a,b])=>[b,a]),...relations.filter(e=>e.relation==='contributes_to').map(e=>[e.sourceId,e.targetId])],'Contribution');
 acyclic([...relations.filter(e=>e.relation==='supersedes').map(e=>[e.sourceId,e.targetId]),...s.problems.flatMap(p=>(p.replacementIds||[]).map(k=>[k,p.id]))],'Supersession');
 for(const p of s.problems.filter(p=>p.status==='superseded')){
  if(!p.replacementIds?.length||p.replacementIds.some(k=>!ids.has(k)||k===p.id||st.problem(s,k).parentId!==p.parentId))throw Error('Invalid replacement lineage');
  if(s.problems.some(n=>n.parentId===p.id&&!childSatisfied(s,n)))throw Error('Move unresolved children before superseding a branch');
 }
 for(const p of s.problems.filter(p=>p.status==='resolved'))if(unmetDependencies(s,p.id).length)throw Error('Resolved problem has unresolved prerequisite; reopen first');
}
function unmetDependencies(s,id){
 const store=require('./improvementStore');
 const path=new Set(store.pathOf(s,id).map(p=>p.id));
 return (s.problemRelations||[]).filter(e=>e.relation==='depends_on'&&path.has(e.sourceId)).map(e=>store.problem(s,e.targetId)).filter(p=>!childSatisfied(s,p));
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
  const changes=input.moves;const replacements=input.supersessions||[];
 if(!Array.isArray(changes)||!Array.isArray(replacements)||changes.length+replacements.length<1||changes.length+replacements.length>20)throw Error('Specify 1-20 explicit moves or supersessions');
  const seen=new Set(),before=[],after=[];
  for(const m of changes){
   const p=st.problem(s,m.problemId),parent=m.parentId?st.problem(s,m.parentId):null;
   if(seen.has(p.id))throw Error('Duplicate move');seen.add(p.id);
   if(st.pathOf(s,p.id).some(n=>['resolved','superseded'].includes(n.status))||(parent&&st.pathOf(s,parent.id).some(n=>['resolved','superseded'].includes(n.status))))throw Error('Reopen resolved branches before restructuring');
   before.push({id:p.id,parentId:p.parentId,path:st.pathOf(s,p.id).map(n=>n.id)});
   after.push({id:p.id,parentId:parent?.id||null});
  }
  // Moving the active section itself would change the research contract's context.
  if(s.sectionProblemId&&before.some(m=>st.pathOf(s,s.sectionProblemId).some(n=>n.id===m.id)))throw Error('Move focus to a different reviewed section before restructuring its ancestors');
  for(const m of after){const p=st.problem(s,m.id);p.parentId=m.parentId;p.updatedAt=st.now();}
  const superseded=[];
  for(const m of replacements){
   const p=st.problem(s,m.problemId),replacementIds=st.refs(m.replacementIds),evidenceRefs=st.refs(m.evidenceRefs);
   if(!replacementIds.length||!evidenceRefs.length||['resolved','superseded'].includes(p.status))throw Error('Supersession requires unresolved source, replacement IDs and evidence');
   if((s.sectionProblemId&&st.pathOf(s,s.sectionProblemId).some(n=>n.id===p.id))||(s.activeProblemId&&st.pathOf(s,s.activeProblemId).some(n=>n.id===p.id)))throw Error('Move current focus before superseding its branch');
   if(st.pathOf(s,p.id).some(n=>['resolved','superseded'].includes(n.status)))throw Error('Reopen resolved branch before replacement');
   const targets=replacementIds.map(k=>st.problem(s,k));
   if(targets.some(n=>n.id===p.id||n.parentId!==p.parentId||!n.criteria.length||n.status==='superseded'))throw Error('Replacement must be a distinct sibling with explicit criteria');
   const prior={status:p.status,replacementIds:p.replacementIds||[]};
   p.status='superseded';p.replacementIds=replacementIds;p.updatedAt=st.now();
   superseded.push({problemId:p.id,before:prior,after:{status:p.status,replacementIds},reason:st.str(m.reason,2000),evidenceRefs});
  }
  const seq=++s.sequence;
  tx.set(ref.collection('improvementHistory').doc(String(seq)),{sequence:seq,kind:'problem_restructure',problemId:s.sectionProblemId||after[0]?.id||superseded[0].problemId,before,after,superseded,reason:st.str(input.reason,2000),createdAt:st.now()});
  return {moves:after,superseded};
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
 const blockers=new Map(),cross=require('./improvementCrossGraph'),crossSnapshot=await cross.read(ctx.contextId);
 if(crossSnapshot.docs.has(ctx.contextId)&&crossSnapshot.docs.get(ctx.contextId).revision!==ctx.revision)throw Error('Context changed during planning; retry');
 const candidates=desc.filter(p=>!['resolved','parked','blocked','superseded'].includes(p.status)&&!st.pathOf(s,p.id).some(n=>['resolved','parked','blocked','superseded'].includes(n.status))).map(p=>{
  const missing=unmetDependencies(s,p.id),external=cross.missing(crossSnapshot,ctx.contextId,p.id);
  for(const m of missing)blockers.set(m.id,{id:m.id,title:m.title,status:m.status,requiredBy:p.id,insideSection:desc.some(x=>x.id===m.id)});
  for(const m of external)blockers.set(m.contextId+':'+m.id,{...m,requiredBy:p.id,insideSection:false});
  return {id:p.id,title:p.title,criteria:p.criteria,blockedBy:[...missing.map(n=>n.id),...external.map(n=>n.contextId+':'+n.id)],recentAttempts:brief.recentAttempts.filter(a=>a.problemId===p.id).map(a=>({id:a.id,outcome:a.outcome,operationKey:a.operationKey,conditions:a.conditions})),current:p.id===s.activeProblemId,nextAction:p.nextAction,contributions:cross.contributionsFor(crossSnapshot,ctx.contextId,p.id)};
 });
 const ref=st.db().collection('contexts').doc(st.id(input.contextId));
 const hs=(await ref.collection('improvementHypotheses').orderBy('sequence','desc').limit(101).get()).docs.map(d=>d.data());
 const localHypotheses=hs.filter(h=>desc.some(p=>p.id===h.problemId));
 const last=await ref.get();if(last.data().revision!==ctx.revision)throw Error('Context changed during planning; retry');
 const researchGuidance=require('./improvementResearch').guidance(brief.recentAttempts,localHypotheses,s.hypothesisRelations||[],brief.historyIncomplete||hs.length>100);
 return {brief,researchGuidance,crossGraphRevision:crossSnapshot.data.revision,candidates:candidates.filter(p=>!p.blockedBy.length),blockedCandidates:candidates.filter(p=>p.blockedBy.length),prerequisites:[...blockers.values()],localHypotheses:localHypotheses.slice(0,100),hypothesisHistoryIncomplete:hs.length>100,hypothesisRelations:s.hypothesisRelations||[],note:'No ranking of creative merit is automated. Select a discriminating test of competing explanations, compare failures and constraints. Do not move the parent contract merely to bypass a blocked action; explicitly review an external prerequisite. Linked dojo hypotheses and trials are read from their canonical tools.'};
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
async function inventory(input){
 const st=require('./improvementStore');
 let ctx=null,p=null,links=[];
 if(input.contextId){ctx=await st.get(input);const s=ctx.improvement;p=st.problem(s,input.problemId||s.sectionProblemId);links=[...new Set(st.pathOf(s,p.id).flatMap(n=>(n.links||[]).filter(l=>l.kind==='dojo').map(l=>l.id)))];if(input.baseId&&!links.includes(input.baseId))throw Error('Dojo is not linked to selected problem');}
 else if(input.baseId)links=[st.id(input.baseId)];else throw Error('Specify contextId or baseId');
 const kind=input.kind||'hypotheses',limit=Math.min(Math.max(Number(input.limit)||20,1),100);
 const collection={hypotheses:'explorationBaseItems',runs:'explorationBaseRuns',trials:'explorationBaseTrials',relations:'explorationHypothesisEdges'}[kind];
 if(!collection)throw Error('Invalid inventory kind');
 const result=[];
 for(const baseId of links){
  if(input.baseId&&input.baseId!==baseId)continue;
  const baseSnap=await st.db().collection('explorationBases').doc(baseId).get();
  if(!baseSnap.exists){result.push({baseId,available:false});continue;}
  const base=baseSnap.data();
  let q=st.db().collection(collection).where('baseId','==',baseId);
  if(kind==='hypotheses')q=q.where('kind','==','hypothesis');
  if(input.beforeId)q=q.where('id','<',st.id(input.beforeId));
  const rows=(await q.orderBy('id','desc').limit(limit+1).get()).docs.map(d=>d.data());
  const items=rows.slice(0,limit).map(d=>{
   const reference='dojo-'+({hypotheses:'hypothesis',runs:'run',trials:'trial',relations:'relation'}[kind])+':'+baseId+':'+d.id;
   if(kind==='hypotheses')return {reference,id:d.id,title:d.title,statement:d.statement,stage:d.stage,status:d.status,pipelineStage:d.pipelineStage||'unknown',statusReason:d.statusReason||'',evidenceCount:(d.evidence||[]).length,counterexampleCount:(d.counterexamples||[]).length};
   if(kind==='runs')return {reference,id:d.id,status:d.status,objective:d.objective,summary:d.summary,verdicts:d.verdicts,negativeVerdicts:d.negativeVerdicts,methodVersion:d.methodVersion};
   if(kind==='trials')return {reference,id:d.id,label:d.label,status:d.status,verdict:d.verdict||null,ratedAt:d.ratedAt||null,hypothesisIds:d.hypothesisIds||[],version:d.version??null};
   return {reference,id:d.id,sourceId:d.sourceId,targetId:d.targetId,relation:d.relation,status:d.status,rationale:d.rationale};
  });
  result.push({baseId,revision:base.revision,release:base.method?.bodyRef||null,items,nextBeforeId:rows.length>limit?rows[limit-1].id:null});
 }
 return {contextId:ctx?.contextId||null,problemId:p?.id||null,kind,sources:result,note:'Live read-only federation of canonical dojo records. No H/T/R data copied or status translated to a generic verdict. Use canonical dojo write gates for these records; generic attempts and hypotheses remain separate for non-dojo research.'};
}
module.exports={acyclic,childSatisfied,types,validateProblems,unmetDependencies,relation,restructure,hypothesisRelation,plan,reviewLegacy,inventory};
