'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const rows = new Map();
let sequence = 0;
let memoryReads = 0;
const clone = value => value === undefined ? undefined : structuredClone(value);
function collection(name) {
  return { doc(id = 'generated-' + (++sequence)) {
    const key = name + '/' + id;
    return { id, key, async get() {
      if (name === 'agentMemories') memoryReads++;
      return { id, exists: rows.has(key), data: () => clone(rows.get(key)) };
    }};
  }};
}
const db = {
  collection,
  batch() {
    const writes = [];
    return {
      set(ref, value) { writes.push([ref.key, clone(value)]); },
      async commit() { for (const [key, value] of writes) rows.set(key, value); }
    };
  }
};
const dbPath = require.resolve('../functions/documentDb');
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true,
  exports: { getDocumentDb: () => db, FieldValue: { serverTimestamp: () => '2026-12-02T00:00:00Z' } }
};
const store = require('../functions/outputStore');
const good = 'a'.repeat(64);
const missing = 'b' + good.slice(1);
const notPlan = 'c'.repeat(64);
rows.set('agentMemories/' + good, { observation: '実行前固定JSON={"arms":[]}' });
rows.set('agentMemories/' + notPlan, { observation: 'ordinary research note' });
const queued = planId => ({
  title: 'Fixed experiment', type: 'siwc_skill_execution_request',
  content: 'Fixed plan', confirm: true,
  metadata: { protocol: 'my-portal-siwc-v1', state: 'queued', planId }
});
const countOutputs = () => [...rows.keys()].filter(key => /^(outputs|output_versions)\//.test(key)).length;

test('a one-character plan ID typo fails before any output or version write', async () => {
  const before = countOutputs();
  await assert.rejects(store.create(queued(missing)), /Memory not found/);
  assert.equal(countOutputs(), before);
});
test('an existing non-plan memory cannot become a queued execution', async () => {
  const before = countOutputs();
  await assert.rejects(store.create(queued(notPlan)), /does not contain a fixed execution plan/);
  assert.equal(countOutputs(), before);
});
test('valid fixed plan queues successfully with its exact ID', async () => {
  const result = await store.create(queued(good));
  assert.equal(result.item.metadata.planId, good);
  assert.equal(result.item.metadata.state, 'queued');
  assert.ok(rows.has('output_versions/' + result.item.currentVersionId));
});
test('ordinary output creation does not read agent memories', async () => {
  const before = memoryReads;
  const result = await store.create({title:'Ordinary note', content:'text', confirm:true});
  assert.equal(result.item.type, 'other');
  assert.equal(memoryReads, before);
});
