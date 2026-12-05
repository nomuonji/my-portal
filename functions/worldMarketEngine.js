'use strict';
const { createHash } = require('node:crypto');

const ENGINE_VERSION = '0.1.0';
const LABEL = 'SYNTHETIC_UNCALIBRATED';
const MAX_PEOPLE = 10000;
const MAX_MONEY = 1000000000;
const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const VERSION = /^[0-9]+(?:\.[0-9]+){0,2}$/;
function fail(message) { throw new Error('WORLD_MARKET_INVALID: ' + message); }
function object(value, name, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(name + ' must be an object');
  for (const key of Object.keys(value)) if (!allowed.includes(key)) fail(name + ': unknown field ' + key);
  return value;
}
function integer(value, name, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max) fail(name + ' outside integer bounds');
  return value;
}
function identifier(value, name) {
  if (typeof value !== 'string' || !ID.test(value)) fail(name + ' invalid id');
  return value;
}
function normalizeRef(ref) {
  object(ref, 'modelRef', ['id', 'version', 'revision']);
  if (typeof ref.version !== 'string' || !VERSION.test(ref.version)) fail('modelRef requires explicit version');
  return { id: identifier(ref.id, 'modelRef'), version: ref.version,
    revision: integer(ref.revision, 'model revision', 1, Number.MAX_SAFE_INTEGER) };
}
function normalizeScenario(input) {
  object(input, 'scenario', ['seed', 'currency', 'product', 'cohorts']);
  const seed = integer(input.seed, 'seed', 0, 0xffffffff);
  if (typeof input.currency !== 'string' || !/^[A-Z]{3}$/.test(input.currency)) fail('currency requires three uppercase letters');
  const p = object(input.product, 'product', ['id', 'price', 'stock', 'unitCost', 'fixedCost']);
  const product = { id: identifier(p.id, 'product'), price: integer(p.price, 'price', 0, MAX_MONEY),
    stock: integer(p.stock, 'stock', 0, MAX_PEOPLE),
    unitCost: p.unitCost == null ? null : integer(p.unitCost, 'unitCost', 0, MAX_MONEY),
    fixedCost: p.fixedCost == null ? null : integer(p.fixedCost, 'fixedCost', 0, MAX_MONEY) };
  if (!Array.isArray(input.cohorts) || input.cohorts.length < 1 || input.cohorts.length > 100) fail('cohorts size');
  const seen = new Set();
  const cohorts = input.cohorts.map((raw) => {
    const c = object(raw, 'cohort', ['id', 'population', 'budget', 'willingnessToPay', 'awarenessBps', 'modelRef']);
    const id = identifier(c.id, 'cohort');
    if (seen.has(id)) fail('duplicate cohort ' + id);
    seen.add(id);
    return { id, population: integer(c.population, 'population', 1, MAX_PEOPLE),
      budget: integer(c.budget, 'budget', 0, MAX_MONEY),
      willingnessToPay: integer(c.willingnessToPay, 'willingnessToPay', 0, MAX_MONEY),
      awarenessBps: integer(c.awarenessBps, 'awarenessBps', 0, 10000),
      modelRef: c.modelRef == null ? null : normalizeRef(c.modelRef) };
  }).sort((a, b) => a.id.localeCompare(b.id, 'en'));
  if (cohorts.reduce((sum, c) => sum + c.population, 0) > MAX_PEOPLE) fail('total population too large');
  return { seed, currency: input.currency, product, cohorts };
}
// Buyer-keyed streams: intervention and cohort order do not change a buyer's awareness draw or priority.
function draw(seed, buyerId, stream) {
  return createHash('sha256').update(JSON.stringify([seed, buyerId, stream])).digest().readUInt32BE(0);
}
function simulateMarket(input) {
  const scenario = normalizeScenario(input);
  const { seed, product, cohorts } = scenario;
  const buyers = [];
  const byCohort = new Map();
  for (const c of cohorts) {
    byCohort.set(c.id, { id: c.id, modelRef: c.modelRef, population: c.population, aware: 0, eligible: 0,
      purchased: 0, stockout: 0, spent: 0, budgetRemaining: c.population * c.budget });
    for (let i = 0; i < c.population; i++) {
      const id = c.id + ':' + i;
      buyers.push({ id, c, priority: draw(seed, id, 'priority'), awareness: draw(seed, id, 'awareness') });
    }
  }
  buyers.sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id, 'en'));
  let stock = product.stock;
  const transactions = [];
  for (const b of buyers) {
    const { c } = b;
    const stats = byCohort.get(c.id);
    if (b.awareness / 0x100000000 >= c.awarenessBps / 10000) continue;
    stats.aware++;
    if (product.price > c.budget || product.price > c.willingnessToPay) continue;
    stats.eligible++;
    if (stock === 0) { stats.stockout++; continue; }
    stock--;
    stats.purchased++;
    stats.spent += product.price;
    stats.budgetRemaining -= product.price;
    transactions.push({ buyerId: b.id, cohortId: c.id, productId: product.id, amount: product.price });
  }
  const outcomes = [...byCohort.values()];
  const sold = transactions.length;
  const revenue = sold * product.price;
  const profit = product.unitCost === null || product.fixedCost === null ? null
    : revenue - sold * product.unitCost - product.fixedCost;
  return { engineVersion: ENGINE_VERSION, label: LABEL, scenario, outcomes, transactions,
    totals: { population: buyers.length, aware: outcomes.reduce((s, c) => s + c.aware, 0),
      eligible: outcomes.reduce((s, c) => s + c.eligible, 0), sold, stockRemaining: stock, revenue,
      profit, initialBuyerBudget: cohorts.reduce((s, c) => s + c.population * c.budget, 0),
      remainingBuyerBudget: outcomes.reduce((s, c) => s + c.budgetRemaining, 0) },
    limitations: ['Explicit synthetic assumptions, not observed demand or a forecast.',
      'One period, one product, homogeneous within each cohort, no competition or word of mouth.',
      'Model references supply qualitative context only; no numeric values derived from model text.'] };
}
function compareMarket(input, variants) {
  const baseline = simulateMarket(input);
  if (!Array.isArray(variants) || variants.length < 1 || variants.length > 20) fail('variants size');
  const ids = new Set();
  return { label: LABEL, baseline, variants: variants.map(raw => {
    const v = object(raw, 'variant', ['id', 'price', 'stock', 'awarenessBps']);
    const id = identifier(v.id, 'variant');
    if (ids.has(id)) fail('duplicate variant');
    ids.add(id);
    const awareness = v.awarenessBps === undefined ? {} : object(v.awarenessBps, 'awareness overrides', baseline.scenario.cohorts.map(c => c.id));
    const product = { ...baseline.scenario.product };
    if (Object.hasOwn(v, 'price')) product.price = v.price;
    if (Object.hasOwn(v, 'stock')) product.stock = v.stock;
    const scenario = { ...baseline.scenario, product, cohorts: baseline.scenario.cohorts.map(c => ({
      ...c, awarenessBps: Object.hasOwn(awareness, c.id) ? awareness[c.id] : c.awarenessBps
    })) };
    const run = simulateMarket(scenario);
    return { id, run, delta: { sold: run.totals.sold - baseline.totals.sold,
      revenue: run.totals.revenue - baseline.totals.revenue, aware: run.totals.aware - baseline.totals.aware,
      profit: run.totals.profit === null || baseline.totals.profit === null ? null : run.totals.profit - baseline.totals.profit } };
  }) };
}
module.exports = { ENGINE_VERSION, LABEL, normalizeScenario, simulateMarket, compareMarket,
  object, integer, identifier, normalizeRef, draw, fail, MAX_PEOPLE, MAX_MONEY };
