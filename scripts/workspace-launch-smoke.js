'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createLaunchService } = require('../functions/workspaceAutonomyLaunch');

function fixture(options={}) {
  const rows = new Map(), items = new Map([
    ['ready', { id: 'ready', status: 'ready', dependencies: [] }],
    ['blocked', { id: 'blocked', status: 'blocked', dependencies: [] }],
    ['depends', { id: 'depends', status: 'ready', dependencies: ['blocked'] }]
  ]);
  let tail = Promise.resolve(), claims = 0;
  const snap = value => ({ exists: value !== undefined, data: () => structuredClone(value) });
  const db = () => ({
    collection: () => ({ doc: id => ({ id, get: async () => snap(rows.get(id)) }) }),
    runTransaction: fn => {
      const result = tail.then(async () => {
        const writes = new Map();
        const tx = { get: async r => snap(writes.has(r.id) ? writes.get(r.id) : rows.get(r.id)),
          set: (r, v) => writes.set(r.id, structuredClone(v)) };
        const value = await fn(tx);
        for (const [id, v] of writes) rows.set(id, v);
        return value;
      });
      tail = result.catch(() => {});
      return result;
    }
  });
  const service = createLaunchService({ db, ...options,
    getWork: async ({ id }) => {
      if (!items.has(id)) throw Error('Missing work');
      return structuredClone(items.get(id));
    },
    claimWork: async input => {
      assert.equal(input.requireExecutable, true);
      const item = items.get(input.id);
      if (item.status !== 'ready' && !(item.status === 'running' && item.claimedBy === input.agent))
        throw Error('Work unavailable');
      claims++;
      const next = { ...item, status: 'running', claimedBy: input.agent, runId: 'existing-manager-run' };
      items.set(input.id, next); return structuredClone(next);
    },
    releaseWork: async ({ id }) => { items.set(id, { ...items.get(id), status: 'in_progress' }); }
  });
  return { service, items, rows, claims: () => claims };
}
const launchId = 'ws-123456789012';
const agent = 'test-agent';

test('request is idempotent and does not claim or imply work started', async () => {
  const f = fixture();
  const a = await f.service.request({ launchId, origin: 'workspace' });
  const b = await f.service.request({ launchId, origin: 'workspace' });
  assert.deepEqual(a, b); assert.equal(a.state, 'requested'); assert.equal(f.claims(), 0);
  await assert.rejects(f.service.request({ launchId: 'invalid', origin: 'workspace' }));
});
test('claim is exclusive, idempotent and distinct from a real-action report', async () => {
  const f = fixture(); await f.service.request({ launchId, origin: 'workspace' });
  const claimed = await f.service.claim({ launchId, agent, workItemId: 'ready' });
  assert.equal(claimed.launch.state, 'claimed'); assert.equal(claimed.work.status, 'running');
  assert.equal((await f.service.claim({ launchId, agent, workItemId: 'ready' })).launch.state, 'claimed');
  assert.equal(f.claims(), 1);
  await assert.rejects(f.service.claim({ launchId, agent: 'other', workItemId: 'ready' }));
  await assert.rejects(f.service.report({ launchId, agent: 'other', actionType: 'change', evidenceRef: 'ref', summary: 'result' }));
  const report = await f.service.report({ launchId, agent, actionType: 'verification',
    evidenceRef: 'https://example.com/actual-result', summary: '実物の検証結果を確認' });
  assert.equal(report.state, 'action_reported');
  assert.equal(report.action.actionType, 'verification');
  assert.equal((await f.service.status({ launchId })).action.evidenceRef, 'https://example.com/actual-result');
});
test('blocked work and unresolved dependencies do not become running', async () => {
  const f = fixture(); await f.service.request({ launchId, origin: 'chat' });
  for (const workItemId of ['blocked', 'depends']) {
    await assert.rejects(f.service.claim({ launchId, agent, workItemId }));
    assert.equal((await f.service.status({ launchId })).state, 'requested');
  }
  assert.equal(f.claims(), 0);
});
test('cancel prevents a late claim and reports active stop requests honestly', async () => {
  const f = fixture(); await f.service.request({ launchId, origin: 'workspace' });
  assert.equal((await f.service.cancel({ launchId })).state, 'cancelled');
  await assert.rejects(f.service.claim({ launchId, agent, workItemId: 'ready' }));
  const id2 = 'ws-abcdefghijkl';
  await f.service.request({ launchId: id2, origin: 'workspace' });
  await f.service.claim({ launchId: id2, agent, workItemId: 'ready' });
  assert.equal((await f.service.cancel({ launchId: id2 })).state, 'stop_requested');
  assert.equal(f.items.get('ready').status, 'running');
});
test('no-work requires evidence and cannot hide a claim', async () => {
  const f = fixture(); await f.service.request({ launchId, origin: 'chat' });
  await assert.rejects(f.service.no_work({ launchId, reason: 'none', evidence: [] }));
  const r = await f.service.no_work({ launchId, reason: '所有者の実行中', evidence: ['control_plane_overview'] });
  assert.equal(r.state, 'no_work');
  await assert.rejects(f.service.claim({ launchId, agent, workItemId: 'ready' }));
});
test('a report requires the live claim to match the launch', async () => {
  const f = fixture(); await f.service.request({ launchId, origin: 'chat' });
  await f.service.claim({ launchId, agent, workItemId: 'ready' });
  f.items.get('ready').claimedBy = 'another-agent';
  await assert.rejects(f.service.report({ launchId, agent, actionType: 'change', evidenceRef: 'ref', summary: 'result' }));
});

test('concurrent claims cannot start two workers for one launch', async () => {
  const f = fixture(); await f.service.request({ launchId, origin: 'workspace' });
  const results = await Promise.allSettled([
    f.service.claim({ launchId, agent, workItemId: 'ready' }),
    f.service.claim({ launchId, agent: 'other', workItemId: 'ready' })
  ]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(f.claims(), 1);
});

test('only one delivered turn can accept and claim; receipt is never exposed by status', async () => {
  const f=fixture();await f.service.request({launchId,origin:'workspace'});
  const results=await Promise.allSettled([
    f.service.accept({launchId,agent:'first'}),f.service.accept({launchId,agent:'second'})]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  const receipt=results.find(r=>r.status==='fulfilled').value;
  const owner=receipt.acceptedBy,other=owner==='first'?'second':'first';
  const status=await f.service.status({launchId});
  assert.equal(status.state,'accepted');assert.equal(status.acceptToken,undefined);
  assert.equal(status.acceptTokenHash,undefined);
  await assert.rejects(f.service.claim({launchId,agent:other,acceptToken:receipt.acceptToken,workItemId:'ready'}));
  await assert.rejects(f.service.no_work({launchId,agent:owner,reason:'none',evidence:['source']}));
  const result=await f.service.claim({launchId,agent:owner,acceptToken:receipt.acceptToken,workItemId:'ready'});
  assert.equal(result.launch.state,'claimed');assert.equal(f.claims(),1);
});

test('expired pre-claim receipts can be replaced and cannot claim afterward', async () => {
  let time=1000;const f=fixture({now:()=>time});
  await f.service.request({launchId,origin:'workspace'});
  const old=await f.service.accept({launchId,agent:'first'});
  time=old.acceptUntilMs+1;
  const next=await f.service.accept({launchId,agent:'second'});
  await assert.rejects(f.service.claim({launchId,agent:'first',acceptToken:old.acceptToken,workItemId:'ready'}));
  await f.service.claim({launchId,agent:'second',acceptToken:next.acceptToken,workItemId:'ready'});
  await assert.rejects(f.service.accept({launchId,agent:'third'}));
});

test('stop cancels an accepted launch before any work can be claimed', async () => {
  const f=fixture();await f.service.request({launchId,origin:'workspace'});
  const receipt=await f.service.accept({launchId,agent});
  assert.equal((await f.service.cancel({launchId})).state,'cancelled');
  await assert.rejects(f.service.claim({launchId,agent,acceptToken:receipt.acceptToken,workItemId:'ready'}));
  assert.equal(f.claims(),0);
});
