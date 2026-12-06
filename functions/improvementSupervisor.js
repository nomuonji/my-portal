'use strict';

// Deterministic external continuation policy. No model, database writes, scheduling, or retry of failed provider calls.
function pin(state, contextId, sectionId) {
  if(state?.contextId!==contextId||state.improvement?.mode!=="active") throw Error("Active structured Context required");
  const section=state.improvement.problems?.find(p=>p.id===sectionId);
  if(!section||!section.criteria?.length||state.improvement.sectionProblemId!==sectionId) throw Error("Explicit current section with criteria required");
  if(section.criteria.some(c=>c.reviewRequired)) throw Error("Unreviewed criteria");
  const criteria=section.criteria.map(c=>({id:c.id,text:c.text,requiresHuman:c.requiresHuman===true})).sort((a,b)=>a.id.localeCompare(b.id));
  return {contextId,sectionId,criteria,goal:section.goal};
}

function inspect(state, contract) {
  if(state?.contextId!==contract.contextId||state.improvement?.mode!=="active"||!Number.isInteger(state.revision)) return {decision:"stop",reason:"canonical_state_unavailable"};
  const s=state.improvement, p=s.problems?.find(p=>p.id===contract.sectionId);
  if(!p) return {decision:"stop",reason:"section_missing"};
  const criteria=(p.criteria??[]).map(c=>({id:c.id,text:c.text,requiresHuman:c.requiresHuman===true})).sort((a,b)=>a.id.localeCompare(b.id));
  if(JSON.stringify(criteria)!==JSON.stringify(contract.criteria)||p.goal!==contract.goal||p.criteria.some(c=>c.reviewRequired))return {decision:"stop",reason:"contract_changed"};
  const evidence=p.resolution?.evidence??[];
  const met=criteria.filter(c=>p.status==="resolved"&&evidence.some(e=>e.criterionId===c.id&&e.attemptId&&Array.isArray(e.refs)&&e.refs.length&&(!c.requiresHuman||e.humanRatings?.length))).map(c=>c.id);
  const unmet=criteria.filter(c=>!met.includes(c.id)).map(c=>c.id);
  const base={revision:state.revision,sectionId:p.id,met,unmet};
  if(p.status==="resolved")return {...base,decision:unmet.length?"stop":"verify",reason:unmet.length?"incomplete_resolution_evidence":"canonical_resolution"};
  if(["blocked","parked","superseded"].includes(p.status))return {...base,decision:"stop",reason:"section_"+p.status};
  if(s.sectionProblemId!==p.id)return {...base,decision:"stop",reason:"unresolved_section_changed"};
  const leaf=s.problems.find(x=>x.id===s.activeProblemId);
  const seen=new Set();let node=leaf;
  while(node&&node.id!==p.id&&!seen.has(node.id)){seen.add(node.id);node=s.problems.find(x=>x.id===node.parentId);}
  if(!leaf||node?.id!==p.id)return {...base,decision:"stop",reason:"invalid_focus"};
  return {...base,decision:"continue",reason:"section_unresolved",focusId:leaf.id,nextAction:leaf.nextAction||"",leafStatus:leaf.status};
}

function progressKey(state, contract, attempts) {
  const s=state.improvement;
  const ids=new Set([contract.sectionId]);
  for(let i=0;i<s.problems.length;i++)for(const p of s.problems)if(ids.has(p.parentId))ids.add(p.id);
  // Focus changes, next-action rewrites, and unrelated revisions are not progress.
  return JSON.stringify({problems:s.problems.filter(p=>ids.has(p.id)).filter(p=>p.status==='resolved'&&p.resolution).map(p=>({id:p.id,resolution:p.resolution})).sort((a,b)=>a.id.localeCompare(b.id)),attempts:(attempts??[]).filter(a=>a.sectionProblemId===contract.sectionId&&!a.historical&&a.status==="finished"&&a.evidenceRefs?.length).map(a=>({id:a.id,outcome:a.outcome,evidenceRefs:a.evidenceRefs})).sort((a,b)=>a.id.localeCompare(b.id))});
}

async function supervise({contextId,sectionId,readState,readAttempts,verifyResolution,runTurn,maxTurns,maxNoProgress=2,signal,onEvent=()=>{}}) {
  if(!Number.isInteger(maxTurns)||maxTurns<1||maxTurns>100||!Number.isInteger(maxNoProgress)||maxNoProgress<1||maxNoProgress>5)throw Error("Explicit bounded turn budget required");
  let turns=0,stalls=0,contract,state,decision;
  const finish=(reason,completed=false)=>({completed,reason,turns,sectionId,revision:decision?.revision??null,unmet:decision?.unmet??null});
  try {
    if(signal?.aborted)return finish("owner_stop");
    state=await readState(contextId);contract=pin(state,contextId,sectionId);
    while(true){
      if(signal?.aborted)return finish("owner_stop");
      decision=inspect(state,contract);onEvent({type:"decision",turns,...decision});
      if(decision.decision==="verify"){
        const check=await verifyResolution(contextId,sectionId);
        const latest=await readState(contextId);
        if(latest.revision!==state.revision){state=latest;decision=inspect(state,contract);return finish("resolution_changed_during_verification");}
        if(check?.verified===true&&check.status==="resolved"&&Array.isArray(check.issues)&&check.issues.length===0)return finish("section_verified",true);
        return finish("resolution_not_verified");
      }
      if(decision.decision==="stop")return finish(decision.reason);
      if(turns>=maxTurns)return finish("authorized_turn_budget_exhausted");
      if(stalls>=maxNoProgress)return finish("no_durable_progress");
      const beforeAttempts=await readAttempts(contextId,sectionId);
      if(beforeAttempts.some(a=>a.status==="running"))return finish("unfinished_attempt_requires_reconciliation");
      const before=progressKey(state,contract,beforeAttempts);
      const preflight=await readState(contextId);
      if(preflight.revision!==state.revision){decision=inspect(preflight,contract);return finish("concurrent_context_change_before_dispatch");}
      if(signal?.aborted)return finish("owner_stop");
      const result=await runTurn({protocol:"my-portal-improvement-supervisor-v1",contextId,sectionId,contract,decision,turn:turns+1,previousNoProgress:stalls,instruction:"Perform the next meaningful authorized operation in this pinned section. Restore the Guide/Profile and approved skills as required. Use the canonical improvement plan, pre-register substantive attempts, execute and record actual evidence. Do not repeat failed operations without a justified new condition. Return yield after a bounded turn, or stop with a concrete blocker (owner stop, safety, permission, quota, provider, required human evaluation, or no useful permitted action). Never relax criteria, switch models, clear guards, or change schedules, permissions, release or publication gates. The host alone determines completion."},signal);
      turns++;
      if(signal?.aborted)return finish("owner_stop");
      if(!result||!["yield","complete","stop"].includes(result.status))return finish("invalid_worker_receipt");
      if(result.status==="stop")return finish(typeof result.reason==="string"&&result.reason.trim()?"worker_stop:"+result.reason.trim().slice(0,300):"worker_stop_without_reason");
      // A successful process or a worker's claim of completion cannot end the loop.
      state=await readState(contextId);
      decision=inspect(state,contract);
      if(decision.decision!=="continue")continue;
      const afterAttempts=await readAttempts(contextId,sectionId);
      if(afterAttempts.some(a=>a.status==="running"))return finish("unfinished_attempt_requires_reconciliation");
      const after=progressKey(state,contract,afterAttempts);
      stalls=before===after?stalls+1:0;
    }
  }catch(error){return finish("runtime_or_read_error:"+String(error?.message??error).slice(0,300));}
}

module.exports={pin,inspect,progressKey,supervise};
