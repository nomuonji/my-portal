'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {buildCatalog,list,get}=require('../functions/persistentTaskCenter');
const e={items:[{id:'context:information-pool',contextId:'information-pool',title:'情報プール',status:'active'},{id:'legacy:treasure-kw',legacyId:'treasure-kw',title:'KW',status:'paused',mode:'one_shot',openRunId:null}],support:[{id:'legacy:viral-post',legacyId:'viral-post',title:'制作',status:'active',mode:'standing'}]};
const refs=[{id:'my-world-character-creation',status:'active',summary:'create',decisions:'secret'},{id:'world-model-development',status:'archived'},{id:'unregistered',status:'active'}];
test('one activity identity, distinct production contract, no inferred scheduling or duplicate collection',()=>{
 const r=buildCatalog(e,refs);
 assert.equal(r.counts.tasks,4);assert.equal(r.counts.byType.exploration,2);assert.equal(r.counts.byType.production,2);assert.equal(r.counts.byType.collection,0);
 assert.deepEqual(r.items[0].relatedTypes,['collection']);
 assert.equal(r.items[1].status,'paused');assert.equal(r.items[1].execution.mode,'one_shot');
 const ss=r.items.find(t=>t.id==='legacy:viral-post');assert.equal(ss.execution.kind,'specialized');assert.equal(ss.runStateKnown,false);
 assert.equal(r.items.some(t=>t.contextId==='world-model-development'||t.contextId==='unregistered'),false);
 assert.equal(JSON.stringify(r).includes('secret'),false);
});
test('catalog obtains only references and resolves existing IDs without dispatch',async()=>{
 let reads=0;const deps={exploration:{list:async()=>e},registry:{list:async()=>({items:[]}),explorationCatalogRefs:async ids=>{reads++;assert.ok(ids.includes('my-world-character-creation'));return refs}}};
 assert.equal((await list({},deps)).counts.tasks,4);
 assert.equal((await get({taskId:'activity:my-world-character-creation'},deps)).task.execution.kind,'specialized');
 await assert.rejects(get({taskId:'context:private-agent-context'},deps),/unavailable/);
 assert.equal(reads,3);
});

test('opt-in Context references extend non-exploration types without duplicating a current task or exposing private scopes',()=>{const r=buildCatalog(e,[...refs,{id:'new-collection',title:'収集',status:'active',domains:['persistent-task','persistent-type:collection']},{id:'information-pool',status:'active',domains:['persistent-task','persistent-type:collection']},{id:'bad',domains:['persistent-task','persistent-type:production','persistent-type:research']},{id:'private-agent-context',domains:['persistent-task','persistent-type:research']}]);assert.equal(r.counts.tasks,5);assert.equal(r.counts.byType.collection,1);assert.equal(r.items.filter(x=>x.contextId==='information-pool').length,1);assert.equal(r.items.some(x=>['bad','private-agent-context'].includes(x.contextId)),false);});

test('all six types resolve a native evidence loop without inferring execution or adding reads',()=>{
 const r=buildCatalog({...e,items:[...e.items,{id:'legacy:discover',legacyId:'discover',title:'active open',status:'active',openRunId:'S-002'}]},[
 ...refs,{id:'world-model-development',status:'active'},
 {id:'ugaUq3kFKfsfqchT5jZi',status:'active'},{id:'site-operations-bing-measurement',status:'active'},
 {id:'corpus',title:'収集',status:'active',domains:['persistent-task','persistent-type:collection']}]);
 assert.equal(new Set(r.items.map(t=>t.type)).size,6);
 assert.deepEqual(r.loopProtocol.stages,['restore','observe','choose','execute','verify','learn']);
 assert.ok(r.items.every(t=>t.loop.profile.target&&t.loop.profile.evidence&&t.loop.profile.adapt));
 const paused=r.items.find(t=>t.id==='legacy:treasure-kw');assert.equal(paused.loop.state,'hold');assert.equal(paused.execution.mode,'one_shot');
 const open=r.items.find(t=>t.id==='legacy:discover');assert.equal(open.loop.state,'resume_open_run');assert.deepEqual(open.loop.read,{tool:'exploration_center_task_get',args:{taskId:'legacy:discover'}});
 const unknown=r.items.find(t=>t.id==='context:information-pool');assert.equal(unknown.loop.state,'restore_native');assert.equal(unknown.runStateKnown,false);
 const prod=r.items.find(t=>t.id==='legacy:viral-post');assert.equal(prod.loop.read.tool,'submarine_get');assert.match(prod.loop.profile.target,/収穫/);assert.equal(prod.execution.kind,'specialized');
 const study=r.items.find(t=>t.contextId==='ugaUq3kFKfsfqchT5jZi');assert.match(study.loop.profile.evidence,/未見問題/);assert.equal(study.loop.ifStructuredActive.args.contextId,study.contextId);
 const monitoring=r.items.find(t=>t.type==='monitoring');assert.match(monitoring.loop.profile.adapt,/欠測/);
 const collection=r.items.find(t=>t.type==='collection');assert.match(collection.loop.profile.adapt,/未消費/);
 assert.equal(JSON.stringify(r).includes('secret'),false);
});
test('unknown state holds; missing run evidence never authorizes new work; inactive known run stays on hold',()=>{
 const {loopFor}=require('../functions/persistentTaskLoop');
 const t={id:'activity:x',type:'research',contextId:'x',execution:{kind:'specialized'},openRunId:'R-001'};
 assert.equal(loopFor({...t,status:'active',runStateKnown:false}).state,'restore_native');
 assert.equal(loopFor({...t,status:'paused',runStateKnown:true}).state,'hold');
 assert.equal(loopFor({...t,status:null,runStateKnown:true}).state,'hold');
 assert.deepEqual(loopFor({...t,status:'active',runStateKnown:true}).read,{tool:'context_get',args:{id:'x'}});
});
test('shared loop prompt is not a standalone task; turn boundary does not imply resolution',()=>{
 const r=buildCatalog(e,[...refs,{id:'prompt-library',title:'プロンプト管理',status:'active',domains:['prompt-management']}]);
 assert.equal(r.loopProtocol.version,2);
 assert.equal(r.loopProtocol.promptRef.id,'Cqt95AZLzuGt3jhJHPF7');
 assert.equal(r.loopProtocol.promptRef.href,'/prompts?prompt=Cqt95AZLzuGt3jhJHPF7');
 assert.equal(r.loopProtocol.promptRef.improvementPolicy,'task-local-on-evidence');
 assert.deepEqual(r.loopProtocol.promptRef.criteriaRef,{contextId:'prompt-library',problemId:'loop-prompt-effectiveness'});
 assert.match(r.loopProtocol.turnBoundary.continueWhen,/有益で許容/);
 assert.match(r.loopProtocol.turnBoundary.yieldWhen,/本人の停止/);
 assert.match(r.loopProtocol.turnBoundary.scope,/自動送信/);
 assert.equal(r.items.filter(t=>t.contextId==='prompt-library').length,0);
 assert.equal(r.counts.tasks,4);
 assert.equal(r.items.find(t=>t.id==='legacy:treasure-kw').loop.state,'hold');
});

test('loop catalog exposes existing native entity references without adding tasks or changing adapters',()=>{
 const a=buildCatalog({items:[{...e.items[0],scopeRefs:['asset:fictional']},{...e.items[1],scopeRefs:['tool:keyword-treasury']}],support:[{...e.support[0],scopeRefs:['system:my-portal']}]},refs.map(x=>({...x,scopeRefs:['system:my-portal']})));
 assert.equal(a.counts.tasks,4);
 assert.deepEqual(a.items.find(x=>x.id==='legacy:treasure-kw').scopeRefs,['tool:keyword-treasury']);
 assert.equal(a.items.find(x=>x.id==='legacy:treasure-kw').status,'paused');
 assert.equal(a.items.find(x=>x.id==='legacy:viral-post').title,'バズ投稿試作');
 assert.equal(a.items.find(x=>x.id==='legacy:viral-post').loop.read.tool,'submarine_get');
 assert.deepEqual(a.items.find(x=>x.id==='activity:my-world-character-creation').scopeRefs,['system:my-portal']);
});
