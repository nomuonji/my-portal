'use strict';
const { normalizeScenario, compareMarket, simulateMarket } = require('./worldMarketEngine');
const { normalizeNetwork, simulateNetwork } = require('./worldMarketNetwork');

// The resolver is injectable for tests. The live store is loaded lazily; no DB writes.
async function resolvePinnedModel(ref,resolver=(input)=>require('./consumerModelStore').get(input)) {
  const {model}=await resolver({id:ref.id,version:ref.version});
  if(!model||model.id!==ref.id||model.version!==ref.version||model.revision!==ref.revision)throw new Error('WORLD_MARKET_MODEL_MISMATCH: '+ref.id);
  if(model.definition?.contrast?.role==='negative_comparison')throw new Error('WORLD_MARKET_CONTRAST_ONLY: '+ref.id);
  return model;
}
async function resolveRefs(scenario, resolver = (ref) => require('./consumerModelStore').get(ref)) {
  const checked = new Map();
  for (const c of scenario.cohorts) {
    const ref = c.modelRef;
    if (!ref) continue;
    const key = JSON.stringify([ref.id, ref.version, ref.revision]);
    if (checked.has(key)) continue;
    const model = await resolvePinnedModel(ref,resolver);
    checked.set(key, { ...ref, name: model.name, role: 'qualitative_context', numericBasis: 'explicit_synthetic_assumption' });
  }
  return { scenario, modelRefs: [...checked.values()] };
}
async function resolveModelRefs(input, resolver) {
  return resolveRefs(normalizeScenario(input), resolver);
}
async function runMarket(input, { variants, resolver } = {}) {
  const { scenario, modelRefs } = await resolveModelRefs(input, resolver);
  const result = variants === undefined ? simulateMarket(scenario) : compareMarket(scenario, variants);
  return { ...result, modelRefs };
}
async function runNetwork(input, {resolver} = {}) {
  const {scenario,modelRefs}=await resolveRefs(normalizeNetwork(input),resolver);
  return {...simulateNetwork(scenario),modelRefs};
}
module.exports = { resolvePinnedModel, resolveModelRefs, runMarket, runNetwork };
