'use strict';
// Derived index only. The existing registries and Agent Memory remain authoritative.
const {createHash}=require('node:crypto');
const {getDocumentDb}=require('./documentDb');
const helper=require('./selfModelEmbedding');
const cloud=require('./selfModelCloudEmbedding');
const resolver=require('./knowledgeResolver');
const structural=require('./structuralMemory');
const {MEMORY_POLICY}=require('./memoryEligibility');
const VERSION=1, SHARD=48, MEMORY_CAP=1000, ATTEMPT_CAP=350, PER_CONTEXT=100, MAX_ROWS=2500;
const db=()=>getDocumentDb(process.env.AGENT_IDEAS_DATABASE_ID||'(default)');
const digest=s=>createHash('sha256').update(s,'utf8').digest('hex');
const fail=(code='KNOWLEDGE_VECTOR_INVALID',status=400)=>{throw Object.assign(Error(code),{status});};
const checked=(b,code,status)=>{if(!b)fail(code,status);};
const text=(v,n)=>Array.from(typeof v==='string'?v.replace(/\s+/g,' ').trim():'').slice(0,n).join('');
const concat=(...v)=>v.filter(Boolean).join(' / ');
const safeContext=c=>c?.status==='active'&&!['life-direction-model','private-agent-context','dot-chige-secretary'].includes(c.id);
const ownerKey=uid=>digest(uid);
const generationOk=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x);
const kindSet=new Set(['skill','pack','context','problem','research','memory','attempt','entity']);
// Calibrated on live positive/negative paraphrase controls, not a probability.
const STRUCTURAL_LIMIT=4,STRUCTURAL_MIN_SCORE=0.65;
const STRUCTURAL_NON_CONCEPT=new Set(['repository','space','tool','reference']);
function entry(kind,id,title,body,extra={}){
 const value=concat(text(title,88),text(body,268));
 if(!value||!kindSet.has(kind)||typeof id!=='string'||!id||id.length>350||(kind!=='entity'&&id.includes('/')))return null;
 const key=kind+':'+id;
 return {key,kind,id,...extra,sha256:digest(value),text:value};
}
function memory(x){
 if(!resolver.isKnowledgeMemory(x))return null;
 return entry('memory',x.id,x.title,concat(text(x.observation,100),text(x.application,56),text(x.inference,45),text(x.validation,38),text(x.counterexamples,20)));
}
function attempt(x,contextId){
 if(!x||x.kind==='dojo_run_ref'&&!x.assessment||!['finished','completed'].includes(x.status)&&!x.assessment)return null;
 const outcome=x.assessment?.outcome??x.outcome,result=x.assessment?.result??x.result;
 if(!outcome||!result)return null;
 return entry('attempt',contextId+':'+x.id,x.action||x.operationKey,concat('結果: '+outcome,text(result,145),text(x.relevance,42),text(x.conditions,32)),{contextId,attemptId:x.id});
}
// Index the canonical graph locally, not a duplicate business registry. Only
// documented neighbor descriptions enter this projection. Hypothetical edges
// and retired identities cannot become semantic evidence.
function structuralEntries(graph){
 if(graph?.status!=='loaded')return [];
 const nodes=new Map(graph.nodes.filter(n=>n.lifecycle!=='retired').map(n=>[n.id,n]));
 return [...nodes.values()].map(n=>{
  const related=graph.edges.filter(e=>e.state==='documented'&&(e.from===n.id||e.to===n.id))
   .map(e=>({e,other:nodes.get(e.from===n.id?e.to:e.from)})).filter(x=>x.other)
   .sort((a,b)=>Number(Boolean(b.e.note))-Number(Boolean(a.e.note))||a.other.id.localeCompare(b.other.id)||a.e.rel.localeCompare(b.e.rel));
  const body=concat(n.type,text(n.aliases.join(' / '),110),...related.slice(0,5).map(({e,other})=>concat(e.rel,other.label,text(e.note,100))));
  return entry('entity',n.id,n.label,body,{entityTitle:n.label,entityType:n.type});
 }).filter(Boolean);
}
function catalogEntries(data){
 return [...resolver.project(data).filter(x=>kindSet.has(x.kind)&&x.kind!=='memory'&&(!x.contextId||data.contexts.some(c=>c.id===x.contextId&&safeContext(c)))&&(x.kind!=='context'||data.contexts.some(c=>c.id===x.id&&safeContext(c)))).map(x=>entry(x.kind,x.id,x.title,x.searchText,x.contextId?{contextId:x.contextId}:{})).filter(Boolean),...structuralEntries(data.structuralGraph)];
}
async function catalog({includeStructural=true}={}){
 const [skills,packs,contexts,research]=await Promise.all([
 require('./chatContextRegistry').listSkills(),require('./skillPackRegistry').list(),require('./contextRegistry').list({}),require('./explorationBaseStore').list({})]);
 for(const r of [skills,packs,contexts,research])checked(Array.isArray(r.items),'KNOWLEDGE_VECTOR_SOURCE_UNAVAILABLE',503);
 let graph;
 if(includeStructural){
  graph=structural.safeGraph(contexts.items);
  if(graph.status!=='loaded'){
   const rows=await require('./contextRegistry').list({domain:structural.DOMAIN,currentOnly:true});
   checked(Array.isArray(rows.items),'KNOWLEDGE_VECTOR_SOURCE_UNAVAILABLE',503);
   graph=structural.safeGraph(rows.items);
  }
  checked(['loaded','not_configured'].includes(graph.status),'KNOWLEDGE_VECTOR_STRUCTURAL_UNAVAILABLE',503);
 }
 return {skills:skills.items,packs:packs.items,contexts:contexts.items.filter(safeContext),research:research.items,structuralGraph:graph,coverage:{skills:skills.items.length,packs:packs.items.length,contexts:contexts.items.length,research:research.items.length,possiblyTruncated:skills.items.length>=250||packs.items.length>=100||contexts.items.length>=250||research.items.length>=200,...(graph?{structuralMemory:{status:graph.status,revision:graph.revision??null,entities:structuralEntries(graph).length}}:{})}};
}
function sortEntries(rows){return rows.sort((a,b)=>a.key.localeCompare(b.key));}
async function memoryWindow(database){
 const collection=database.collection('agentMemories');
 const filtered=typeof collection.knowledgeMemories==='function';
 const source=filtered?collection.knowledgeMemories():collection;
 const ms=await source.orderBy('createdAt','desc').limit(MEMORY_CAP+1).get();
 return {memories:ms.docs.slice(0,MEMORY_CAP).map(d=>memory({id:d.id,...d.data()})).filter(Boolean),scanned:Math.min(ms.docs.length,MEMORY_CAP),more:ms.docs.length>MEMORY_CAP,window:filtered?'eligible-before-cap':'raw-bounded-fallback'};
}
async function corpus(database=db()){
 const cat=await catalog();
 const {memories,scanned,more,window}=await memoryWindow(database);
 const active=cat.contexts.filter(c=>c.improvement?.mode==='active');
 // Read bounded history only during the Actions build, not at query time.
 const groups=await Promise.all(active.map(async c=>{
  const docs=(await database.collection('contexts').doc(c.id).collection('improvementAttempts').orderBy('sequence','desc').limit(PER_CONTEXT+1).get()).docs;
  return {contextId:c.id,more:docs.length>PER_CONTEXT,records:docs.slice(0,PER_CONTEXT).map(d=>({c:c.id,data:d.data()}))};
 }));
 const histories=groups.flatMap(g=>g.records).sort((a,b)=>String(b.data.finishedAt||b.data.updatedAt||b.data.createdAt||'').localeCompare(String(a.data.finishedAt||a.data.updatedAt||a.data.createdAt||'')));
 const eligible=histories.map(x=>attempt(x.data,x.c)).filter(Boolean);
 const ce=catalogEntries(cat),as=eligible.slice(0,ATTEMPT_CAP);
 const rows=sortEntries([...ce,...memories,...as]);
 checked(rows.length>0&&rows.length<=MAX_ROWS&&new Set(rows.map(r=>r.key)).size===rows.length,'KNOWLEDGE_VECTOR_CAPACITY',409);
 return {rows,coverage:{catalog:cat.coverage,catalogIndexed:ce.length,memoryIndexed:memories.length,memoryScanned:scanned,memoryCap:MEMORY_CAP,memoryMore:more,memoryWindow:window,attemptIndexed:as.length,attemptScanned:histories.length,attemptCap:ATTEMPT_CAP,perContextCap:PER_CONTEXT,attemptMore:eligible.length>ATTEMPT_CAP||groups.some(g=>g.more),contextsWithAttempts:active.length,projection:'bounded-original-fields-v1',memoryPolicy:MEMORY_POLICY,complete:false,note:'Bounded metadata and original-field excerpts, not full-text corpus. New and changed records may require sync.'}};
}
function packed(s){
 checked(typeof s==='string'&&s.length===1024&&/^[A-Za-z0-9+/]+$/.test(s));
 const b=Buffer.from(s,'base64');checked(b.length===768&&b.toString('base64')===s);
 let sum=0,peak=0;for(let i=0;i<b.length;i++){const v=b.readInt8(i);sum+=v*v;peak=Math.max(peak,Math.abs(v));}
 checked(peak===127&&sum>0);return {b,norm:Math.sqrt(sum)};
}
function similarity(q,s){const {b,norm}=packed(s);let sum=0;for(let i=0;i<768;i++)sum+=q[i]*b.readInt8(i);return sum/norm;}
function refs(uid,database=db()){const c=database.collection('knowledgeVectorIndex'),key=ownerKey(uid);return {database,c,key,active:c.doc(key+'-active'),pending:c.doc(key+'-pending'),shard:(g,i)=>c.doc(key+'-'+g+'-'+i)};}
function manifest(s){return s?.exists?s.data():null;}
function modelOk(h){return h?.version===VERSION&&helper.sameModel(h.embedding)&&generationOk(h.generation)&&Number.isInteger(h.shards)&&h.shards>0&&h.shards<=Math.ceil(MAX_ROWS/SHARD)&&Number.isInteger(h.count)&&h.count>0&&h.count<=MAX_ROWS&&h.shards===Math.ceil(h.count/SHARD);}
function meta(r){const {text,...m}=r;return m;}
async function status(uid,database=db()){
 const r=refs(uid,database),h=manifest(await r.active.get());
 return modelOk(h)?{status:'ready',generation:h.generation,count:h.count,shards:h.shards,builtAt:h.builtAt,coverage:h.coverage,dimension:768,encoding:'int8-per-vector'}:{status:'missing',count:0};
}
async function prepare(uid,input,database=db(),load=corpus){
 checked(generationOk(input.generation));
 const source=await load(database),rows=source.rows;
 const r=refs(uid,database),now=new Date().toISOString();
 const header={version:VERSION,embedding:helper.MODEL,generation:input.generation,count:rows.length,shards:Math.ceil(rows.length/SHARD),builtAt:now,coverage:source.coverage};
 checked(modelOk(header));
 const response={...header,rows};
 checked(Buffer.byteLength(JSON.stringify(response))<3500000,'KNOWLEDGE_VECTOR_CAPACITY',409);
 const prior=await database.runTransaction(async tx=>{
  const old=manifest(await tx.get(r.pending)),active=manifest(await tx.get(r.active));
  checked(active?.generation!==header.generation);
  // A new preparation supersedes only staging, never the live generation.
  if(modelOk(old)&&old.generation!==active?.generation)for(let i=0;i<old.shards;i++)tx.delete(r.shard(old.generation,i));
  tx.set(r.pending,{...header,expected:rows.map(meta)});
  return modelOk(active)?{generation:active.generation,shards:active.shards,count:active.count}:null;
 });
 return {...response,prior};
}
async function prior(uid,input,database=db()){
 const r=refs(uid,database),h=manifest(await r.active.get());
 checked(modelOk(h)&&h.generation===input.generation&&Number.isInteger(input.ordinal)&&input.ordinal>=0&&input.ordinal<h.shards,'KNOWLEDGE_VECTOR_STALE',409);
 const s=manifest(await r.shard(h.generation,input.ordinal).get());checked(s?.generation===h.generation&&s.ordinal===input.ordinal&&Array.isArray(s.rows),'KNOWLEDGE_VECTOR_INCOMPLETE',409);
 return {ordinal:input.ordinal,rows:s.rows.map(x=>({sha256:x.sha256,vector:x.vector}))};
}
async function batch(uid,input,database=db()){
 const r=refs(uid,database);
 return database.runTransaction(async tx=>{
  const h=manifest(await tx.get(r.pending));
  checked(modelOk(h)&&h.generation===input.generation&&Number.isInteger(input.ordinal)&&input.ordinal>=0&&input.ordinal<h.shards,'KNOWLEDGE_VECTOR_STALE',409);
  const expected=h.expected.slice(input.ordinal*SHARD,(input.ordinal+1)*SHARD);
  checked(Array.isArray(input.rows)&&expected.length===input.rows.length);
  const rows=expected.map((m,i)=>{const v=input.rows[i];checked(v?.key===m.key&&v.sha256===m.sha256);packed(v.vector);return {...m,vector:v.vector};});
  tx.set(r.shard(h.generation,input.ordinal),{generation:h.generation,ordinal:input.ordinal,rows});
  return {ordinal:input.ordinal,count:rows.length};
 });
}
async function finalize(uid,input,database=db()){
 const r=refs(uid,database);
 return database.runTransaction(async tx=>{
  const h=manifest(await tx.get(r.pending)),active=manifest(await tx.get(r.active));
  if(modelOk(active)&&active.generation===input.generation)return {status:'ready',generation:active.generation,count:active.count};
  checked(modelOk(h)&&h.generation===input.generation,'KNOWLEDGE_VECTOR_STALE',409);
  checked(Array.isArray(input.canaries)&&input.canaries.length===helper.CANARIES.length);
  for(const v of input.canaries)helper.decode(v);
  const shards=await Promise.all(Array.from({length:h.shards},(_,i)=>tx.get(r.shard(h.generation,i))));
  const rows=shards.flatMap((d,i)=>{const s=manifest(d);checked(s?.generation===h.generation&&s.ordinal===i&&Array.isArray(s.rows),'KNOWLEDGE_VECTOR_INCOMPLETE',409);return s.rows;});
  checked(rows.length===h.count&&rows.every((x,i)=>x.key===h.expected[i].key&&x.sha256===h.expected[i].sha256),'KNOWLEDGE_VECTOR_INCOMPLETE',409);
  const {expected,...header}=h;
  tx.set(r.active,{...header,canaries:input.canaries});
  tx.delete(r.pending);
  if(modelOk(active)&&active.generation!==h.generation)for(let i=0;i<active.shards;i++)tx.delete(r.shard(active.generation,i));
  return {status:'ready',generation:h.generation,count:h.count};
 });
}
function pointer(x){
 switch(x.kind){
 case 'memory':return {tool:'agent_memory_get',args:{id:x.id}};
 case 'attempt':return {tool:'improvement_attempt_list',args:{contextId:x.contextId,attemptId:x.attemptId}};
 case 'skill':return {tool:'chat_skill_get',args:{id:x.id}};
 case 'pack':return {tool:'skill_pack_get',args:{id:x.id,resolve:true,manifestOnly:true}};
 case 'context':return {tool:'context_get',args:{id:x.id,includeHistory:false}};
 case 'entity':return {tool:'world_map_get',args:{detail:'structure',task:x.id}};
 case 'problem':return {tool:'improvement_get',args:{contextId:x.contextId}};
 case 'research':return {tool:'exploration_base_get',args:{id:x.id,view:'brief'}};
 default:fail();
 }
}
async function hydrate(x,database,readCatalog){
 if(x.kind==='memory'){
  const d=await database.collection('agentMemories').doc(x.id).get();
  if(!d.exists)return null;
  const data={id:d.id,...d.data()},e=memory(data);
  return e?.sha256===x.sha256?{title:data.title,authority:'research candidate; not adopted'}:null;
 }
 if(x.kind==='attempt'){
  const c=await database.collection('contexts').doc(x.contextId).get();
  if(!c.exists||!safeContext({id:c.id,...c.data()}))return null;
  const d=await c.ref.collection('improvementAttempts').doc(x.attemptId).get();
  if(!d.exists)return null;const data=d.data(),e=attempt(data,x.contextId);
  return e?.sha256===x.sha256?{title:text(data.action||data.operationKey,220),outcome:data.assessment?.outcome??data.outcome,authority:'historical operation; read evidence and current parent status'}:null;
 }
 const catalog=await readCatalog();const e=catalog.get(x.key);
 return e?.entry.sha256===x.sha256?{title:e.title,authority:e.authority}:null;
}
async function search(uid,args,deps={}){
 const q=args.query,limit=args.limit??6,kinds=args.kinds??[...kindSet].filter(k=>k!=='entity');
 const includeStructural=args.includeStructural===true;
 checked(typeof q==='string'&&q.trim()&&Array.from(q).length<=500&&Number.isInteger(limit)&&limit>=1&&limit<=10&&Array.isArray(kinds)&&kinds.every(x=>kindSet.has(x)));
 const database=deps.database||db(),r=refs(uid,database),h=manifest(await r.active.get());
 if(!modelOk(h))return {mode:'unavailable',reason:'INDEX_MISSING',results:[]};
 let vector;
 try{vector=await (deps.query||cloud.compatibleQuery)(q,h);}catch(e){return {mode:'unavailable',reason:/^SELF_MODEL_[A-Z_]+$/.test(e.message)?e.message:'QUERY_UNAVAILABLE',results:[],coverage:h.coverage};}
 const docs=await Promise.all(Array.from({length:h.shards},(_,i)=>r.shard(h.generation,i).get()));
 const scores=[];
 let count=0;
 for(let i=0;i<docs.length;i++){
  const s=manifest(docs[i]);if(s?.generation!==h.generation||s.ordinal!==i||!Array.isArray(s.rows))return {mode:'unavailable',reason:'INDEX_CHANGED',results:[]};
  count+=s.rows.length;
  for(const x of s.rows)if(kinds.includes(x.kind)||(includeStructural&&x.kind==='entity'))scores.push({...meta(x),vector:undefined,score:similarity(vector,x.vector)});
 }
 if(count!==h.count)return {mode:'unavailable',reason:'INDEX_INCOMPLETE',results:[]};
 let currentCatalog;
 const readCatalog=()=>currentCatalog??=(async()=>{const data=await catalog({includeStructural:includeStructural||kinds.includes('entity')}),projected=resolver.project(data),entries=catalogEntries(data),titles=new Map(projected.map(x=>[x.kind+':'+x.id,x]));return new Map(entries.map(e=>[e.key,{entry:e,title:e.kind==='entity'?e.entityTitle:titles.get(e.key)?.title,authority:e.kind==='entity'?'structural recognition candidate; verify live provenance and conditions':titles.get(e.key)?.authority}]));})();
 const ordered=scores.sort((a,b)=>b.score-a.score||a.key.localeCompare(b.key));
 const candidates=ordered.filter(x=>kinds.includes(x.kind)).slice(0,Math.min(16,limit*2));
 const verify=async xs=>Promise.all(xs.map(async x=>{try{const live=await (deps.hydrate||hydrate)(x,database,readCatalog);return live?{kind:x.kind,id:x.id,...live,score:x.score,read:pointer(x)}:null;}catch{return null;}}));
 const verified=await verify(candidates);
 const results=verified.filter(Boolean).slice(0,limit);
 // Structural discovery is independent of legacy lexical and semantic hits.
 // The provisional similarity floor is not a relevance guarantee. Do not
 // automatically expand candidates or assign execution scope.
 // Technical/provenance pointers remain available through exact graph lookup;
 // do not let opaque Spaces or duplicate repository nodes displace concepts.
 const entityRows=includeStructural?ordered.filter(x=>x.kind==='entity'&&x.score>=STRUCTURAL_MIN_SCORE&&!STRUCTURAL_NON_CONCEPT.has(x.entityType)).slice(0,STRUCTURAL_LIMIT*2):[];
 const entityVerified=includeStructural?(await verify(entityRows)).filter(Boolean):[];
 const structuralCandidates=includeStructural?{status:h.coverage?.catalog?.structuralMemory?.status==='loaded'?'indexed':'not_indexed',indexedRevision:h.coverage?.catalog?.structuralMemory?.revision??null,checkedCandidates:entityRows.length,staleOrUnavailable:entityRows.length-entityVerified.length,minScore:STRUCTURAL_MIN_SCORE,excludedTypes:[...STRUCTURAL_NON_CONCEPT],results:entityVerified.slice(0,STRUCTURAL_LIMIT),note:'Advisory candidates only; empirical floor is provisional, not calibrated probability. Resolve exact entity and inspect provenance. No automatic scope, authority, or attribution.'}:undefined;
 return {mode:'semantic',builtAt:h.builtAt,indexedCount:h.count,coverage:h.coverage,checkedCandidates:candidates.length,staleOrUnavailable:candidates.length-verified.filter(Boolean).length,results,...(structuralCandidates?{structuralCandidates}:{}),note:'Discovery only. Snapshot is bounded and can omit new records; live projected content checked for each returned pointer. Similarity is not authority or approval. Read canonical records; retain ordinary lexical routing and condition gates.'};
}
// Internal read only: one snapshot for a bounded external candidate batch.
// Never return vectors, source texts or stale pointers through the research MCP.
async function researchSnapshot(uid,database=db()){
 const r=refs(uid,database),h=manifest(await r.active.get());
 if(!modelOk(h))return {status:'missing'};
 // Old generations may still contain operational receipts. Do not feed them into
 // novelty comparisons before the filtered corpus has been rebuilt.
 if(h.coverage?.memoryPolicy!==MEMORY_POLICY)return {status:'stale'};
 const docs=await Promise.all(Array.from({length:h.shards},(_,i)=>r.shard(h.generation,i).get()));
 const rows=[];let total=0;
 for(let i=0;i<docs.length;i++){
  const s=manifest(docs[i]);if(s?.generation!==h.generation||s.ordinal!==i||!Array.isArray(s.rows))return {status:'changed'};
  total+=s.rows.length;
  for(const x of s.rows)if(['memory','research','attempt'].includes(x.kind)){
   const {b,norm}=packed(x.vector);
   rows.push(Array.from(b,(_,j)=>b.readInt8(j)/norm));
  }
 }
 if(total!==h.count)return {status:'incomplete'};
 return {status:'ready',rows,canaries:h.canaries,builtAt:h.builtAt,indexedCount:rows.length,coverage:h.coverage};
}
module.exports={VERSION,SHARD,entry,memory,memoryWindow,attempt,structuralEntries,catalogEntries,corpus,packed,similarity,status,prepare,prior,batch,finalize,search,pointer,researchSnapshot};
