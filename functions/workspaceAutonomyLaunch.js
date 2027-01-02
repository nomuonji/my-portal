'use strict';

const { randomUUID } = require('node:crypto');
const { createHash } = require('node:crypto');
const COLLECTION = 'memos/agent-control/workspaceLaunches';
const ID = /^ws-[a-zA-Z0-9_-]{12,100}$/;
const ACTIONS = new Set(['source_read', 'change', 'verification', 'handoff']);
const ACCEPT_MS = 5 * 60 * 1000;
const digest = value => createHash('sha256').update(value).digest('hex');

// Returned by the conversation bootstrap. It is guidance for the host agent,
// not a claim that a background process has been started.
const START_PROTOCOL = Object.freeze({
  when: '本人が「動いて」「うごいて」と継続作業の開始・再開を指示した時',
  tool: 'portal_workspace_open',
  steps: [
    'request を origin=chat と一意の launchId で記録する。Workspace からの指示では同じIDを使う。',
    '最初の操作で accept に agent を指定し、返された acceptToken を保持する。受領を拒否された重複応答は作業しない。',
    'control_plane_overview と task_intake_pending で最新の直接依頼、停止条件、担当を照合する。',
    '実行可能な workItemId、同じ agent、acceptToken を指定して claim し、返された launch.claimAgent を以後の担当名に使う。',
    '同じ応答内で対象の原典取得・変更・検証などの実操作を行い、その結果を report に actionType、evidenceRef、summary と共に記録する。',
    '検証と引き継ぎ後、親目標が未達なら次の許可済み作業を選ぶ。仕事がない場合だけ根拠付き no_work を記録する。'
  ],
  fallback: 'portal_workspace_open の launch が使えなければ workspace_autonomy_launch を使う。両方使えない場合も既存の work_item_claim から実操作を進め、記録不能を明示する。',
  boundary: '目標有効化や claim は実操作の完了を意味しない。停止条件と既存担当を守り、定期タスクは作成しない。'
});

function createLaunchService({ db, getWork, claimWork, releaseWork, now = Date.now, token = randomUUID }) {
  const ref = id => {
    if (typeof id !== 'string' || !ID.test(id)) throw Error('Invalid launchId');
    return db().collection(COLLECTION).doc(id);
  };
  const str = (v, name, max) => {
    if (typeof v !== 'string' || !v.trim() || v.length > max) throw Error('Invalid ' + name);
    return v.trim();
  };
  const publicRecord = row => {
    if (!row) throw Error('Launch not found');
    const { claimToken, acceptTokenHash, ...safe } = row;
    return safe;
  };
  const read = async id => {
    const snap = await ref(id).get();
    if (!snap.exists) throw Error('Launch not found');
    return publicRecord(snap.data());
  };
  const change = async (id, fn) => db().runTransaction(async tx => {
    const r = ref(id), snap = await tx.get(r);
    const current = snap.exists ? snap.data() : null;
    const next = fn(current);
    if (next !== current) tx.set(r, next);
    return publicRecord(next);
  });

  async function request({ launchId, origin }) {
    if (!['workspace', 'chat'].includes(origin)) throw Error('Invalid origin');
    return change(launchId, current => current || {
      launchId, origin, state: 'requested', requestedAt: new Date(now()).toISOString()
    });
  }

  // A follow-up can be delivered more than once. Only one conversation turn
  // receives the token needed to claim work. An abandoned pre-claim lease can
  // be replaced after expiry; an active work claim is never replaced here.
  async function accept({ launchId, agent }) {
    const owner = str(agent, 'agent', 120), acceptToken = token();
    const launch = await change(launchId, current => {
      if (!current || current.stopRequested ||
          !(current.state === 'requested' || (current.state === 'accepted' && current.acceptUntilMs <= now())))
        throw Error('Launch is already received or stopped');
      return { ...current, state: 'accepted', acceptedBy: owner, acceptedAt: new Date(now()).toISOString(),
        acceptUntilMs: now() + ACCEPT_MS, acceptTokenHash: digest(acceptToken) };
    });
    return { ...launch, acceptToken };
  }

  function checkAcceptance(current, input) {
    if (!current.acceptTokenHash) return; // legacy direct claim of a requested launch
    if (current.acceptUntilMs <= now() || current.acceptedBy !== input.agent ||
        typeof input.acceptToken !== 'string' || digest(input.acceptToken) !== current.acceptTokenHash)
      throw Error('Launch receipt is missing, expired or owned by another agent');
  }

  async function claim(input) {
    const launchId = input.launchId;
    const agent = str(input.agent, 'agent', 120);
    const workItemId = str(input.workItemId, 'workItemId', 160);
    const claimToken = token();
    const reserved = await change(launchId, current => {
      if (!current) throw Error('Launch not found');
      if (current.stopRequested || ['cancelled','stop_requested','no_work'].includes(current.state))
        throw Error('Launch is stopped or closed');
      if (['claimed','action_reported'].includes(current.state)) {
        if (current.agent === agent && current.workItemId === workItemId) return current;
        throw Error('Launch already claimed');
      }
      if (current.state === 'claiming' && now() - current.claimStartedMs < 30000)
        throw Error('Launch claim in progress');
      if (!['requested','accepted','claiming'].includes(current.state)) throw Error('Launch cannot be claimed');
      checkAcceptance(current, input);
      return { ...current, state: 'claiming', agent, claimAgent: 'workspace-' + launchId, workItemId, claimToken, claimStartedMs: now() };
    });
    if (['claimed','action_reported'].includes(reserved.state)) {
      const work = await getWork({ id: workItemId });
      if (work.status !== 'running' || work.claimedBy !== reserved.claimAgent) throw Error('Work claim is no longer active');
      return { launch: reserved, work };
    }
    try {
      const item = await getWork({ id: workItemId });
      const sameRun = item.status === 'running' && item.claimedBy === reserved.claimAgent;
      if (!['ready','in_progress'].includes(item.status) && !sameRun)
        throw Error('Work item is not executable: ' + item.status);
      for (const id of item.dependencies || []) {
        const dependency = await getWork({ id });
        if (!['done','completed'].includes(dependency.status))
          throw Error('Unresolved dependency: ' + id);
      }
      const work = await claimWork({
        id: workItemId, agent: reserved.claimAgent, runnerId: input.runnerId,
        model: input.model, availableCapabilities: input.availableCapabilities,
        availableTools: input.availableTools, leaseMinutes: input.leaseMinutes,
        requireExecutable: true
      });
      const launch = await change(launchId, current => {
        if (!current || current.claimToken !== claimToken) throw Error('Launch claim changed');
        if (current.stopRequested) return { ...current, state: 'cancelled', claimToken: null };
        return { ...current, state: 'claimed', claimToken: null, acceptTokenHash: null, claimedAt: new Date(now()).toISOString() };
      });
      if (launch.state === 'cancelled') {
        await releaseWork({ id: workItemId, agent: reserved.claimAgent, status: 'in_progress', resultSummary: '開始要求が停止されました。' });
        throw Error('Launch stopped during claim');
      }
      return { launch, work };
    } catch (error) {
      await change(launchId, current => {
        if (!current || current.claimToken !== claimToken || current.state !== 'claiming') return current;
        return { ...current, state: current.stopRequested ? 'cancelled' : current.acceptTokenHash ? 'accepted' : 'requested',
          claimToken: null, lastError: String(error.message || error).slice(0, 500) };
      });
      throw error;
    }
  }

  async function report({ launchId, agent, actionType, evidenceRef, summary }) {
    if (!ACTIONS.has(actionType)) throw Error('Invalid actionType');
    const evidence = str(evidenceRef, 'evidenceRef', 500);
    const description = str(summary, 'summary', 800);
    const launch = await read(launchId);
    if (!['claimed','action_reported'].includes(launch.state) || launch.agent !== agent)
      throw Error('Launch is not owned by this agent');
    const work = await getWork({ id: launch.workItemId });
    if (work.status !== 'running' || work.claimedBy !== launch.claimAgent)
      throw Error('Work item claim is no longer active');
    return change(launchId, current => {
      if (!current || current.agent !== agent || !['claimed','action_reported'].includes(current.state))
        throw Error('Launch state changed');
      if (current.state === 'action_reported') return current;
      return { ...current, state: 'action_reported', action: { actionType, evidenceRef: evidence,
        summary: description, reportedAt: new Date(now()).toISOString() } };
    });
  }

  async function noWork(input) {
    const { launchId, reason, evidence } = input;
    const why = str(reason, 'reason', 800);
    if (!Array.isArray(evidence) || !evidence.length || evidence.length > 5)
      throw Error('Provide evidence from current sources');
    const refs = evidence.map(v => str(v, 'evidence', 500));
    return change(launchId, current => {
      if (!current || !['requested','accepted'].includes(current.state) || current.stopRequested) throw Error('Launch is not pending');
      checkAcceptance(current, input);
      return { ...current, state: 'no_work', acceptTokenHash: null, reason: why, evidence: refs, closedAt: new Date(now()).toISOString() };
    });
  }

  async function cancel({ launchId }) {
    return change(launchId, current => {
      if (!current) throw Error('Launch not found');
      if (['cancelled','no_work'].includes(current.state)) return current;
      const state = ['requested','accepted'].includes(current.state) ? 'cancelled' : current.state === 'claiming' ? 'claiming' : 'stop_requested';
      return { ...current, state, ...(state === 'cancelled' ? { acceptTokenHash: null } : {}),
        stopRequested: true, stopRequestedAt: new Date(now()).toISOString() };
    });
  }

  return { request, accept, status: ({ launchId }) => read(launchId), claim, report, no_work: noWork, cancel };
}

function invoke(input) {
  const { getDocumentDb } = require('./documentDb');
  const store = require('./contextStore');
  const service = createLaunchService({
    db: () => getDocumentDb(process.env.AGENT_IDEAS_DATABASE_ID || '(default)'),
    getWork: store.workItemGet, claimWork: store.workItemClaim, releaseWork: store.workItemRelease
  });
  const operation = input?.operation;
  if (!Object.hasOwn(service, operation)) throw Error('Invalid launch operation');
  return service[operation](input);
}
module.exports = { createLaunchService, invoke, START_PROTOCOL };
