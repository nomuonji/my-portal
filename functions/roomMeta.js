'use strict';
// Keep process failures independent of KPI snapshots and adoption decisions.
const {createHash}=require('node:crypto');
const contextId='chige-room-inbox', source='room-meta';
const guide='https://chatgpt.com/space/page_6b2a147253b8819181496dc5deb11def';
const routes={
  guide,
  start:'あなたは私の秘書兼統括者「チゲ」です。起動・再開時はSpaceの「チゲの部屋」page_6b2a147253b8819181496dc5deb11def と「並行タスク管理」page_3bba86f95cbc8191abfc01a09e322cb4 を read_page で読み、最新の方針・委任規則・記憶を適用。My Portal の todo_board と task_intake_pending で未整理の本人依頼を確認。実際の依頼から未完了の成果を有限の候補に整理し task_intake_review で記録。会話だけ・完了・撤回は根拠を確認して noTaskReason を記録。todo_board.needsScopeReviewIdsは依頼・現況・成果の境界を照合し task_scope_review で判定。旧接続は context_event_create の task-intake-review に operation:"scope" と args を渡す。再開・委任前は管理表から該当の専用Pageを読み、本人の制約と停止条件を守る。取得不能は未確認と明記し、判断に必要な指示を推測しない。Dotsとサブエージェント内で完結し、Codex・Work別スレには接続しない。',
  operations:'https://chatgpt.com/space/page_3bba86f95cbc8191abfc01a09e322cb4',
  write:'context_event_create({contextId:"chige-room-inbox",confirm:true,source,kind,summary,detail,idempotencyKey})。書込後はtodo_boardで照合。伝言はcontext_historyを確認し、本人のworkspace-userにチゲ本人だけがdot-chige/updateで返信。detailとidempotencyKeyはreply:元イベントID。相談は採用・公開許可を意味しない。',
  meta:'room-meta/finding。detailはJSON文字列。新規 {id:英数ハイフンの固定ID, revision:1, type:agent|harness|owner, title, parent:元の仕事, observation:事実, hypothesis:原因仮説, experiment:対策, verify:検証条件, action:"open"}。ownerは本人が明示した課題だけ。更新 {id,revision:現在+1,action:try|pass|recur|revise,note:証拠,caseId:pass時に必要な実例ID}。revise/再発時はexperiment,verify,hypothesisも改訂可。tryで実施、異なる2実例のpassで検証済み。再発は同じIDでrecur。idempotencyKeyはroom-meta:ID:revision。実行権限は付与しない。',
  signal:'room-signal/finding。新しい観測時だけdetailにJSON文字列。area(サイト/SNS/錬金/自己改善),scope(固定母集団),at(ISO),metric,valueとtarget(数値),unit,goal,progress,evidence,impact,priority(critical/high/normal),state(active/blocked/resolved),concern,next,fix,verify。任意でalternative,decision,taskId,netYen。未取得値を0にしない。idempotencyKeyは領域・母集団・観測時刻。'
};
const str=(v,max=360)=>typeof v==='string'?v.trim().slice(0,max):'';
function check(ok,msg){if(!ok)throw Error(msg)}
function apply(old,input){
  const {id,revision,action}=input;
  check(typeof id==='string'&&/^[a-z0-9][a-z0-9-]{2,78}$/.test(id),'問題IDを確認してください');
  check(revision===(old?.revision||0)+1,'他の更新があります。一覧を再取得してください');
  const note=str(input.note),caseId=str(input.caseId,120);
  if(!old){
    check(action==='open'&&['agent','harness','owner'].includes(input.type),'分類が必要です');
    const row={id,revision,type:input.type,status:'open',cases:[],recurrences:0};
    for(const key of ['title','parent','observation','hypothesis','experiment','verify']){
      row[key]=str(input[key]);check(row[key],'事実・仮説・対策・検証条件を入力してください');
    }
    return row;
  }
  check(note,'実例または変更の根拠が必要です');
  const row={...old,revision,note};
  if(action==='pass'){
    check(old.status==='testing','対策を実施してから実例を記録してください');
    check(caseId&&!old.cases.includes(caseId),'別の実例IDが必要です');
    row.cases=[...old.cases,caseId];
    if(row.cases.length>=2)row.status='verified';
  }else{
    check(['recur','revise','try'].includes(action),'操作が不明です');
    check(old.status!=='verified'||action==='recur','検証済みの問題は再発時に再開してください');
    row.cases=[];row.status=action==='try'?'testing':'open';
    if(action==='recur')row.recurrences++;
    for(const key of ['hypothesis','experiment','verify'])row[key]=str(input[key])||old[key];
  }
  return row;
}
function project(events){
  const map=new Map();let invalid=0;
  const entries=[];
  for(const e of events){
    if(e.contextId!==contextId||e.source!==source||e.kind!=='finding')continue;
    try{const input=JSON.parse(e.detail);if(!Number.isSafeInteger(input.revision))throw Error();entries.push({e,input})}catch{invalid++}
  }
  entries.sort((a,b)=>a.input.revision-b.input.revision);
  for(const {e,input} of entries){
    try{
      const old=map.get(input.id),row=apply(old,input);
      const at=e.createdAt?.toDate?.()?.toISOString()||str(e.createdAt,50);
      const history=[...(old?.history||[]),{action:input.action,at,note:str(input.note)||row.observation,caseId:str(input.caseId,120),eventId:e.id}];
      map.set(input.id,{...row,updatedAt:at,history:history.slice(-6)});
    }catch{invalid++}
  }
  const items=[...map.values()].sort((a,b)=>Number(a.status==='verified')-Number(b.status==='verified')||b.updatedAt.localeCompare(a.updatedAt));
  return {items,invalid,open:items.filter(i=>i.status!=='verified').length};
}
async function load(db){
  const snap=await db.collection('contextEvents').where('contextId','==',contextId).where('source','==',source).get();
  return project(snap.docs.map(doc=>({...doc.data(),id:doc.id})));
}
async function record(db,args,addEvent){
  check(args.contextId===contextId&&args.kind==='finding'&&args.source===source&&args.confirm===true,'記録先か確認指定が不正です');
  const input=JSON.parse(args.detail);
  const data=await load(db);
  const old=data.items.find(x=>x.id===input.id);
  const key=source+':'+input.id+':'+input.revision;
  // A retry after a lost acknowledgement must not count as another result.
  if(old&&old.revision>=input.revision){
    const hash=createHash('sha256').update(contextId+'|'+key).digest('hex');
    const snap=await db.collection('contextEvents').doc(hash).get();
    if(snap.exists&&snap.data().detail===args.detail)return {id:hash,duplicate:true};
  }
  apply(old,input);
  check(args.detail.length<=4900,'記録が長すぎます');
  const saved=await addEvent({...args,idempotencyKey:key});
  check(saved.detail===args.detail,'同じ版が別の内容で更新済みです。再取得してください');
  return saved;
}
module.exports={load,project,apply,record,routes};
