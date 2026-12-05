'use strict';
// One canonical registry of cross-context edges; problem states and history stay in their own Context.
const crypto=require('node:crypto');
const store=()=>require('./improvementStore');
const graph=()=>require('./improvementGraph');
const registry=(database=store().db())=>database.collection('portalContextAtlas').doc('improvementCrossGraph-v1');
const empty=()=>({revision:0,edges:[]});
const key=(c,p)=>c+':'+p;
const edgeId=e=>crypto.createHash('sha256').update(JSON.stringify([e.sourceContextId,e.sourceProblemId,e.targetContextId,e.targetProblemId,e.relation])).digest('hex').slice(0,32);
function contextIds(edges){return [...new Set(edges.flatMap(e=>[e.sourceContextId,e.targetContextId]))];}
async function load(tx,contextId,override,database=store().db()){
 const snap=await tx.get(registry(database)),data=snap.exists?snap.data():empty();
 const ids=contextIds(data.edges);
 const docs=new Map();
 if(ids.includes(contextId)||override){
  for(const id of [...new Set([...ids,...(override||[])])]){
   const doc=await tx.get(database.collection('contexts').doc(id));
   if(!doc.exists)throw Error('Cross-graph Context missing: '+id);
   docs.set(id,doc.data());
  }
 }
 return {data,docs};
}
function state(snapshot,c){
 const d=snapshot.docs.get(c);
 if(!d||d.status==='archived'||d.improvement?.mode!=='active')throw Error('Cross-graph endpoints require active structured Context: '+c);
 return d.improvement;
}
function node(snapshot,c,p){return store().problem(state(snapshot,c),p);}
function descendants(s,id){return s.problems.filter(p=>store().pathOf(s,p.id).some(n=>n.id===id));}
function missing(snapshot,c,p){
 const edges=snapshot.data.edges.filter(e=>e.sourceContextId===c&&e.relation==='depends_on');
 if(!edges.length)return [];
 const path=new Set(store().pathOf(state(snapshot,c),p).map(x=>x.id));
 return edges.filter(e=>path.has(e.sourceProblemId)).flatMap(e=>{
  const t=state(snapshot,e.targetContextId),n=node(snapshot,e.targetContextId,e.targetProblemId);
  return graph().childSatisfied(t,n)?[]:[{contextId:e.targetContextId,id:n.id,title:n.title,status:n.status,edgeId:e.id,requiredBy:e.sourceProblemId}];
 });
}
// Incoming contributions are advisory references, not prerequisites or proof.
function contributionsFor(snapshot,c,p){
  const incoming=snapshot.data.edges.filter(e=>e.targetContextId===c&&e.relation==='contributes_to');
  if(!incoming.length)return [];
  const path=new Set(store().pathOf(state(snapshot,c),p).map(n=>n.id));
  return incoming.filter(e=>path.has(e.targetProblemId)).map(e=>{
    const source=node(snapshot,e.sourceContextId,e.sourceProblemId);
    return {edgeId:e.id,contextId:e.sourceContextId,problemId:source.id,title:source.title,status:source.status,appliesTo:e.targetProblemId,reason:e.reason,
      read:{tool:'improvement_get',args:{contextId:e.sourceContextId}},authority:'advisory contribution; inspect canonical source evidence, not a prerequisite or completion'};
  });
}
function validate(snapshot){
 const {edges}=snapshot.data;
 if(edges.length>200||contextIds(edges).length>50)throw Error('Cross graph capacity exceeded; review scope before expanding');
 const dependencies=[],contributions=[];
 for(const c of contextIds(edges)){
  const s=state(snapshot,c);
  for(const p of s.problems){
   if(p.parentId){dependencies.push([key(c,p.parentId),key(c,p.id)]);contributions.push([key(c,p.id),key(c,p.parentId)]);}
   for(const replacement of p.replacementIds||[])dependencies.push([key(c,p.id),key(c,replacement)]);
  }
  for(const e of s.problemRelations||[]){
   if(e.relation==='depends_on')for(const n of descendants(s,e.sourceId))dependencies.push([key(c,n.id),key(c,e.targetId)]);
   if(e.relation==='contributes_to')contributions.push([key(c,e.sourceId),key(c,e.targetId)]);
  }
 }
 for(const e of edges){
  const a=state(snapshot,e.sourceContextId),b=state(snapshot,e.targetContextId);
  node(snapshot,e.sourceContextId,e.sourceProblemId);node(snapshot,e.targetContextId,e.targetProblemId);
  if(e.sourceContextId===e.targetContextId||!['depends_on','contributes_to'].includes(e.relation))throw Error('Invalid cross relation');
  if(e.relation==='depends_on')for(const p of descendants(a,e.sourceProblemId))dependencies.push([key(e.sourceContextId,p.id),key(e.targetContextId,e.targetProblemId)]);
  else contributions.push([key(e.sourceContextId,e.sourceProblemId),key(e.targetContextId,e.targetProblemId)]);
 }
 graph().acyclic(dependencies,'Cross-context prerequisite');graph().acyclic(contributions,'Cross-context contribution');
 for(const c of contextIds(edges))for(const p of state(snapshot,c).problems.filter(n=>n.status==='resolved')){
  if(missing(snapshot,c,p.id).length)throw Error('Resolved dependent has unresolved cross-context prerequisite; reopen dependent first: '+c+':'+p.id);
 }
}
function validateMutation(snapshot,contextId,doc){
 if(!snapshot.docs.has(contextId))return;
 snapshot.docs.set(contextId,doc);validate(snapshot);
}
async function assertAction(snapshot,contextId,problemId){
 const blocked=missing(snapshot,contextId,problemId);
 if(blocked.length)throw Error('Unresolved cross-context prerequisite: '+blocked.map(x=>x.contextId+':'+x.id).join(', '));
 return blocked;
}
async function read(contextId){
 const st=store();
 return st.db().runTransaction(tx=>load(tx,contextId));
}
async function get(input={}){
 const st=store(),contextId=input.contextId?st.id(input.contextId):null;
 const snap=await registry().get(),data=snap.exists?snap.data():empty();
 return {revision:data.revision,edges:contextId?data.edges.filter(e=>e.sourceContextId===contextId||e.targetContextId===contextId):data.edges,note:'Canonical cross-context relations. Source and target problems are not copied.'};
}
async function relation(input){
 const st=store();
 if(input.confirm!==true||!Number.isInteger(input.expectedGraphRevision)||input.expectedGraphRevision<0)throw Error('confirm and expectedGraphRevision required');
 const e={sourceContextId:st.id(input.sourceContextId),sourceProblemId:st.id(input.sourceProblemId),targetContextId:st.id(input.targetContextId),targetProblemId:st.id(input.targetProblemId),relation:input.relation};
 if(e.sourceContextId===e.targetContextId||!['depends_on','contributes_to'].includes(e.relation))throw Error('Use local graph for same Context; cross relation type invalid');
 const reason=st.str(input.reason,2000),sourceRefs=st.refs(input.sourceRefs);
 return st.db().runTransaction(async tx=>{
  const snapshot=await load(tx,e.sourceContextId,[e.sourceContextId,e.targetContextId]),{data,docs}=snapshot;
  if(data.revision!==input.expectedGraphRevision)throw Error('Cross graph revision conflict');
  if(docs.get(e.sourceContextId).revision!==input.expectedSourceRevision||docs.get(e.targetContextId).revision!==input.expectedTargetRevision)throw Error('Endpoint revision conflict');
  node(snapshot,e.sourceContextId,e.sourceProblemId);node(snapshot,e.targetContextId,e.targetProblemId);
  const id=edgeId(e),prior=data.edges.find(x=>x.id===id);
  if(input.remove===true&&!prior)throw Error('Cross relation not found');
  if(input.remove!==true&&prior)throw Error('Cross relation already exists');
  const item={...e,id,reason,sourceRefs,createdAt:st.now()},revision=data.revision+1;
  snapshot.data={revision,edges:[...data.edges.filter(x=>x.id!==id),...(input.remove===true?[]:[item])]};
  validate(snapshot);
  tx.set(registry(),snapshot.data);
  tx.set(registry().collection('history').doc(String(revision)),{revision,before:prior||null,after:input.remove===true?null:item,reason,sourceRefs,createdAt:st.now()});
  return {revision,relation:item,removed:input.remove===true};
 });
}
async function history(input={}){
 const limit=Math.min(Math.max(Number(input.limit)||20,1),100);
 let q=registry().collection('history');if(input.beforeRevision!==undefined){if(!Number.isInteger(input.beforeRevision)||input.beforeRevision<1)throw Error('Invalid cursor');q=q.where('revision','<',input.beforeRevision);}
 const rows=(await q.orderBy('revision','desc').limit(limit+1).get()).docs.map(d=>d.data());
 return {items:rows.slice(0,limit),nextBeforeRevision:rows.length>limit?rows[limit-1].revision:null};
}
module.exports={load,read,missing,contributionsFor,validate,validateMutation,assertAction,get,relation,history};
