'use strict';
const bridge = require('./linearMcpBridge');

const PAGE_SIZE = 50;
const MAX_ITEMS = 500;
const MAX_PAGES = 100;
const OPEN = new Set(['started', 'unstarted', 'backlog', 'triage']);
const PRIORITY = { 'no priority': 0, urgent: 1, high: 2, medium: 3, low: 4 };

function projectName(project) {
  return typeof project === 'string' ? project : String(project?.name || '');
}

function priorityValue(value) {
  if (typeof value === 'number') return value >= 0 && value <= 4 ? value : 0;
  return PRIORITY[String(value || '').toLowerCase()] ?? 0;
}

// The Linear MCP exposes RetrieveEntities and ListIssues with offset pagination.
async function quickLinearList(client = bridge) {
  if (!client.isConfigured()) throw new Error('Linear is not configured');
  const key = client.teamKey();
  const teamResult = await client.callTool({
    name: 'RetrieveEntities',
    arguments: { entities: [{ type: 'Team', id: key }], selectByType: { Team: { id: true, key: true } } },
  });
  const team = teamResult.data?.entities?.find(x => x.type === 'Team' && x.key?.toUpperCase() === key.toUpperCase());
  if (!team?.id) throw new Error('Linear team not found: ' + key);

  async function page(index) {
    const skip = index * PAGE_SIZE;
    const { data } = await client.callTool({
      name: 'ListIssues',
      arguments: {
        view: { type: 'Team', teamId: team.id, facet: 'all' },
        limit: PAGE_SIZE, skip, orderBy: 'updatedAt', orderDirection: 'DESC',
        select: { identifier: true, title: true, status: true, statusType: true,
          priority: true, project: { select: { name: true } }, url: true },
      },
    });
    if (!Array.isArray(data?.issues) || data?.page?.offset !== skip ||
        typeof data.page.hasMore !== 'boolean' || data.page.count !== data.issues.length ||
        (data.page.hasMore && data.issues.length === 0)) {
      throw new Error('Linear pagination incomplete');
    }
    return data;
  }

  const rows = new Map(), seen = new Set();
  function consume(data) {
    for (const issue of data.issues) {
      if (!issue.identifier || seen.has(issue.identifier)) throw new Error('Linear pagination changed; retry');
      seen.add(issue.identifier);
      const state = String(issue.statusType || '').toLowerCase();
      if (!OPEN.has(state) || !/^[A-Za-z][A-Za-z0-9_-]*-\d+$/.test(issue.identifier) || typeof issue.title !== 'string') continue;
      rows.set(issue.identifier, { id: issue.identifier, title: issue.title, status: String(issue.status || state),
        statusType: state, priority: priorityValue(issue.priority),
        project: projectName(issue.project), url: typeof issue.url === 'string' ? issue.url : '' });
      if (rows.size >= MAX_ITEMS) break;
    }
    return rows.size >= MAX_ITEMS || !data.page.hasMore;
  }

  // Fetch the first page alone, then small batches to keep function latency bounded.
  if (consume(await page(0))) return { items: [...rows.values()] };
  for (let start = 1; start < MAX_PAGES; start += 4) {
    const batch = await Promise.all(Array.from({ length: Math.min(4, MAX_PAGES - start) }, (_, i) => page(start + i)));
    for (const data of batch) {
      if (consume(data)) return { items: [...rows.values()] };
    }
  }
  throw new Error('Linear pagination incomplete');
}
module.exports = { quickLinearList };
