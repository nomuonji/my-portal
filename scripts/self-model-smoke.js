'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');
const {seedFromLegacy,cleanRecord,validateLinks,publicContext}=require('../functions/selfModelSchema');
const seed={schemaVersion:2,evidence:[{id:'E1',kind:'explicit',statement:'A described a preference',source:'synthetic owner message'}],axes:[{id:'A1',version:1,domain:'activity',type:'bipolar',definition:'Synthetic axis',anchors:['quiet','busy'],position:null,desired:'try both',evidence:['E1']}],trajectory:[{id:'TR1',source:'E1',stages:[{order:1,time:null,selfDescription:'Earlier'},{order:2,time:null,selfDescription:'Later'}]}],roleModels:[{id:'RM1',kind:'person',label:'Fictional maker',identityStatus:'unresolved',evidence:['E1'],admiredAspects:null}],hypotheses:[{id:'H1',statement:'Possible affinity',status:'tentative',evidence:['E1']}],tensions:[{id:'T1',question:'Which approach?',axes:['A1']}],unknowns:['What role?']};
test('migration retains evidence, axes, qualitative aspirations, trajectories, role references and unknowns without inventing zero positions',()=>{
 const rows=seedFromLegacy(seed),obs=rows.find(x=>x.kind==='observation');assert.equal(rows.length,8);assert.equal(obs.data.aspect,'aspiration');assert.equal(obs.data.value,'try both');assert.equal(rows.filter(x=>x.kind==='observation').length,1);assert.equal(rows.find(x=>x.kind==='role_model').data.admiredAspects,null);assert.equal(rows.find(x=>x.kind==='trajectory').data.stages[0].time,null);assert.deepEqual(rows.find(x=>x.kind==='tension').data.axes,['A1']);
 assert.throws(()=>seedFromLegacy({...seed,schemaVersion:999}),/MIGRATION_SCHEMA/);
 assert.throws(()=>seedFromLegacy({...seed,evidence:[]}),/REFERENCE/);
});
test('unknown and zero are distinct; numeric observations require scale and explicit provenance',()=>{
 const evidence=cleanRecord({id:'E1',kind:'evidence',data:{evidenceKind:'self_report',statement:'Zero on the scale',source:'synthetic owner'}});
 const axis=cleanRecord({id:'A1',kind:'axis',data:{label:'axis',definition:'definition',type:'bipolar',version:1,anchors:['low','high'],scale:{min:-1,max:1}}});
 const observation={id:'O1',kind:'observation',data:{axisId:'A1',axisVersion:1,aspect:'position',valueState:'numeric',value:0,evidenceRefs:['E1']}};
 assert.doesNotThrow(()=>validateLinks([evidence,axis,cleanRecord(observation)]));assert.equal(cleanRecord(observation).data.value,0);
 assert.throws(()=>cleanRecord({...observation,data:{...observation.data,valueState:'unknown'}}));
 assert.throws(()=>validateLinks([evidence,axis,cleanRecord({...observation,data:{...observation.data,axisVersion:2}})]),/AXIS_VERSION/);
 assert.throws(()=>validateLinks([{...evidence,data:{...evidence.data,evidenceKind:'agent_hypothesis'}},axis,cleanRecord(observation)]),/EXPLICIT_REQUIRED/);
});
test('generic context projection never returns private text, roles or decisions',()=>{
 const c={id:'life-direction-model',title:'SECRET',summary:'SECRET',purpose:'SECRET',decisions:'SECRET',currentState:'SECRET',nextActions:'SECRET',improvement:{secret:'SECRET'},status:'active',revision:3};
 const out=publicContext(c);assert.equal(out.id,c.id);assert.equal(out.revision,3);assert.ok(!JSON.stringify(out).includes('SECRET'));assert.equal(publicContext({...c,id:'other'}).title,'SECRET');
});
test('invalid record shape, references and duplicate IDs fail closed',()=>{
 assert.throws(()=>cleanRecord({id:'a/b',kind:'axis',data:{}}));
 const rows=seedFromLegacy(seed);assert.throws(()=>validateLinks([...rows,rows[0]]));assert.throws(()=>validateLinks(rows.filter(r=>r.id!=='E1')),/REFERENCE/);
});
