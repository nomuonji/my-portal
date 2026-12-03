const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
const records=new Map([['contexts/c',{title:'context',revision:1,currentState:'legacy origin',nextActions:'legacy next'}]]);
const clone=x=>JSON.parse(JSON.stringify(x));
function ref(path){return {id:path.split('/').at(-1),path,collection:n=>collection(path+'/'+n),get:async()=>({id:path.split('/').at(-1),exists:records.has(path),data:()=>clone(records.get(path))})};}
function collection(path,filters=[],order=null,cap=Infinity){return {doc:k=>ref(path+'/'+k),where:(k,o,v)=>collection(path,[...filters,[k,o,v]],order,cap),orderBy:(k,o)=>collection(path,filters,[k,o],cap),limit:n=>collection(path,filters,order,n),get:async()=>({docs:[...records].filter(([p,v])=>p.startsWith(path+'/')&&!p.slice(path.length+1).includes('/')&&filters.every(([k,o,x])=>o==='=='?v[k]===x:v[k]<x)).sort((a,b)=>order?(order[1]==='desc'?-1:1)*(a[1][order[0]]-b[1][order[0]]):0).slice(0,cap).map(([p,v])=>({data:()=>clone(v)}))})};}
const original=Module._load;Module._load=function(name,...args){if(name==='./documentDb')return {getDocumentDb:()=>({collection,runTransaction:async action=>{const writes=[];const result=await action({get:r=>r.get(),set:(r,v)=>writes.push([r.path,clone(v)])});for(const [k,v] of writes)records.set(k,v);return result;}})};return original.call(this,name,...args);};
const s=require('../functions/improvementStore');Module._load=original;
const base=()=>({contextId:'c',expectedRevision:records.get('contexts/c').revision,confirm:true});
const node=(id,parentId)=>({id,parentId,title:id,origin:'Standalone voice works, Pack loses control',goal:'Restore control',criteria:[{id:'quality',text:'Matched comparison with edit retention'}]});
test('problem lifecycle, repeated attempts, revision conflicts and projection',async()=>{
 await s.addProblem({...base(),problem:node('root')});await s.addProblem({...base(),problem:node('voice','root')});
 await assert.rejects(s.addProblem({...base(),problem:node('bad','missing')}),/not found/);
 await assert.rejects(s.addProblem({...base(),expectedRevision:1,problem:node('stale')}),/conflict/);
 await s.changeProblem({...base(),problemId:'voice',focus:true,status:'investigating',reason:'Compare same task'});
 assert.equal((await s.get({contextId:'c'})).position,null,'shadow never displaces old projection');
 await s.activate({...base(),reason:'verified pilot',migrationEvidence:['migration-test']});
 const p=(await s.get({contextId:'c'})).position;assert.equal(p.current,'voice');assert.match(p.problemOrigin,/Standalone/);
 const start={problemId:'voice',attemptId:'A1',operationKey:' Remove Consumer Model ',conditions:'v5 two topics',action:'remove model input',expectedEffect:'style improves',targetCriterionIds:['quality'],relevance:'Compare same style target with and without model input'};
 await s.startAttempt({...base(),...start});
 await assert.rejects(s.startAttempt({...base(),...start,attemptId:'A2'}),/already running/);
 await s.finishAttempt({...base(),attemptId:'A1',outcome:'ineffective',result:'0/2',evidenceRefs:['actual comparison']});
 await assert.rejects(s.finishAttempt({...base(),attemptId:'A1',outcome:'effective',result:'rewrite',evidenceRefs:['x']}),/already finished/);
 await assert.rejects(s.startAttempt({...base(),...start,attemptId:'A2',operationKey:'remove consumer model'}),/Repeated operation/);
 await s.startAttempt({...base(),...start,attemptId:'A2',retryReason:'new version tests regression',conditions:'v6'});
 assert.equal((await s.attempts({contextId:'c',problemId:'voice',limit:1})).items[0].previousAttemptId,'A1');
 assert.equal((await s.checkAction({contextId:'c',...start})).previousAttempt.id,'A2');
 await assert.rejects(s.checkAction({contextId:'c',...start,problemId:'root'}),/outside the active research section/);
 const page=await s.attempts({contextId:'c',limit:1});assert.equal((await s.attempts({contextId:'c',beforeSequence:page.nextBeforeSequence})).items[0].id,'A1');
 assert.equal((await s.get({contextId:'c'})).improvement.problems.find(x=>x.id==='voice').status,'investigating','attempt finish cannot resolve problem');
 await assert.rejects(s.changeProblem({...base(),problemId:'root',status:'resolved',reason:'child incomplete',evidence:[{criterionId:'quality',attemptId:'A1',refs:['x'],finding:'x'}]}),/finished effective attempt|Unresolved child/);
 await assert.rejects(s.changeProblem({...base(),problemId:'voice',status:'resolved',focus:false,reason:'no proof'}),/requires evidence/);
 await s.finishAttempt({...base(),attemptId:'A2',outcome:'effective',result:'actual matched comparison',evidenceRefs:['test']});
 await s.changeProblem({...base(),problemId:'voice',status:'resolved',focus:false,reason:'proof',evidence:[{criterionId:'quality',attemptId:'A2',refs:['A2'],finding:'verified'}]});
 await s.changeProblem({...base(),problemId:'voice',status:'reopened',focus:true,reason:'new regression'});
 assert.equal(records.get('contexts/c').currentState,'legacy origin');assert.equal(records.get('contexts/c').nextActions,'legacy next');
 assert.equal((await s.get({contextId:'c'})).position.problemStatus,'reopened');
});

test('migration preserves exact source, does not fabricate closure or pre-registration',async()=>{
 const legacy='## 目的階層と目次\n0. Creative goal\n1. Pack quality [未達]\n  1.1 Voice transfer [研究中]\n    (a) Input interference [研究中]\n  1.2 Topic selection [現在は保留]\n## 現在地カード\nactivePath = 0 > 1 > 1.1 > (a)\nsectionGoal：Standalone works, Pack loses control\nexitEvidence：Matched comparison after edit\nnext：Compare prior inputs\nboundary：Do not change gates';
 records.set('contexts/pilot',{revision:1,currentState:legacy,nextActions:'Latest action'});
 const pbase=()=>({contextId:'pilot',expectedRevision:records.get('contexts/pilot').revision,confirm:true});
 const p=await s.previewLegacy({contextId:'pilot'});
 assert.equal(p.sectionProblemId,'1.1');assert.equal(p.activeProblemId,'1.1.(a)');assert.equal(p.legacyNext,'Latest action');
 await assert.rejects(s.importLegacy({...pbase(),digest:'bad',nextAction:'x',reason:'migration'}),/source changed/);
 await s.importLegacy({...pbase(),digest:p.digest,nextAction:'Compare input only',reason:'verified outline',historicalAttempts:[{attemptId:'old1',operationKey:'remove input',conditions:'v5',action:'remove model',result:'0/2',outcome:'ineffective',evidenceRefs:['memory:old']}]});
 assert.equal((await s.attempts({contextId:'pilot'})).items[0].historical,true);
 await s.activate({...pbase(),reason:'verified',migrationEvidence:['proof']});
 const q=await s.get({contextId:'pilot'});assert.equal(q.position.problemOrigin,'Standalone works, Pack loses control');assert.equal(q.position.exit,'Matched comparison after edit');
 const check=await s.checkAction({contextId:'pilot',problemId:'1.1.(a)',operationKey:'remove input',conditions:'v5',targetCriterionIds:['legacy-exit'],relevance:'isolate input'});
 assert.equal(check.repeated,true);assert.equal(check.sameConditions,true);
 await assert.rejects(s.checkAction({contextId:'pilot',problemId:'1.2',operationKey:'topic',conditions:'v5',targetCriterionIds:['legacy-exit'],relevance:'different topic'}),/not actionable/);
 await s.rollbackActivation({...pbase(),reason:'test rollback'});
 assert.equal((await s.get({contextId:'pilot'})).position,null);assert.equal(records.get('contexts/pilot').currentState,legacy);
 assert.equal((await s.history({contextId:'pilot'})).items[0].kind,'activation_rollback');
});

test('canonical dojo link is read-only; stale source blocks migration activation',async()=>{
 const record=records.get('contexts/pilot');
 const pbase=()=>({contextId:'pilot',expectedRevision:records.get('contexts/pilot').revision,confirm:true});
 records.set('explorationBases/dojo',{id:'dojo',title:'Dojo',status:'active',revision:7,method:{bodyRef:{versionNumber:4}}});
 await s.link({...pbase(),problemId:'1.1',kind:'dojo',linkId:'dojo',reason:'reference existing release'});
 assert.equal((await s.linkedRecords({contextId:'pilot',problemId:'1.1.(a)'})).items[0].method.versionNumber,4);
 await assert.rejects(s.link({...pbase(),problemId:'1.1',kind:'dojo',linkId:'missing',reason:'bad'}),/not found/);
 records.set('contexts/pilot',{...records.get('contexts/pilot'),currentState:record.currentState+'\nConcurrent change'});
 await assert.rejects(s.activate({...pbase(),reason:'stale',migrationEvidence:['x']}),/Legacy state changed/);
});
