'use strict';
// Public-source discovery: no new crawler, no new storage, no private source
// texts sent to the embedding provider. Candidate texts are transient queries.
const helper=require('./selfModelEmbedding');
const cloud=require('./selfModelCloudEmbedding');
const {err}=require('./selfModelSchema');
const chars=s=>Array.from(s).length;
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const bounded=(s,n)=>typeof s==='string'&&s.trim()&&chars(s)<=n;
function validate(args){
 if(!bounded(args.query,500)||!Array.isArray(args.candidates)||args.candidates.length<2||args.candidates.length>12||!Number.isInteger(args.limit??5)||(args.limit??5)<1||(args.limit??5)>8||typeof(args.worldview??false)!=='boolean')err('SELF_MODEL_INVALID');
 const ids=new Set(),urls=new Set(),texts=new Set(),unique=[],duplicates=[];
 for(const c of args.candidates){
  if(!bounded(c.id,80)||ids.has(c.id)||!bounded(c.url,500)||!bounded(c.summary,500))err('SELF_MODEL_INVALID');
  ids.add(c.id);let u;
  try{u=new URL(c.url);if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw Error();u.hash='';}catch{err('SELF_MODEL_INVALID');}
  const key=c.summary.normalize('NFKC').replace(/\s+/g,' ').trim();
  if(urls.has(u.href)||texts.has(key)){duplicates.push(c.id);continue;}
  urls.add(u.href);texts.add(key);unique.push({id:c.id,url:c.url,summary:c.summary});
 }
 if(!unique.length)err('SELF_MODEL_INVALID');
 return {query:args.query,candidates:unique,duplicates,limit:Math.min(args.limit??5,unique.length),worldview:args.worldview??false};
}
function rank(candidates,queryVector,vectors,history,axes,limit){
 const rows=candidates.map((c,i)=>{
  const v=vectors[i],taskSimilarity=dot(v,queryVector);
  const known=history.length?Math.max(...history.map(x=>dot(v,x))):null;
  const best=new Map();
  for(const a of axes){const s=dot(v,a.vector);if(!best.has(a.id)||best.get(a.id)<s)best.set(a.id,s);}
  const axisMatches=[...best].map(([id,score])=>({id,score})).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id)).slice(0,3);
  return {id:c.id,url:c.url,taskSimilarity,historyProximity:known,axisMatches,v};
 });
 // Fixed experimental heuristic: preserve task focus first; subsequently
 // reward coverage and discourage repeated candidate content. Low index
 // similarity is not proof of novelty or an unexplored area of the web.
 const selected=[],remaining=[...rows],bestTask=Math.max(...rows.map(r=>r.taskSimilarity));
 while(selected.length<limit&&remaining.length){
  const score=r=>{
   const repeated=selected.length?Math.max(0,...selected.map(x=>dot(r.v,x.v))):0;
   const historyPenalty=r.historyProximity===null?0:Math.max(0,r.historyProximity);
   const utility=selected.length?r.taskSimilarity-.25*repeated-.15*historyPenalty:r.taskSimilarity;
   return {utility,repeated};
  };
  // Do not trade away relevance merely to maximize geometric distance.
  const eligible=remaining.filter(r=>r.taskSimilarity>=bestTask-.15);
  if(!eligible.length)break;
  eligible.sort((a,b)=>score(b).utility-score(a).utility||a.id.localeCompare(b.id));
  const row=eligible[0],s=score(row);
  remaining.splice(remaining.indexOf(row),1);
  selected.push({...row,diversityPenalty:s.repeated,selectionScore:s.utility});
 }
 const clean=({v,...r})=>r;
 return {selected:selected.map(clean),candidates:rows.map(clean).sort((a,b)=>b.taskSimilarity-a.taskSimilarity||a.id.localeCompare(b.id)),excludedBelowRelevance:rows.filter(r=>r.taskSimilarity<bestTask-.15).map(r=>r.id)};
}
async function discover(uid,input,deps={}){
 const args=validate(input);
 let history,world;
 try{history=await (deps.history||require('./knowledgeVectorStore').researchSnapshot)(uid);}catch{history={status:'unavailable'};}
 if(args.worldview){try{world=await (deps.world||require('./selfModelStore').getEmbeddingIndex)(uid);}catch{world={status:'unavailable'};}}
 const anchor=history?.status==='ready'?history:world?.status==='ready'?world.index:null;
 if(!anchor)return {mode:'unavailable',reason:'INDEX_UNAVAILABLE',historyStatus:history?.status,worldviewStatus:world?.status??'not_requested',duplicates:args.duplicates};
 let v;
 try{v=await (deps.embed||cloud.compatibleQueries)([args.query,...args.candidates.map(c=>c.summary)],anchor);}catch(e){return {mode:'unavailable',reason:/^SELF_MODEL_[A-Z_]+$/.test(e?.message||'')?e.message:'QUERY_UNAVAILABLE',duplicates:args.duplicates};}
 const axes=[];
 // Only use a second snapshot with identical verified public query canaries.
 let worldviewStatus=args.worldview?world?.status:'not_requested';
 if(args.worldview&&world?.status==='ready'){
  try{
   const compatible=world.index.canaries.length===anchor.canaries.length&&anchor.canaries.every((x,i)=>dot(helper.decode(x),helper.decode(world.index.canaries[i]))>=.99);
   if(compatible){for(const x of world.index.rows)if(x.recordKind==='axis')axes.push({id:x.recordId,vector:helper.decode(x.vector)});}
   else worldviewStatus='incompatible';
  }catch{worldviewStatus='incompatible';axes.length=0;}
 }
 const results=rank(args.candidates,v[0],v.slice(1),history?.status==='ready'?history.rows:[],axes,args.limit);
 return {mode:'semantic_discovery',...results,duplicates:args.duplicates,history:{status:history?.status??'missing',indexedCount:history?.indexedCount??0,builtAt:history?.builtAt??null,coverage:history?.coverage??null},worldview:{status:worldviewStatus,sourceRevision:worldviewStatus==='ready'?world.index.sourceRevision:null},note:'Only supplied public-source summaries were compared. Query-query similarity is an experimental task/diversity heuristic; query-to-index proximity is to a bounded snapshot, not proof of prior research or novelty. Axis matches are thematic connections, never owner endorsement or preference prediction. Verify actual source content and evidence; do not treat a score as a verdict. Search for additional material using the selected public mechanisms; do not disclose private context.'};
}
module.exports={validate,rank,discover};