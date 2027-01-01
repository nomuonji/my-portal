'use strict';

// Evaluate probability forecasts *only* against later explicit human verdicts.
// A majority-class hit rate can be high even if the model predicts "fail" for
// every proposal; report a base-rate benchmark, the forecast error, and the
// absence of positive predictions instead of confusing hit rate with quality.
const round=(v)=>Math.round(v*1000)/1000;
function measureCalibration(entries) {
  const samples=(entries||[]).filter(x=>Number.isFinite(x.predictedPass)
    && x.predictedPass>=0&&x.predictedPass<=1
    && ['pass','partial','fail'].includes(x.verdict));
  const n=samples.length;
  if(!n)return null;
  const passed=samples.filter(x=>x.verdict==='pass').length;
  const prevalence=passed/n;
  const hits=samples.filter(x=>(x.predictedPass>=0.5)===(x.verdict==='pass')).length;
  const positiveCalls=samples.filter(x=>x.predictedPass>=0.5);
  const truePositive=positiveCalls.filter(x=>x.verdict==='pass').length;
  const negatives=n-passed;
  const brier=samples.reduce((sum,x)=>sum+(x.predictedPass-(x.verdict==='pass'?1:0))**2,0)/n;
  // This is an in-sample no-feature reference, not a verified prospective
  // forecast. Neither brier improvement nor threshold precision is causality.
  const baseBrier=prevalence*(1-prevalence);
  const calibration={
    predicted:n,hitRate:round(hits/n),baselineHitRate:round(Math.max(prevalence,1-prevalence)),
    meanPredictedPass:round(samples.reduce((sum,x)=>sum+x.predictedPass,0)/n),
    actualPassRate:round(prevalence),brier:round(brier),
    inSampleBaseRateBrier:round(baseBrier),
    probabilitySkill:baseBrier>0?round(1-brier/baseBrier):null,
    positiveCalls:positiveCalls.length,
    truePositive,falsePositive:positiveCalls.length-truePositive,
    falseNegative:passed-truePositive,
    precision:positiveCalls.length?round(truePositive/positiveCalls.length):null,
    recall:passed?round(truePositive/passed):null,
    // True-negative-only success is not a validated creative quality gate.
    predictiveStatus:n<5?'too_few':
      passed===0?'no_pass_examples':
      negatives===0?'no_fail_examples':
      positiveCalls.length===0?'no_positive_predictions':
      brier>=baseBrier?'no_better_than_base_rate':
      'beats_in_sample_base_rate',
    referencePolicy:'in_sample_base_rate_descriptive_only',
  };
  return calibration;
}

// Retrospective replay, never a rating or a release decision. At submission
// time only strictly earlier human verdicts are available, including when a
// batch was scored together or the order of submission and rating differs.
function replayForecasts(trials = [], { includeExamples = false } = {}) {
  const rows = [];
  const ids = new Set();
  let excluded = 0;
  for (const t of trials) {
    if (t.status !== 'rated' || !['pass', 'partial', 'fail'].includes(t.verdict)) continue;
    const start = Date.parse(t.createdAt), end = Date.parse(t.ratedAt);
    const p = t.predictedPass;
    if (!t.id || ids.has(t.id) || t.backfilled || t.ratingHistory?.length ||
        !Number.isFinite(start) || !Number.isFinite(end) || start >= end ||
        !Number.isFinite(p) || p < 0 || p > 1) {
      excluded++;
      continue;
    }
    ids.add(t.id);
    rows.push({trial:t, id:t.id, start, end, p, y:Number(t.verdict === 'pass'), band:Number(p >= 0.5)});
  }
  if (!rows.length) return null;
  const rated = [...rows].sort((a,b) => a.end-b.end || String(a.id).localeCompare(String(b.id)));
  const bins = [{n:0, yes:0}, {n:0, yes:0}];
  let seen = 0, yes = 0, n = 0, raw = 0, baseline = 0, adjusted = 0;
  let falsePositive = 0, falseNegative = 0, lastMiss = null, lastOvercall = null;
  for (const row of rows.sort((a,b) => a.start-b.start)) {
    while (seen < rated.length && rated[seen].end < row.start) {
      const prior = rated[seen++];
      yes += prior.y;
      bins[prior.band].n++;
      bins[prior.band].yes += prior.y;
    }
    if (!seen) continue;
    const bin = bins[row.band];
    const base = (yes + 1) / (seen + 2);
    const estimate = bin.n ? (bin.yes + 1) / (bin.n + 2) : base;
    raw += (row.p - row.y) ** 2;
    baseline += (base - row.y) ** 2;
    adjusted += (estimate - row.y) ** 2;
    n++;
    if (row.band && !row.y) {
      falsePositive++;
      if (!lastOvercall || lastOvercall.end < row.end) lastOvercall = row;
    }
    if (!row.band && row.y) {
      falseNegative++;
      if (!lastMiss || lastMiss.end < row.end) lastMiss = row;
    }
  }
  return {
    ...(includeExamples && {
      examples: [lastMiss, lastOvercall].filter(Boolean).map(({trial}) => replayExample(trial)),
      usage: '既存評価の参照用。再採点不要。予測だけで採否を決めない。'
    }),
    policy:'prior_verdicts_only_laplace_two_bands', advisoryOnly:true,
    scope:'mixed_versions_historical_replay', compared:n, coldStart:rows.length-n, excluded,
    forecastBrier:n ? round(raw/n) : null, priorBrier:n ? round(baseline/n) : null,
    twoBandBrier:n ? round(adjusted/n) : null, falsePositive, falseNegative,
    lastMissId:lastMiss?.id ?? null, lastOvercallId:lastOvercall?.id ?? null
  };
}
// Only project the two selected rated records, after the historical simulation.
function replayExample(t) {
  const excerpt = (value, limit) => {
    if (typeof value !== 'string' || !value.trim()) return null;
    const chars = Array.from(value);
    return { text: chars.slice(0, limit).join(''), truncated: chars.length > limit };
  };
  return {
    id: t.id, predictedPass: t.predictedPass, verdict: t.verdict,
    body: excerpt(t.body, 600), userWords: excerpt(t.userWords, 240),
    ref: excerpt(t.ref, 200)
  };
}
module.exports={measureCalibration, replayForecasts};
