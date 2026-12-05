'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { simulateMarket, compareMarket, LABEL } = require('../functions/worldMarketEngine');
const { runMarket } = require('../functions/worldMarketService');

const sample = () => ({ seed: 7, currency: 'JPY', product: { id: 'book', price: 100, stock: 30, unitCost: 40, fixedCost: 50 },
  cohorts: [
    { id: 'limited', population: 10, budget: 70, willingnessToPay: 120, awarenessBps: 10000 },
    { id: 'uninterested', population: 5, budget: 300, willingnessToPay: 90, awarenessBps: 10000 },
    { id: 'ready', population: 20, budget: 150, willingnessToPay: 130, awarenessBps: 10000 },
    { id: 'unaware', population: 8, budget: 150, willingnessToPay: 130, awarenessBps: 0 }
  ] });
const ref = { id: 'sample-consumer', version: '1.0', revision: 2 };
test('known results: budget, willingness and awareness are independent constraints', () => {
  const run = simulateMarket(sample());
  assert.equal(run.label, LABEL);
  assert.equal(run.totals.aware, 35);
  assert.equal(run.totals.eligible, 20);
  assert.equal(run.totals.sold, 20);
  assert.equal(run.totals.stockRemaining, 10);
  assert.equal(run.totals.revenue, 2000);
  assert.equal(run.totals.profit, 1150);
  assert.equal(run.totals.initialBuyerBudget, 6400);
  assert.equal(run.totals.remainingBuyerBudget, 4400);
  assert.deepEqual(run.transactions.map(t => t.cohortId), Array(20).fill('ready'));
  assert.equal(new Set(run.transactions.map(t => t.buyerId)).size, 20);
});
test('stock scarcity, conservation, no overspending, and no duplicate sale across seeds', () => {
  for (let seed = 0; seed < 30; seed++) {
    const input = sample();
    input.seed = seed;
    input.product.stock = 4;
    input.cohorts[0].budget = 150;
    input.cohorts[0].awarenessBps = 3700;
    const run = simulateMarket(input);
    const total = run.totals;
    assert.equal(total.sold, 4);
    assert.equal(total.sold + total.stockRemaining, input.product.stock);
    assert.equal(total.initialBuyerBudget - total.remainingBuyerBudget, total.revenue);
    assert.equal(run.transactions.reduce((sum, t) => sum + t.amount, 0), total.revenue);
    assert.equal(new Set(run.transactions.map(t => t.buyerId)).size, total.sold);
    for (const c of run.outcomes) {
      const source = input.cohorts.find(v => v.id === c.id);
      assert.ok(c.purchased <= c.eligible && c.eligible <= c.aware && c.aware <= c.population);
      assert.equal(c.eligible, c.purchased + c.stockout);
      assert.equal(c.budgetRemaining + c.spent, source.population * source.budget);
      assert.ok(c.budgetRemaining >= 0);
    }
  }
});
test('reproducible, invariant to input cohort order, priority does not simply follow cohort order', () => {
  const input = sample();
  input.product.stock = 8;
  input.cohorts[0].budget = 150;
  input.cohorts[0].awarenessBps = 5300;
  const before = simulateMarket(input);
  assert.deepEqual(simulateMarket(input), before);
  assert.deepEqual(simulateMarket({ ...input, cohorts: [...input.cohorts].reverse() }), before);
  const variants = new Set(Array.from({length: 20}, (_, seed) =>
    JSON.stringify(simulateMarket({...input, seed}).transactions.map(t => t.buyerId))));
  assert.ok(variants.size > 1);
  assert.ok(Array.from({length:20}, (_, seed) => simulateMarket({...input,seed})).some(r=>r.transactions.some(t=>t.cohortId==='limited')));
});
test('same seed counterfactuals separate reach, sales, and revenue', () => {
  const input = sample();
  input.product.stock = 100;
  const result = compareMarket(input, [
    {id:'discount',price:70}, {id:'no-stock',stock:0},
    {id:'more-awareness',awarenessBps:{unaware:10000}}
  ]);
  assert.equal(result.variants[0].run.totals.sold, 35);
  assert.equal(result.variants[0].delta.sold, 15);
  assert.equal(result.variants[0].delta.aware, 0);
  assert.equal(result.variants[0].delta.revenue, 450);
  assert.equal(result.variants[1].run.totals.sold, 0);
  assert.equal(result.variants[1].delta.aware, 0);
  assert.equal(result.variants[2].delta.sold, 8);
  assert.equal(result.variants[2].delta.aware, 8);
  assert.equal(result.baseline.totals.sold, 20);
});
test('common awareness draw across an awareness intervention', () => {
  const input = sample();
  input.product.stock = 100;
  input.cohorts[2].awarenessBps = 3000;
  const result = compareMarket(input,[{id:'wider',awarenessBps:{ready:7000}}]);
  const ids = new Set(result.variants[0].run.transactions.map(t => t.buyerId));
  assert.ok(result.baseline.transactions.every(t=>ids.has(t.buyerId)));
});
test('unknown cost is unknown profit, including counterfactual delta', () => {
  const input = sample(); delete input.product.fixedCost;
  const result = compareMarket(input,[{id:'cheap',price:90}]);
  assert.equal(result.baseline.totals.profit, null);
  assert.equal(result.variants[0].delta.profit, null);
});
test('rejects missing, malformed, negative, excessive, ambiguous and duplicate inputs', () => {
  for(const mutate of [
    x=>{delete x.cohorts[0].budget}, x=>{x.product.price=-1}, x=>{x.product.stock=0.2},
    x=>{x.cohorts[0].awarenessBps=10001}, x=>{x.cohorts[0].population=10001},
    x=>{x.cohorts.push(x.cohorts[0])}, x=>{x.cohorts[0].modelRef={id:'foo'}},
    x=>{x.cohorts[0].forecast=true}, x=>{x.seed=NaN}
  ]) {const input=sample();mutate(input);assert.throws(()=>simulateMarket(input),/WORLD_MARKET_INVALID/);}
  assert.throws(()=>compareMarket(sample(),[{id:'a',awarenessBps:{typo:20}}]),/WORLD_MARKET_INVALID/);
  assert.throws(()=>compareMarket(sample(),[{id:'a',price:null}]),/WORLD_MARKET_INVALID/);
  assert.throws(()=>compareMarket(sample(),[{id:'a'},{id:'a'}]),/WORLD_MARKET_INVALID/);
});
test('frozen refs are verified, deduplicated, and do not become numeric evidence', async () => {
  const input=sample();
  input.cohorts[0].modelRef=ref; input.cohorts[1].modelRef=ref;
  let calls=0;
  const result=await runMarket(input,{resolver:async (req)=>{
    calls++; assert.deepEqual(req,{id:ref.id,version:ref.version});
    return {model:{...ref,name:'Synthetic example',definition:{model:'text'}}};
  }});
  assert.equal(calls,1);
  assert.equal(result.modelRefs[0].numericBasis,'explicit_synthetic_assumption');
  assert.equal(result.totals.sold,simulateMarket(sample()).totals.sold);
  await assert.rejects(()=>runMarket(input,{resolver:async()=>({model:{...ref,revision:3}})}),/MODEL_MISMATCH/);
  await assert.rejects(()=>runMarket(input,{resolver:async()=>({model:null})}),/MODEL_MISMATCH/);
  await assert.rejects(()=>runMarket(input,{resolver:async()=>({model:{...ref,definition:{contrast:{role:'negative_comparison'}}}})}),/CONTRAST_ONLY/);
});
test('CLI executes fixture without database or credentials', () => {
  const raw = execFileSync(process.execPath,[path.join(__dirname,'world-market.js'),path.join(__dirname,'fixtures/world-market-synthetic.json')],{encoding:'utf8'});
  const result=JSON.parse(raw);
  assert.equal(result.label,LABEL);
  assert.equal(result.variants.length,3);
  assert.equal(result.variants[2].run.totals.sold,15);
  assert.equal(result.modelRefs.length,0);
});
