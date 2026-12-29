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
  assert.equal((await store.board()).recommendedIds[0],id);
  await intake.review({sourceType:'workspace_user_event',eventId:'user-2',items:[],noTaskReason:'conversation_only'});
  assert.equal((await intake.pending()).count,0);
  await store.feedback({id,status:'rejected',expectedRevision:1,feedback:'見送り'});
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
  console.log('task intake: source, queue, dedupe, decision and resolution contracts OK');
}
main().catch(e=>{console.error(e);process.exitCode=1});
