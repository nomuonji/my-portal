'use strict';
// A factual, provenance-bearing graph, not a Project or an execution authority.
// Contexts are only the physical store. The manifest pins immutable graph shards.
const DOMAIN='structural-memory',MANIFEST='structural-memory-pool';
const SHARD=/^structural-memory-shard-[a-z0-9-]{1,100}$/;
const TYPES=new Set(['brand','business','site','organization','system','operator','capability','asset','audience','channel','repository','tool','space','activity','reference','product','market']);
const RELS=new Set(['references_repository','references_tool','references_space','references_site','serves','publishes_via','uses_asset','may_reuse','may_monetize_via','manages','monetizes_via','observes','uses_evidence','supports','uses_tool','implements','operates','offers','successor_of','depends_on','distributes','has_channel','relates_to','has_asset']);
const norm=x=>String(x??'').normalize('NFKC').toLowerCase().trim();
const str=(s,max=500)=>typeof s==='string'&&s.trim().length>0&&s.length<=max;
const idOk=s=>str(s,180)&&/^[a-z][a-z0-9-]*:[a-zA-Z0-9][a-zA-Z0-9._/-]*$/.test(s);
const fail=m=>{throw Error('Structural memory: '+m)};
const dateOk=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s);
const array=(x,max)=>Array.isArray(x)&&x.length<=max;
const unique=x=>new Set(x).size===x.length;
const rowType=r=>r.id===MANIFEST?'manifest':SHARD.test(r.id||'')?'shard':null;
// Market observations remain in the private Market Reality store. The graph
// carries only exact source selectors, never copied revenue or conversion data.
const MARKET_BUSINESS_PREFIX='market-reality:business:';
function marketRead(ref){
 if(!ref.startsWith(MARKET_BUSINESS_PREFIX))return null;
 const business=ref.slice(MARKET_BUSINESS_PREFIX.length);
 if(!business||business!==business.trim()||business.length>160||/[\u0000-\u001f\u007f]/u.test(business))fail('invalid market observation business selector');
 return {tool:'market_reality_list',args:{business,limit:10}};
}
const identityRef=ref=>/^context:[a-zA-Z0-9_-]+@\d+$/.test(ref)?ref.replace(/@\d+$/,''):ref;
function tagged(r){return Array.isArray(r?.domains)&&r.domains.includes(DOMAIN);}
function parseRecord(row){
 const t=rowType(row);if(!t||!tagged(row))fail('invalid record identity');
 if(!row.domains.includes(t==='manifest'?'structural-memory-manifest':'structural-memory-shard'))fail('invalid record domain');
 if(typeof row.currentState!=='string'||row.currentState.length>6500)fail('invalid record length');
 let x;try{x=JSON.parse(row.currentState)}catch{fail('invalid JSON')};
 if(!x||!dateOk(x.observedOn))fail('missing observation date');
 if(t==='manifest'){
  if(x.kind!=='structural-memory-manifest-v1'||!array(x.shards,120)||!x.shards.length||!unique(x.shards)||!x.shards.every(s=>SHARD.test(s)))fail('invalid manifest shards');
  if(!x.shardRevisions||typeof x.shardRevisions!=='object'||Array.isArray(x.shardRevisions)||Object.keys(x.shardRevisions).length!==x.shards.length||!x.shards.every(s=>Number.isSafeInteger(x.shardRevisions[s])&&x.shardRevisions[s]>0))fail('missing or invalid shard revisions');
  for(const k of ['nodeCount','edgeCount','legacyScopeCount','legacyDirectoryCount'])if(!Number.isSafeInteger(x[k])||x[k]<0)fail('invalid '+k);
  if(x.legacyDirectoryCount>x.legacyScopeCount)fail('invalid directory count');
  return x;
 }
 if(x.kind!=='structural-memory-v1'||!array(x.nodes,120)||!array(x.edges,150)||!array(x.legacyScopes,100))fail('invalid shard arrays');
 for(const n of x.nodes){
  if(!n||!idOk(n.id)||!TYPES.has(n.type)||!str(n.label,220)||!array(n.aliases,30)||!n.aliases.every(a=>str(a,160))||!array(n.refs,30)||!n.refs.length||!n.refs.every(a=>str(a,500)))fail('invalid node');
  if(!n.id.startsWith(n.type==='repository'?'repo:':n.type==='reference'?'context:':n.type+':'))fail('node type/id mismatch '+n.id);
  if(n.lifecycle!==undefined&&!['active','retired'].includes(n.lifecycle))fail('invalid entity lifecycle '+n.id);
  for(const ref of n.refs)if(ref.startsWith('market-reality:')){if(!marketRead(ref))fail('unsupported market observation selector');}
 }
 for(const e of x.edges){
  if(!e||!idOk(e.from)||!idOk(e.to)||!RELS.has(e.rel)||!str(e.ref,500)||!['documented','hypothesis'].includes(e.state)||(e.note!==undefined&&!str(e.note,1000)))fail('invalid relation');
 }
 for(const s of x.legacyScopes){
  if(!s||!str(s.legacyProjectId,160)||!array(s.entityIds,100)||!s.entityIds.length||!unique(s.entityIds)||!s.entityIds.every(idOk)||!str(s.ref,500)||!str(s.legacyTitle,220)||!str(s.legacyStatus,100))fail('invalid legacy scope');
 }
 return x;
}
function collectGraph(rows){
 const m=rows.find(r=>r.id===MANIFEST);
 if(!m)return {status:'not_configured'};
 if(m.status!=='active')fail('manifest inactive');
 const manifest=parseRecord(m),byId=new Map(rows.map(r=>[r.id,r]));
 const nodes=[],edges=[],legacyScopes=[];
 for(const id of manifest.shards){
  const row=byId.get(id);
  if(!row||row.status!=='active'||row.revision!==manifest.shardRevisions[id])fail('missing, inactive or changed shard '+id);
  const s=parseRecord(row);
  nodes.push(...s.nodes.map(n=>({...n,observedOn:s.observedOn,sourceShard:id})));edges.push(...s.edges.map(e=>({...e,observedOn:s.observedOn,sourceShard:id})));legacyScopes.push(...s.legacyScopes);
 }
 const ids=new Set(nodes.map(n=>n.id));
 if(ids.size!==nodes.length)fail('duplicate entity ID');
 if(!unique(edges.map(e=>JSON.stringify([e.from,e.rel,e.to,e.ref]))))fail('duplicate relation');
 if(!unique(legacyScopes.map(s=>s.legacyProjectId)))fail('duplicate legacy scope');
 if(edges.some(e=>!ids.has(e.from)||!ids.has(e.to)))fail('dangling relation endpoint');
 if(legacyScopes.some(s=>s.entityIds.some(id=>!ids.has(id))))fail('dangling legacy scope');
 if(nodes.length!==manifest.nodeCount||edges.length!==manifest.edgeCount||legacyScopes.length!==manifest.legacyScopeCount)fail('manifest count mismatch');
 return {status:'loaded',revision:m.revision,manifest,nodes,edges,legacyScopes};
}
// IDs are durable referents across current and historical execution records,
// not disposable rows. Retirement keeps a tombstone; only current recall and
// new explicit bindings exclude it. This protects even external readers and
// historical aliases that cannot be enumerated by a local reverse scan.
function validateIdentityContinuity(previous,next){
 if(previous?.status!=='loaded')return;
 const byId=new Map(next.nodes.map(n=>[n.id,n]));
 const missing=previous.nodes.filter(n=>!byId.has(n.id)).map(n=>n.id);
 if(missing.length)fail('stable entity IDs cannot be removed; retire with provenance: '+missing.slice(0,8).join(', '));
 for(const n of previous.nodes){
  const replacement=byId.get(n.id);
  const anchors=new Set(n.refs.map(identityRef));
  if(n.type!==replacement.type||!replacement.refs.map(identityRef).some(ref=>anchors.has(ref)))fail('stable entity identity lost its provenance: '+n.id);
 }
 const aliases=new Map(next.legacyScopes.map(x=>[x.legacyProjectId,x]));
 for(const old of previous.legacyScopes){
  const replacement=aliases.get(old.legacyProjectId);
  if(!replacement)fail('historical legacy aliases cannot be removed');
  if(JSON.stringify([...old.entityIds].sort())!==JSON.stringify([...replacement.entityIds].sort()))fail('historical legacy alias cannot be rebound: '+old.legacyProjectId);
 }
}
function safeGraph(rows){
 try{return collectGraph(Array.isArray(rows)?rows:[])}catch(e){return {status:'invalid',reason:String(e.message||e).slice(0,300)}}
}
function matches(q,a){
 a=norm(a);if(a.length<2)return false;
 if(!/^[a-z0-9 _./:-]+$/.test(a))return q.includes(a);
 for(let i=q.indexOf(a);i!==-1;i=q.indexOf(a,i+1))if(!/[a-z0-9_-]/.test(q[i-1]||'')&&!/[a-z0-9_-]/.test(q[i+a.length]||''))return true;
 return false;
}
const note='Structural recognition only. Documented means supported by a cited record, not necessarily current availability; hypothesis is unverified. Re-read source and owner constraints. No execution or publication authority.';
const summary=g=>({status:g.status,...(g.status==='loaded'?{revision:g.revision,observedOn:g.manifest.observedOn,counts:{nodes:g.nodes.length,relations:g.edges.length,legacyScopes:g.legacyScopes.length,legacyDirectory:g.manifest.legacyDirectoryCount},manifestRead:{tool:'context_get',args:{id:MANIFEST,includeHistory:false}}}:g.reason?{reason:g.reason}:{}),note});
function recall(rows,task){
 const g=safeGraph(rows),out=summary(g);
 if(g.status!=='loaded')return out;
 const q=norm(task);
 if(!q)return {...out,legacyScopes:g.legacyScopes};
 const byId=new Map(g.nodes.map(n=>[n.id,n]));
 const seeds=g.nodes.filter(n=>n.lifecycle!=='retired').map(n=>{
  const matched=[...new Set([n.id,n.label,...n.aliases].map(norm))].filter(a=>matches(q,a));
  return {id:n.id,matched,score:matched.reduce((s,a)=>s+Math.min(40,a.length),0)};
 }).filter(s=>s.matched.length).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id)).slice(0,5);
 const seen=new Set(seeds.map(s=>s.id)),used=new Map(),paths=[];
 // Do not expand broad repository/tool/marketplace hubs a second time.
 const hubs=new Set(['repository','tool','operator','channel','space','reference']);
 const edgePriority=e=>(e.state==='documented'?0:3)+(['references_repository','references_tool','references_space','references_site'].includes(e.rel)?5:0);
 // If a specific business/activity/audience is named alongside a generic
 // platform, the platform remains recognized but cannot fan out into unrelated
 // businesses. A standalone channel query still explores direct connections.
 const specificSeed=seeds.some(s=>!hubs.has(byId.get(s.id).type));
 const viaTerminal=new Set(['observes','uses_evidence','references_tool','references_repository','references_space','references_site']);
 let frontier=seeds.filter(s=>!specificSeed||!hubs.has(byId.get(s.id).type)).map(s=>({id:s.id,path:[s.id],state:'documented'}));
 for(let depth=1;depth<=2;depth++){
  const next=[];
  for(const f of frontier){
   if(depth===2&&(hubs.has(byId.get(f.id).type)||viaTerminal.has(f.viaRel)))continue;
   const neighbors=g.edges.filter(e=>e.from===f.id||e.to===f.id).sort((a,b)=>edgePriority(a)-edgePriority(b)||a.to.localeCompare(b.to));
   let count=0;
   for(const e of neighbors){
    const other=e.from===f.id?e.to:e.from;
    if(other===f.id||f.path.includes(other)||byId.get(other).lifecycle==='retired')continue;
    if(depth===2&&hubs.has(byId.get(other).type))continue;
    if(!seen.has(other)&&seen.size>=24)continue;
    if(used.size>=32)break;
    const key=JSON.stringify([e.from,e.rel,e.to,e.ref]);
    if(!used.has(key))used.set(key,e);
    if(!seen.has(other)){
     seen.add(other);const state=f.state==='hypothesis'||e.state==='hypothesis'?'hypothesis':'documented';
     const p={id:other,path:[...f.path,other],state};paths.push(p);next.push({...p,viaRel:e.rel});
    }
    if(++count>=6)break;
   }
  }
  frontier=next;
 }
 const entities=[...seen].map(id=>byId.get(id)),relations=[...used.values()];
 const sourceRefs=[...new Set([...entities.flatMap(n=>n.refs),...relations.map(e=>e.ref)])];
 const reads=sourceRefs.filter(s=>/^context:[a-zA-Z0-9_-]+(?:@\d+)?$/.test(s)).map(s=>s.slice(8).split('@')[0]);
 // Return read pointers only for recognized entities. A hypothetical path
 // permits evidence gathering, not attribution of the report to another brand.
 const marketEvidenceReads=[];
 const seedIds=new Set(seeds.map(s=>s.id));
 const pathById=new Map(paths.map(p=>[p.id,p]));
 const evidenceKeys=new Set();
 for(const entity of entities){
  const pathState=seedIds.has(entity.id)?'seed':pathById.get(entity.id)?.state;
  for(const ref of entity.refs){
   const read=marketRead(ref);
   if(!read||!pathState)continue;
   const key=JSON.stringify([entity.id,read.args.business]);
   if(evidenceKeys.has(key))continue;
   evidenceKeys.add(key);
   marketEvidenceReads.push({...read,entityId:entity.id,pathState,attribution:'Report business grouping only; not proof of cross-entity conversion or revenue attribution.'});
  }
 }
 return {...out,seeds,entities,relations,paths,sourceReads:[...new Set(reads)].slice(0,12).map(id=>({tool:'context_get',args:{id,includeHistory:false}})),marketEvidenceReads:marketEvidenceReads.slice(0,8),bounded:{seedLimit:5,entityLimit:24,relationLimit:32,maxHops:2,marketEvidenceLimit:8}};
}
async function resolve(task,load=input=>require('./contextRegistry').list(input)){
 try{
  const r=await load({domain:DOMAIN,currentOnly:true});
  if(!Array.isArray(r?.items))throw Error('invalid source response');
  return recall(r.items,task);
 }catch(e){return {status:'unavailable',reason:String(e.message||e).slice(0,200),note}}
}
async function directory(load=input=>require('./contextRegistry').list(input)){
 const r=await load({domain:DOMAIN,currentOnly:true}),g=safeGraph(r.items);
 if(g.status!=='loaded')return summary(g);
 if(g.nodes.length>1000||g.edges.length>3000)fail('directory exceeds UI bounds; use targeted recall');
 return {...summary(g),entities:g.nodes,relations:g.edges,legacyScopes:g.legacyScopes};
}
// All mutations use existing Context CAS. Published shards cannot be edited
// in place. Stage replacement rows first; the manifest CAS validates the
// complete new snapshot in the same transaction.
async function guardSave(tx,database,id,old,data,raw){
 const relevant=rowType({id})||tagged(old)||tagged(data);
 if(!relevant)return;
 if(!tagged(data)||!rowType({id}))fail('cannot detach structural record');
 if(typeof raw?.currentState!=='string'||raw.currentState.trim().length>6500)fail('structural record must not be truncated');
 if(data.projectIds.length)fail('structural records are independent of legacy Projects');
 const value=parseRecord({...data,id});
 const col=database.collection('contexts');
 if(id===MANIFEST){
  if(data.status!=='active')fail('manifest cannot be archived');
  const previous=old.currentState?parseRecord({...old,id}):null;
  const ids=[...new Set([...value.shards,...(previous?.shards||[])])];
  const snaps=await Promise.all(ids.map(s=>tx.get(col.doc(s))));
  const rows=snaps.map((s,i)=>s.exists?{...s.data(),id:ids[i]}:null).filter(Boolean);
  const next=collectGraph([{...data,id,revision:(Number(old.revision)||0)+1},...rows]);
  if(previous)validateIdentityContinuity(collectGraph([{...old,id},...rows]),next);
 }else{
  const m=await tx.get(col.doc(MANIFEST));
  if(m.exists&&parseRecord({...m.data(),id:MANIFEST}).shards.includes(id))fail('published shard is immutable; stage replacement and switch manifest');
 }
}
module.exports={DOMAIN,MANIFEST,tagged,parseRecord,collectGraph,safeGraph,recall,resolve,directory,guardSave,validateIdentityContinuity};
