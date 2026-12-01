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

function buildResearchInventory(hypotheses = [], trials = [], feedbackLog = [], runs = []) {
  const originals=new Map(trials.map(t=>[t.id,artifact(t)]));
  const ratings = ratedEntries(trials, feedbackLog).map(e => ({
    id: e.id, kind: e.kind, verdict: e.verdict, userWords: e.userWords || '',
    failStage: e.failStage || '', label: e.label || '', at: e.at || '',
    version: e.version || null, hypothesisIds: e.hypothesisIds || [],
    originalArtifact:e.kind==='trial'?(originals.get(e.id)||null):null,
  }));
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
      runResults: runs.filter(r => r.status === 'finished')
        .flatMap(r => (r.verdicts || []).filter(v => v.hypothesisId === h.id)
          .map(v => ({ runId:r.id, result:v.result, observed:v.observed || '' }))).slice(-8),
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

// Experimental comparison only. Never grants researchReview/recall/trial
// permission. A consumer must retain the exact reviewed base inventory.
// Preserve all originals, corrections and ordering; duplicate keys fail closed.
function inventoryIdentity(hypotheses,feedback){
  return {hash:createHash('sha256').update(JSON.stringify([hypotheses,feedback])).digest('hex'),
    feedbackDigest:createHash('sha256').update(JSON.stringify(feedback)).digest('hex'),
    pages:Math.max(1,Math.ceil(hypotheses.length/HYPOTHESES_PER_PAGE),Math.ceil(feedback.length/FEEDBACK_PER_PAGE)),
    hypothesisCount:hypotheses.length,feedbackCount:feedback.length};
}
function verifiedInventory(inventory){
  if(!Array.isArray(inventory?.hypotheses)||!Array.isArray(inventory?.feedback))throw Error('Exact research inventory required');
  const actual=inventoryIdentity(inventory.hypotheses,inventory.feedback);
  if(Object.keys(actual).some(k=>actual[k]!==inventory[k]))throw Error('Research inventory identity mismatch');
  return actual;
}
const hypothesisKey=h=>String(h.id);
const feedbackKey=f=>JSON.stringify([f.kind,f.id]);
function indexed(rows,key){
  const result=new Map();
  for(const row of rows){
    const k=key(row);
    if(result.has(k))throw Error('Duplicate research identity; use full review');
    result.set(k,row);
  }
  return result;
}
function diffRows(previous,current,key){
  const before=indexed(previous,key),after=indexed(current,key);
  const changed=current.filter(row=>!before.has(key(row))||JSON.stringify(before.get(key(row)))!==JSON.stringify(row));
  const removed=[...before.keys()].filter(k=>!after.has(k));
  return {order:[...after.keys()],changed,removed};
}
function buildResearchDelta(previous,current){
  verifiedInventory(previous);
  const identity=verifiedInventory(current);
  return {mode:'shadow_delta_not_review',baselineDigest:previous.hash,current:identity,
    hypotheses:diffRows(previous.hypotheses,current.hypotheses,hypothesisKey),
    feedback:diffRows(previous.feedback,current.feedback,feedbackKey)};
}
function applyRows(previous,patch,key){
  if(!Array.isArray(patch?.order)||!Array.isArray(patch?.changed)||!Array.isArray(patch?.removed))
    throw Error('Invalid research delta');
  const before=indexed(previous,key),changes=indexed(patch.changed,key),order=new Set(patch.order);
  if(order.size!==patch.order.length||patch.removed.length!==new Set(patch.removed).size)
    throw Error('Duplicate research delta identity');
  if(patch.removed.some(k=>!before.has(k)||order.has(k))||
    [...before.keys()].some(k=>!order.has(k)&&!patch.removed.includes(k))||
    [...changes.keys()].some(k=>!order.has(k)))throw Error('Incomplete research delta');
  return patch.order.map(k=>{
    const row=changes.get(k)||before.get(k);
    if(!row)throw Error('Missing research delta record');
    return row;
  });
}
function applyResearchDelta(previous,delta){
  verifiedInventory(previous);
  if(delta?.mode!=='shadow_delta_not_review'||delta.baselineDigest!==previous.hash)
    throw Error('Research delta baseline mismatch');
  const hypotheses=applyRows(previous.hypotheses,delta.hypotheses,hypothesisKey);
  const feedback=applyRows(previous.feedback,delta.feedback,feedbackKey);
  const identity=inventoryIdentity(hypotheses,feedback);
  if(Object.keys(identity).some(k=>identity[k]!==delta.current?.[k]))throw Error('Research delta reconstruction mismatch');
  return {hypotheses,feedback,...identity};
}
module.exports={buildResearchInventory,researchPage,validateResearchSynthesis,HYPOTHESES_PER_PAGE,FEEDBACK_PER_PAGE,buildResearchDelta,applyResearchDelta};
