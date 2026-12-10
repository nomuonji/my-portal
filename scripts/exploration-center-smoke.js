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

test('one task API uses only its canonical adapter and excludes production/private and unregistered scopes',async()=>{
 const calls=[],{createTaskAdapter}=require('../functions/explorationCenter');
 const adapter=createTaskAdapter({
  fleet:{get:async x=>{calls.push(['get',x]);return {mission:{acceptance:'Evidence'}}},sortieStart:async x=>{calls.push(['oldStart',x]);return {sortieId:'S-007'}},sortieFinish:async x=>{calls.push(['oldFinish',x]);return {sortie:{id:x.sortieId}}},haulList:async x=>{calls.push(['haul',x]);return {items:[{id:'C-001',status:'confirmed'}],actionsBySubmarine:{discover:[]},nextCursor:null}}},
  registry:{explorationCatalogRefs:async ids=>[{id:ids[0],status:ids[0]==='information-pool'?'paused':'active',domains:[]}],get:async x=>({context:{id:x.id,status:'active',revision:4}})},
  ledger:{runStart:async x=>{calls.push(['newStart',x]);return {run:{id:x.runId}}},runFinish:async x=>{calls.push(['newFinish',x]);return {run:{id:x.runId}}},list:async x=>{calls.push(['list',x]);return {items:[],nextCursor:null}}}
 });
 const taskId='legacy:discover',contextId='context:alchemy-system';
 assert.equal((await adapter.taskGet({taskId})).contract.mission.acceptance,'Evidence');
 assert.equal(calls.at(-1)[1].includeBodies,false);
 assert.equal((await adapter.taskStart({taskId,objective:'Test',legacy:{},confirm:true})).runId,'S-007');
 assert.equal(calls.at(-1)[1].noTakeover,true);
 await adapter.taskFinish({taskId,runId:'S-007',summary:'Result',legacy:{haul:[{label:'A',evidence:'Evidence'}]},confirm:true});
 assert.equal(calls.at(-1)[1].submarineId,'discover');
 assert.equal((await adapter.taskCandidates({taskId})).items[0].status,'confirmed');
 assert.equal((await adapter.taskStart({taskId:contextId,objective:'Find',context:{runId:'run1',expectedRevision:4},confirm:true})).runId,'run1');
 assert.equal(calls.at(-1)[0],'newStart');
 await adapter.taskFinish({taskId:contextId,runId:'run1',summary:'Result',context:{outcome:'blocked',nextAction:'Retry evidence'},confirm:true});
 assert.equal(calls.at(-1)[0],'newFinish');
 const count=calls.length;
 await assert.rejects(adapter.taskStart({taskId:'legacy:viral-post',legacy:{},confirm:true}),/unavailable/);
 await assert.rejects(adapter.taskGet({taskId:'context:private-agent-context'}),/unavailable/);
 await assert.rejects(adapter.taskStart({taskId:'context:information-pool',context:{},confirm:true}),/not active/);
 await assert.rejects(adapter.taskStart({taskId:'context:unregistered',context:{},confirm:true}),/not a registered/);
 await assert.rejects(adapter.taskStart({taskId,legacy:{takeover:true},confirm:true}),/Takeover/);
 await assert.rejects(adapter.taskStart({taskId,legacy:{},context:{},confirm:true}),/Supply only/);
 assert.equal(calls.length,count);
});


test('native loop cues reflect open legacy position and preserve execution ownership',async()=>{
 const {createTaskAdapter}=require('../functions/explorationCenter');let calls=0;
 const adapter=createTaskAdapter({fleet:{get:async()=>({submarine:{status:'active'},position:{openSortieId:'S-001'}}),sortieStart:async()=>{calls++;return {sortieId:'S-002'}},sortieFinish:async()=>{calls++;return {sortie:{id:'S-002'}}}},registry:{explorationCatalogRefs:async()=>[{id:'alchemy-system',status:'active'}],get:async()=>({context:{id:'alchemy-system',status:'active',revision:2}})},ledger:{}});
 const old=await adapter.taskGet({taskId:'legacy:discover'});assert.equal(old.loop.state,'resume_open_run');assert.equal(calls,0);
 const context=await adapter.taskGet({taskId:'context:alchemy-system'});assert.equal(context.loop.state,'restore_native');assert.equal(context.loop.ifStructuredActive.args.contextId,'alchemy-system');assert.equal(calls,0);
 const started=await adapter.taskStart({taskId:'legacy:discover',objective:'Test',legacy:{},confirm:true});assert.equal(started.runId,'S-002');assert.match(started.loopNext,/重複run/);
 const finished=await adapter.taskFinish({taskId:'legacy:discover',runId:'S-002',summary:'Result',legacy:{},confirm:true});assert.match(finished.loopNext,/親完了/);assert.equal(calls,2);
});