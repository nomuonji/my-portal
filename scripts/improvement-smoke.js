const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
const records=new Map([['contexts/c',{title:'context',revision:1,currentState:'legacy origin',nextActions:'legacy next'}]]);
const clone=x=>JSON.parse(JSON.stringify(x));
function ref(path){return {id:path.split('/').at(-1),path,collection:n=>collection(path+'/'+n),get:async()=>({id:path.split('/').at(-1),exists:records.has(path),data:()=>clone(records.get(path))})};}
function collection(path,filters=[],order=null,cap=Infinity){return {doc:k=>ref(path+'/'+k),where:(k,o,v)=>collection(path,[...filters,[k,o,v]],order,cap),orderBy:(k,o)=>collection(path,filters,[k,o],cap),limit:n=>collection(path,filters,order,n),get:async()=>({docs:[...records].filter(([p,v])=>p.startsWith(path+'/')&&!p.slice(path.length+1).includes('/')&&filters.every(([k,o,x])=>o==='=='?v[k]===x:v[k]<x)).sort((a,b)=>order?(order[1]==='desc'?-1:1)*(typeof a[1][order[0]]==='string'?a[1][order[0]].localeCompare(b[1][order[0]]):a[1][order[0]]-b[1][order[0]]):0).slice(0,cap).map(([p,v])=>({data:()=>clone(v)}))})};}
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
 const first=await s.finishAttempt({...base(),attemptId:'A1',outcome:'ineffective',result:'0/2',evidenceRefs:['actual comparison']});
 assert.equal(first.continuation.decision,'parent_unresolved_choose_next_operation');assert.equal(first.continuation.sectionId,'voice');assert.equal(first.continuation.unresolvedCriteria[0].id,'quality');assert.equal(first.continuation.recordedNextAction,null,'missing next hint must not imply completion');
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
 const effective=await s.finishAttempt({...base(),attemptId:'A2',outcome:'effective',result:'actual matched comparison',evidenceRefs:['test']});assert.equal(effective.continuation.decision,'parent_unresolved_choose_next_operation','positive operation still needs parent criterion resolution');
 const resolved=await s.changeProblem({...base(),problemId:'voice',status:'resolved',focus:false,reason:'proof',evidence:[{criterionId:'quality',attemptId:'A2',refs:['test'],finding:'verified'}]});assert.equal(resolved.continuation.decision,'section_resolved_check_requested_scope');assert.deepEqual(resolved.continuation.unresolvedCriteria,[]);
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
 const brief=await s.resume({contextId:'pilot'});assert.equal(brief.section.origin,'Standalone works, Pack loses control');assert.equal(brief.recentAttempts[0].outcome,'ineffective');assert.ok(brief.constraints.includes('Do not change gates'));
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

test('generic hypotheses and canonical human evidence are separate from problem resolution',async()=>{
 records.set('contexts/h',{revision:1,currentState:'legacy',nextActions:''});
 const hb=()=>({contextId:'h',expectedRevision:records.get('contexts/h').revision,confirm:true});
 await s.addProblem({...hb(),problem:{...node('voice'),criteria:[{id:'quality',text:'Actual owner acceptance',requiresHuman:true}]}});
 await s.changeProblem({...hb(),problemId:'voice',focus:true,status:'investigating',reason:'test'});
 await s.link({...hb(),problemId:'voice',kind:'dojo',linkId:'dojo',reason:'canonical ratings'});
 await s.activate({...hb(),reason:'verified',migrationEvidence:['test']});
 await s.addHypothesis({...hb(),problemId:'voice',hypothesis:{id:'H1',claim:'Voice is lost at edit',mechanism:'Edit rewrite',prediction:'Edit off preserves voice',falsifier:'Same quality after edit'}});
 await assert.rejects(s.changeHypothesis({...hb(),hypothesisId:'H1',status:'supported',reason:'guess'}),/requires finished attempts/);
 const attempt={problemId:'voice',attemptId:'a1',operationKey:'edit contrast',conditions:'same model',action:'compare edit on/off',expectedEffect:'voice retained',targetCriterionIds:['quality'],relevance:'owner evaluates final drafts',hypothesisRef:'local:H1'};
 await s.startAttempt({...hb(),...attempt});
 await s.finishAttempt({...hb(),attemptId:'a1',outcome:'effective',result:'comparison successful',evidenceRefs:['dojo-trial:dojo:T-1','comparison']});
 await s.changeHypothesis({...hb(),hypothesisId:'H1',status:'supported',attemptIds:['a1'],reason:'comparison evidence'});
 const resolve=()=>s.changeProblem({...hb(),problemId:'voice',status:'resolved',focus:false,reason:'verified',evidence:[{criterionId:'quality',attemptId:'a1',refs:['dojo-trial:dojo:T-1'],finding:'owner accepted'}]});
 await assert.rejects(resolve(),/No actual passing user rating/);
 records.set('explorationBaseTrials/dojo__T-1',{baseId:'dojo',id:'T-1',status:'rated',verdict:'pass',userWords:'accepted',ratedAt:'2026-01-01',version:4});
 await resolve();assert.equal((await s.resolutionCheck({contextId:'h',problemId:'voice'})).verified,true);
 records.set('explorationBaseTrials/dojo__T-1',{baseId:'dojo',id:'T-1',status:'rated',verdict:'fail',userWords:'correction',ratedAt:'2026-01-02',version:4});
 assert.equal((await s.resolutionCheck({contextId:'h',problemId:'voice'})).verified,false);
 await s.changeProblem({...hb(),problemId:'voice',status:'reopened',focus:true,reason:'corrected rating'});
 assert.equal((await s.get({contextId:'h'})).position.problemStatus,'reopened');
});

test('subproblem evidence closes leaf without abandoning parent contract, and post-activation writes block rollback',async()=>{
 records.set('contexts/leaf',{revision:1,currentState:'legacy',nextActions:''});
 const b=()=>({contextId:'leaf',expectedRevision:records.get('contexts/leaf').revision,confirm:true});
 await s.addProblem({...b(),problem:node('parent')});
 await s.addProblem({...b(),problem:{...node('child','parent'),criteria:[{id:'input',text:'Verify input transfer'}]}});
 await s.changeProblem({...b(),problemId:'child',focus:true,sectionProblemId:'parent',reason:'Keep parent contract'});
 await s.activate({...b(),reason:'reviewed',migrationEvidence:['test']});
 await s.addProblem({...b(),problem:node('sibling','parent')});
 await assert.rejects(s.rollbackActivation({...b(),reason:'would hide new problem'}),/subsequent structured writes/);
 await s.startAttempt({...b(),problemId:'child',attemptId:'leaf1',operationKey:'trace input',conditions:'same data',action:'check transfer',expectedEffect:'input transferred',targetCriterionIds:['quality'],localCriterionIds:['input'],relevance:'input transfer is prerequisite'});
 await s.finishAttempt({...b(),attemptId:'leaf1',outcome:'effective',result:'transfer verified',evidenceRefs:['trace']});
 await s.changeProblem({...b(),problemId:'child',status:'resolved',focus:false,reason:'input evidence',evidence:[{criterionId:'input',attemptId:'leaf1',refs:['trace'],finding:'transfer verified'}]});
 await s.changeProblem({...b(),problemId:'sibling',focus:true,sectionProblemId:'parent',reason:'next part of same problem'});
 const r=await s.resume({contextId:'leaf'});assert.equal(r.section.id,'parent');assert.equal(r.section.status,'open');assert.equal(r.recentAttempts[0].id,'leaf1');
});

test('graph constraints, competing hypotheses, and stable parent contract after focus clear',async()=>{
 const g=require('../functions/improvementGraph');
 records.set('contexts/graph',{revision:1,currentState:'legacy',nextActions:''});
 const b=()=>({contextId:'graph',expectedRevision:records.get('contexts/graph').revision,confirm:true});
 await s.addProblem({...b(),problem:node('root')});await s.addProblem({...b(),problem:node('a','root')});await s.addProblem({...b(),problem:node('b','root')});
 await s.addProblem({...b(),problem:node('other')});
 await s.changeProblem({...b(),problemId:'a',sectionProblemId:'root',focus:true,reason:'test'});
 await s.activate({...b(),reason:'checked',migrationEvidence:['proof']});
 await g.relation({...b(),sourceId:'a',targetId:'b',relation:'depends_on',reason:'b before a'});
 await assert.rejects(g.relation({...b(),sourceId:'b',targetId:'a',relation:'depends_on',reason:'cycle'}),/cycle/);
 await assert.rejects(g.relation({...b(),sourceId:'root',targetId:'b',relation:'depends_on',reason:'redundant'}),/own descendant/);
 await assert.rejects(s.checkAction({contextId:'graph',problemId:'a',operationKey:'test',conditions:'fixed',targetCriterionIds:['quality'],relevance:'test'}),/prerequisite/);
 const plan=await g.plan({contextId:'graph'});assert.equal(plan.blockedCandidates[0].id,'a');assert.ok(plan.candidates.some(p=>p.id==='b'));assert.equal(plan.prerequisites[0].id,'b');
 await s.changeProblem({...b(),problemId:'a',focus:false,reason:'switch operation'});
 assert.equal((await s.resume({contextId:'graph'})).section.id,'root');
 await g.restructure({...b(),moves:[{problemId:'other',parentId:'b'}],reason:'split into existing branch'});
 await assert.rejects(g.restructure({...b(),moves:[{problemId:'b',parentId:'other'}],reason:'cycle'}),/cycle/);
 for(const id of ['h1','h2','h3'])await s.addHypothesis({...b(),problemId:'b',hypothesis:{id,claim:id,mechanism:'mechanism',prediction:'prediction',falsifier:'falsifier'}});
 await g.hypothesisRelation({...b(),sourceId:'h1',targetId:'h2',relation:'contradicts',reason:'These predict opposite controlled effects'});
 await g.hypothesisRelation({...b(),sourceId:'h1',targetId:'h2',relation:'derives_from',reason:'Second hypothesis refines the first claim'});
 await g.hypothesisRelation({...b(),sourceId:'h2',targetId:'h3',relation:'derives_from',reason:'Third hypothesis refines the second claim'});
 await assert.rejects(g.hypothesisRelation({...b(),sourceId:'h3',targetId:'h1',relation:'derives_from',reason:'Circular relationship is invalid'}),/cycle/);
});
test('legacy review delivery must not be mistaken for owner approval',()=>{
 const p=require('../functions/improvementMigration').preview({revision:1,currentState:'## 目的階層と目次\n0. root\n1. section\n## 現在地カード\nactivePath = 0 > 1\nsectionGoal：Restore voice\nexitEvidence：本人指示。①対照比較。②独立生成。③編集保持。④改善稿の原文を本人評価に接続。本人採否なしに本人合格を主張しない。'});
 const q=p.problems.find(x=>x.id==='1');assert.equal(q.criteria.length,4);assert.equal(q.criteria.map(c=>c.text).join(''),q.legacyExitContract);assert.ok(q.criteria.every(c=>!c.requiresHuman));
});

test('linked dojo inventory reads existing canonical records and does not create local duplicates',async()=>{
 const g=require('../functions/improvementGraph');
 records.set('explorationBaseItems/dojo__H-001',{baseId:'dojo',id:'H-001',kind:'hypothesis',title:'old hypothesis',statement:'original claim',status:'open',stage:'observed'});
 records.set('explorationBaseItems/dojo__H-002',{baseId:'dojo',id:'H-002',kind:'hypothesis',title:'rejected hypothesis',status:'rejected'});
 records.set('explorationBaseItems/other__H-009',{baseId:'other',id:'H-009',kind:'hypothesis',title:'unlinked'});
 const r=await g.inventory({contextId:'h',problemId:'voice',kind:'hypotheses',limit:1});
 assert.equal(r.sources[0].items[0].reference,'dojo-hypothesis:dojo:H-002');assert.equal(r.sources[0].nextBeforeId,'H-002');
 const next=await g.inventory({contextId:'h',problemId:'voice',kind:'hypotheses',beforeId:'H-002'});
 assert.equal(next.sources[0].items[0].statement,'original claim');assert.equal(next.sources[0].items.length,1);
 assert.equal((await s.hypotheses({contextId:'h'})).items.length,1);
});

test('merge/split preserves old criteria and does not falsely satisfy parent',async()=>{
 const g=require('../functions/improvementGraph');
 records.set('contexts/split',{revision:1,currentState:'legacy',nextActions:''});
 const b=()=>({contextId:'split',expectedRevision:records.get('contexts/split').revision,confirm:true});
 await s.addProblem({...b(),problem:node('parent')});
 for(const id of ['old','new1','new2'])await s.addProblem({...b(),problem:node(id,'parent')});
 await s.changeProblem({...b(),problemId:'new1',sectionProblemId:'parent',focus:true,reason:'reviewed replacement'});
 await s.activate({...b(),reason:'reviewed',migrationEvidence:['test']});
 await g.restructure({...b(),moves:[],supersessions:[{problemId:'old',replacementIds:['new1','new2'],evidenceRefs:['review'],reason:'separate two causes'}],reason:'split old broad problem'});
 const r=await s.get({contextId:'split'}),old=r.improvement.problems.find(p=>p.id==='old');
 assert.equal(old.status,'superseded');assert.equal(old.criteria[0].id,'quality');assert.equal(g.childSatisfied(r.improvement,old),false);
 await assert.rejects(s.changeProblem({...b(),problemId:'old',status:'resolved',reason:'fake closure'}),/historical/);
 assert.equal((await g.plan({contextId:'split'})).candidates.some(p=>p.id==='old'),false);
});

test('federation includes unlinked dojo without a Context or copied H/R/T records',async()=>{
 const g=require('../functions/improvementGraph'),catalog=require('../functions/improvementCatalog');
 records.set('explorationBases/other',{id:'other',revision:4,method:{bodyRef:{versionNumber:6}}});
 const before=records.size,r=await g.inventory({baseId:'other',kind:'hypotheses',limit:2});
 assert.equal(r.sources[0].items[0].reference,'dojo-hypothesis:other:H-009');
 await assert.rejects(g.inventory({contextId:'h',problemId:'voice',baseId:'other'}),/not linked/);
 const c=catalog.project([{id:'h',title:'linked',status:'active',improvement:records.get('contexts/h').improvement}],[{id:'dojo',status:'active',outcome:{statement:'owner criterion'}},{id:'other',status:'active',outcome:{statement:'other criterion'}}]);
 assert.equal(c.counts.activeDojo,2);assert.equal(c.counts.linkedActive,1);assert.equal(c.counts.adapterActive,1);
 assert.equal(c.dojos[1].outcome.statement,'other criterion');assert.equal(records.size,before);
});
test('cross-context dependency blocks work, rejects inherited cycles, and guards regression atomically',async()=>{
 const cross=require('../functions/improvementCrossGraph');
 for(const id of ['cross-a','cross-b']){
  records.set('contexts/'+id,{revision:1,currentState:'legacy',nextActions:''});
  const b=()=>({contextId:id,expectedRevision:records.get('contexts/'+id).revision,confirm:true});
  await s.addProblem({...b(),problem:node('root')});
  await s.addProblem({...b(),problem:node('leaf','root')});
  await s.changeProblem({...b(),problemId:'leaf',sectionProblemId:'root',focus:true,reason:'test'});
  await s.activate({...b(),reason:'test',migrationEvidence:['test']});
 }
 const a=()=>({contextId:'cross-a',expectedRevision:records.get('contexts/cross-a').revision,confirm:true});
 const b=()=>({contextId:'cross-b',expectedRevision:records.get('contexts/cross-b').revision,confirm:true});
 const e=()=>({sourceContextId:'cross-a',sourceProblemId:'root',targetContextId:'cross-b',targetProblemId:'leaf',relation:'depends_on',reason:'actual prerequisite',confirm:true,expectedGraphRevision:0,expectedSourceRevision:a().expectedRevision,expectedTargetRevision:b().expectedRevision});
 await cross.relation(e());
 const plan=await require('../functions/improvementGraph').plan({contextId:'cross-a'});
 assert.equal(plan.blockedCandidates.length,2);assert.equal(plan.prerequisites[0].contextId,'cross-b');
 const attempt={problemId:'leaf',attemptId:'a1',operationKey:'measure',conditions:'fixed',action:'verify',expectedEffect:'evidence',targetCriterionIds:['quality'],localCriterionIds:['quality'],relevance:'root evidence'};
 await assert.rejects(s.startAttempt({...a(),...attempt}),/cross-context prerequisite/);
 await assert.rejects(cross.relation({...e(),sourceContextId:'cross-b',sourceProblemId:'leaf',targetContextId:'cross-a',targetProblemId:'leaf',expectedGraphRevision:1}),/cycle/);
 assert.equal((await cross.get({})).revision,1);
 await s.startAttempt({...b(),...attempt});await s.finishAttempt({...b(),attemptId:'a1',outcome:'effective',result:'verified',evidenceRefs:['proof']});
 await s.changeProblem({...b(),problemId:'leaf',status:'resolved',focus:false,reason:'verified',evidence:[{criterionId:'quality',attemptId:'a1',refs:['proof'],finding:'verified'}]});
 await s.startAttempt({...a(),...attempt});await s.finishAttempt({...a(),attemptId:'a1',outcome:'effective',result:'verified',evidenceRefs:['proof']});
 await s.changeProblem({...a(),problemId:'leaf',status:'resolved',focus:false,reason:'verified',evidence:[{criterionId:'quality',attemptId:'a1',refs:['proof'],finding:'verified'}]});
 await assert.rejects(s.changeProblem({...b(),problemId:'leaf',status:'reopened',reason:'regression'}),/reopen dependent first/);
 assert.equal((await s.get({contextId:'cross-b'})).improvement.problems.find(p=>p.id==='leaf').status,'resolved');
 await s.changeProblem({...a(),problemId:'leaf',status:'reopened',reason:'regression'});
 await s.changeProblem({...b(),problemId:'leaf',status:'reopened',reason:'regression'});
 await cross.relation({...e(),expectedGraphRevision:1,remove:true,reason:'prerequisite no longer applicable'});
 assert.equal((await cross.get({})).edges.length,0);assert.equal((await cross.history({})).items.length,2);
});

test('native attempt assessment is distinct from native run and cannot be forged or finished through generic finish',async()=>{
 const g=require('../functions/improvementCrossGraph');
 records.set('contexts/native',{revision:1,status:'active',currentState:'',nextActions:''});
 const b=()=>({contextId:'native',expectedRevision:records.get('contexts/native').revision,confirm:true});
 await s.addProblem({...b(),problem:node('p')});
 await s.link({...b(),problemId:'p',kind:'dojo',linkId:'dojo',reason:'actual native link'});
 await s.changeProblem({...b(),problemId:'p',focus:true,reason:'test'});await s.activate({...b(),reason:'test',migrationEvidence:['test']});
 const run={id:'R-100',baseId:'dojo',status:'open',objective:'native controlled test'};
 await s.db().runTransaction(async tx=>{run.improvementBinding=await s.bindNativeRun(tx,s.db(),run,{contextId:'native',expectedRevision:b().expectedRevision,problemId:'p',operationKey:'native test',conditions:'fixed',targetCriterionIds:['quality'],relevance:'test',expectedEffect:'quality evidence'});tx.set(s.db().collection('explorationBaseRuns').doc('dojo__R-100'),run);});
 const aId=run.improvementBinding.attemptId;
 await assert.rejects(s.finishAttempt({...b(),attemptId:aId,outcome:'effective',result:'fake',evidenceRefs:['fake']}),/Finish the canonical/);
 const assessment={attemptId:aId,outcome:'effective',result:'observed effect',evidenceRefs:['dojo-run:dojo:R-100']};
 await assert.rejects(s.assessNative({...b(),...assessment}),/must finish/);
 records.set('explorationBaseRuns/dojo__R-100',{...run,status:'finished',summary:'real run evidence',verdicts:[{result:'inconclusive'}]});
 await assert.rejects(s.assessNative({...b(),...assessment,evidenceRefs:['dojo-run:dojo:R-100','dojo-trial:dojo:T-1']}),/belong to the bound run/);
 const assessed=await s.assessNative({...b(),...assessment});assert.equal(assessed.continuation.decision,'parent_unresolved_choose_next_operation');assert.equal(assessed.continuation.sectionId,'p');
 assert.equal((await s.attempts({contextId:'native',attemptId:aId})).item.outcome,'effective');
 assert.equal(records.get('explorationBaseRuns/dojo__R-100').verdicts[0].result,'inconclusive');
 await assert.rejects(s.assessNative({...b(),...assessment}),/already recorded/);
});

test('proportional research guidance preserves routine work and challenges stalled research',()=>{
 const r=require('../functions/improvementResearch');
 assert.equal(r.guidance([],[],[]).level,'direct');
 const a=(id,outcome)=>({id,status:'finished',outcome});
 assert.equal(r.guidance([a('a','effective'),a('b','ineffective')]).level,'direct');
 assert.equal(r.guidance([a('a','inconclusive'),a('b','partial'),a('c','ineffective')]).level,'compare');
 assert.equal(r.guidance([a('a','inconclusive'),a('b','ineffective'),a('c','ineffective')]).level,'diagnostic');
 assert.equal(r.guidance([], [{id:'h1',status:'proposed'},{id:'h2',status:'proposed'}],[{sourceId:'h1',targetId:'h2',relation:'contradicts'}]).level,'compare');
 assert.equal(r.guidance([{status:'running'},{status:'finished',outcome:'abandoned'}]).recentNonEffective,0);
});
test('preregistered comparison cannot manufacture success from missing or reused arms',async()=>{
 records.set('contexts/research',{revision:1,currentState:'legacy',nextActions:''});
 const b=()=>({contextId:'research',expectedRevision:records.get('contexts/research').revision,confirm:true});
 await s.addProblem({...b(),problem:node('p')});await s.changeProblem({...b(),problemId:'p',focus:true,reason:'actual comparison'});await s.activate({...b(),reason:'verified',migrationEvidence:['test']});
 await s.addHypothesis({...b(),problemId:'p',hypothesis:{id:'h',claim:'interference',mechanism:'conflict',prediction:'higher quality',falsifier:'no difference'}});
 const start={problemId:'p',attemptId:'r1',operationKey:'compare two causes',conditions:'fixed model',action:'remove interference',expectedEffect:'higher quality',targetCriterionIds:['quality'],hypothesisRef:'local:h',relevance:'identify cause',researchDesign:{mode:'compare',measurement:'blind quality comparison',falsifier:'same quality',alternatives:['baseline weakness'],manipulation:'one instruction removed',fixedConditions:'model, tasks and evaluator fixed',caseKeys:['a','b']}};
 await assert.rejects(s.startAttempt({...b(),...start,researchDesign:{...start.researchDesign,caseKeys:['a','a']}}),/duplicates/);
 await s.startAttempt({...b(),...start});
 const obs={verdict:'supported',counterevidence:'none observed in these cases',limitations:'only two cases',cases:[{caseKey:'a',controlRef:'a-control',treatmentRef:'a-treatment',difference:'better',observation:'better result'}]};
 const finish={attemptId:'r1',outcome:'effective',result:'comparison result',evidenceRefs:['a-control','a-treatment','b-control','b-treatment']};
 await assert.rejects(s.finishAttempt({...b(),...finish}),/observation/);
 await assert.rejects(s.finishAttempt({...b(),...finish,researchObservation:obs}),/Incomplete/);
 await assert.rejects(s.finishAttempt({...b(),...finish,researchObservation:{...obs,cases:[...obs.cases,{...obs.cases[0],caseKey:'b'}]}}),/distinct/);
 const good={...obs,cases:[...obs.cases,{caseKey:'b',controlRef:'b-control',treatmentRef:'b-treatment',difference:'better',observation:'second case better'}]};
 await s.finishAttempt({...b(),...finish,researchObservation:good});
 const a=(await s.attempts({contextId:'research',attemptId:'r1'})).item;
 assert.equal(a.researchObservation.coverage.complete,true);assert.deepEqual(a.researchDesign.caseKeys,['a','b']);
 assert.equal((await s.resume({contextId:'research'})).recentAttempts[0].researchObservation.verdict,'supported');
 await s.changeHypothesis({...b(),hypothesisId:'h',status:'supported',attemptIds:['r1'],reason:'observed'});
 assert.notEqual((await s.get({contextId:'research'})).improvement.problems[0].status,'resolved');
 const r=require('../functions/improvementResearch');
 assert.throws(()=>r.observe(a.researchDesign,{...good,cases:[good.cases[0],{...good.cases[1],difference:'worse'}]},finish.evidenceRefs,'effective'),/regressing/);
 assert.throws(()=>r.observe(null,good,finish.evidenceRefs,'effective'),/preregistered/);
 const diagnostic=r.design({...start.researchDesign,objective:'discrimination'});
 const negative={...good,verdict:'contradicted',cases:good.cases.map(c=>({...c,difference:'same'}))};
 assert.equal(r.observe(diagnostic,negative,finish.evidenceRefs,'effective').verdict,'contradicted');
 assert.throws(()=>r.observe(diagnostic,{...negative,verdict:'inconclusive'},finish.evidenceRefs,'effective'),/Inconclusive/);
 assert.throws(()=>r.observe(a.researchDesign,negative,finish.evidenceRefs,'effective'),/Non-improving/);
});

test('inline purpose outline preserves the real legacy contract, paused branch and next action',async()=>{
 const legacy='## 最新の目的階層（本人訂正・2026-12-02）\n0. 経済的自由・実利益（未達）\n1. 半オート錬金（未達）\n1.1 アフィリエイト収益（未達）\n1.1.1 売れる商材と集客コンテンツの発見・実証（進行中）\n(a) 市場で実際に売れた商材と購買動機の探索 ← いまここ\n(b) 同一購買市場の集客原典\n1.1.2 成果承認・入金・純利益（未達）\n1.2 その他の利確経路（保留）\n\nactivePath = 0 > 1 > 1.1 > 1.1.1 > (a)\nsectionGoal：外部の事実から学び、自分の実際の成果で検証する。\nexitEvidence：自分の成果、独立した再現。商品承認と自分の成約を混同しない。\nevidence：A8 1037クリック0成果\nnext：購入者・購買契機を照合\nparked：旧CSV分析を前提条件にしない。\n既存履歴：実績ゼロ';
 records.set('contexts/inline',{revision:9,currentState:legacy,nextActions:'独立編集審査・正規リンク条件を確認'});
 const b=()=>({contextId:'inline',expectedRevision:records.get('contexts/inline').revision,confirm:true});
 const p=await s.previewLegacy({contextId:'inline'});assert.equal(p.activeProblemId,'1.1.1.(a)');assert.equal(p.sectionProblemId,'1.1.1');assert.equal(p.problems.find(p=>p.id==='1.2').status,'parked');assert.equal(p.problems.find(n=>n.id===p.activeProblemId).title,'市場で実際に売れた商材と購買動機の探索');
 assert.equal(p.problems.find(n=>n.id===p.sectionProblemId).criteria[0].text,'自分の成果、独立した再現。商品承認と自分の成約を混同しない。');
 await s.importLegacy({...b(),digest:p.digest,nextAction:p.legacyNext,reason:'preserve real contract',historicalAttempts:[{attemptId:'old-a8',operationKey:'old traffic approach',conditions:'A8',action:'acquire clicks',result:'1037 clicks, no conversions',outcome:'ineffective',evidenceRefs:['legacy-context-revision:9']}]});
 await s.activate({...b(),reason:'verified',migrationEvidence:['legacy-context-revision:9']});
 const resume=await s.resume({contextId:'inline'});assert.equal(resume.current.id,'1.1.1.(a)');assert.ok(resume.constraints.includes('旧保留事項：旧CSV分析を前提条件にしない。'));assert.equal(resume.recentAttempts[0].historical,true);assert.equal(records.get('contexts/inline').currentState,legacy);
 assert.throws(()=>require('../functions/improvementMigration').preview({revision:9,currentState:legacy+'\nactivePath = 0'}),/ambiguous/);
 assert.throws(()=>require('../functions/improvementMigration').preview({revision:9,currentState:legacy.replace('1.1.1 > (a)','1.1.1 > (b)').replace('(b) 同一購買市場の集客原典','(b) 同一購買市場の集客原典（保留）')}),/parked/);
});
test('negative diagnosis does not reset lack of improvement; old failures do not force research forever',()=>{
 const r=require('../functions/improvementResearch'),a=(id,outcome)=>({id,status:'finished',outcome});
 const old=[a('a','ineffective'),a('b','inconclusive'),a('c','ineffective')];
 assert.equal(r.guidance([a('new','effective'),...old]).level,'direct');
 const g=r.guidance([{...a('diag','effective'),researchDesign:{objective:'discrimination'}},...old]);
 assert.equal(g.level,'diagnostic');assert.equal(g.recentNonEffective,3);assert.equal(g.recentDiagnosticSuccess,1);
 assert.deepEqual(g.failureRefs,['a','c']);
 assert.equal(r.guidance([{id:'native',status:'finished',outcome:null}]).unassessedAttempts,1);
});

test('real-work regression: partial progress across distinct stages is not stagnation',()=>{
 const r=require('../functions/improvementResearch');
 const a=(id,outcome,problemId,operationKey)=>({id,status:'finished',outcome,problemId,operationKey});
 const hypotheses=[{id:'match',status:'proposed'},{id:'no-purchase',status:'proposed'}],relations=[{sourceId:'match',targetId:'no-purchase',relation:'contradicts'}];
 const alchemy=[a('skitch','partial','a','skitch'),a('puzzle','partial','c','prototype'),a('content','partial','b','research'),a('tv','partial','a','tv'),a('ranking','partial','a','ranking'),a('a8','ineffective','d','old traffic')];
 const g=r.guidance(alchemy,hypotheses,relations);assert.equal(g.recentNonEffective,6);assert.equal(g.negativeObservations,1);assert.equal(g.repeatObservations,0);assert.equal(g.level,'compare');
 assert.equal(r.guidance(alchemy).level,'direct');
 const same=[a('new','partial','a','skitch'),a('again','partial','a','skitch'),a('old','partial','a','skitch')];assert.equal(r.guidance(same).level,'diagnostic');
 const voice=[a('v34','inconclusive','c','hand'),a('compose','ineffective','c','compose'),a('consumer','ineffective','c','consumer'),a('edit','partial','d','edit')];assert.equal(r.guidance(voice).level,'diagnostic');
});

test('operation on a child retains the parent contract and next-action hint',async()=>{
 records.set('contexts/continuation',{revision:1,currentState:'',nextActions:''});
 const b=()=>({contextId:'continuation',expectedRevision:records.get('contexts/continuation').revision,confirm:true});
 await s.addProblem({...b(),problem:node('parent')});await s.addProblem({...b(),problem:{...node('child','parent'),nextAction:'compare actual artifacts'}});
 await s.changeProblem({...b(),problemId:'child',sectionProblemId:'parent',focus:true,reason:'parent contract'});
 await s.activate({...b(),reason:'verified',migrationEvidence:['test']});
 await s.startAttempt({...b(),problemId:'child',attemptId:'probe',operationKey:'probe',conditions:'same task',action:'compare',expectedEffect:'effect',targetCriterionIds:['quality'],localCriterionIds:['quality'],relevance:'test parent'});
 const result=await s.finishAttempt({...b(),attemptId:'probe',outcome:'effective',result:'child effect',evidenceRefs:['artifact']});
 assert.equal(result.continuation.sectionId,'parent');assert.equal(result.continuation.recordedNextAction,'compare actual artifacts');assert.equal(result.continuation.currentProblemId,'child');
 const child=await s.changeProblem({...b(),problemId:'child',status:'resolved',focus:false,reason:'child proof',evidence:[{criterionId:'quality',attemptId:'probe',refs:['artifact'],finding:'child evidence'}]});
 assert.equal(child.continuation.sectionId,'parent');assert.equal(child.continuation.decision,'parent_unresolved_choose_next_operation');assert.equal(child.continuation.unresolvedCriteria.length,1);assert.equal(child.continuation.currentProblemId,null);
 assert.equal(records.get('contexts/continuation').improvement.problems.find(p=>p.id==='parent').status,'open');
});

test('reworded failed intervention is surfaced at check and cannot silently start by local or native path',async()=>{
 records.set('contexts/entropy-regression',{revision:1,status:'active',currentState:'',nextActions:''});
 const b=()=>({contextId:'entropy-regression',expectedRevision:records.get('contexts/entropy-regression').revision,confirm:true});
 await s.addProblem({...b(),problem:node('voice')});
 await s.link({...b(),problemId:'voice',kind:'dojo',linkId:'dojo',reason:'actual native link'});
 await s.changeProblem({...b(),problemId:'voice',focus:true,reason:'test'});
 await s.activate({...b(),reason:'verified',migrationEvidence:['test']});
 const conditions='ss-05 codespace、gpt-6-luna、voice40固定。第2回の同一2題・同一参照資料・既存原稿あり出力を対照とし、弱い原稿の表層を含まない事実カード入力を試す。既存承認版・pack・公開権限は変更しない。';
 const input={problemId:'voice',targetCriterionIds:['quality'],conditions,operationKey:'remove weak draft surface while retaining concrete scenario and insight, compare exact voice40',action:'compare fact cards with existing draft',expectedEffect:'quality improves',relevance:'same style target'};
 await s.startAttempt({...b(),...input,attemptId:'prior'});
 await s.finishAttempt({...b(),attemptId:'prior',outcome:'ineffective',result:'0/2',evidenceRefs:['comparison']});
 const paraphrase={...input,operationKey:'平板な原稿を渡さず意味と具体的状況だけをカード化しVoice40で独立生成する'};
 const check=await s.checkAction({...b(),...paraphrase});
 assert.equal(check.repeated,false,'same conditions are a candidate, not proven semantic identity');
 assert.equal(check.requiresRetryReason,true);
 assert.equal(check.conditionOverlapCandidates[0].id,'prior');
 assert.equal(check.conditionOverlapCandidates[0].outcome,'ineffective');
 const rev=b().expectedRevision;
 await assert.rejects(s.startAttempt({...b(),...paraphrase,attemptId:'new'}),/Potential repeated operation.*prior/);
 assert.equal(b().expectedRevision,rev);
 assert.ok(!records.has('contexts/entropy-regression/improvementAttempts/new'));
 const run={id:'R-entropy',baseId:'dojo',status:'open',objective:'native comparison'};
 const binding={...b(),...paraphrase};
 await assert.rejects(s.db().runTransaction(tx=>s.bindNativeRun(tx,s.db(),run,binding)),/Potential repeated operation.*prior/);
 assert.equal(b().expectedRevision,rev);
 const distinct=await s.startAttempt({...b(),...paraphrase,attemptId:'new',retryReason:'Different intervention: vary the editing objective while keeping comparison controls fixed'});
 assert.equal(distinct.attempt.status,'running');
 const changed=await s.checkAction({...b(),...paraphrase,operationKey:'a different design',conditions:conditions+' 独立した別題材を使用'});
 assert.equal(changed.requiresRetryReason,false);
});
