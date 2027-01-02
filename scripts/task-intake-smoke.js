'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const tables=new Map();
const table=name=>{
  if (!tables.has(name)) tables.set(name,new Map());
  return tables.get(name);
};
const snap=(id,value)=>({id,exists:value!==undefined,data:()=>value});
function collection(name, filters=[]) {
  const data=table(name);
  const query={
    doc(id) {return {id,name,get:async()=>snap(id,data.get(id)),set:async v=>data.set(id,v)}},
    where(k,op,v) {assert.equal(op,'==');return collection(name,[...filters,[k,v]])},
    orderBy(){return query},
    limit(){return query},
    async get(){return {docs:[...data].filter(([,v])=>filters.every(([k,x])=>v[k]===x)).map(([k,v])=>snap(k,v))}}
  };
  return query;
}
const database={
  collection,
  async runTransaction(fn){
    const writes=[];
    const tx={
      get:r=>r.get(),
      set:(r,v)=>writes.push(()=>table(r.name).set(r.id,v)),
      update:(r,v)=>writes.push(()=>table(r.name).set(r.id,{...table(r.name).get(r.id),...v}))
    };
    const result=await fn(tx);writes.forEach(w=>w());return result;
  }
};
function stub(name,exports) {
  const filename=path.resolve(__dirname,'../functions',name+'.js');
  require.cache[filename]={id:filename,filename,loaded:true,exports};
}
stub('documentDb',{getDocumentDb:()=>database,FieldValue:{serverTimestamp:()=>new Date().toISOString()}});
const events=[
  {id:'user-1',source:'workspace-user',summary:'依頼した企画の仕入先を整理してほしい',createdAt:new Date().toISOString()},
  {id:'agent-1',source:'dot-chige',summary:'完了しました',createdAt:new Date().toISOString()},
  {id:'user-2',source:'workspace-user',summary:'ありがとう',createdAt:new Date().toISOString()}
];
stub('contextRegistry',{listEvents:async ({eventId,limit})=>{
  const items=eventId?events.filter(e=>e.id===eventId):events.slice(0,limit);
  return {items,count:items.length};
}});
const intake=require('../functions/taskIntake');
const store=require('../functions/metaStrategyStore');
const scope=require('../functions/taskScope');
const item={ideaKey:'source-review',title:'依頼された企画の仕入先を比較する',
  outcome:'利用可能な仕入先を比較し、企画に適した出典を選ぶ。',
  firstStep:'候補の出典と利用条件を取得する。',finish:'比較結果と選定理由が保存される。',
  need:'本人が企画の仕入先の整理を依頼した。',gap:'比較結果の保存先に選定結果がまだない。',
  priority:'soon',kind:'agent',context:['new-project']};
async function main(){
  assert.equal((await intake.pending()).count,2);
  await assert.rejects(intake.fromEvent({contextId:'chige-room-inbox',source:'task-intake-review',
    kind:'finding',confirm:true,detail:'not json'}),/Invalid task intake JSON/);
  table('taskIntakeInbox').set('user-1',{eventId:'user-1',state:'pending'});
  assert.equal((await intake.pending()).count,2);
  await assert.rejects(intake.review({sourceType:'workspace_user_event',eventId:'agent-1',items:[item]}),/not a user/);
  await assert.rejects(intake.review({sourceType:'workspace_user_event',eventId:'user-1',items:[{...item,gap:item.need}]}),/required/);
  assert.equal((await intake.pending()).count,2);
  const a=await intake.review({sourceType:'workspace_user_event',eventId:'user-1',items:[item]});
  const id=a.proposalIds[0];
  assert.equal(a.results[0].proposal.status,'new');
  assert.equal(a.results[0].proposal.intake.eventId,'user-1');
  assert.equal((await intake.pending()).count,1);
  assert.equal(table('taskIntakeInbox').get('user-1').state,'reviewed');
  assert.equal((await intake.review({sourceType:'workspace_user_event',eventId:'user-1',items:[item]})).outcome,'already_reviewed');
  const pendingBoard=await store.board();
  assert.ok(pendingBoard.needsScopeReviewIds.includes(id));
  assert.match(pendingBoard.guidance,/task-intake-review/);
  const basis=[
    {type:'user_request',observation:'仕入先の比較を依頼',ref:'依頼記録'},
    {type:'artifact',observation:'比較結果の保存先に結果がない',ref:'成果台帳'}
  ];
  const assessment={loss:'material',gain:'high',confidence:'verified',effort:'small',dependency:'ready',
    rationale:'比較結果がなく発注判断が遅れる。出典を確認でき、比較は短時間で実施できる。'};
  const review={id,expectedRevision:1,verdict:'standalone',goal:'仕入先を選ぶ',
    boundary:'比較と選定理由まで',alternative:'出典確認だけでは選定できない',reason:'比較結果が未作成',basis,assessment};
  await assert.rejects(scope.review({...review,assessment:undefined}),/requires loss/);
  await assert.rejects(scope.review({...review,assessment:{...assessment,dependency:'invalid'}}),/requires loss/);
  await assert.rejects(scope.review({...review,basis:[basis[0]]}),/intent and actual/);
  const reviewed=await scope.review(review);
  assert.equal(reviewed.revision,2);
  assert.equal(reviewed.evidence.find(e=>e.label==='現状').observation,basis[1].observation);
  assert.equal(reviewed.scopeReview.previous.evidence.length,3);
  assert.equal((await store.board()).recommendedIds[0],id);
  await assert.rejects(scope.review(review),/unchanged/);
  await intake.review({sourceType:'workspace_user_event',eventId:'user-2',items:[],noTaskReason:'conversation_only'});
  assert.equal((await intake.pending()).count,0);
  await store.feedback({id,status:'rejected',expectedRevision:2,feedback:'見送り'});
  const repeat=await intake.review({sourceType:'current_user',requestSummary:'同じ比較について質問した',items:[item]});
  assert.equal(repeat.results[0].proposal.status,'rejected');
  assert.equal(repeat.results[0].proposal.feedback,'見送り');
  const b=await intake.review({sourceType:'current_user',requestSummary:'異なる分野の校正も依頼した。',
    items:[{...item,ideaKey:'unrelated-edit',title:'別分野の文章の校正を完了する'}]});
  const second=b.proposalIds[0];
  const bridge=await intake.fromEvent({contextId:'chige-room-inbox',source:'task-intake-review',
    kind:'finding',confirm:true,detail:JSON.stringify({operation:'review',args:{
      sourceType:'current_user',requestSummary:'異なる分野の校正も依頼した。',
      items:[{...item,ideaKey:'unrelated-edit',title:'別分野の文章の校正を完了する'}]
    }})});
  assert.equal(bridge.proposalIds[0],second);
  await intake.fromEvent({contextId:'chige-room-inbox',source:'task-intake-review',kind:'finding',confirm:true,
    detail:JSON.stringify({operation:'resolve',args:{id:second,expectedRevision:2,kind:'completed',
      evidence:'原稿の校正済みを確認',sourceRef:'editorial record 12'}})});
  assert.ok(!(await store.board()).recommendedIds.includes(second));
  assert.equal((await store.get({id:second})).status,'new');
  await assert.rejects(store.resolveIntake({id:second,expectedRevision:1,kind:'completed',evidence:'old',sourceRef:'record'}),/only undecided/);
  const human=await intake.review({sourceType:'current_user',requestSummary:'本人が手続きをする必要がある。',
    items:[{...item,ideaKey:'human-action',title:'本人の手続きに必要な資料を確認する',kind:'human'}]});
  assert.ok((await store.board()).decisionIds.includes(human.proposalIds[0]));
  assert.ok(!(await store.board()).recommendedIds.includes(human.proposalIds[0]));
  const parent=(await store.create({ideaKey:'parent',title:'結果をまとめて比較する',summary:'複数の結果を比較し判断できる資料を作る。',reason:'依頼がある',nextStep:'資料を作成する',category:'todo',priority:'now',evidence:[
    {label:'必要性',observation:'比較が必要',checkedAt:new Date().toISOString()},
    {label:'現状',observation:'資料がない',checkedAt:new Date().toISOString()}]})).proposal;
  await scope.review({...review,id:parent.id});
  const child=(await store.create({ideaKey:'child',title:'比較のために資料を一件読む',summary:'比較に必要な資料を確認し、出典と利用条件を整理する。',reason:'比較の準備',nextStep:'資料を読む',category:'todo'})).proposal;
  await scope.review({...review,id:child.id,verdict:'covered',assessment:undefined,parentId:parent.id,parentRevision:2});
  let board=await store.board();
  assert.equal(board.items.find(p=>p.id===child.id).scopeState,'covered');
  assert.ok(!board.recommendedIds.includes(child.id));
  await store.feedback({id:parent.id,status:'rejected',expectedRevision:2});
  board=await store.board();
  assert.equal(board.items.find(p=>p.id===child.id).scopeState,'unreviewed');
  await assert.rejects(scope.review({...review,id:child.id,expectedRevision:2,verdict:'out_of_scope',
    basis:[basis[1],{type:'owner_state',observation:'未完了',ref:'台帳'}]}),/explicit user/);
  await scope.review({...review,id:child.id,expectedRevision:2,refinement:{
    title:'比較資料の候補を評価する',summary:'比較に必要な資料の出典と利用条件を整理する。',
    reason:'比較に必要な資料が不足している',nextStep:'資料を比較し、使用条件を記録する。'}});
  assert.equal((await store.get({id:child.id})).scopeReview.previous.title,'比較のために資料を一件読む');
  await assert.rejects(scope.review({...review,id,expectedRevision:3}),/unchanged/);
  const delivered=(await store.create({ideaKey:'delivered-brief',title:'比較可能な企画メモを作る',
    summary:'原典と市場判断をまとめ、企画案を比較できるメモにする。',reason:'企画判断が必要',nextStep:'メモを作成する',
    category:'todo',priority:'now',origin:'dot-chige',evidence:[
      {label:'必要性',observation:'本人が企画メモを依頼',checkedAt:new Date().toISOString()},
      {label:'現状',observation:'未作成として候補化',checkedAt:new Date().toISOString()}]})).proposal;
  await scope.review({...review,id:delivered.id});
  const completion={...review,id:delivered.id,expectedRevision:2,verdict:'completed',assessment:undefined,
    reason:'既存メモに依頼範囲の全項目があるため再制作は不要',
    basis:[{type:'user_request',observation:'原典と市場判断を含む比較メモを依頼',ref:'依頼記録'},
      {type:'artifact',observation:'比較メモに原典、市場判断、企画構成が保存済み',ref:'https://example.org/brief'}]};
  await assert.rejects(scope.review({...completion,basis:[completion.basis[0],
    {type:'owner_state',observation:'作業中との報告',ref:'担当記録'}]}),/actual deliverable/);
  const resolved=await scope.review(completion);
  assert.equal(resolved.status,'new');
  assert.equal(resolved.feedback,'');
  assert.equal(resolved.phase,'resolved');
  assert.equal(scope.state(resolved,new Map(),Date.now()+8*86400000),'completed');
  assert.ok(!(await store.board()).recommendedIds.includes(delivered.id));
  assert.ok(!(await store.board()).needsScopeReviewIds.includes(delivered.id));
  await assert.rejects(scope.review(completion),/unchanged/);
  const legacy=(await store.create({ideaKey:'legacy',title:'公開後の計測結果を検収する',
    summary:'公開後の計測が設定どおり受信されるか確認する。',reason:'検収が残っている',nextStep:'受信を確認する',
    category:'cross-cutting',origin:'全体タスク候補の整理',priority:'now'})).proposal;
  assert.ok((await store.board()).needsScopeReviewIds.includes(legacy.id));
  await scope.review({...review,id:legacy.id});
  assert.ok((await store.board()).recommendedIds.includes(legacy.id));
  await assert.rejects(scope.review({...review,id:child.id,expectedRevision:3,
    basis:[basis[1],{type:'owner_state',observation:'未完了',ref:'台帳'}]}),/documented need/);
  const ranked=(id,assessment,priority='soon')=>({id,priority,scopeReview:{assessment}});
  const cmp=(a,b)=>scope.comparePriority(a,b,()=>0,['now','soon','explore']);
  const good=ranked('good',assessment),guess=ranked('guess',{...assessment,loss:'severe',confidence:'hypothesis'});
  assert.ok(cmp(good,guess)<0,'unverified loss must not outrank observed loss');
  assert.ok(cmp(ranked('small',assessment),ranked('large',{...assessment,effort:'large'}))<0);
  assert.ok(scope.comparePriority(guess,good,p=>Number(p.id==='guess'),['now','soon','explore'])<0,
    'direct requests precede discretionary work');
  const held=(await store.create({ideaKey:'held',title:'依存先のある比較を実施する',
    summary:'比較結果の取得条件を確認してから作業する。',reason:'依存先の準備待ち',nextStep:'依存先を確認する',
    category:'todo',priority:'now'})).proposal;
  await scope.review({...review,id:held.id,assessment:{...assessment,dependency:'blocked',
    rationale:'依存先の資料が取得できず、解除まで比較できない。'}});
  const finalBoard=await store.board();
  assert.ok(finalBoard.blockedCandidateIds.includes(held.id));
  assert.ok(!finalBoard.recommendedIds.includes(held.id),'blocked work must not be recommended');
  assert.equal(scope.state({...reviewed,scopeReview:{...reviewed.scopeReview,assessment:undefined}},new Map()),'unreviewed');
  console.log('task intake: scope, evidence, priority, dependencies and resolution contracts OK');
}
main().catch(e=>{console.error(e);process.exitCode=1});
