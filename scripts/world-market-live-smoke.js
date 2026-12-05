'use strict';
// Opt-in, read-only production smoke. Never run in ordinary CI or print model bodies.
const assert = require('node:assert/strict');
const { runMarket } = require('../functions/worldMarketService');
const { get } = require('../functions/consumerModelStore');
async function main() {
  const ref = {id:'daishu-consumer',version:'1.7',revision:8};
  const historical = {id:'daishu-consumer',version:'1.6',revision:7};
  const contrast = {id:'culture-nerd-consumer',version:'0.1',revision:1};
  const scenario = modelRef => ({seed:7,currency:'JPY',product:{id:'book',price:100,stock:2},
    cohorts:[{id:'sample',population:2,budget:100,willingnessToPay:100,awarenessBps:10000,modelRef}]});
  for (const pinned of [ref,historical]) {
    const actual = await runMarket(scenario(pinned));
    assert.equal(actual.modelRefs.length,1);
    assert.deepEqual(Object.fromEntries(Object.keys(pinned).map(k=>[k,actual.modelRefs[0][k]])),pinned);
    assert.equal(actual.totals.sold,2);
    assert.equal(actual.label,'SYNTHETIC_UNCALIBRATED');
  }
  await assert.rejects(()=>runMarket(scenario({...ref,revision:ref.revision+1})),/MODEL_MISMATCH/);
  await assert.rejects(()=>runMarket(scenario(contrast)),/CONTRAST_ONLY/);
  // A real missing historical version must be rejected by the backing store.
  const {versions} = await get({id:ref.id,version:ref.version});
  const missing = '999999.999999';
  assert.ok(!versions.some(v=>v.version===missing),'missing-version fixture no longer missing');
  await assert.rejects(()=>runMarket(scenario({...ref,version:missing})),/Version not found/);
  console.log('PASS: live pinned current/historical versions, wrong revision, contrast and missing version; no writes');
}
main().then(()=>process.exit(0),e=>{console.error('Live market smoke failed:',e.message);process.exit(1);});
