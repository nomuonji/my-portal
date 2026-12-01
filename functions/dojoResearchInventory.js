'use strict';

// Full per-run research inventory. This is separate from the six-case teaching
// view and deliberately includes failed, retired and negative hypotheses.
// Reading every page is observable; semantic understanding still needs later
// human-rated results.
const { createHash } = require('node:crypto');
const { ratedEntries } = require('./explorationLoop');
const {artifact}=require('./dojoTextureEvidence');

const HYPOTHESES_PER_PAGE = 12;
const FEEDBACK_PER_PAGE = 10; // original artifacts are included; keep pages readable

function researchFeedback(trials,feedbackLog){
  const originals=new Map(trials.filter(t=>t.status==='rated'&&t.verdict!=='withdrawn').map(t=>[t.id,artifact(t)]));
  return ratedEntries(trials, feedbackLog).map(e => ({
    id: e.id, kind: e.kind, verdict: e.verdict, userWords: e.userWords || '',
    failStage: e.failStage || '', label: e.label || '', at: e.at || '',
    version: e.version || null, hypothesisIds: e.hypothesisIds || [],
    originalArtifact:e.kind==='trial'?(originals.get(e.id)||null):null,
  }));
}
function researchFeedbackDigest(trials=[],feedbackLog=[]){
  return createHash('sha256').update(JSON.stringify(researchFeedback(trials,feedbackLog))).digest('hex');
}
function buildResearchInventory(hypotheses = [], trials = [], feedbackLog = [], runs = []) {
  const ratings=researchFeedback(trials,feedbackLog);
  const runResultsByHypothesis=new Map();
  for(const run of runs)if(run.status==='finished')for(const verdict of run.verdicts||[]){
    const results=runResultsByHypothesis.get(verdict.hypothesisId)||[];
    results.push({runId:run.id,result:verdict.result,observed:verdict.observed||''});
    if(results.length>8)results.shift();
    runResultsByHypothesis.set(verdict.hypothesisId,results);
  }
  const byHypothesis = new Map();
  for (const e of ratings) for (const id of new Set(e.hypothesisIds)) {
    const counts = byHypothesis.get(id) || { pass: 0, partial: 0, fail: 0 };
    if (Object.hasOwn(counts, e.verdict)) counts[e.verdict] += 1;
    byHypothesis.set(id, counts);
  }
  const ordered = hypotheses.filter(h => h.kind === 'hypothesis')
    .sort((a,b) => String(a.id).localeCompare(String(b.id), 'en'))
    .map(h => ({
      id: h.id, title: h.title || '', polarity: h.polarity || 'positive',
      status: h.status || 'open', stage: h.stage || 'conjecture',
      pipelineStage: h.pipelineStage || 'unknown',
      statement: h.statement || '', mechanism: h.mechanism || '',
      limits: h.limits || '', textureReview:h.textureReview||null, researchProtocol:h.researchProtocol||null, formationReview:h.formationReview||null, evidence: (h.evidence || []).map(e => ({
        type: e.type, ref: e.ref || '', source: e.source || '', date: e.date || '',
      })),
      counterexamples: h.counterexamples || [],
      revisions: (h.revisionHistory || []).map(e => ({
        at: e.at || '', reason: e.reason || '', before: e.before || {}, after: e.after || {},
      })),
      humanResults: byHypothesis.get(h.id) || { pass: 0, partial: 0, fail: 0 },
      runResults: runResultsByHypothesis.get(h.id)||[],
    }));
  const feedbackDigest = createHash('sha256').update(JSON.stringify(ratings)).digest('hex');
  const hash = createHash('sha256').update(JSON.stringify([ordered, ratings])).digest('hex');
  const pages = Math.max(1, Math.ceil(ordered.length / HYPOTHESES_PER_PAGE), Math.ceil(ratings.length / FEEDBACK_PER_PAGE));
  return { hypotheses: ordered, feedback: ratings, hash, feedbackDigest, pages,
    hypothesisCount: ordered.length, feedbackCount: ratings.length };
}

function researchPage(inventory, page) {
  if (!Number.isInteger(page) || page < 0 || page >= inventory.pages) {
    throw new Error('Research history page out of range');
  }
  return {
    page, pages:inventory.pages, inventoryDigest:inventory.hash,
    totalHypotheses: inventory.hypothesisCount, totalFeedback: inventory.feedbackCount,
    hypotheses: inventory.hypotheses.slice(page * HYPOTHESES_PER_PAGE, (page + 1) * HYPOTHESES_PER_PAGE),
    feedback: inventory.feedback.slice(page * FEEDBACK_PER_PAGE, (page + 1) * FEEDBACK_PER_PAGE),
  };
}

function validateResearchSynthesis(raw, inventory) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Dialectical research synthesis is required after reading every history page');
  }
  const hById = new Map(inventory.hypotheses.map(h => [h.id,h]));
  const fById = new Map(inventory.feedback.map(f => [f.id,f]));
  const form = (name, min = 30, max = 1200) => {
    const value = String(raw[name] || '').trim();
    if (value.length < min || value.length > max) throw new Error('Research synthesis ' + name + ' needs ' + min + '-' + max + ' characters');
    return value;
  };
  const thesisId = String(raw.thesisId || '').trim();
  const antithesisId = String(raw.antithesisId || '').trim();
  const thesis = hById.get(thesisId);
  if (!thesis) throw new Error('Research synthesis thesisId must reference a previously inspected hypothesis');
  const relationship = String(raw.relationship || (antithesisId ? 'competing' : 'unresolved'));
  if (!['competing','complementary','unresolved'].includes(relationship)) throw new Error('Research synthesis relationship is invalid');
  if (antithesisId && (!hById.has(antithesisId) || thesisId === antithesisId)) {
    throw new Error('Research synthesis contrast must cite a distinct existing hypothesis');
  }
  if (!antithesisId && relationship !== 'unresolved') throw new Error('Research synthesis requires a real contrasting hypothesis for competing or complementary claims');
  const antithesis = hById.get(antithesisId) || null;
  const thesisAnchor = String(raw.thesisAnchor || '').trim();
  const antithesisAnchor = String(raw.antithesisAnchor || '').trim();
  if (thesisAnchor.length < 8 || thesisAnchor.length > 160
      || ![thesis.statement,thesis.mechanism,thesis.limits].some(x => x.includes(thesisAnchor))) {
    throw new Error('Research synthesis thesisAnchor must quote the actual prior claim');
  }
  if (antithesis && (antithesisAnchor.length < 8 || antithesisAnchor.length > 160
      || ![antithesis.statement,antithesis.mechanism,antithesis.limits].some(x => x.includes(antithesisAnchor)))) {
    throw new Error('Research synthesis antithesisAnchor must quote the actual contrasting hypothesis');
  }
  const pass = inventory.feedback.filter(f => f.verdict === 'pass');
  const fail = inventory.feedback.filter(f => f.verdict === 'fail' || f.verdict === 'partial');
  const passId = String(raw.passFeedbackId || '').trim();
  const failId = String(raw.failFeedbackId || '').trim();
  const accepted = pass.find(f => f.id === passId);
  const rejected = fail.find(f => f.id === failId);
  if (pass.length && !accepted) throw new Error('Research synthesis needs a real historical accepted feedback ID');
  if (fail.length && !rejected) throw new Error('Research synthesis needs a real historical rejected feedback ID');
  for (const [caseKind, entry] of [['accepted', accepted], ['rejected', rejected]]) {
    if (!entry || !entry.userWords || entry.userWords.length < 2) continue;
    const key = caseKind === 'accepted' ? 'passFeedbackAnchor' : 'failFeedbackAnchor';
    const anchor = String(raw[key] || '').trim();
    if (anchor.length < 2 || anchor.length > 160 || !entry.userWords.includes(anchor)) {
      throw new Error('Research synthesis ' + key + ' must quote the actual human feedback words');
    }
  }
  const action = String(raw.action || '');
  if (!['revise','synthesize','retain','retire'].includes(action)) throw new Error('Research synthesis action is invalid');
  return {
    thesisId, antithesisId:antithesis?.id || null, relationship,
    thesisAnchor, antithesisAnchor:antithesis?.id?antithesisAnchor:null,
    passFeedbackId:pass.length?passId:null, passFeedbackAnchor:accepted ? String(raw.passFeedbackAnchor||'').trim() : null,
    failFeedbackId:fail.length?failId:null, failFeedbackAnchor:rejected ? String(raw.failFeedbackAnchor||'').trim() : null,
    action,
    tension:form('tension'),
    proposedClaim:form('proposedClaim'),
    comparison:form('comparison'),
    falsification:form('falsification'),
    caveat:'Agent-authored synthesis; grounded references do not establish causality. Evaluate via future independent user verdicts.',
  };
}

module.exports={buildResearchInventory,researchFeedbackDigest,researchPage,validateResearchSynthesis,HYPOTHESES_PER_PAGE,FEEDBACK_PER_PAGE};
