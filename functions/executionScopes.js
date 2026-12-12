'use strict';
// Typed scope references are recognition/attribution, never permission.
// Legacy queue partitions remain exact during transition.
const structural=require('./structuralMemory');
const {getDocumentDb}=require('./documentDb');
const database=()=>getDocumentDb(process.env.AGENT_IDEAS_DATABASE_ID||'(default)');
const COLLECTIONS={workItems:'memos/agent-control/workItems',managerJobs:'memos/agent-control/managerJobs',managerRuns:'memos/agent-control/managerRuns',organizations:'memos/agent-control/organizations',contexts:'contexts',explorationBases:'explorationBases',submarines:'submarines'};
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o||{},k);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const distinct=x=>[...new Set(x)];
const idOk=id=>typeof id==='string'&&id.length<=180&&/^[a-z][a-z0-9-]*:[a-zA-Z0-9][a-zA-Z0-9._/-]*$/.test(id);
const fail=s=>{throw Error('Execution scope: '+s)};
async function loadGraph(db=database(),tx=null){
 const col=db.collection('contexts'),get=ref=>tx?tx.get(ref):ref.get();
 const m=await get(col.doc(structural.MANIFEST));
 if(!m.exists)return {status:'not_configured'};
 const manifest={...m.data(),id:structural.MANIFEST};
 const value=structural.parseRecord(manifest);
 const rows=await Promise.all(value.shards.map(id=>get(col.doc(id))));
 return structural.collectGraph([manifest,...rows.filter(x=>x.exists).map(x=>({...x.data(),id:x.id}))]);
}
function explicit(refs,graph,legacyProjectId){
 if(!Array.isArray(refs)||!refs.length||refs.length>30||!refs.every(idOk)||distinct(refs).length!==refs.length)fail('scopeRefs must be nonempty unique typed entity IDs (max 30)');
 if(refs.length){
  if(graph?.status!=='loaded')fail('current structural graph unavailable');
  const ids=new Set(graph.nodes.map(n=>n.id));
  if(refs.some(id=>!ids.has(id)))fail('unknown entity ID');
  if(refs.some(id=>graph.nodes.find(n=>n.id===id)?.lifecycle==='retired'))fail('retired entity cannot receive a new explicit binding');
 }
 return {scopeRefs:[...refs],scopeBinding:{status:'explicit',legacyProjectId:legacyProjectId||null,graphRevision:graph?.revision??null,candidates:[]}};
}
function repoEvidence(row,graph){
 const md=row.metadata||{};
 const issue=typeof row.sourceId==='string'&&row.sourceId.match(/^([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)#\d+$/);
 const values=[md.repo,md.repository,md.execution?.repo,md.execution?.repository,issue?.[1]];
 return distinct(values.filter(s=>typeof s==='string').map(s=>s.replace(/^https:\/\/github\.com\//,'').replace(/\.git$/,'')).map(s=>'repo:'+s)).filter(id=>graph.nodes.some(n=>n.id===id&&n.type==='repository'));
}
function projectBinding(row,graph){
 const legacyProjectId=typeof row.projectId==='string'&&row.projectId.trim()?row.projectId:null;
 const base={legacyProjectId,graphRevision:graph?.revision??null,candidates:[]};
 if(!legacyProjectId)return {scopeRefs:[],scopeBinding:{...base,status:'unscoped'}};
 if(graph?.status!=='loaded')return {scopeRefs:[],scopeBinding:{...base,status:'unavailable'}};
 const mapped=graph.legacyScopes.find(s=>s.legacyProjectId===legacyProjectId);
 if(!mapped)return {scopeRefs:[],scopeBinding:{...base,status:'unmapped'}};
 const candidates=[...mapped.entityIds];
 const owner=row.organizationId||row.metadata?.organizationId;
 const org=owner?'organization:'+owner:null;
 const repos=repoEvidence(row,graph);
 const relatedRepos=repos.filter(id=>graph.edges.some(e=>e.to===id&&e.rel==='references_repository'&&e.state==='documented'&&candidates.includes(e.from)));
 const repoOwners=distinct(graph.edges.filter(e=>relatedRepos.includes(e.to)&&e.rel==='references_repository'&&e.state==='documented'&&candidates.includes(e.from)).map(e=>e.from));
 const selected=org&&candidates.includes(org)?[org]:candidates.length===1?candidates:repoOwners.length===1?repoOwners:[];
 return {scopeRefs:distinct([...selected,...relatedRepos]),scopeBinding:{...base,status:selected.length?(org===selected[0]?'legacy_organization':candidates.length===1?'legacy_single':'legacy_repository'):'legacy_ambiguous',candidates:selected.length?[]:candidates}};
}
function needsBinding(row){
 if(!row||row.scopeBinding?.status==='explicit')return false;
 return !row.scopeBinding||['unavailable','unmapped'].includes(row.scopeBinding.status)||row.scopeBinding.legacyProjectId!==(row.projectId||null);
}
function projectRow(row,graph){
 if(!row)return row;
 if(row.scopeBinding?.status==='explicit'&&row.scopeBinding.legacyProjectId!==(row.projectId||null))return {...row,scopeRefs:[],scopeBinding:{...row.scopeBinding,status:'legacy_conflict',candidates:row.scopeRefs||[]},scopeProjection:'conflict_requires_review'};
 if(!needsBinding(row))return row;
 return {...row,...projectBinding(row,graph),scopeProjection:'derived_not_persisted'};
}
async function loadAvailable(db=database(),tx=null){
 try{return await loadGraph(db,tx)}catch{return {status:'unavailable'}}
}
async function projectRows(rows,db=database()){
 const graph=rows.some(r=>r?.projectId&&needsBinding(r))?await loadAvailable(db):null;
 return rows.map(r=>projectRow(r,graph));
}
async function projectOne(row,db=database()){return (await projectRows([row],db))[0]}
async function bindingFor(input,db=database(),tx=null){
 if(own(input,'scopeRefs')&&input.scopeRefs!==undefined)return explicit(input.scopeRefs,input.scopeRefs?.length?await loadGraph(db,tx):null,input.projectId);
 if(!input.projectId)return projectBinding(input,null);
 return projectBinding(input,await loadAvailable(db,tx));
}
async function patchBinding(current,patch,db=database(),tx=null){
 if(!own(patch,'projectId')&&!own(patch,'scopeRefs'))return {};
 const legacy=own(patch,'projectId')?(patch.projectId||null):(current.projectId||null);
 if(own(patch,'scopeRefs')){
  if(current.status==='running'&&(!same(current.scopeRefs||[],patch.scopeRefs)||legacy!==(current.projectId||null)))fail('cannot retarget an active claim');
  return bindingFor({...current,projectId:legacy,scopeRefs:patch.scopeRefs},db,tx);
 }
 if(current.scopeBinding?.status==='explicit'){
  if(legacy!==(current.projectId||null))fail('explicit scope cannot be changed by legacy Project alone');
  return {};
 }
 if(current.status==='running'&&legacy!==(current.projectId||null))fail('cannot retarget an active claim');
 return projectBinding({...current,...patch,projectId:legacy},legacy?await loadAvailable(db,tx):null);
}
const multiKinds=new Set(['contexts','explorationBases','submarines']);
const protectedContext=row=>structural.tagged(row)||['life-direction-model','private-agent-context'].includes(row?.id);
const legacyIds=row=>distinct((Array.isArray(row.projectIds)?row.projectIds:[]).filter(x=>typeof x==='string'&&x.trim())).sort();
function needsMany(row){
 if(!row||protectedContext(row)||row.scopeBinding?.status==='explicit')return false;
 return !row.scopeBinding||!same(row.scopeBinding.legacyProjectIds,legacyIds(row))||['unavailable','unmapped'].includes(row.scopeBinding.status);
}
function manyBinding(row,graph,kind){
 const ids=legacyIds(row),base={legacyProjectIds:ids,graphRevision:graph?.revision??null,candidates:[],unmappedProjectIds:[]};
 if(!ids.length)return {scopeRefs:[],scopeBinding:{...base,status:'unscoped'}};
 if(graph?.status!=='loaded')return {scopeRefs:[],scopeBinding:{...base,status:'unavailable'}};
 // Only exact source Context references are direct evidence. No label/keyword
 // matching and no propagation through other graph relationships.
 const prefix=kind==='contexts'?'context:':kind==='explorationBases'?'exploration-base:':kind==='submarines'?'loop-task:legacy:':null;
 const source=prefix&&row.id?prefix+row.id:null;
 const direct=source?graph.nodes.filter(n=>n.lifecycle!=='retired'&&n.refs.some(r=>r===source||r.startsWith(source+'@'))).map(n=>n.id):[];
 // Exact native-contract evidence is more specific than a former workspace.
 // Do not treat an old submarine adapter as an independent activity or infer
 // its target from unrelated Project entities.
 if(kind!=='contexts'&&direct.length)return {scopeRefs:distinct(direct),scopeBinding:{...base,status:'legacy_source_reference'}};
 const refs=[...direct],ambiguous=[],unmapped=[];
 for(const id of ids){
  const group=graph.legacyScopes.find(x=>x.legacyProjectId===id);
  if(!group){unmapped.push(id);continue}
  const matched=group.entityIds.filter(x=>direct.includes(x));
  if(group.entityIds.length===1)refs.push(group.entityIds[0]);
  else if(matched.length)refs.push(...matched);
  else ambiguous.push(...group.entityIds);
 }
 return {scopeRefs:distinct(refs),scopeBinding:{...base,candidates:distinct(ambiguous),unmappedProjectIds:unmapped,status:unmapped.length?'unmapped':ambiguous.length?'legacy_ambiguous':direct.length?'legacy_context_reference':'legacy_mapped'}};
}
function projectManyRow(row,graph,kind){
 if(!row||protectedContext(row))return row;
 if(row.scopeBinding?.status==='explicit'&&!same(row.scopeBinding.legacyProjectIds,legacyIds(row)))return {...row,scopeRefs:[],scopeBinding:{...row.scopeBinding,status:'legacy_conflict',candidates:row.scopeRefs||[]},scopeProjection:'conflict_requires_review'};
 return needsMany(row)?{...row,...manyBinding(row,graph,kind),scopeProjection:'derived_not_persisted'}:row;
}
async function projectManyRows(rows,kind,db=database()){
 const graph=rows.some(r=>!protectedContext(r)&&legacyIds(r).length&&needsMany(r))?await loadAvailable(db):null;
 return rows.map(r=>projectManyRow(r,graph,kind));
}
async function manyForSave(current,input,kind,db=database(),tx=null){
 if(protectedContext(input)||protectedContext(current))return {};
 const ids=legacyIds(input);
 if(own(input,'scopeRefs')&&input.scopeRefs!==undefined){
  const x=explicit(input.scopeRefs,await loadGraph(db,tx),null);
  const {legacyProjectId,...binding}=x.scopeBinding;
  return {scopeRefs:x.scopeRefs,scopeBinding:{...binding,legacyProjectIds:ids,unmappedProjectIds:[]}};
 }
 if(current?.scopeBinding?.status==='explicit'){
  if(!same(current.scopeBinding.legacyProjectIds,ids))fail('explicit Context scope cannot be changed by legacy Projects alone');
  return {scopeRefs:current.scopeRefs,scopeBinding:current.scopeBinding};
 }
 if(current?.scopeBinding&&!needsMany({...current,projectIds:ids}))return {scopeRefs:current.scopeRefs,scopeBinding:current.scopeBinding};
 if(!ids.length)return manyBinding(input,null,kind);
 return manyBinding(input,await loadAvailable(db,tx),kind);
}
function containsScope(row,ref){return Array.isArray(row.scopeRefs)&&row.scopeRefs.includes(ref);}
function queueMatches(job,item){
 const assigned=require('./managerQueue').matches(job,item);
 if(assigned!==null)return assigned;
 if(job.scopeBinding?.status==='legacy_conflict'||(job.scopeBinding?.status==='explicit'&&job.scopeBinding.legacyProjectId!==(job.projectId||null)))return false;
 if(job.projectId)return item.projectId===job.projectId;
 if(job.scopeBinding?.status!=='explicit')return true;
 if(!job.scopeRefs?.length)return false;
 if(item.sourceType==='manager_job'&&item.sourceId===job.id)return true;
 return item.scopeBinding?.status==='explicit'&&item.scopeRefs?.length>0&&item.scopeRefs.every(id=>job.scopeRefs.includes(id));
}
function generationScope(job,input,run){
 if(job.scopeBinding?.status==='explicit'&&job.scopeBinding.legacyProjectId!==(job.projectId||null))fail('legacy scope conflict; review binding');
 if(run&&(run.scopeBinding?.status==='explicit'||job.scopeBinding?.status==='explicit')&&(!same(run.scopeRefs,job.scopeRefs)||run.scopeBinding?.status!==job.scopeBinding?.status||(run.projectId||null)!==(job.projectId||null)))fail('Manager scope changed after run start; start a new run');
 if(!job.projectId&&job.scopeBinding?.status==='explicit'&&job.scopeRefs?.length){
  if(input.projectId)fail('scope-only Manager cannot assign a legacy Project');
  if(own(input,'scopeRefs')&&input.scopeRefs!==undefined&&(!Array.isArray(input.scopeRefs)||!input.scopeRefs.length||!input.scopeRefs.every(id=>job.scopeRefs.includes(id))))fail('generated scope must stay within the Manager scope');
 }
 if(own(input,'scopeRefs')&&input.scopeRefs!==undefined)return {scopeRefs:input.scopeRefs};
 if(own(input,'projectId')&&input.projectId!==undefined&&input.projectId!==job.projectId)return {};
 return job.scopeBinding?.status==='explicit'?{scopeRefs:job.scopeRefs}:{};
}
// A migrated Manager's historical alias is not an execution scope. Native
// generation preserves its queue and the legacy explicit-override behavior,
// while the ordinary path carries only the persisted typed scope.
function generationPlan(job,input,run){
 const routing=require('./managerQueue').contract(job);
 if(!routing||!routing.legacyAlias){
  return {projectId:input.projectId!==undefined?input.projectId:(job.projectId||null),legacyOverride:input.projectId!==undefined&&input.projectId!==job.projectId,...generationScope(job,input,run)};
 }
 const alias=routing.legacyAlias;
 if(job.projectId&&job.projectId!==alias)fail('assigned Manager legacy alias conflict');
 if(job.scopeBinding?.status==='legacy_conflict'||(job.scopeBinding?.status==='explicit'&&job.scopeBinding.legacyProjectId!==(job.projectId||null)))fail('legacy scope conflict; review binding');
 if(!Array.isArray(job.scopeRefs)||!job.scopeRefs.length||job.scopeBinding?.candidates?.length)fail('assigned Manager requires resolved scopeRefs');
 if(run&&(!same(run.scopeRefs,job.scopeRefs)||(run.projectId&&run.projectId!==alias)))fail('Manager scope changed after run start; start a new run');
 const override=input.projectId!==undefined&&input.projectId!==alias;
 if(override){
  // Explicit old-client override: preserve the old partition and its queue
  // translation until its consumer migrates. It is not the native default.
  return {projectId:input.projectId||null,legacyOverride:true,...(input.scopeRefs!==undefined?{scopeRefs:input.scopeRefs}:{})};
 }
 return {projectId:null,legacyOverride:false,scopeRefs:input.scopeRefs!==undefined?input.scopeRefs:job.scopeRefs};
}
async function resolveGenerationJob(job,db=database(),tx=null){
 const routing=require('./managerQueue').contract(job);
 if(!routing?.legacyAlias)return job;
 // Activation may predate persisted typed bindings. Recover only from the
 // exact legacy alias, never from labels, similarity or an arbitrary candidate.
 if(needsBinding(job)||!Array.isArray(job.scopeRefs)||!job.scopeRefs.length){
  const legacyProjectId=job.projectId||routing.legacyAlias;
  if(legacyProjectId!==routing.legacyAlias)fail('assigned Manager legacy alias conflict');
  const resolved=projectBinding({...job,projectId:legacyProjectId},await loadGraph(db,tx));
  if(!resolved.scopeRefs.length||resolved.scopeBinding.candidates.length)fail('assigned Manager requires resolved scopeRefs');
  // A cleared Manager must not regain its old project field.
  if(!job.projectId)return {...job,...explicit(resolved.scopeRefs,await loadGraph(db,tx),null)};
  return {...job,...resolved};
 }
 return job;
}
async function runBinding(job,db=database(),tx=null){
 const routing=require('./managerQueue').contract(job);
 if(routing?.legacyAlias){
  const resolved=await resolveGenerationJob(job,db,tx);
  const plan=generationPlan(resolved,{},null);
  return {...await bindingFor({projectId:null,scopeRefs:plan.scopeRefs},db,tx),projectId:null};
 }
 const scope=needsBinding(job)?await bindingFor(job,db,tx):{scopeRefs:job.scopeRefs,scopeBinding:job.scopeBinding};
 return {...scope,projectId:job.projectId||null};
}
// Exact former workspace membership remains audit data, never a queue or
// scope authority. Do not infer it from graph neighbors or current managers.
function historicalProjects(row){
 return distinct([...(Array.isArray(row?.historicalProjectIds)?row.historicalProjectIds:[]),...legacyIds(row||{}),...(row?.projectId?[row.projectId]:[])]).filter(x=>typeof x==='string'&&x.trim()).sort();
}
function legacyReadMatches(row,id){return historicalProjects(row).includes(id);}
function nativeFields(row,graph,multi){
 const old=multi?legacyIds(row):(row.projectId?[row.projectId]:[]);
 if(!old.length)return {};
 if(!row.scopeRefs?.length||!row.scopeBinding||row.scopeBinding.candidates?.length||row.scopeBinding.unmappedProjectIds?.length||['unavailable','unmapped','legacy_ambiguous','legacy_conflict','unscoped'].includes(row.scopeBinding.status))fail('resolved persisted scope required for legacy retirement');
 if(multi?!same(row.scopeBinding.legacyProjectIds,old):row.scopeBinding.legacyProjectId!==row.projectId)fail('legacy retirement binding mismatch');
 const out=explicit(row.scopeRefs,graph,null);
 if(multi){delete out.scopeBinding.legacyProjectId;out.scopeBinding.legacyProjectIds=[];out.scopeBinding.unmappedProjectIds=[];}
 return {...out,...(multi?{projectIds:[]}:{projectId:null}),historicalProjectIds:historicalProjects(row)};
}
async function nativeWrite(row,kind,db=database(),tx=null){
 const multi=multiKinds.has(kind);
 if(multi?(!legacyIds(row).length||protectedContext(row)):!row.projectId)return {};
 const graph=await loadGraph(db,tx);
 // Existing installations without a published graph retain pre-cutover behavior.
 // A configured but unresolved graph must never silently revive a legacy field.
 if(graph.status==='not_configured')return {};
 const patch=nativeFields(row,graph,multi);
 if(kind==='workItems'){
  const q=db.collection(COLLECTIONS.managerJobs).limit(101),snap=tx?await tx.get(q):await q.get();
  if(snap.docs.length>100)fail('incomplete Manager queue check');
  const jobs=snap.docs.map(d=>({...d.data(),id:d.id})).filter(j=>j.status==='active'||j.status==='paused');
  if(jobs.some(j=>queueMatches(j,row)!==queueMatches(j,{...row,...patch})))fail('retire legacy Manager queue before native Work Item write');
 }
 return patch;
}
// Revision-safe cutover of live references. No history, claim, mission,
// outcome, method, owner, or assignment mutation. Check actual queue parity
// before each write; reject incomplete scans, concurrent changes and open work.
async function retireReferences(input={},db=database()){
 const supported=['workItems','contexts','explorationBases','submarines'];
 const kinds=input.kinds??supported,limit=input.limit??40,apply=input.apply===true;
 if(!Array.isArray(kinds)||!kinds.length||distinct(kinds).length!==kinds.length||kinds.some(k=>!supported.includes(k)))fail('retirement supports live Work Items, Contexts, exploration bases and adapters only');
 if(!Number.isInteger(limit)||limit<1||limit>100)fail('limit 1..100 required');
 if(apply&&input.confirm!==true)fail('confirm=true required');
 const graph=await loadGraph(db);if(graph.status!=='loaded')fail('graph not configured');
 const scan=async(kind,tx=null)=>{const q=db.collection(COLLECTIONS[kind]).limit(1001),s=tx?await tx.get(q):await q.get();if(s.docs.length>1000)fail('incomplete retirement scan: '+kind);return s.docs.map(d=>({...d.data(),id:d.id}));};
 const jobs=await scan('managerJobs'),liveJobs=jobs.filter(j=>j.status==='active'||j.status==='paused');
 if(liveJobs.some(j=>j.projectId))fail('clear live Manager legacy partitions first');
 const live=row=>!['archived','done','cancelled','closed','decommissioned','independent','completed'].includes(row.status);
 const busy=(kind,row)=>kind==='workItems'&&row.status==='running'||kind==='explorationBases'&&!!row.openRunId||kind==='submarines'&&!!row.openSortieId;
 const candidate=(kind,row)=>live(row)&&!protectedContext(row)&&(multiKinds.has(kind)?legacyIds(row).length:!!row.projectId);
 const patchFor=(kind,row,jobs)=>{const p=nativeFields(row,graph,multiKinds.has(kind));if(kind==='workItems'&&jobs.some(j=>queueMatches(j,row)!==queueMatches(j,{...row,...p})))fail('retirement changes Manager queue membership');return p;};
 const result={mode:apply?'apply-retire':'preview-retire',graphRevision:graph.revision,written:0,kinds:{}};
 for(const kind of kinds){
  const rows=await scan(kind),stats={scanned:rows.length,pending:0,written:0,busy:0,blocked:[],remainingIds:[]};
  for(const row of rows){
   if(!candidate(kind,row))continue;
   stats.pending++;stats.remainingIds.push(row.id);
   if(busy(kind,row)){stats.busy++;continue;}
   try{patchFor(kind,row,liveJobs);}catch(e){stats.blocked.push({id:row.id,reason:e.message});continue;}
   if(!apply||result.written>=limit)continue;
   const wrote=await db.runTransaction(async tx=>{
    const ref=db.collection(COLLECTIONS[kind]).doc(row.id),snap=await tx.get(ref);
    if(!snap.exists)return false;
    const current={...snap.data(),id:row.id};
    if(!candidate(kind,current)||busy(kind,current)||Number(current.revision||0)!==Number(row.revision||0)||!same(current.scopeRefs,row.scopeRefs)||!same(current.scopeBinding,row.scopeBinding)||!same(historicalProjects(current),historicalProjects(row)))return false;
    const manifest=await tx.get(db.collection('contexts').doc(structural.MANIFEST));
    if(!manifest.exists||Number(manifest.data().revision)!==graph.revision)fail('graph changed; retry retirement');
    const actualJobs=kind==='workItems'?(await scan('managerJobs',tx)).filter(j=>j.status==='active'||j.status==='paused'):liveJobs;
    if(actualJobs.some(j=>j.projectId))fail('live Manager legacy partition appeared');
    const patch=patchFor(kind,current,actualJobs);
    tx.update(ref,{...patch,revision:Number(current.revision||0)+1});return true;
   });
   if(wrote){stats.pending--;stats.written++;result.written++;stats.remainingIds=stats.remainingIds.filter(x=>x!==row.id);}
   else stats.blocked.push({id:row.id,reason:'concurrent change; re-read'});
  }
  result.kinds[kind]=stats;
 }
 return {...result,note:'Former IDs are historicalProjectIds only; exact scope and Manager membership are preserved. No Project source deletion.'};
}
async function migrate(input={},db=database()){
 if(input.phase==='retire')return retireReferences(input,db);
 if(input.phase!==undefined&&input.phase!=='backfill')fail('invalid migration phase');
 const kinds=input.kinds??Object.keys(COLLECTIONS);
 if(!Array.isArray(kinds)||!kinds.length||distinct(kinds).length!==kinds.length||kinds.some(k=>!own(COLLECTIONS,k)))fail('invalid migration kinds');
 const limit=input.limit??40;
 if(!Number.isInteger(limit)||limit<1||limit>100)fail('limit 1..100 required');
 const apply=input.apply===true;
 if(apply&&input.confirm!==true)fail('confirm=true required for migration');
 const graph=await loadGraph(db);
 if(graph.status!=='loaded')fail('graph not configured');
 const result={graphRevision:graph.revision,mode:apply?'apply':'preview',kinds:{},written:0,skippedConcurrent:0};
 const scans=[];
 for(const kind of kinds){const col=db.collection(COLLECTIONS[kind]),snap=await col.limit(1001).get();if(snap.docs.length>1000)fail('migration collection exceeds bounded scan: '+kind);scans.push({kind,col,snap});}
 let remaining=limit;
 for(const {kind,col,snap} of scans){
  const stats={scanned:snap.docs.length,legacy:0,persisted:0,unscoped:0,pending:0,activeSkipped:0,resolved:0,ambiguous:0,unmapped:0,examples:[]};
  const multi=multiKinds.has(kind),derive=row=>multi?manyBinding(row,graph,kind):projectBinding(row,graph),legacy=row=>multi?legacyIds(row):row.projectId||null;
  const needs=row=>(multi?needsMany(row):needsBinding(row))||(['explorationBases','submarines'].includes(kind)&&row.scopeBinding?.status==='legacy_ambiguous'&&derive(row).scopeBinding.status==='legacy_source_reference');
  stats.protectedSkipped=0;
  const busy=row=>(kind==='workItems'&&row.status==='running')||(kind==='managerRuns'&&['ready','running'].includes(row.status))||(kind==='organizations'&&row.status==='independent')||(kind==='explorationBases'&&!!row.openRunId)||(kind==='submarines'&&!!row.openSortieId);
  for(const doc of snap.docs){
   const row={...doc.data(),id:doc.id};
   if(kind==='contexts'&&protectedContext(row)){stats.protectedSkipped++;continue}
   if(multi?!legacy(row).length:!legacy(row)){stats.unscoped++;continue}
   stats.legacy++;
   if(!needs(row)){stats.persisted++;continue}
   const next=derive(row);stats.pending++;
   if(next.scopeBinding.status==='legacy_ambiguous')stats.ambiguous++;else if(next.scopeBinding.status==='unmapped')stats.unmapped++;else stats.resolved++;
   if(stats.examples.length<6)stats.examples.push({id:doc.id,...next});
   if(busy(row)){stats.activeSkipped++;continue}
   if(!apply||remaining===0||next.scopeBinding.status==='unmapped')continue;
   const ref=col.doc(doc.id);
   const wrote=await db.runTransaction(async tx=>{
    const live=await tx.get(ref);if(!live.exists)return false;
    const current={...live.data(),id:doc.id};
    if(!same(legacy(current),legacy(row))||!needs(current)||Number(current.revision||0)!==Number(row.revision||0)||busy(current))return false;
    const manifest=await tx.get(db.collection('contexts').doc(structural.MANIFEST));
    if(!manifest.exists||Number(manifest.data().revision)!==graph.revision)fail('graph changed; retry migration');
    tx.update(ref,derive(current));return true;
   });
   if(wrote){remaining--;result.written++;stats.persisted++;stats.pending--;}else result.skippedConcurrent++;
  }
  result.kinds[kind]=stats;
 }
 return {...result,legacyFieldsRetained:true,note:'Only scopeRefs/scopeBinding added. Legacy queue boundaries, permission and lifecycle unchanged. Ambiguous candidates are not selected scopes. Repeat preview to measure pending.'};
}
module.exports={loadGraph,loadAvailable,explicit,projectBinding,needsBinding,projectRows,projectOne,bindingFor,patchBinding,containsScope,queueMatches,generationScope,generationPlan,resolveGenerationJob,runBinding,migrate,manyBinding,manyForSave,projectManyRows,projectManyRow,needsMany,historicalProjects,legacyReadMatches,nativeFields,nativeWrite,retireReferences};
