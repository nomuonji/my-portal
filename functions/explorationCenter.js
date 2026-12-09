'use strict';
// Compatibility projection only; no commissioning, dispatch or candidate copying.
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
  const live={id:'legacy:'+s.id,legacyId:s.id,title:s.name||s.id,status:s.status||null,mission:s.mission?.statement||'',openRunId:s.openSortieId||null,confirmedCount:s.confirmedCount??null,candidateCount:s.candidateCount??null,canonicalStore:s.haulCanonical?.where||null,routineJobIds:s.routineJobIds||[],methods:(s.loadout||[]).map(g=>({id:g.id,kind:g.kind,version:g.version??null,role:g.role,improvementId:g.dojoId||null}))};
  if(s.id==='viral-post'){support.push({...live,improvementId:'viral-post-method-discovery'});continue}
  const [group,title]=legacy[s.id]||['unclassified',live.title];
  items.push({...live,group,title,source:'legacy-execution'});
 }
 for(const c of contexts)if(c?.id&&c.id!=='private-agent-context')byId.set(c.id,c);
 const add=(id,group,title,c)=>{if(c?.status==='archived')return;items.push({id:'context:'+id,contextId:id,title,group,status:c?.status||null,mission:c?.summary||'',source:'context'})};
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
module.exports={buildCatalog,list};
