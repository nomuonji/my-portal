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

test('fixed release migration proof binds operation and offset and rejects expired, unsigned or arbitrary target requests',()=>{
 const {makeProof,verifyProof}=require('../functions/explorationLegacyRelease');
 const env=n=>n==='AGENT_IDEAS_MCP_SIGNING_KEY'?'test-only-existing-signing-key-12345678901234567890':undefined;
 const now=Date.now(),b=makeProof(env,{action:'batch',offset:10,sourceHash:'a'.repeat(64)},now);
 assert.equal(verifyProof(env,b,now),true);
 for(const x of [{...b,offset:20},{...b,action:'finalize',offset:0},{...b,sourceHash:'b'.repeat(64)},{...b,contextId:'other'},{...b,signature:'0'.repeat(64)},{}])assert.equal(verifyProof(env,x,now),false);
 assert.equal(verifyProof(env,b,now+120001),false);
 assert.throws(()=>makeProof(env,{action:'batch',offset:11,sourceHash:'a'.repeat(64)},now),/INVALID/);
});
test('release readback rejects missing data, altered payload hash and altered field even if a score was copied',()=>{
 const {verifyRow}=require('../functions/explorationLegacyRelease'),{createHash}=require('node:crypto');
 const row={kind:'candidate',overall:{submit:.7,reject:.2},conditions:[{id:'AL-01',met:.3,notMet:.5}],model:null,conditionRevision:null};
 const h=createHash('sha256').update(JSON.stringify(row)).digest('hex'),snap=v=>({exists:true,data:()=>v}),c=snap({kind:'candidate'});
 assert.deepEqual(verifyRow(row,c,snap({...row,payloadHash:h})),{conditionCount:1,unknownModel:1,unknownRevision:1});
 assert.throws(()=>verifyRow(row,c,{exists:false}),/UNVERIFIED/);
 assert.throws(()=>verifyRow(row,c,snap({...row,payloadHash:'x'})),/UNVERIFIED/);
 assert.throws(()=>verifyRow(row,c,snap({...row,overall:{submit:.1,reject:.2},payloadHash:h})),/UNVERIFIED/);
});
