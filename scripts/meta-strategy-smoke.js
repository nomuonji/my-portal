'use strict';
// Critical contract: later autonomous runs cannot override a human rejection.
const assert = require('node:assert/strict');
const path = require('node:path');
const storage = new Map();
function snapshot(id, row) { return { id, exists: !!row, data: () => row }; }
const collection = () => ({
  doc(id) {
    const key = id || 'random';
    return { id: key, get: async () => snapshot(key, storage.get(key)) };
  },
  where(field,op,value) {return {get:async()=>({docs:[...storage].filter(([,v])=>v[field]===value).map(([k,v])=>snapshot(k,v))})}},
  orderBy() { return {
    limit() { return { get: async () => ({ docs: [...storage.entries()]
      .map(([id, row]) => snapshot(id, row)) }) }; },
  }; },
});
const fake = {
  getDocumentDb: () => ({
    collection,
    runTransaction: async callback => {
      const updates = [];
      const tx = {
        get: async ref => ref.get(),
        set: (ref, row) => updates.push(() => storage.set(ref.id, row)),
        update: (ref, patch) => updates.push(() => storage.set(ref.id, { ...storage.get(ref.id), ...patch })),
      };
      const result = await callback(tx);
      updates.forEach(f => f());
      return result;
    },
  }),
  FieldValue: { serverTimestamp: () => '2026-10-16T00:00:00.000Z' },
};
require.cache[require.resolve('../functions/documentDb')] = {
  id: path.resolve(__dirname, '../functions/documentDb.js'), filename: path.resolve(__dirname, '../functions/documentDb.js'),
  loaded: true, exports: fake,
};
const store = require('../functions/metaStrategyStore');
const sample = { ideaKey: 'review-automation-spend', title: '自動化にかけた工数を見直すべきではないか',
  summary: '既存の複数プロジェクトを横断し、管理機構の改修時間と実際に得られた成果を対比する。',
  reason: '進行中の複数ワークフローの問題が会話で繰り返されたため。',
  nextStep: '直近7日間で完成した成果物とシステム整備時間を一覧にする。', priority: 'soon' };
async function main() {
  const first = await store.create(sample);
  assert.equal(first.outcome, 'created');
  assert.equal(first.proposal.status, 'new');
  assert.equal(first.proposal.lens, 'cross-cutting'); // Existing proposals remain readable.
  const curiosity = await store.create({ ...sample, ideaKey: 'try-a-new-hobby', lens: 'curiosity',
    title: '新しい文化体験に触れてみる', priority: 'explore' });
  assert.equal(curiosity.proposal.lens, 'curiosity');
  const rejected = await store.feedback({
    id: first.proposal.id, status: 'rejected', expectedRevision: 1, feedback: '対象が違うのでボツ',
  });
  assert.equal(rejected.revision, 2);
  const repeated = await store.create({ ...sample, title: sample.title + '（新たな表現）' });
  assert.equal(repeated.outcome, 'already_exists');
  assert.equal(repeated.proposal.status, 'rejected');
  assert.equal(repeated.proposal.feedback, '対象が違うのでボツ');
  await assert.rejects(store.feedback({ id: first.proposal.id, status: 'accepted', expectedRevision: 1 }),
    /revision conflict/);
  const listed = await store.list();
  assert.equal(listed.items.length, 2);
  assert.equal(listed.items.find(p => p.id === first.proposal.id).status, 'rejected');
  assert.equal(store.fingerprint('ＡＢ  Ｃ'), store.fingerprint('ab c'));
  const {proposal:t}=await store.create({...sample,ideaKey:'finite',category:'todo'});
  assert.equal((await store.board()).nextId,null);
  const run=(action,expectedRevision,actor='a',note='')=>store.advance({action,expectedRevision,id:t.id,actor,note});
  await assert.rejects(run('claim',1));
  await store.feedback({id:t.id,status:'accepted',expectedRevision:1,feedback:'keep'});
  assert.equal((await store.board()).nextId,t.id);
  await run('claim',2);
  await assert.rejects(run('claim',2,'b'));
  await assert.rejects(run('finish',3,'b','wrong owner'));
  await assert.rejects(run('finish',3));
  await run('block',3,'a','await review');
  assert.equal((await store.board()).nextId,null);
  await run('resume',4,'b','review verified');
  await run('claim',5,'b');
  storage.get(t.id).execution.until='2000-01-01T00:00:00Z';
  await assert.rejects(run('claim',6));
  await run('resume',6,'c','no earlier output');
  await run('claim',7,'c');
  const done=await run('finish',8,'c','verified output');
  assert.equal(done.status,'done');
  assert.equal(done.feedback,'keep');
  assert.equal((await store.board()).nextId,null);
  const human=(await store.create({...sample,category:'todo-human',ideaKey:'human'})).proposal;
  await store.feedback({id:human.id,status:'accepted',expectedRevision:1});
  assert.equal((await store.board()).nextId,null);
  const checkedAt=new Date().toISOString();
  const evidence=[{label:'必要性',observation:'requested fix',checkedAt},{label:'現状',observation:'reproduced error',checkedAt}];
  const candidate=async(ideaKey,overrides={})=>{
    const result=await store.create({...sample,category:'todo',context:['MY-47'],priority:'now',ideaKey,evidence,...overrides});
    // Ranking fixtures already passed a semantic scope review.
    storage.get(result.proposal.id).scopeReview={verdict:'standalone',proposalRevision:1,reviewedAt:checkedAt,
      assessment:{loss:'material',gain:'medium',confidence:'verified',effort:'small',dependency:'ready',
        rationale:'Fixture: observed gap with a feasible first step.'}};
    return result;
  };
  await candidate('old',{evidence:[evidence[0],{...evidence[1],checkedAt:'2001-01-01'}]});
  await candidate('self',{category:'todo-human'});
  await candidate('unverified',{context:['MY-48'],evidence:[]});
  await candidate('missing',{evidence:[evidence[0]]});
  assert.equal((await store.board()).needsCandidates,true);
  const {proposal:pick}=await candidate('concrete');
  const b=await store.board();
  assert.deepEqual(b.recommendedIds,[pick.id]);
  assert.equal(b.candidates,5);
  assert.equal(b.items.find(x=>x.id===pick.id).focus,'SNS運用');
  assert.equal(b.nextId,null);
  const {proposal:requested}=await candidate('romance-briefs',{
    context:['nomuonji/market-atlas'],lens:'projects',
    evidence:[...evidence,{label:'本人依頼',observation:'恋愛企画を依頼',checkedAt}]
  });
  const broad=await store.board();
  assert.equal(broad.recommendedIds[0],requested.id);
  assert.ok(broad.recommendedIds.includes(pick.id));
  assert.equal(broad.items.find(x=>x.id===requested.id).focus,'市場企画');
  const {proposal:novel}=await candidate('new-field',{context:['unfamiliar-subject'],lens:'curiosity'});
  assert.ok((await store.board()).recommendedIds.includes(novel.id));
  await store.feedback({id:requested.id,status:'rejected',expectedRevision:1});
  assert.ok(!(await store.board()).recommendedIds.includes(requested.id));
  await store.feedback({id:novel.id,status:'rejected',expectedRevision:1});
  await store.feedback({id:pick.id,status:'rejected',expectedRevision:1});
  assert.deepEqual((await store.board()).recommendedIds,[]);
  const {project}=require('../functions/roomSignals');
  const observation={area:'SNS',scope:'one',metric:'empty',unit:'count',goal:'avoid empty',progress:'empty',evidence:'snapshot',priority:'high',state:'active',at:'2026-12-29T03:00Z',value:4,target:0,concern:'stalled',fix:'repair',next:'verify',verify:'inventory'};
  const event=overrides=>({contextId:'chige-room-inbox',source:'room-signal',kind:'finding',detail:JSON.stringify({...observation,...overrides})});
  const clock=Date.parse('2026-12-29T04:00Z');
  const reports=project([event({at:'2026-12-29T02:00Z'}),event({}),event({scope:'two',state:'blocked',priority:'critical'}),{...event({}),source:'workspace-user'},event({at:'2026-12-31'}),{...event({}),detail:'{' }],clock);
  assert.equal(reports.length,2);
  assert.equal(reports[0].trend,'横ばい');assert.equal(reports[0].problem,true);
  assert.equal(reports[1].previous,null);
  assert.equal(project([event({})],clock+86400000)[0].stale,true);
  assert.equal(project([event({}),event({at:'2026-12-29T03:50Z',value:0,state:'resolved'})],clock)[0].trend,'改善');
  const input=await candidate('needsInput',{origin:'dot-chige',nextStep:'本人が選ぶ'});
  await store.feedback({id:input.proposal.id,status:'accepted',expectedRevision:1});
  assert.equal((await store.board()).nextId,null);
  const meta=require('../functions/roomMeta');
  const ev=(revision,action,props={})=>({id:String(revision),kind:'finding',source:'room-meta',contextId:'chige-room-inbox',detail:JSON.stringify({id:'test-case',revision,action,note:'result',...props})});
  const root=ev(1,'open',{type:'harness',title:'metric',parent:'site',observation:'zero',hypothesis:'wrong target',experiment:'measure outcomes',verify:'resolved'});
  const pass=(n,caseId)=>ev(n,'pass',{caseId});
  assert.equal(meta.project([root,pass(2,'a')]).invalid,1);
  const seq=[root,ev(2,'try'),pass(3,'a')];
  assert.equal(meta.project([...seq,pass(4,'a')]).invalid,1);
  seq.push(pass(4,'b'));
  assert.equal(meta.project([...seq].reverse()).open,0);
  const result=meta.project([...seq,ev(5,'recur'),{...root,source:'workspace-user'},{...root,detail:'{'}]);
  assert.equal(result.open,1);assert.equal(result.invalid,1);
  assert.equal(result.items[0].recurrences,1);assert.equal(result.items[0].cases.length,0);
  console.log('meta strategy: rejection/dedupe/revision contract OK');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
