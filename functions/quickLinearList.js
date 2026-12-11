'use strict';
const bridge = require('./linearMcpBridge');
// Only the configured team's open issues; no credentials, descriptions or arbitrary MCP calls.
async function quickLinearList(client = bridge) {
  if (!client.isConfigured()) throw new Error('Linear is not configured');
  const rows = new Map(), seen = new Set();
  let cursor;
  do {
    const { data } = await client.callTool({ name: 'list_issues', arguments: {
      team: client.teamKey(), limit: 100, orderBy: 'updatedAt',
      fields: ['id','title','status','statusType','priority','project','url'],
      ...(cursor ? { cursor } : {}),
    }});
    if (!Array.isArray(data?.issues)) throw new Error('Invalid Linear issue response');
    for (const issue of data.issues) {
      const state = String(issue.statusType || '').toLowerCase();
      if (!['started','unstarted','backlog','triage'].includes(state) || !/^[A-Za-z][A-Za-z0-9_-]*-\d+$/.test(issue.id || '') || typeof issue.title !== 'string') continue;
      rows.set(issue.id, { id: issue.id, title: issue.title, status: String(issue.status || state),
        statusType: state, priority: Number(issue.priority?.value ?? issue.priority) || 0,
        project: typeof issue.project === 'string' ? issue.project : '', url: typeof issue.url === 'string' ? issue.url : '' });
    }
    if (!data.hasNextPage) break;
    cursor = data.cursor;
    if (typeof cursor !== 'string' || !cursor || seen.has(cursor) || seen.size >= 19) throw new Error('Linear pagination incomplete');
    seen.add(cursor);
  } while (cursor);
  return { items: [...rows.values()] };
}
module.exports = { quickLinearList };
