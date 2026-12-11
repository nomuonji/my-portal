'use strict';
// An index, not another execution database. Stable Context IDs are reference
// anchors; adding to this list neither creates a job nor grants permissions.
const {protocol:loopProtocol,loopFor}=require('./persistentTaskLoop');
const fixed=[
 {id:'my-world-character-creation',type:'production',title:'My World キャラクター制作',href:'/characters',system:'My World / Output Library'},
 {id:'ugaUq3kFKfsfqchT5jZi',type:'improvement',title:'司法書士学習・演習改善',system:'司法書士合格ラボ / Learning OS'},
 {id:'q0ySa5XOqGvywnNtjpmU',type:'production',title:'SNS投稿制作・在庫運用',system:'Tweets Operator'},
 {id:'world-model-development',type:'research',title:'世界モデル研究・開発',system:'世界モデル / 改善システム'},
 {id:'W1Ezf9gmcFe7nwYePmd0',type:'improvement',title:'Agent自己研鑽',href:'/self-improvement',system:'改善システム'},
 {id:'site-editorial-on-demand-audit',type:'improvement',title:'公開記事の品質監査・修正',system:'Sites Operator'},
 {id:'site-operations-bing-measurement',type:'monitoring',title:'検索・流入指標の継続観測',system:'Sites Operator'},
];
const types=['exploration','production','research','improvement','monitoring','collection'];
const link=id=>'/exploration-center?task='+encodeURIComponent(id);
function buildCatalog(exploration,refs){
 const items=[],used=new Set();
 for(const e of exploration.items||[]){
  if(e.contextId)used.add(e.contextId);
  items.push({id:e.id,type:'exploration',...(e.contextId==='information-pool'?{relatedTypes:['collection']}:{}),title:e.title,status:e.status??null,mission:e.mission||'',group:e.group||null,contextId:e.contextId||null,canonicalStore:e.canonicalStore||null,scopeRefs:e.scopeRefs||[],scopeBinding:e.scopeBinding||null,href:link(e.id),system:'探索タスク',execution:{kind:'exploration-adapter',taskId:e.id,mode:e.mode||null,routineJobIds:e.routineJobIds||[],tools:['exploration_center_task_get','exploration_center_task_start','exploration_center_task_finish','exploration_center_task_candidates']},openRunId:e.openRunId??null,runStateKnown:!!e.legacyId});
 }
 for(const s of exploration.support||[]){
  items.push({id:s.id,type:'production',title:s.legacyId==='viral-post'?'バズ投稿試作':s.title,scopeRefs:s.scopeRefs||[],scopeBinding:s.scopeBinding||null,status:s.status??null,mission:s.mission||'',href:'/exploration-center?legacy=1&id='+encodeURIComponent(s.legacyId),contextId:'ZDwVrySLVx0PjlqdyxDK',system:'改善システム / SIWC',execution:{kind:'specialized',mode:s.mode||null,routineJobIds:s.routineJobIds||[],tools:['submarine_get'],note:'SS-05専用制作契約・既存キューのみ。探索の汎用実行は禁止。'},openRunId:s.openRunId??null,runStateKnown:false});
 }
 const byId=new Map(refs.filter(c=>c?.id&&c.id!=='private-agent-context'&&!c.domains?.includes('private-agent-context')).map(c=>[c.id,c]));
 const extensions=[...byId.values()].filter(c=>c.domains?.includes('persistent-task')&&!fixed.some(f=>f.id===c.id)).flatMap(c=>{const tags=(c.domains||[]).filter(d=>d.startsWith('persistent-type:')).map(d=>d.slice('persistent-type:'.length));return tags.length===1&&types.includes(tags[0])&&tags[0]!=='exploration'?[{id:c.id,type:tags[0],title:c.title,system:'担当Context / 専門正本'}]:[]});
 for(const f of [...fixed,...extensions]){
  const c=byId.get(f.id);if(!c||c.status==='archived'||used.has(c.id))continue;
  used.add(c.id);
  items.push({id:'activity:'+c.id,type:f.type,title:f.title,status:c.status??null,mission:c.summary||'',contextId:c.id,scopeRefs:c.scopeRefs||[],scopeBinding:c.scopeBinding||null,href:f.href||null,system:f.system,execution:{kind:'specialized',mode:null,routineJobIds:[],tools:['context_get'],note:'担当Contextの現行契約・専門正本を参照。新たな定期起動や一律採点は行わない。'},openRunId:null,runStateKnown:false});
 }
 const byType=Object.fromEntries(types.map(type=>[type,items.filter(t=>t.type===type).length]));
 return {items:items.map(t=>({...t,loop:loopFor(t)})),loopProtocol,counts:{tasks:items.length,byType},scope:'registered-and-explicit-reference-index',note:'登録状態・実行方式・稼働状態は別。全Contextや全Work Itemの件数ではない。'};
}
async function list(_input={},deps={}){
 const exploration=deps.exploration||require('./explorationCenter'),registry=deps.registry||require('./contextRegistry');
 const [e,refs,registered]=await Promise.all([exploration.list(),registry.explorationCatalogRefs(fixed.map(f=>f.id)),registry.list({domain:'persistent-task',currentOnly:true})]);
 const combined=new Map((registered.items||[]).map(c=>[c.id,c]));for(const c of refs)combined.set(c.id,c);
 return buildCatalog(e,[...combined.values()]);
}
async function get(input,deps){
 if(typeof input?.taskId!=='string'||input.taskId.length>180)throw Error('Invalid persistent task ID');
 const result=await list({},deps),item=result.items.find(x=>x.id===input.taskId);
 if(!item)throw Error('Persistent task unavailable');
 return {task:item,loopProtocol:result.loopProtocol};
}
module.exports={buildCatalog,list,get,types};
