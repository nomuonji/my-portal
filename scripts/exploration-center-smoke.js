'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {buildCatalog}=require('../functions/explorationCenter');
test('paused state and legacy receipt survive; production excluded',()=>{
 const r=buildCatalog([{id:'treasure-kw',status:'paused',confirmedCount:2},{id:'viral-post',status:'active',openSortieId:'R-01'},{id:'future',status:'active',openSortieId:'R-02'}],[]);
 const t=r.items.find(x=>x.legacyId==='treasure-kw');
 assert.equal(t.status,'paused');assert.equal(t.confirmedCount,2);assert.equal(t.openRunId,null);
 assert.equal(r.items.find(x=>x.legacyId==='future').openRunId,'R-02');
 assert.equal(r.items.find(x=>x.legacyId==='future').group,'unclassified');
 assert.equal(r.items.some(x=>x.legacyId==='viral-post'),false);
 assert.equal(r.support[0].openRunId,'R-01');assert.equal(r.counts.tasks,r.items.length);
});
test('new contexts extend catalog without duplicates or leaking details; namespaces do not collide',()=>{
 const r=buildCatalog([{id:'new',status:'active'}],[{id:'alchemy-system',status:'active',summary:'goal',decisions:'private details'},{id:'new',title:'new task',status:'active',domains:['exploration-group:taste']},{id:'old',status:'archived'},{id:'private-agent-context',status:'active',summary:'private'}]);
 assert.equal(r.items.filter(t=>t.contextId==='alchemy-system').length,1);
 assert.equal(r.items.find(t=>t.contextId==='alchemy-system').status,'active');
 assert.equal(r.items.find(t=>t.contextId==='information-pool').status,null);
 assert.equal(r.items.find(t=>t.contextId==='new').group,'taste');
 assert.equal(r.items.some(t=>['old','private-agent-context'].includes(t.contextId)),false);
 assert.equal(new Set(r.items.map(t=>t.id)).size,r.items.length);
 assert.equal(JSON.stringify(r).includes('private details'),false);
});

test('legacy source and method refs retain canonical ownership',()=>{
 const r=buildCatalog([{id:'treasure-kw',status:'paused',haulCanonical:{where:'keywordTreasury'},routineJobIds:[],loadout:[{id:'skill',version:25,dojoId:'dojo',role:'primary',body:'not transported'}]}],[]);
 const task=r.items.find(t=>t.legacyId==='treasure-kw');
 assert.equal(task.canonicalStore,'keywordTreasury');assert.equal(task.methods[0].version,25);assert.equal(task.methods[0].improvementId,'dojo');assert.equal(JSON.stringify(r).includes('not transported'),false);
});

test('catalog resolves fixed untagged contexts and excludes archived fixed refs',async()=>{
 const {list}=require('../functions/explorationCenter');
 const r=await list({fleetStore:{list:async()=>({items:[]})},registry:{
  list:async()=>({items:[{id:'new',status:'active',domains:['exploration-group:taste']}]}),
  explorationCatalogRefs:async ids=>{assert.ok(ids.includes('alchemy-system'));return [{id:'alchemy-system',status:'active',summary:'Live scope'},{id:'information-pool',status:'archived'}]}
 }});
 assert.equal(r.items.find(x=>x.contextId==='alchemy-system').status,'active');
 assert.equal(r.items.find(x=>x.contextId==='alchemy-system').mission,'Live scope');
 assert.equal(r.items.some(x=>x.contextId==='information-pool'),false);
 assert.equal(r.items.find(x=>x.contextId==='new').group,'taste');
});
