const {test}=require('node:test');
const assert=require('node:assert/strict');
const {parseResearchOutline,updateResearchCard}=require('../src/components/researchOutline');
const state=[
 '# 研究目次・現在地','## 目的階層と目次','0. 最終目的','1. 研究 [未達]','  1.1 先行 [現在の中間目標]','    1.1.1 原因 [★現在の研究セクション]','      (a) 入力 [未解決]','      (b) 編集 [未解決]','  1.2 別研究 [保留]','## 現在地カード','activePath = 0 > 1 > 1.1 > 1.1.1 > (a)','sectionGoal：旧目標','exitEvidence：旧完了条件','evidence：旧証拠','next：旧操作','parked：既存キュー停止中','boundary：公開禁止','', '## 履歴','1.1 過去の行は現行目次ではない','activePath = 履歴の値',''].join('\n');
test('parses nested sections, ignores historical duplicate headings in body, and marks only exact path',()=>{
 const p=parseResearchOutline(state);
 assert.equal(p.active.id,'1.1.1.(a)');
 assert.equal(p.roots.length,1);
 assert.equal(p.roots[0].children[0].children[0].children[0].children.length,2);
 assert.equal(p.nodes.find(n=>n.id==='1.1.1').label,'原因');
 assert.equal(p.fields.boundary,'公開禁止');
 assert.equal(parseResearchOutline('ordinary context'),null);
});
test('move preserves old evidence, queue, constraints, raw history and unrelated original next',()=>{
 const result=updateResearchCard({currentState:state,nextActions:'別の旧作業'},'1.1.1.(b)',{sectionGoal:'新目標',exitEvidence:'新完了条件',evidence:'新証拠',next:'新操作',reason:'編集を検証'});
 const p=parseResearchOutline(result.currentState);
 assert.equal(p.active.id,'1.1.1.(b)');
 assert.equal(p.fields.sectionGoal,'新目標');
 assert.equal(result.nextActions,'新操作');
 for(const needle of ['旧目標','旧完了条件','旧証拠','旧操作','既存キュー停止中','別の旧作業','編集を検証'])assert.ok(p.fields.parked.includes(needle),needle);
 assert.equal(p.fields.boundary,'公開禁止');
 assert.ok(result.currentState.endsWith('## 履歴\n1.1 過去の行は現行目次ではない\nactivePath = 履歴の値\n'));
 assert.ok(!result.currentState.includes('[★現在の研究セクション]'));
 assert.equal(p.nodes.find(n=>n.id==='1.1.1.(a)').label,'入力 [未解決]');
});
test('editing current card does not move or append duplicate archived snapshot',()=>{
 const r=updateResearchCard({currentState:state,nextActions:'旧操作'},'1.1.1.(a)',{next:'新操作'});
 const p=parseResearchOutline(r.currentState);
 assert.equal(p.active.id,'1.1.1.(a)');
 assert.equal(p.fields.parked,'既存キュー停止中');
 assert.equal(p.fields.evidence,'旧証拠');
});
test('invalid or ambiguous outlines cannot be silently rewritten',()=>{
 for(const input of [state.replace('(a)','(b)'),state.replace('activePath = 0 > 1 > 1.1 > 1.1.1 > (a)','activePath = 0 > 1 > 9'),state.replace('next：旧操作','next：旧操作\nnext：別操作'),state.replace('sectionGoal：旧目標','')]){
  assert.ok(parseResearchOutline(input).error);
  assert.throws(()=>updateResearchCard({currentState:input},'1.2',{reason:'変更'}));
 }
 const c={currentState:state,nextActions:'旧操作'};
 assert.throws(()=>updateResearchCard(c,'missing',{}));
 assert.throws(()=>updateResearchCard(c,'1.2',{}),/明示/);
 const valid={sectionGoal:'新目標',exitEvidence:'新条件',next:'新操作'};
 assert.throws(()=>updateResearchCard(c,'1.2',valid),/理由/);
 assert.throws(()=>updateResearchCard(c,'1.2',{...valid,reason:'変更',sectionGoal:''}),/到達目標/);
 assert.throws(()=>updateResearchCard(c,'1.2',{...valid,reason:'変更',evidence:'a'.repeat(7000)}),/保存上限/);
});

test('editing the current card does not erase unrelated next-action notes',()=>{
 const r=updateResearchCard({currentState:state,nextActions:'別担当の未完作業'},'1.1.1.(a)',{next:'新操作'});
 assert.ok(parseResearchOutline(r.currentState).fields.parked.includes('別担当の未完作業'));
});
