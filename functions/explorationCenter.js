'use strict';
// Compatibility projection only; no commissioning, dispatch or candidate copying.
const {protocol:loopProtocol,explorationLoop,nativeRunCues}=require('./persistentTaskLoop');
const legacy={
 discover:['taste','作品・文化探索'],
 'job-db':['revenue','オンライン仕事探索'],
 'treasure-kw':['revenue','お宝キーワード探索'],
 unknown:['taste','未知の趣味・活動探索'],
 'viral-post-revival':['revenue','SNS素材探索'],
 'catchy-product':['revenue','商材探索'],
 'monetization-ideas':['revenue','収益アイデア探索'],
};
const contextual=[
 ['alchemy-system','revenue','エッジ錬金・金脈探索'],
 ['information-pool','asset','情報資産・データ活用探索'],
 ['curio-editorial-workflow','taste','Curio掲載候補探索'],
 ['1fPRft8Buv00sjnH3Fvo','revenue','未知の購買市場探索'],
 ['life-direction-model','taste','思想・社会芸術の実践探索'],
 ['personal-edge-inventory','asset','保有エッジ・新規資産探索'],
];
const groups=new Set(['revenue','taste','asset']);
function buildCatalog(fleet,contexts){
 const items=[],support=[],byId=new Map();
 for(const s of fleet){
  if(!s?.id)continue;
  const live={id:'legacy:'+s.id,legacyId:s.id,title:s.name||s.id,status:s.status||null,mode:s.mode||null,mission:s.mission?.statement||'',openRunId:s.openSortieId||null,confirmedCount:s.confirmedCount??null,candidateCount:s.candidateCount??null,canonicalStore:s.haulCanonical?.where||null,scopeRefs:s.scopeRefs||[],scopeBinding:s.scopeBinding||null,routineJobIds:s.routineJobIds||[],methods:(s.loadout||[]).map(g=>({id:g.id,kind:g.kind,version:g.version??null,role:g.role,improvementId:g.dojoId||null}))};
  if(s.id==='viral-post'){support.push({...live,improvementId:'viral-post-method-discovery'});continue}
  const [group,title]=legacy[s.id]||['unclassified',live.title];
  items.push({...live,group,title,source:'legacy-execution'});
 }
 for(const c of contexts)if(c?.id&&c.id!=='private-agent-context')byId.set(c.id,c);
 const add=(id,group,title,c)=>{if(c?.status==='archived')return;items.push({id:'context:'+id,contextId:id,title,group,status:c?.status||null,mission:c?.summary||'',scopeRefs:c?.scopeRefs||[],scopeBinding:c?.scopeBinding||null,source:'context'})};
 for(const [id,group,title] of contextual){add(id,group,title,byId.get(id));byId.delete(id)}
 for(const c of byId.values()){
  const group=(c.domains||[]).find(v=>v.startsWith('exploration-group:'))?.split(':')[1];
  add(c.id,groups.has(group)?group:'unclassified',c.title||c.id,c);
 }
 return {items,support,counts:{tasks:items.length,legacy:items.filter(t=>t.legacyId).length,context:items.filter(t=>t.contextId).length},migration:'compatibility'};
}
async function list({fleetStore=require('./submarineStore'),registry=require('./contextRegistry')}={}){
 const [fleet,registered,refs]=await Promise.all([
  fleetStore.list({}),
  registry.list({domain:'exploration-task',currentOnly:true}),
  registry.explorationCatalogRefs(contextual.map(([id])=>id)),
 ]);
 // Fixed refs are authoritative even if untagged/archived. Generic registration remains opt-in.
 const contexts=new Map((registered.items||[]).map(c=>[c.id,c]));
 for(const c of refs)contexts.set(c.id,c);
 return buildCatalog(fleet.items||[],[...contexts.values()]);
}
// One public task identity. Existing stores remain the canonical execution adapters;
// there is no second lock, second run or copied operator record.
function parseTask(taskId){
 const match=typeof taskId==='string'&&taskId.match(/^(legacy|context):([A-Za-z0-9][A-Za-z0-9_-]{0,159})$/);
 if(!match||['viral-post','private-agent-context'].includes(match[2]))throw Error('Exploration task unavailable; production/private scope is separate');
 return {kind:match[1],id:match[2],taskId};
}
function createTaskAdapter({fleet=require('./submarineStore'),registry=require('./contextRegistry'),ledger=require('./explorationCandidateStore')}={}){
 async function scope(task){
  const refs=await registry.explorationCatalogRefs([task.id]),c=refs[0];
  if(!c||(!contextual.some(([id])=>id===task.id)&&!c.domains?.includes('exploration-task')))throw Error('Context is not a registered exploration task');
  return c;
 }
 async function taskGet(input){
  const task=parseTask(input.taskId);
  if(task.kind==='legacy'){
   const brief=await fleet.get({id:task.id,view:'brief',includeBodies:input.includeBodies===true});
   return {taskId:task.taskId,kind:task.kind,contract:brief,loopProtocol,loop:explorationLoop(task.taskId,task.kind,brief.submarine?.status,brief.submarine?.openSortieId??brief.position?.openSortieId,Object.hasOwn(brief.position||{},'openSortieId')||Object.hasOwn(brief.submarine||{},'openSortieId'))};
  }
  await scope(task);
  const {context}=await registry.get({id:task.id,includeHistory:false,includeEvents:false});
  return {taskId:task.taskId,kind:task.kind,contract:{id:context.id,title:context.title,summary:context.summary,purpose:context.purpose,status:context.status,revision:context.revision,scopeRefs:context.scopeRefs||[],scopeBinding:context.scopeBinding||null,conditionSet:context.conditionSet||null},loopProtocol,loop:explorationLoop(task.taskId,task.kind,context.status,null,false)};
 }
 function options(input,kind){
  const v=kind==='legacy'?input.legacy:input.context;
  if(!v||typeof v!=='object'||Array.isArray(v)||(kind==='legacy'?input.context:input.legacy)!==undefined)throw Error('Supply only the options for the selected task kind');
  return v;
 }
 async function taskStart(input){
  if(input.confirm!==true)throw Error('confirm=true required');
  const task=parseTask(input.taskId),v=options(input,task.kind);
  if(task.kind==='legacy'){
   if(v.takeover!==undefined)throw Error('Takeover is not allowed by exploration task start');
   const result=await fleet.sortieStart({submarineId:task.id,objective:input.objective,dojoRuns:v.dojoRuns,actor:v.actor,noTakeover:true});
   return {taskId:task.taskId,kind:task.kind,runId:result.sortieId,result,loopNext:nativeRunCues.started};
  }
  if((await scope(task)).status!=='active')throw Error('Exploration context not active');
  const result=await ledger.runStart({contextId:task.id,objective:input.objective,runId:v.runId,expectedRevision:v.expectedRevision,methodRefs:v.methodRefs,confirm:true});
  return {taskId:task.taskId,kind:task.kind,runId:result.run.id,result,loopNext:nativeRunCues.started};
 }
 async function taskFinish(input){
  if(input.confirm!==true)throw Error('confirm=true required');
  const task=parseTask(input.taskId),v=options(input,task.kind);
  if(task.kind==='legacy'){
   const result=await fleet.sortieFinish({...v,submarineId:task.id,sortieId:input.runId,summary:input.summary});
   return {taskId:task.taskId,kind:task.kind,runId:input.runId,result,loopNext:nativeRunCues.finished};
  }
  await scope(task);
  const result=await ledger.runFinish({contextId:task.id,runId:input.runId,summary:input.summary,outcome:v.outcome,nextAction:v.nextAction,confirm:true});
  return {taskId:task.taskId,kind:task.kind,runId:input.runId,result,loopNext:nativeRunCues.finished};
 }
 async function taskCandidates(input){
  const task=parseTask(input.taskId);
  if(task.kind==='legacy'){
   if(input.query||input.sort||input.includeControls!==undefined)throw Error('Use legacy candidate status filter; numeric scores are not inferred');
   const r=await fleet.haulList({submarineId:task.id,status:input.status||'all',limit:input.limit,cursor:input.cursor});
   return {taskId:task.taskId,kind:task.kind,scoreStatus:'legacy-not-scored',items:r.items,nextCursor:r.nextCursor,actions:r.actionsBySubmarine?.[task.id]||[]};
  }
  if(input.status!==undefined)throw Error('Use Context candidate score/recency filter; not user feedback');
  await scope(task);
  return {taskId:task.taskId,kind:task.kind,...await ledger.list({contextId:task.id,query:input.query,sort:input.sort,includeControls:input.includeControls,limit:input.limit,cursor:input.cursor})};
 }
 return {taskGet,taskStart,taskFinish,taskCandidates};
}
const adapter=createTaskAdapter();
module.exports={buildCatalog,list,parseTask,createTaskAdapter,...adapter};
