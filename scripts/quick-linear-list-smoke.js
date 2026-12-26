'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { quickLinearList } = require('../functions/quickLinearList');

function clientFor(issues, calls = []) {
  return {
    isConfigured: () => true,
    teamKey: () => 'MY',
    async callTool(request) {
      calls.push(request);
      if (request.name === 'RetrieveEntities') {
        assert.deepEqual(request.arguments.entities, [{ type: 'Team', id: 'MY' }]);
        return { data: { entities: [{ type: 'Team', id: 'team-uuid', key: 'MY' }] } };
      }
      assert.equal(request.name, 'ListIssues');
      const { view, limit, skip, select } = request.arguments;
      assert.deepEqual(view, { type: 'Team', teamId: 'team-uuid', facet: 'all' });
      assert.equal(limit, 50);
      assert.equal(select.statusType, true);
      assert.equal(select.identifier, true);
      assert.equal(select.description, undefined);
      const page = issues.slice(skip, skip + limit);
      return { data: { page: { offset: skip, count: page.length, hasMore: skip + page.length < issues.length }, issues: page } };
    },
  };
}

test('uses the current Linear contract, pages and returns only open issues', async () => {
  const issues = Array.from({ length: 54 }, (_, i) => ({
    identifier: 'MY-' + (i + 1), title: 'Issue ' + i, status: 'Todo',
    statusType: i === 1 ? 'completed' : i === 2 ? 'canceled' : 'unstarted',
    priority: 'High', project: { name: 'Project' }, url: 'https://linear.app/example', description: 'private',
  }));
  const calls = [];
  const { items } = await quickLinearList(clientFor(issues, calls));
  assert.equal(items.length, 52);
  assert.deepEqual(items[0], { id: 'MY-1', title: 'Issue 0', status: 'Todo', statusType: 'unstarted',
    priority: 2, project: 'Project', url: 'https://linear.app/example' });
  assert.ok(items.some(item => item.id === 'MY-54'));
  assert.ok(!items.some(item => item.id === 'MY-2'));
  assert.equal(calls[0].name, 'RetrieveEntities');
});

test('caps at 500 open issues even when closed issues occur between pages', async () => {
  const issues = Array.from({ length: 800 }, (_, i) => ({
    identifier: 'MY-' + (i + 1), title: 'Issue', statusType: i % 4 === 0 ? 'completed' : 'started',
    priority: 'Urgent',
  }));
  const { items } = await quickLinearList(clientFor(issues));
  assert.equal(items.length, 500);
  assert.equal(items[0].priority, 1);
  assert.equal(new Set(items.map(x => x.id)).size, 500);
});

test('rejects malformed pages, missing teams and unconfigured connections', async () => {
  await assert.rejects(quickLinearList({ isConfigured: () => false }), /not configured/);
  const client = { isConfigured: () => true, teamKey: () => 'MY',
    callTool: async () => ({ data: { entities: [] } }) };
  await assert.rejects(quickLinearList(client), /team not found/);
  client.callTool = async ({ name }) => name === 'RetrieveEntities'
    ? { data: { entities: [{ type: 'Team', id: 'team-uuid', key: 'MY' }] } }
    : { data: { page: { offset: 0, count: 0, hasMore: true }, issues: [] } };
  await assert.rejects(quickLinearList(client), /pagination incomplete/);
});

test('rejects overlapping pages instead of returning an incomplete list', async () => {
  const issues = Array.from({ length: 51 }, (_, i) => ({ identifier: 'MY-' + (i + 1), title: 'Issue', statusType: 'started' }));
  issues[50].identifier = 'MY-1';
  await assert.rejects(quickLinearList(clientFor(issues)), /pagination changed/);
});
