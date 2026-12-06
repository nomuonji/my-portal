'use strict';
// Derived mStyleDistance nearest-neighbor graph; original drafts stay in their canonical store.
const {createHash}=require('node:crypto');
const {getDocumentDb}=require('./documentDb');
const MODEL='StyleDistance/mstyledistance',REVISION='d66ed25e48225a503b21a65bc804caf06c886f96',VERSION=1;
const db=()=>getDocumentDb(process.env.AGENT_IDEAS_DATABASE_ID||'(default)');
const digest=s=>createHash('sha256').update(s,'utf8').digest('hex');
const norm=s=>s.normalize('NFKC').trim().replace(/\s+/g,' ');
const fail=(code='STYLE_REFERENCE_INVALID',status=400)=>{throw Object.assign(Error(code),{status});};
const check=(ok,code,status)=>{if(!ok)fail(code,status);};
const validId=s=>typeof s==='string'&&/^T-\d+$/.test(s);
const same=(a,b)=>a.id===b.id||(a.runId&&a.runId===b.runId)||(a.materialKey&&a.materialKey===b.materialKey)||(a.sourceIds||[]).some(x=>(b.sourceIds||[]).includes(x))||norm(a.body)===norm(b.body);
function validate(graph,source){
 check(graph?.version===VERSION&&graph.model===MODEL&&graph.modelRevision===REVISION&&graph.sourceRevision===source.revision,'STYLE_REFERENCE_REVISION_CONFLICT',409);
 check(Array.isArray(graph.nodes)&&graph.nodes.length>0&&graph.nodes.length<=1500&&graph.binaryEligible===source.rows.length&&Number.isInteger(graph.overlengthExcluded)&&graph.overlengthExcluded>=0);
 const by=new Map(source.rows.map(x=>[x.id,x])),ids=new Set(graph.nodes.map(x=>x.id)),counts=new Map();
 for(const x of source.rows)counts.set(norm(x.body),(counts.get(norm(x.body))||0)+1);
 const dedup=source.rows.filter(x=>counts.get(norm(x.body))===1);
 check(ids.size===graph.nodes.length&&graph.duplicatesExcluded===source.rows.length-dedup.length&&graph.nodes.length===dedup.length-graph.overlengthExcluded);
 const nodes=graph.nodes.map(n=>{
  const row=by.get(n.id);
  check(validId(n.id)&&row&&counts.get(norm(row.body))===1&&n.sha256===digest(row.body)&&n.verdict===row.verdict&&Array.isArray(n.neighbors)&&n.neighbors.length<=6);
  const seen=new Set(),totals={pass:0,fail:0};
  const neighbors=n.neighbors.map(e=>{
   const b=by.get(e.id);check(validId(e.id)&&ids.has(e.id)&&b&&!same(row,b)&&!seen.has(e.id)&&typeof e.score==='number'&&Number.isFinite(e.score)&&Math.abs(e.score)<=1.00001);
   seen.add(e.id);totals[b.verdict]++;check(totals[b.verdict]<=3);
   return {id:e.id,score:e.score};
  });
  return {id:n.id,sha256:n.sha256,verdict:n.verdict,neighbors};
 });
 const result={version:VERSION,model:MODEL,modelRevision:REVISION,sourceRevision:source.revision,binaryEligible:graph.binaryEligible,duplicatesExcluded:graph.duplicatesExcluded,overlengthExcluded:graph.overlengthExcluded,nodes,builtAt:new Date().toISOString()};
 check(Buffer.byteLength(JSON.stringify(result))<=640000,'STYLE_REFERENCE_CAPACITY',409);
 return result;
}
const ref=(uid,database)=>database.collection('knowledgeVectorIndex').doc(digest(uid)+'-creative-style');
async function publish(uid,input,deps={}){
 const database=deps.database||db(),source=await (deps.corpus||require('./explorationBaseStore').ratedCreativeBenchmarkCorpus)();
 const graph=validate(input,source),target=ref(uid,database);
 await database.runTransaction(async tx=>{
  const old=await tx.get(target);
  if(old.exists&&old.data().sourceRevision>graph.sourceRevision)fail('STYLE_REFERENCE_REVISION_CONFLICT',409);
  tx.set(target,graph);
 });
 return {version:VERSION,sourceRevision:graph.sourceRevision,count:graph.nodes.length};
}
async function status(uid,deps={}){
 const s=await ref(uid,deps.database||db()).get(),g=s.exists?s.data():null;
 return {version:VERSION,status:g?.modelRevision===REVISION&&g.version===VERSION?'ready':'missing',sourceRevision:g?.sourceRevision??null,count:g?.nodes?.length??0};
}
async function contrast(uid,args,deps={}){
 check(validId(args.anchorId));
 const snap=await ref(uid,deps.database||db()).get();
 if(!snap.exists)return {mode:'unavailable',reason:'INDEX_MISSING'};
 const graph=snap.data();
 if(graph.version!==VERSION||graph.modelRevision!==REVISION)return {mode:'unavailable',reason:'INDEX_INCOMPATIBLE'};
 const nodes=new Map(graph.nodes.map(n=>[n.id,n])),anchor=nodes.get(args.anchorId);
 if(!anchor)return {mode:'unavailable',reason:'ANCHOR_NOT_INDEXED'};
 const read=deps.read||require('./explorationBaseStore').ratedCreativeReferencesByIds;
 const current=new Map((await read([anchor.id,...anchor.neighbors.map(e=>e.id)])).map(x=>[x.id,x]));
 const live=n=>{const r=current.get(n?.id);return r&&r.verdict===n.verdict&&digest(r.body)===n.sha256?r:null;};
 const a=live(anchor);if(!a)return {mode:'unavailable',reason:'ANCHOR_STALE'};
 const ns=anchor.neighbors.flatMap(e=>{const b=live(nodes.get(e.id));return b&&!same(a,b)?[{...b,relevance:e.score,role:'style_neighbor'}]:[];});
 const pos=ns.filter(n=>n.verdict==='pass'),neg=ns.filter(n=>n.verdict==='fail');
 if(!pos.length||!neg.length)return {mode:'unavailable',reason:'CONTRAST_INCOMPLETE'};
 return {mode:'mstyle_seed_neighbors',anchorId:a.id,sourceRevision:graph.sourceRevision,builtAt:graph.builtAt,indexedCount:graph.nodes.length,cases:[{...a,relevance:1,role:'style_anchor'},neg[0],pos[0],neg[1]||pos[1]].filter(Boolean)};
}
module.exports={MODEL,REVISION,VERSION,validate,publish,status,contrast,same};
