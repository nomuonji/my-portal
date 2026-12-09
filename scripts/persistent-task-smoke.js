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
