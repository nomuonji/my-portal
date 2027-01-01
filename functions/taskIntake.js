'use strict';

// The model interprets a request; this module preserves its provenance,
// deduplicates proposals and exposes unreviewed Workspace messages for triage.
const { createHash } = require('node:crypto');
const { getDocumentDb, FieldValue } = require('./documentDb');
const CONTEXT = 'chige-room-inbox';
const RECEIPTS = 'taskIntakeReceipts';
const INBOX = 'taskIntakeInbox';
const db = () => getDocumentDb(process.env.AGENT_IDEAS_DATABASE_ID || '(default)');
const str = (v, n) => typeof v === 'string' ? v.trim().slice(0, n) : '';
const receiptId = id => createHash('sha256').update(CONTEXT + ':' + id).digest('hex');
const validId = id => typeof id==='string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,159}$/.test(id);
const eventReader = args => require('./contextRegistry').listEvents(args);
const proposals = () => require('./metaStrategyStore');

function normalizeItem(raw, source, at) {
  const ideaKey = str(raw?.ideaKey, 180);
  const title = str(raw?.title, 180);
  const outcome = str(raw?.outcome, 1600);
  const firstStep = str(raw?.firstStep, 600);
  const finish = str(raw?.finish, 600);
  const need = str(raw?.need, 700);
  const gap = str(raw?.gap, 700);
  if (!ideaKey || title.length < 8 || outcome.length < 20 || !firstStep || !finish ||
      !need || !gap || need === gap) throw Error('Concrete outcome, first step, finish, need and observed gap are required');
  if (!['now','soon'].includes(raw.priority) || !['agent','human'].includes(raw.kind))
    throw Error('priority and kind are required');
  const context = (Array.isArray(raw.context) ? raw.context : []).map(x=>str(x,160)).filter(Boolean).slice(0,14);
  const url = /^https?:\/\//i.test(str(raw.sourceUrl,1000)) ? str(raw.sourceUrl,1000) : '';
  return {
    ideaKey, title, summary:outcome, reason:need,
    nextStep:firstStep+'\n完了条件 '+finish,
    category:raw.kind==='human'?'todo-human':'todo', priority:raw.priority,
    lens:'projects', context, origin:'request-intake', uncertainty:str(raw.uncertainty,900),
    evidence:[
      {label:'必要性',observation:need,checkedAt:at,url},
      {label:'現状',observation:gap,checkedAt:at,url},
      {label:'本人依頼',observation:source.summary,checkedAt:at,url}
    ],
    intake:{sourceType:source.type,eventId:source.id||'',sourceAt:source.at||at,sourceUrl:url,finish}
  };
}

function makeIntake(deps = {}) {
  const database = deps.db || db;
  const readEvents = deps.readEvents || eventReader;
  const store = deps.store || proposals;
  const clock = deps.clock || (()=>new Date().toISOString());
  const stamp = deps.stamp || (()=>FieldValue.serverTimestamp());
  async function pending({limit=20, includeText=true}={}) {
    const cap = Math.min(Math.max(Number(limit)||20,1),100);
    // New messages have a durable queue entry. Also recover recent messages
    // written before the queue existed, without writing on a read operation.
    const [queue,history] = await Promise.all([
      database().collection(INBOX).where('state','==','pending').limit(101).get(),
      readEvents({contextId:CONTEXT,limit:100})
    ]);
    const queued=new Set(queue.docs.map(d=>d.data().eventId).filter(validId));
    const legacy=history.items.filter(e=>e.source==='workspace-user' && validId(e.id||'') && !queued.has(e.id));
    const receipts=await Promise.all(legacy.map(e=>database().collection(RECEIPTS).doc(receiptId(e.id)).get()));
    const old=legacy.filter((_,i)=>!receipts[i].exists);
    const recent=new Map(history.items.map(e=>[e.id,e]));
    const ids=[...queued];
    const fetched=await Promise.all(ids.slice(0,cap).map(async id=>
      recent.get(id)||(await readEvents({contextId:CONTEXT,eventId:id})).items[0]));
    const unread=[...fetched.filter(e=>e?.source==='workspace-user'),...old].slice(0,cap);
    return {count:queued.size+old.length,items:unread.map(e=>({
      eventId:e.id,createdAt:e.createdAt||null,summary:str(e.summary,includeText?1000:180),
      ...(includeText?{detail:str(e.detail,5000)}:{})
    })),window:'新規連絡の待ち行列と移行前の直近100件',truncated:queue.docs.length>=101||history.count>=100};
  }
  async function review(input={}) {
    const type = input.sourceType;
    let source;
    if (type==='workspace_user_event') {
      const id = str(input.eventId,160);
      if (!validId(id)) throw Error('Valid workspace eventId required');
      const result = await readEvents({contextId:CONTEXT,eventId:id});
      const e = result.items[0];
      if (!e || e.source!=='workspace-user') throw Error('Source is not a user message in Chige Room');
      source = {type,id,summary:str(e.summary,700),at:e.createdAt};
    } else if (type==='current_user') {
      source = {type,summary:str(input.requestSummary,700)};
    } else throw Error('Unknown sourceType');
    if (!source.summary) throw Error('A direct user request summary is required');
    if (!Array.isArray(input.items) || input.items.length>5) throw Error('Provide up to five scoped items');
    if (!input.items.length && (type!=='workspace_user_event' ||
        !['conversation_only','already_completed','withdrawn'].includes(input.noTaskReason)))
      throw Error('A reviewed workspace message needs tasks or an explicit no-task reason');
    const at = clock();
    const normalized = input.items.map(item=>normalizeItem(item,source,at));
    if (new Set(normalized.map(x=>x.ideaKey)).size!==normalized.length) throw Error('Duplicate ideaKey in review');
    const receipt = source.id && database().collection(RECEIPTS).doc(receiptId(source.id));
    if (receipt) {
      const prior = await receipt.get();
      if (prior.exists) return {outcome:'already_reviewed',...prior.data()};
    }
    const results = [];
    for (const item of normalized) {
      const result=await store().create(item);
      if (result.outcome==='already_exists' && result.proposal.origin==='request-intake' &&
          result.proposal.status==='new' && !result.proposal.intakeResolution) {
        result.proposal=await store().refreshIntake(result.proposal.id,item);
      }
      results.push(result);
    }
    const result = {sourceType:type,eventId:source.id||'',proposalIds:results.map(r=>r.proposal.id),
      noTaskReason:normalized.length?'':input.noTaskReason,reviewedAt:at};
    // Write the receipt last. Interrupted reviews can be retried safely because
    // proposal IDs are derived from stable idea keys.
    if (receipt) {
      await database().runTransaction(async tx=>{
        const prior=await tx.get(receipt);
        if (prior.exists) return;
        tx.set(receipt,{...result,recordedAt:stamp()});
        tx.set(database().collection(INBOX).doc(source.id),{
          eventId:source.id,state:'reviewed',reviewedAt:stamp()
        });
      });
    }
    return {outcome:'reviewed',...result,results};
  }
  // Older MCP clients may not discover newly added tools until reconnecting.
  // The established Context write tool can route this explicit envelope.
  async function fromEvent(input) {
    if (input.confirm!==true || input.contextId!==CONTEXT || input.source!=='task-intake-review' ||
        input.kind!=='finding' || typeof input.detail!=='string' || input.detail.length>5000)
      throw Error('Invalid task intake envelope');
    let payload;
    try { payload=JSON.parse(input.detail); } catch { throw Error('Invalid task intake JSON'); }
    if (payload.operation==='review') return review(payload.args);
    if (payload.operation==='resolve') return store().resolveIntake(payload.args);
    if (payload.operation==='scope') return require('./taskScope').review(payload.args);
    throw Error('Unknown task intake operation');
  }
  return {pending,review,fromEvent};
}
module.exports = { ...makeIntake(), makeIntake, normalizeItem };
