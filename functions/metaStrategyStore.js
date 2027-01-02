'use strict';

/**
 * Cross-project recommendations are neither Agent HQ Work Items nor human
 * Thinking Space ideas. The assistant proposes; the user alone decides.
 */
const { createHash } = require('node:crypto');
const { getDocumentDb, FieldValue } = require('./documentDb');

const COLLECTION = 'metaStrategyProposals';
const db = () => getDocumentDb(process.env.AGENT_IDEAS_DATABASE_ID || '(default)');
const STATES = new Set(['new', 'considering', 'accepted', 'rejected', 'done']);
const PRIORITIES = new Set(['now', 'soon', 'explore']);
// A proposal's lens tells us whom it serves; category remains open-ended.
// Legacy proposals without lens are still readable as cross-cutting.
const LENSES = new Set(['projects', 'personal', 'curiosity', 'cross-cutting']);
const clean = (value, max = 2000) => String(value ?? '').trim().slice(0, max);
const unique = (array, n, max) => [...new Set((Array.isArray(array) ? array : [])
  .slice(0, n).map(value => clean(value, max)).filter(Boolean))];
const timestamp = value => value?.toDate?.()?.toISOString?.() || (typeof value === 'string' ? value : null);
const normalizeLens = value => LENSES.has(value) ? value : 'cross-cutting';
const fingerprint = value => createHash('sha256').update(clean(value, 200).toLocaleLowerCase('ja-JP')
  .normalize('NFKC').replace(/\s+/g, ' ')).digest('hex').slice(0, 30);
function sources(value) {
  return (Array.isArray(value) ? value : []).slice(0, 8).map(raw => ({
    label: clean(raw?.label, 140),
    observation: clean(raw?.observation, 700),
    url: /^https?:\/\//i.test(String(raw?.url || '')) ? clean(raw.url, 1000) : '',
    checkedAt: clean(raw?.checkedAt, 40),
  })).filter(s => s.label || s.observation || s.url);
}
function serialize(doc) {
  const data = typeof doc.data === 'function' ? doc.data() : doc;
  return { ...data, isTodo: isTodo(data), phase: phase(data), id: doc.id, lens: normalizeLens(data.lens), createdAt: timestamp(data.createdAt),
    updatedAt: timestamp(data.updatedAt), lastSeenAt: timestamp(data.lastSeenAt) };
}
async function list(args = {}) {
  const limit = Math.min(Math.max(Number(args.limit) || 100, 1), 200);
  const status = clean(args.status, 30);
  if (status && !STATES.has(status)) throw new Error('Unknown proposal status');
  // Sorted on the server; no full-history read on every scheduled run.
  const ref = db().collection(COLLECTION);
  const snapshot = await (status ? ref.where('status','==',status) : ref.orderBy('updatedAt','desc').limit(limit)).get();
  const items = snapshot.docs.map(serialize).filter(p => !status || p.status === status)
    .sort((a,b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0,limit);
  return { items, count: items.length, sourceOfTruth: COLLECTION,
    limitations: 'Recent window only; unavailable chat history is not automatically visible.' };
}
async function get(args = {}) {
  const id = clean(args.id, 100);
  if (!/^[a-z0-9-]{1,100}$/.test(id)) throw new Error('Invalid proposal id');
  const snap = await db().collection(COLLECTION).doc(id).get();
  if (!snap.exists) throw new Error('Proposal not found');
  return serialize(snap);
}
async function create(args = {}) {
  const title = clean(args.title, 180);
  const summary = clean(args.summary, 2800);
  const reason = clean(args.reason, 2500);
  const nextStep = clean(args.nextStep, 1200);
  if (title.length < 8 || summary.length < 20 || !reason || !nextStep) {
    throw new Error('title, meaningful summary, reason and nextStep are required');
  }
  const ideaKey = clean(args.ideaKey || title, 180);
  const id = 'meta-' + fingerprint(ideaKey);
  const ref = db().collection(COLLECTION).doc(id);
  let outcome = 'created';
  await db().runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (snap.exists) {
      // Explicit user rejection/acceptance must never be overwritten by a later run.
      outcome = 'already_exists';
      return;
    }
    tx.set(ref, {
      title, ideaKey, summary, reason, nextStep,
      category: clean(args.category || 'cross-cutting', 70),
      lens: normalizeLens(args.lens),
      priority: PRIORITIES.has(args.priority) ? args.priority : 'explore',
      evidence: sources(args.evidence),
      uncertainty: clean(args.uncertainty, 900),
      context: unique(args.context, 14, 160),
      status: 'new', feedback: '', revision: 1,
      origin: clean(args.origin || 'meta-strategist', 80),
      ...(args.origin === 'request-intake' && args.intake ? {intake:args.intake} : {}),
      lastSeenAt: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
    });
  });
  return { outcome, proposal: await get({ id }) };
}
async function feedback(args = {}) {
  const id = clean(args.id, 100);
  const status = clean(args.status, 30);
  if (!STATES.has(status)) throw new Error('Invalid feedback status');
  const ref = db().collection(COLLECTION).doc(id);
  const expectedRevision = Number(args.expectedRevision);
  if (!Number.isInteger(expectedRevision) || expectedRevision < 1) throw new Error('expectedRevision is required');
  await db().runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new Error('Proposal not found');
    const old = snap.data();
    if (Number(old.revision) !== expectedRevision) throw new Error('Proposal revision conflict; refresh first');
    if (isTodo(old) && phase(old) === 'running' && old.status !== status)
      throw Error('担当が作業中です。解放後に変更してください');
    tx.update(ref, {
      ...(isTodo(old) && old.status !== status ? {execution:null} : {}),
      status, feedback: clean(args.feedback ?? old.feedback, 1800),
      revision: expectedRevision + 1, updatedAt: FieldValue.serverTimestamp(),
    });
  });
  return get({ id });
}
function isTodo(p) {
  return ['todo','todo-human'].includes(p.category) || p.origin === '全体タスク候補の整理';
}
function humanStep(p) {
  return p.category==='todo-human'||(p.origin==='dot-chige'&&/^本人が/.test(p.nextStep||''))||
    ((p.context||[]).includes('MY-48')&&p.origin==='全体タスク候補の整理');
}
function phase(p) {
  if (!isTodo(p)) return null;
  if (p.status==='new' && (p.intakeResolution ||
      (p.scopeReview?.verdict==='completed' && p.scopeReview.proposalRevision===p.revision))) return 'resolved';
  if (p.status !== 'accepted') return p.status;
  if (p.execution?.state === 'running')
    return Date.parse(p.execution.until) > Date.now() ? 'running' : 'expired';
  if (p.execution?.state === 'blocked') return 'blocked';
  return humanStep(p) ? 'human' : 'ready';
}
// Presentation only. Never change adoption, assignment or user feedback.
function focusOf(p) {
  const refs = new Set(p.context || []);
  const improvement = ['W1Ezf9gmcFe7nwYePmd0','activity:W1Ezf9gmcFe7nwYePmd0','autonomous-capability-development'].some(k=>refs.has(k));
  const sns = ['MY-47','q0ySa5XOqGvywnNtjpmU','tweets-operator'].some(k=>refs.has(k));
  const sites = ['MY-46','sites-operator','site-operations-bing-measurement'].some(k=>refs.has(k));
  const revenue = ['MY-45','alchemy-system','context:alchemy-system'].some(k=>refs.has(k));
  const planning = refs.has('nomuonji/market-atlas');
  return [sns && 'SNS運用',sites && 'サイト運用',!sns && !sites && revenue && 'エッジ錬金',improvement && '自己改善',planning && '市場企画'].filter(Boolean).join(' × ') ||
    (p.lens==='personal'?'日常':p.lens==='curiosity'?'関心・探索':p.lens==='cross-cutting'?'横断':'個別案件');
}
function freshEvidence(p,label,now) {
  return (p.evidence||[]).find(e=>{
    const age=now-Date.parse(e.checkedAt);
    return e.label===label && e.observation?.trim() && age>=0 && age<7*86400000;
  });
}
function hasRecentBasis(p, now) {
  if (humanStep(p)) return false;
  if (!isTodo(p) || p.category==='todo-human' || !['now','soon'].includes(p.priority) || p.phase !== 'new') return false;
  const need=freshEvidence(p,'必要性',now), gap=freshEvidence(p,'現状',now);
  return Boolean(need && gap && need.observation.trim() !== gap.observation.trim());
}
const roomMeta=require('./roomMeta');
async function recordMeta(args,addEvent){return roomMeta.record(db(),args,addEvent)}
async function board() {
  const issues=roomMeta.load(db()).catch(()=>null);
  const intake=require('./taskIntake').pending({limit:10,includeText:false}).catch(()=>null);
  const scope=require('./taskScope');
  const ref = db().collection(COLLECTION);
  const readings = require('./roomSignals').load(db());
  const groups = await Promise.all([['category','todo'],['category','todo-human'],['origin','全体タスク候補の整理']]
    .map(([field,value]) => ref.where(field,'==',value).get()));
  const rows = [...new Map(groups.flatMap(g=>g.docs.map(d=>[d.id,serialize(d)]))).values()];
  const byId=new Map(rows.map(p=>[p.id,p]));
  const rank = ['ready','running','expired','blocked','human','new','considering','done','rejected'];
  const priority = [...PRIORITIES];
  rows.sort((a,b)=>rank.indexOf(a.phase)-rank.indexOf(b.phase) ||
    priority.indexOf(a.priority)-priority.indexOf(b.priority) || String(a.createdAt).localeCompare(String(b.createdAt)));
  const now = Date.now();
  for (const p of rows) {
    p.focus=focusOf(p);
    p.scopeState=scope.state(p,byId,now);
  }
  const signals=await readings;
  const related=id=>(signals||[]).find(s=>s.taskId===id);
  const seen=new Set();
  const position=new Map();
  for(const s of signals||[]){
    if(!s.taskId||seen.has(s.taskId))continue;
    seen.add(s.taskId);
    if(s.state==='active'&&!s.stale)position.set(s.taskId,position.size);
  }
  const score=p=>position.get(p.id)??100;
  const requested=p=>Number(Boolean(freshEvidence(p,'本人依頼',now)));
  const eligible=rows.filter(p=>hasRecentBasis(p,now) && (!related(p.id)||position.has(p.id)));
  // Stale or incomplete evidence must trigger a review rather than making
  // an otherwise relevant task disappear from discovery.
  const reviewable=rows.filter(p=>p.phase==='new'&&!humanStep(p)&&['now','soon'].includes(p.priority)&&p.scopeState==='unreviewed')
    .sort((a,b)=>priority.indexOf(a.priority)-priority.indexOf(b.priority)||String(b.updatedAt).localeCompare(String(a.updatedAt)));
  const needsScopeReviewIds=reviewable.map(p=>p.id);
  const blockedCandidateIds=eligible.filter(p=>p.scopeState==='standalone'&&
    p.scopeReview.assessment.dependency==='blocked').map(p=>p.id);
  const recommended = eligible.filter(p=>p.scopeState==='standalone'&&p.scopeReview.assessment.dependency!=='blocked')
    .sort((a,b)=>scope.comparePriority(a,b,requested,priority)||score(a)-score(b)||
      String(b.createdAt).localeCompare(String(a.createdAt))).slice(0,3);
  const recommendedIds = recommended.map(p=>p.id);
  const next = rows.filter(p=>p.phase==='ready').sort((a,b)=>score(a)-score(b))[0];
  const decisionIds=rows.filter(p=>['new','considering','human'].includes(p.phase)&&
    (p.category==='todo-human'||(p.origin==='dot-chige'&&/^本人が/.test(p.nextStep||'')))).map(p=>p.id);
  const attention=(signals||[]).filter(s=>s.state!=='resolved');
  const operational=attention.find(s=>s.state==='active'&&!s.stale);
  const recheck=attention.filter(s=>s.stale||s.state==='blocked').map(s=>s.scope);
  const guidance = (recheck.length?'再確認が必要。'+recheck.join('、')+'。待ちを全体に広げない。':'')+(operational ? '既存担当の進行・権限を照合。'+operational.followup+' 改善も併走。'+operational.fix+' '+operational.verify+' 単発候補の採用とは別。' : '');
  const candidates = rows.filter(p=>['new','considering'].includes(p.phase));
  return {room:roomMeta.routes,metaIssues:await issues,intake:await intake,signals,decisionIds,nextId:next?.id || null, recommendedIds,needsScopeReviewIds,blockedCandidateIds,
    needsCandidates:!next && !recommended.length && !needsScopeReviewIds.length && !blockedCandidateIds.length, candidates:candidates.length,
    guidance:guidance+(blockedCandidateIds.length?' blockedCandidateIdsの解除条件を確認。独立して進められる候補は継続。':'')+(needsScopeReviewIds.length ? '推薦前に粒度と放置損失・期待効果・確度・工数・依存を確認。needsScopeReviewIdsをtask_scope_reviewで記録。入力にassessmentがない旧接続ではcontext_event_createでcontextId=chige-room-inbox、source=task-intake-review、kind=finding、confirm=true、detail=JSON.stringify({operation:"scope",args})を使用。' : '')+(next ? '担当重複・現況を確認し、着手前に claim。' : recommended.length ?
      'recommendedIdsの現況と担当を再確認してから本人に提示。保留の解除条件と期限切れの実成果も確認。' :
      'SNS・サイト運用を含むエッジ錬金と自己改善を優先。既存候補を再照合し、本人の要望・実損と未解決の現状が確認できる作業のみ提案。数合わせ不要。'),
    items:rows.filter(p=>!['done','rejected','resolved'].includes(p.phase)).concat(
      rows.filter(p=>['done','rejected','resolved'].includes(p.phase)).sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0,10))};
}
async function refreshIntake(id, item) {
  const ref=db().collection(COLLECTION).doc(id);
  await db().runTransaction(async tx=>{
    const snap=await tx.get(ref);
    const old=snap.exists && snap.data();
    // Never overwrite a human decision, existing work, or a resolved proposal.
    if (!old || old.origin!=='request-intake' || old.status!=='new' || old.intakeResolution) return;
    tx.update(ref,{evidence:sources(item.evidence),intake:item.intake,
      revision:old.revision+1,updatedAt:FieldValue.serverTimestamp()});
  });
  return get({id});
}
async function resolveIntake({id,expectedRevision,kind,evidence,sourceRef}) {
  if (!/^meta-[a-f0-9]{30}$/.test(id||'') || !Number.isInteger(expectedRevision) ||
      !['completed','withdrawn','superseded'].includes(kind) || !clean(evidence,1200) || !clean(sourceRef,1000))
    throw Error('ID, revision, resolution and verified source are required');
  const ref=db().collection(COLLECTION).doc(id);
  await db().runTransaction(async tx=>{
    const snap=await tx.get(ref);
    const old=snap.exists && snap.data();
    if (!old || old.revision!==expectedRevision || old.origin!=='request-intake' ||
        old.status!=='new' || old.intakeResolution) throw Error('Refresh: only undecided intake proposals can be resolved');
    tx.update(ref,{intakeResolution:{kind,evidence:clean(evidence,1200),sourceRef:clean(sourceRef,1000),
      checkedAt:new Date().toISOString()},revision:expectedRevision+1,updatedAt:FieldValue.serverTimestamp()});
  });
  return get({id});
}
async function advance({id,expectedRevision,actor,action,note}) {
  if (!/^meta-[a-f0-9]{30}$/.test(id) || !Number.isInteger(expectedRevision) || !clean(actor,100))
    throw Error('id, expectedRevision and a unique actor required');
  const ref=db().collection(COLLECTION).doc(id);
  const owner=clean(actor,100);
  await db().runTransaction(async tx=>{
    const snap=await tx.get(ref);
    const old=snap.exists && snap.data();
    if (!old || old.revision!==expectedRevision || !isTodo(old) || old.status!=='accepted')
      throw Error('Refresh board: stale revision or not an adopted TODO');
    const state=phase(old);
    const prior=old.execution || {};
    const reason=clean(note,1600);
    if (action==='claim') {
      if (state!=='ready') throw Error('Not available');
    } else if (action==='resume') {
      if (!['expired','blocked'].includes(state) || !reason) throw Error('Verify previous result or cleared blocker first');
    } else if (!['heartbeat','release','block','finish'].includes(action) ||
        state!=='running' || prior.owner!==owner || (action!=='heartbeat' && !reason)) {
      throw Error('Active owner and progress, blocker or completion evidence required');
    }
    const running=['claim','heartbeat'].includes(action);
    tx.update(ref,{revision:old.revision+1,updatedAt:FieldValue.serverTimestamp(),
      status:action==='finish'?'done':'accepted',
      execution:{state:running?'running':action==='block'?'blocked':action==='finish'?'done':'ready',
        owner:running?owner:'',lastActor:owner,until:running?new Date(Date.now()+30*60000).toISOString():null,
        note:reason || prior.note || ''}});
  });
  return get({id});
}
module.exports = { recordMeta, board, advance, refreshIntake, resolveIntake, COLLECTION, list, get, create, feedback, fingerprint, normalizeLens };
