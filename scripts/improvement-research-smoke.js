'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {guidance}=require('../functions/improvementResearch');
const attempt=(i,outcome,verdict,objective)=>({id:'case-'+i,status:'finished',problemId:'p',operationKey:'operation-'+i,outcome,researchDesign:{mode:objective?'compare':'observe',objective},researchObservation:verdict?{verdict}:null});
test('explicit falsifications in partial outcomes trigger diagnosis, not nominal progress',()=>{
 // Anonymized shape of an observed six-attempt window, with distinct operations.
 const rows=[attempt(1,'partial','inconclusive'),attempt(2,'partial','contradicted'),attempt(3,'partial','contradicted'),attempt(4,'partial','inconclusive'),attempt(5,'inconclusive','inconclusive'),attempt(6,'ineffective','contradicted')];
 const g=guidance(rows);
 assert.equal(g.level,'diagnostic');assert.equal(g.negativeObservations,4);
 assert.deepEqual(g.failureRefs,['case-2','case-3','case-6']);assert.equal(g.repeatObservations,0);
});
test('distinct ordinary partial steps and missing verdicts are not falsifications',()=>{
 const g=guidance([attempt(1,'partial','supported'),attempt(2,'partial','inconclusive'),attempt(3,'partial',null)]);
 assert.equal(g.level,'direct');assert.equal(g.negativeObservations,0);assert.deepEqual(g.failureRefs,[]);
});
test('effective causal diagnosis does not reset unresolved method failures',()=>{
 const g=guidance([attempt(1,'effective','contradicted','discrimination'),attempt(2,'partial','contradicted'),attempt(3,'partial','contradicted'),attempt(4,'partial','contradicted')]);
 assert.equal(g.recentDiagnosticSuccess,1);assert.equal(g.negativeObservations,3);assert.equal(g.level,'diagnostic');
});
test('effective method improvement resets the prior negative streak',()=>{
 const g=guidance([attempt(1,'effective','supported','effect'),attempt(2,'partial','contradicted'),attempt(3,'ineffective','contradicted')]);
 assert.equal(g.negativeObservations,0);assert.equal(g.level,'direct');
});
test('inconclusive outcomes and repeated operations retain existing advisory semantics',()=>{
 assert.equal(guidance([attempt(1,'partial','inconclusive'),attempt(2,'inconclusive','inconclusive')]).negativeObservations,1);
 const g=guidance([attempt(1,'partial',null),{...attempt(2,'partial',null),operationKey:'operation-1'}]);
 assert.equal(g.repeatObservations,1);assert.equal(g.level,'compare');
});
