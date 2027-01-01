'use strict';

const { getDocumentDb } = require('./documentDb');
const { applyTextEdits } = require('./textEdits');
const JOBS = 'memos/agent-control/routineJobs';
const RUNS = 'memos/agent-control/routineJobRuns';
const DATABASE = process.env.AGENT_IDEAS_DATABASE_ID || '(default)';
const MAX_WINDOW_MINUTES = 120;
// ChatGPT Scheduled Tasks can wake several minutes before the nominal JST slot.
// Accept the same slotKey just before the slot; the persisted run ID still
// prevents duplicate execution after the scheduled minute arrives.
const EARLY_WAKE_GRACE_MINUTES = 10;
const RUNNER_SLOTS = Object.freeze(['04:30','08:30','10:30','14:30','16:30','20:30']);
const MAX_JOBS_PER_TICK = 3;
// A claimed routine job that never called finish must not remain "running" forever.
// Reconciliation only records an execution failure; it never assumes the outcome
// of any asynchronous work in the specialist Operator.
const STALLED_RUN_MS = 3 * 60 * 60 * 1000;
const PRIORITIES = Object.freeze({critical:0,normal:1,background:2});

function db() { return getDocumentDb(DATABASE); }
function text(value, max) { return String(value == null ? '' : value).trim().slice(0, max); }
function validatedInstructions(value) {
  const instructions = String(value == null ? '' : value).trim();
  if (instructions.length > 12000) throw new Error('Routine job instructions exceed 12000 characters; shorten before saving');
  return instructions;
}
function validId(id) { if (!/^[a-z][a-z0-9-]{2,79}$/.test(id)) throw new Error('Invalid routine job ID'); return id; }
function jst(now) {
  const date = new Date(now);
  if (!Number.isFinite(date.getTime())) throw new Error('Invalid time');
  const local = new Date(date.getTime() + 9 * 3600000);
  return { day: local.toISOString().slice(0, 10), minute: local.getUTCHours() * 60 + local.getUTCMinutes() };
}
function validateSlots(slots) {
  if (!Array.isArray(slots) || !slots.length || slots.length > 24) throw new Error('slots must contain 1 to 24 HH:MM values');
  const unique = [...new Set(slots)];
  for (const value of unique) {
    if (typeof value !== 'string' || !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(value)) throw new Error('Invalid slot: ' + value);
  }
  return unique.sort();
}
function seedDraftJob() {
  return {
    id: 'tweets-draft-replenishment', title: 'SNS下書き補充',
    status: 'active', targetSystem: 'Tweets Operator',
    slots: ['04:30', '10:30', '16:30'], timeZone: 'Asia/Tokyo',
    description: '自動投稿有効アカウントの現行キャラクター下書きを、最大在庫5件まで不足分だけ補充する。SNSへの公開はしない。',
    instructions: [
      'Tweets Operatorで1回の下書き補充を実行する。',
      '1. get_system_health、list_accountsを読み、autoPostEnabled=trueのアカウントだけを対象にする。',
      '2. 各対象にget_generation_workを実行し、neededCountが1以上の場合だけget_accountで最新のキャラクター設定、文体、文字数、禁止事項を確認する。',
      '3. 一度に処理するのは最大20アカウント。neededCountと同じ件数の独自で重複しない日本語下書きを作成する。上限は各アカウント5件。',
      '4. create_draftsにはget_generation_workのcharacterVersionをexpectedCharacterVersionとして指定する。idempotencyKeyは実行枠・アカウント単位で安定させ、保存不明の再試行で新しいキーを生成しない。',
      '5. 保存後にget_generation_workで在庫を再確認する。十分な在庫の場合は何も書き込まない。',
      '6. publish_draft、sync_posts、update_account、delete_draft、delete_guidance、archive_productは絶対に呼ばない。投稿・公開は禁止。',
      '7. 認証情報、アクセストークン、非公開URLを報告や下書きへ出力しない。',
      '8. 実際に保存したアカウントID、件数、確認後の在庫を結果に記録する。認証失敗、世代競合、保存失敗、文字数超過、類似判定による拒否は原因と対象だけを報告する。'
    ].join('\n'),
    maxAccountsPerRun: 20, priority: 'critical', revision: 1,
  };
}
function validateCapacity(next, jobs) {
  if (next.status !== 'active') return;
  const unsupported=next.slots.filter(slot=>!RUNNER_SLOTS.includes(slot));
  if(unsupported.length) throw new Error('No ChatGPT runner is configured for '+unsupported.join(', ')+'; allowed: '+RUNNER_SLOTS.join(', '));
  for (const slot of next.slots) {
    const competing=jobs.filter(job=>job.id!==next.id && job.status==='active' && job.slots?.includes(slot));
    if(competing.length>=MAX_JOBS_PER_TICK) throw new Error(slot+' is full ('+MAX_JOBS_PER_TICK+'/'+MAX_JOBS_PER_TICK+'); pause or reschedule another job before enabling this slot');
  }
}
function slotLoadsFor(jobs){
  return Object.fromEntries(RUNNER_SLOTS.map(slot=>[slot, {active:jobs.filter(job=>job.status==='active' && job.slots?.includes(slot)).length,capacity:MAX_JOBS_PER_TICK}]));
}
async function ensureSeed() {
  const database = db();
  const ref = database.collection(JOBS).doc('tweets-draft-replenishment');
  const existing = await ref.get();
  if (existing.exists) return;
  await database.runTransaction(async (tx) => {
    const current = await tx.get(ref);
    if (!current.exists) tx.set(ref, { ...seedDraftJob(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), seedVersion: 1 });
  });
}
async function list(input = {}) {
  await ensureSeed();
  const result = await db().collection(JOBS).limit(100).get();
  const items = result.docs.map((snap) => ({ id: snap.id, ...snap.data() })).sort((a, b) => a.id.localeCompare(b.id));
  const slotLoads = slotLoadsFor(items);
  return { items, slotLoads, runnerSlots:RUNNER_SLOTS, maxJobsPerTick:MAX_JOBS_PER_TICK, timeZone: 'Asia/Tokyo', windowMinutes: MAX_WINDOW_MINUTES };
}
async function upsert(input = {}) {
  await ensureSeed();
  const id = validId(text(input.id, 80));
  const database = db(), ref = database.collection(JOBS).doc(id);
  const expectedRevision = input.expectedRevision == null ? null : Number(input.expectedRevision);
  if (expectedRevision !== null && (!Number.isInteger(expectedRevision) || expectedRevision < 1)) throw new Error('Invalid revision');
  return database.runTransaction(async (tx) => {
    const snap = await tx.get(ref), previous = snap.exists ? snap.data() : null;
    if (previous && expectedRevision !== previous.revision) throw new Error('Routine job revision mismatch');
    if (!previous && expectedRevision !== null) throw new Error('Routine job does not exist');
    const title = text(input.title ?? previous?.title, 180);
    if (input.instructionEdits !== undefined && input.instructions !== undefined) throw new Error('Pass either instructions or instructionEdits, not both');
    if (input.instructionEdits !== undefined && !previous) throw new Error('instructionEdits needs an existing routine job');
    const instructions = validatedInstructions(input.instructionEdits !== undefined
      ? applyTextEdits(previous.instructions, input.instructionEdits, 'instructionEdits')
      : (input.instructions ?? previous?.instructions));
    const status = text(input.status ?? previous?.status ?? 'paused', 20);
    const slots = validateSlots(input.slots ?? previous?.slots);
    if (!title || !instructions) throw new Error('Title and instructions are required');
    if (!['active', 'paused'].includes(status)) throw new Error('Invalid routine job status');
    const priority = text(input.priority ?? previous?.priority ?? (id==='tweets-draft-replenishment'?'critical':'normal'), 20);
    if (!(priority in PRIORITIES)) throw new Error('Invalid priority; choose critical, normal, or background');
    if (status==='active') {
      const scheduleSnap = await tx.get(database.collection(JOBS).limit(100));
      validateCapacity({id,status,slots},scheduleSnap.docs.map(doc=>({id:doc.id,...doc.data()})));
    }
    const next = {
      id, title, description: text(input.description ?? previous?.description, 1000),
      instructions, targetSystem: text(input.targetSystem ?? previous?.targetSystem, 120),
      status, slots, timeZone: 'Asia/Tokyo', priority,
      maxAccountsPerRun: Math.max(1, Math.min(50, Number(input.maxAccountsPerRun ?? previous?.maxAccountsPerRun ?? 10) || 10)),
      revision: (previous?.revision || 0) + 1,
      createdAt: previous?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    tx.set(ref, next);
    return next;
  });
}
function candidate(job, local) {
  if (job.status !== 'active') return null;
  const slot = (job.slots || []).filter((value) => {
    const [h, m] = value.split(':').map(Number);
    const offset = local.minute - (h * 60 + m);
    return offset >= -EARLY_WAKE_GRACE_MINUTES && offset < MAX_WINDOW_MINUTES;
  }).sort().pop();
  if (!slot) return null;
  return { slotKey: local.day + '@' + slot, runId: job.id + '--' + local.day.replace(/-/g, '') + '--' + slot.replace(':', '') };
}
function isStalledRun(run, nowMs) {
  const started = Date.parse(String(run?.startedAt ?? ''));
  return run?.status === 'running' && Number.isFinite(started) &&
    nowMs - started > STALLED_RUN_MS;
}
async function reconcileStalledRuns(nowMs = Date.now()) {
  const database = db();
  const snapshot = await database.collection(RUNS).where('status', '==', 'running').limit(50).get();
  let reconciled = 0;
  for (const item of snapshot.docs) {
    if (!isStalledRun(item.data(), nowMs)) continue;
    // Re-read inside a transaction: a legitimate finish always wins the race.
    const changed = await database.runTransaction(async (tx) => {
      const current = await tx.get(item.ref);
      if (!current.exists || !isStalledRun(current.data(), nowMs)) return false;
      tx.update(item.ref, {
        status: 'failed',
        resultSummary: 'RUNNER_DID_NOT_FINISH: claimed routine run exceeded 3h without routine_job_finish. Execution outcome is unverified; no specialist artifacts were inferred.',
        validation: 'Watchdog reconciliation only: specialist-system draft/brief IDs and counts were not read back. This is NOT a confirmed zero-save outcome.',
        result: { blockers: [{ code: 'RUNNER_DID_NOT_FINISH', runId: item.id }], reconciledAfterStall: true },
        finishedAt: new Date(nowMs).toISOString(),
      });
      return true;
    });
    if (changed) reconciled += 1;
  }
  return reconciled;
}
async function due(input = {}) {
  const now = input.at ? new Date(input.at).getTime() : Date.now();
  // Reconcile abandoned claims during the existing wake, without creating
  // another timer or interfering with due job discovery if cleanup fails.
  let reconciledStalledRuns = 0;
  try {
    reconciledStalledRuns = await reconcileStalledRuns(now);
  } catch (error) {
    console.error('[Routine Jobs] stale run reconciliation failed:', error);
  }
  const local = jst(now), state = await list();
  // Tweets has its own ChatGPT scheduled task; do not duplicate it in the shared wake-up.
  const candidates = state.items.filter(job=>job.id!=='tweets-draft-replenishment').map(job=>({job,slot:candidate(job,local)})).filter(item=>item.slot);
  // Fetch slot claims concurrently; ordering by priority avoids starving stock refills
  // or once-daily tasks when multiple jobs are eligible.
  const claims = await Promise.all(candidates.map(({slot})=>db().collection(RUNS).doc(slot.runId).get()));
  const items = candidates.filter((_,i)=>!claims[i].exists)
    .sort((a,b)=>(PRIORITIES[a.job.priority??(a.job.id==='tweets-draft-replenishment'?'critical':'normal')]??1)-(PRIORITIES[b.job.priority??(b.job.id==='tweets-draft-replenishment'?'critical':'normal')]??1)
      || (a.job.slots?.length||3)-(b.job.slots?.length||3)
      || a.job.id.localeCompare(b.job.id))
    .map(({job,slot})=>({...job,...slot}));
  return { generatedAt:new Date(now).toISOString(),timeZone:'Asia/Tokyo',items,
    slotLoads:state.slotLoads,capacity:MAX_JOBS_PER_TICK,
    reconciledStalledRuns,
    totalActive:state.items.filter(j=>j.status==='active').length };
}
// Explicit owner-requested operations use a stable per-request key, not a daily limit.
function manualWriterSlot(requestedKey, local, job, agent, runnerId) {
  const match = /^([0-9]{4}-[0-9]{2}-[0-9]{2})@(manual(?:[a-z0-9]{6})?)$/.exec(requestedKey);
  if (!match) return null;
  if (match[1] !== local.day || job.id !== 'tweets-draft-replenishment' ||
      job.status !== 'active' || agent !== 'chatgpt-manual-writer' || runnerId !== 'chatgpt-interactive') {
    throw new Error('Manual Writer exception is not authorized');
  }
  return {slotKey: requestedKey, runId: job.id + '--' + local.day.replace(/-/g, '') + '--' + match[2]};
}
async function claim(input = {}) {
  await ensureSeed();
  const id = validId(text(input.id, 80)), agent = text(input.agent, 120), requestedKey = text(input.slotKey, 32);
  if (!agent || !requestedKey) throw new Error('Agent and slotKey required');
  const local = jst(Date.now()), database = db();
  const jobRef = database.collection(JOBS).doc(id);
  return database.runTransaction(async (tx) => {
    const snap = await tx.get(jobRef);
    if (!snap.exists) throw new Error('Routine job not found');
    const job = snap.data();
    // Explicit, bounded owner-requested exception. Never impersonate a scheduled slot.
    const manual = manualWriterSlot(requestedKey, local, {...job,id}, agent, input.runnerId);
    if (id==='tweets-draft-replenishment' && !manual &&
        !isScheduledTweetsWriter(agent,input.runnerId)) {
      throw new Error('Scheduled Tweets refill is owned by the ChatGPT task');
    }
    const slot = manual || candidate(job, local);
    if (!slot || slot.slotKey !== requestedKey) throw new Error('Job not due in current schedule window');
    const runRef = database.collection(RUNS).doc(slot.runId);
    const previous = await tx.get(runRef);
    if (previous.exists) return { claimed: false, run: { id: slot.runId, ...previous.data() }, reason: 'already_claimed' };
    const run = { id: slot.runId, jobId: id, slotKey: slot.slotKey, status: 'running', agent, runnerId: text(input.runnerId, 120), jobRevision: job.revision, ...(manual ? { executionMode: 'manual-owner-request' } : {}), startedAt: new Date().toISOString(), finishedAt: null };
    tx.set(runRef, run);
    return { claimed: true, run, job };
  });
}
// A Writer completion must correspond to verified D1 drafts or a checked full inventory.
function assertTweetsWriterCompletion(run, result = {}) {
  if (run.jobId !== 'tweets-draft-replenishment') return;
  const ids = result.newDraftIds;
  const batches = result.trackedBatches;
  if (!Array.isArray(ids) || !Array.isArray(batches) || result.publishedCount !== 0 ||
      !Number.isInteger(result.newDraftCount) || result.newDraftCount !== ids.length ||
      ids.some(id => typeof id !== 'string' || !id.trim()) || new Set(ids).size !== ids.length) {
    throw new Error('Writer completion requires consistent verified draft IDs and zero publications');
  }
  if (!ids.length) {
    if (result.noOp !== true || result.inventoryVerified !== true || result.shortageCount !== 0 || batches.length) {
      throw new Error('Writer completion without drafts requires verified zero shortage');
    }
    return;
  }
  if (result.noOp === true || batches.some(batch => !Array.isArray(batch.verifiedDraftIds) ||
      batch.writerRoutineRunId !== run.id)) {
    throw new Error('Writer completion requires receipts from this run');
  }
  const verified = new Set(batches.flatMap(batch => batch.verifiedDraftIds));
  if (verified.size !== ids.length || ids.some(id => !verified.has(id))) {
    throw new Error('Writer completion IDs do not match tracked verified drafts');
  }
}
async function finish(input = {}) {
  const id = text(input.runId, 180), agent = text(input.agent, 120);
  const status = text(input.status, 20);
  if (!id || !agent || !['completed','failed'].includes(status)) throw new Error('runId, agent and completed/failed status required');
  const resultSummary = text(input.resultSummary, 3000);
  const validation = text(input.validation, 3000);
  if (status === 'completed' && !validation) throw new Error('Successful runs require validation evidence');
  if (status === 'failed' && !resultSummary) throw new Error('Failed runs require an error summary');
  const database = db(), ref = database.collection(RUNS).doc(id);
  return database.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new Error('Run not found');
    const run = snap.data();
    if (run.agent !== agent) throw new Error('Run is owned by another agent');
    if (run.status !== 'running') return { run, changed: false };
    if (status === 'completed') assertTweetsWriterCompletion(run, input.result);
    const patch = { status, resultSummary, validation, result: input.result && typeof input.result === 'object' ? input.result : {}, finishedAt: new Date().toISOString() };
    tx.update(ref, patch);
    return { run: { ...run, ...patch }, changed: true };
  });
}
// Portfolio reads compare the last closed window of each CURRENT active job,
 // not only the newest global rows (which can be dominated by a frequent job).
 // A missing claim is not a failed artifact, and a changed configuration is
 // not evidence that the previous slot was expected.
function latestClosedSlot(job, nowMs) {
  if (job.status !== 'active') return null;
  const today = jst(nowMs).day;
  const midnight = Date.parse(today+'T00:00:00+09:00');
  const slots = (job.slots || []).filter(slot=>RUNNER_SLOTS.includes(slot));
  const candidates = [midnight-86400000,midnight].flatMap(day=>slots.map(slot=>{
    const [h,m]=slot.split(':').map(Number);
    const start=day+(h*60+m)*60000;
    const date=jst(start).day;
    return {start,slotKey:date+'@'+slot,runId:job.id+'--'+date.replace(/-/g,'')+'--'+slot.replace(':','')};
  })).filter(slot=>slot.start+MAX_WINDOW_MINUTES*60000<=nowMs).sort((a,b)=>b.start-a.start);
  const slot=candidates[0];
  if(!slot) return null;
  const changedAt=Date.parse(job.updatedAt||job.createdAt||'');
  const configuration= !Number.isFinite(changedAt) ? 'unknown' :
    changedAt>slot.start-EARLY_WAKE_GRACE_MINUTES*60000 ? 'changed_since_window_start':'current_at_window_start';
  return {slotKey:slot.slotKey,runId:slot.runId,configuration};
}
function slotOutcome(slot, run, nowMs) {
  if(!run) return {...slot,recordStatus:slot.configuration==='current_at_window_start'?'not_recorded':'not_recorded_configuration_uncertain'};
  return {...slot,recordStatus:run.status,jobRevision:run.jobRevision??null,
    startedAt:run.startedAt??null,finishedAt:run.finishedAt??null,
    stalled:isStalledRun(run,nowMs),
    resultSummary:run.resultSummary??null,
    resultUnverified:run.result?.reconciledAfterStall===true||run.status==='running'};
}
async function activeJobCoverage(nowMs, database = db()) {
  const active=await database.collection(JOBS).where('status','==','active').limit(100).get();
  const jobs=active.docs.map(doc=>({id:doc.id,...doc.data()}));
  const items=await Promise.all(jobs.map(async job=>{
    const base={jobId:job.id,revision:job.revision??null,slots:job.slots};
    const slot=latestClosedSlot(job,nowMs);
    if(!slot) return {...base,recordStatus:'no_closed_slot'};
    try {
      const snap=await database.collection(RUNS).doc(slot.runId).get();
      return {...base,...slotOutcome(slot,snap.exists?snap.data():null,nowMs)};
    } catch {
      return {...base,...slot,recordStatus:'read_unavailable'};
    }
  }));
  return {basis:'last closed window of current active configuration; absence is not artifact failure',
    generatedAt:new Date(nowMs).toISOString(),complete:jobs.length<100 && items.every(item=>item.recordStatus!=='read_unavailable'),items};
}
async function runs(input = {}, database = db(), nowMs = Date.now()) {
  const limit = Math.max(1, Math.min(100, Number(input.limit) || 30));
  // A dashboard request for 30 rows must not read 300 Firestore documents.
  const scanLimit = input.jobId ? 300 : Math.min(300,Math.max(30,limit));
  const result = await database.collection(RUNS).orderBy('startedAt', 'desc').limit(scanLimit).get();
  const items = result.docs.map((snap) => ({ id: snap.id, ...snap.data() }))
    .filter((run) => !input.jobId || run.jobId === input.jobId)
    .sort((a,b) => String(b.startedAt).localeCompare(String(a.startedAt))).slice(0, limit)
    .map(run=>({...run,stalled:run.status==='running' && isStalledRun(run,nowMs)}));
  const response={ items, readLimit:scanLimit };
  // Default for the existing unfiltered MCP contract, including older connectors
  // which cannot send includeCoverage. Dashboard history opts out explicitly.
  if(input.includeCoverage!==false && !input.jobId){
    try { response.coverage=await activeJobCoverage(nowMs,database); }
    catch { response.coverage={complete:false,status:'unavailable',items:[]}; }
  }
  return response;
}
async function remove(input = {}) {
  if (input.confirm !== true) throw new Error('Explicit confirmation required');
  const id = validId(text(input.id, 80));
  const expectedRevision = Number(input.expectedRevision);
  if (!Number.isInteger(expectedRevision) || expectedRevision < 1) throw new Error('A valid expectedRevision is required');
  const database = db(), ref = database.collection(JOBS).doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new Error('Routine job not found: ' + id);
  const job = snap.data();
  if (Number(job.revision) !== expectedRevision) throw new Error('Routine job revision mismatch; reload before deleting');
  if (job.status !== 'paused') throw new Error('Only paused routine jobs can be permanently deleted');
  const history = await database.collection(RUNS).where('jobId', '==', id).limit(501).get();
  if (history.docs.length > 500) throw new Error('More than 500 routine-job runs found; deletion needs a reviewed batch');
  if (history.docs.some(doc => doc.data().status === 'running')) {
    throw new Error('A routine-job run is still running; finish it before deleting the job');
  }
  // Keep completed/failed run receipts as an audit trail; remove only the schedule definition.
  await ref.delete();
  return { id, title: job.title, preservedRunHistory: history.docs.length, deleted: true };
}

function isScheduledTweetsWriter(agent, runnerId) {
  return agent === 'chatgpt-routine-worker' && runnerId === 'chatgpt-scheduled-routine-jobs';
}
// Verify a real scheduled claim or an independent explicit manual request.
function isTweetsWriterClaim(run, job, nowMs = Date.now()) {
  if (!run || !job || run.jobId !== 'tweets-draft-replenishment') return false;
  const scheduled = /^tweets-draft-replenishment--\d{8}--(?:0430|1030|1430|2030)$/.test(run.id || '') &&
    isScheduledTweetsWriter(run.agent,run.runnerId);
  const manualTag = /^tweets-draft-replenishment--\d{8}--(manual(?:[a-z0-9]{6})?)$/.exec(run.id || '')?.[1];
  const manual = !!manualTag &&
    run.executionMode === 'manual-owner-request' && run.agent === 'chatgpt-manual-writer' &&
    run.runnerId === 'chatgpt-interactive' && Number.isFinite(Date.parse(run.startedAt)) &&
    run.id === 'tweets-draft-replenishment--' + jst(run.startedAt).day.replace(/-/g, '') + '--' + manualTag &&
    run.slotKey === jst(run.startedAt).day + '@' + manualTag;
  return (scheduled || manual) &&
    run.status === 'running' && job.status === 'active' && run.jobRevision === job.revision &&
    Number.isFinite(Date.parse(run.startedAt)) && Date.parse(run.startedAt) <= nowMs &&
    nowMs - Date.parse(run.startedAt) < 5 * 60 * 1000;
}
async function verifyTweetsWriterClaim(runId) {
  if (typeof runId !== 'string' || !/^tweets-draft-replenishment--\d{8}--(?:0430|1030|1430|2030|manual(?:[a-z0-9]{6})?)$/.test(runId)) return false;
  const database = db();
  const [r,j] = await Promise.all([database.collection(RUNS).doc(runId).get(),database.collection(JOBS).doc('tweets-draft-replenishment').get()]);
  return r.exists && j.exists && isTweetsWriterClaim({...r.data(),id:runId},j.data());
}

module.exports = { manualWriterSlot, isScheduledTweetsWriter, isTweetsWriterClaim, verifyTweetsWriterClaim, assertTweetsWriterCompletion, list, upsert, remove, due, claim, finish, runs, RUNNER_SLOTS, MAX_JOBS_PER_TICK, EARLY_WAKE_GRACE_MINUTES, STALLED_RUN_MS, isStalledRun, validatedInstructions, candidate, validateSlots, validateCapacity, slotLoadsFor, jst, latestClosedSlot, slotOutcome };

