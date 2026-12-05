#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const { runMarket } = require('../functions/worldMarketService');
async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 1 && !(args.length === 2 && args[1] === '--live-models')) {
    throw new Error('Usage: node scripts/world-market.js <scenario.json> [--live-models]');
  }
  const live = args[1] === '--live-models';
  const input = JSON.parse(fs.readFileSync(args[0], 'utf8'));
  if (!input || !input.scenario || Object.keys(input).some(k => !['scenario', 'variants'].includes(k))) {
    throw new Error('Expected { scenario, variants? }');
  }
  // No hidden database access: explicit opt-in only. References still require frozen versions.
  const resolver = live ? undefined : async () => { throw new Error('Model refs require --live-models'); };
  const result = await runMarket(input.scenario, { variants: input.variants, resolver });
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
