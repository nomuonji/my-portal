'use strict';
// Derived, bounded, read-only context. No new storage or model inference beyond existing query embedding.
const {err}=require('./selfModelSchema');
const list=v=>Array.isArray(v)?v.filter(x=>typeof x==='string'):[];
const links=r=>{const d=r.data||{};return [...new Set([...list(d.evidence),...list(d.evidenceRefs),...list(d.counterEvidenceRefs),...list(d.axes),...list(d.aspectLinks),...list(d.questionRefs),...list(d.relatedAxisIds),d.axisId,d.roleModelId].filter(x=>typeof x==='string'))];};
const ownerKinds=new Set(['explicit','explicit_reaction','self_report','experience_report']);
const provenance=r=>r.kind==='evidence'?(ownerKinds.has(r.data.evidenceKind)?'owner-evidence':r.data.evidenceKind==='agent_hypothesis'?'hypothesis':'reference'):r.kind==='hypothesis'?'hypothesis':['tension','unknown','exploration'].includes(r.kind)?'open-question':'model-record';
const chars=s=>Array.from(s).length;
function compose(records,ranked,{budgetChars=3600,purpose='thinking'}={}){
 if(!Number.isInteger(budgetChars)||budgetChars<1500||budgetChars>12000||!['thinking','creative','activity'].includes(purpose))err('SELF_MODEL_INVALID');
 const replaced=new Set(records.map(r=>r.data?.supersedes).filter(Boolean));
 const active=records.filter(r=>!replaced.has(r.id)),by=new Map(active.map(r=>[r.id,r]));
 const primary=r=>!['exploration','unknown'].includes(r.kind)||purpose==='activity';
 const scores=new Map(ranked.filter(m=>by.has(m.record.id)&&primary(by.get(m.record.id))).map(m=>[m.record.id,m.score]));
 const direct=new Set(scores.keys());
 // Preserve relevance for references even if their own wording does not match the query.
 for(const [id,s] of [...scores])for(const l of links(by.get(id)))if(by.has(l))scores.set(l,Math.max(scores.get(l)??-1,s*.92));
 const score=r=>scores.get(r.id)??-1;
 const sort=rs=>[...rs].sort((a,b)=>score(b)-score(a)||a.id.localeCompare(b.id));
 const topical=sort(active.filter(r=>scores.has(r.id)));
 const core=sort(active.filter(r=>r.kind==='axis'&&r.data.core===true&&scores.has(r.id)));
 const selected=[],seen=new Set(),omitted=[];
 const fits=entry=>chars(JSON.stringify([...selected,entry]))<=budgetChars;
 function add(r,role){
  if(!r||seen.has(r.id))return false;
  const entry={id:r.id,kind:r.kind,role,provenance:provenance(r),data:r.data};
  if(r.kind==='evidence')entry.originalTextVerified=r.data.verbatim===true;
  if(!fits(entry)){if(!omitted.includes(r.id))omitted.push(r.id);return false;}
  selected.push(entry);seen.add(r.id);return true;
 }
 // Anchor the task first; do not flood a mundane task with unrelated philosophy.
 const anchor=topical.find(r=>direct.has(r.id)&&['axis','observation','tension','role_aspect','role_model','evidence'].includes(r.kind))??topical[0];
 add(anchor,'topic');
 const anchorLinks=new Set(anchor?links(anchor):[]);
 const evidence=sort(active.filter(r=>r.kind==='evidence'&&ownerKinds.has(r.data.evidenceKind)&&(scores.has(r.id)||anchorLinks.has(r.id))));
 const tensions=sort(active.filter(r=>r.kind==='tension'&&(scores.has(r.id)||links(r).some(id=>scores.has(id)))));
 // Reserve space for a counterpoint and a real source; select whole records, never truncate a reference.
 const evidenceFirst=evidence.find(r=>anchorLinks.has(r.id))??evidence[0];
 add(evidenceFirst,'grounding');
 add(tensions.find(r=>links(r).includes(anchor?.id))??tensions[0],'tension');
 for(const r of core.slice(0,2)){
  add(r,'core');
  add(sort(active.filter(x=>x.kind==='observation'&&x.data.axisId===r.id&&x.data.valueState!=='unknown'))[0],'observation');
 }
 // Bring in the evidence for selected value axes and opposing observations, then more relevant material.
 for(const entry of [...selected]){
  for(const id of links(by.get(entry.id)))if(by.get(id)?.kind==='evidence')add(by.get(id),'grounding');
 }
 for(const r of topical){if(selected.length>=12)break;if(r.kind==='evidence'&&r.data.verbatim===true&&purpose==='creative')add(r,'original-reference');else add(r,'topic');}
 return {records:selected,contextChars:chars(JSON.stringify(selected)),budgetChars,omittedForBudget:omitted.filter(id=>!seen.has(id)),coverage:{selected:selected.length,core:selected.filter(r=>r.role==='core'||r.kind==='axis'&&r.data.core===true).length,ownerEvidence:selected.filter(r=>r.provenance==='owner-evidence').length,tension:selected.filter(r=>r.kind==='tension').length},note:'Private thinking context; not a persona or endorsement. Evidence statements are not verbatim unless originalTextVerified=true. Preserve unresolved tensions, do not publish or attribute private records. Creative style and audience examples come from their own canonical sources.'};
}
async function context(uid,args={},deps={}){
 const store=deps.store||require('./selfModelStore'),search=deps.search||require('./selfModelCloudEmbedding').search;
 if(!Number.isInteger(args.budgetChars??3600)||(args.budgetChars??3600)<1500||(args.budgetChars??3600)>12000||!['thinking','creative','activity'].includes(args.purpose??'thinking'))err('SELF_MODEL_INVALID');
 const result=await search(uid,{query:args.query,limit:20});
 const records=[];let cursor;
 do{const page=await store.get(uid,{limit:100,...(cursor?{cursor}:{})});if(page.revision!==result.sourceRevision)err('SELF_MODEL_REVISION_CONFLICT',409);records.push(...page.items);if(page.nextCursor&&page.nextCursor===cursor)err('SELF_MODEL_REVISION_CONFLICT',409);cursor=page.nextCursor;}while(cursor);
 return {mode:result.mode,reason:result.reason,sourceRevision:result.sourceRevision,...compose(records,result.matches,args)};
}
// Keep voice examples independent from worldview: compare actual owner-rated artifacts, not summarized style labels.
function composeCreativeCases(casebook,budgetChars=2400){
 if(!Number.isInteger(budgetChars)||budgetChars<800||budgetChars>6000)err('SELF_MODEL_INVALID');
 const rows=(casebook.cases||[]).filter(c=>typeof c.body==='string'&&c.body.trim()&&['pass','partial','fail'].includes(c.verdict)).map(c=>({id:c.id,body:c.body,verdict:c.verdict,userWords:c.userWords,version:c.version,sourceIds:c.sourceIds,hypothesisIds:c.hypothesisIds,relevance:c.relevance,role:c.role}));
 const chosen=new Set();
 const fits=indices=>chars(JSON.stringify(indices.map(i=>rows[i])))<=budgetChars;
 const pass=r=>r.verdict==='pass';
 // Reserve a feasible positive/nonpass pair before spending the budget on additional examples.
 // Preserve the original relevance ordering; never truncate a rated artifact.
 pair:for(let i=0;i<rows.length;i++){
  for(let j=i+1;j<rows.length;j++){
   if(pass(rows[i])!==pass(rows[j])&&fits([i,j])){chosen.add(i);chosen.add(j);break pair;}
  }
 }
 for(let i=0;i<rows.length;i++)if(!chosen.has(i)&&fits([...chosen,i]))chosen.add(i);
 const selected=rows.filter((_,i)=>chosen.has(i)),omitted=rows.filter((_,i)=>!chosen.has(i)).map(r=>r.id);
 const positive=selected.filter(pass).length,nonpass=selected.length-positive;
 const contrastStatus=positive&&nonpass?'complete':rows.some(pass)&&rows.some(r=>!pass(r))?'budget_insufficient':'source_incomplete';
 return {baseId:casebook.baseId,releasedVersion:casebook.releasedVersion,retrievalMode:casebook.retrieval?.mode,records:selected,contextChars:chars(JSON.stringify(selected)),budgetChars,omittedForBudget:omitted,coverage:{pass:positive,nonpass,contrastStatus,ratedWithArtifacts:casebook.coverage?.ratedWithArtifacts??null},note:'Full rated trial drafts, not human-authored source posts. A verdict is not its cause. Relevance is lexical/hypothesis-based and may be zero; use for contrast, never close imitation, approval, or publication.'};
}
async function creativeReferences(uid,args={},deps={}){
 if(!uid||typeof args.topic!=='string'||!args.topic.trim()||chars(args.topic)>500||!Number.isInteger(args.budgetChars??2400)||(args.budgetChars??2400)<800||(args.budgetChars??2400)>6000)err('SELF_MODEL_INVALID');
 const fetchCases=deps.casebook||require('./explorationBaseStore').currentSkillCasebook;
 if(args.referenceMode!==undefined&&!['lexical','style'].includes(args.referenceMode))err('SELF_MODEL_INVALID');
 if(args.styleAnchorId!==undefined&&(args.referenceMode!=='style'||typeof args.styleAnchorId!=='string'||!/^T-\d+$/.test(args.styleAnchorId)))err('SELF_MODEL_INVALID');
 const cases=await fetchCases({baseId:'viral-post-method-discovery',topic:args.topic,limit:4,textOnly:true});
 if(args.referenceMode!=='style')return composeCreativeCases(cases,args.budgetChars);
 const anchorId=args.styleAnchorId||cases.cases?.find(x=>x.verdict==='pass')?.id;
 if(!anchorId)return {...composeCreativeCases(cases,args.budgetChars),styleFallbackReason:'NO_POSITIVE_ANCHOR'};
 let style;
 try{style=await (deps.styleContrast||require('./creativeStyleReferenceStore').contrast)(uid,{anchorId});}
 catch{style={mode:'unavailable',reason:'INDEX_UNAVAILABLE'};}
 if(style.mode!=='mstyle_seed_neighbors')return {...composeCreativeCases(cases,args.budgetChars),styleFallbackReason:style.reason};
 const out=composeCreativeCases({...cases,cases:style.cases,retrieval:{mode:style.mode}},args.budgetChars);
 if(!out.coverage.pass||!out.coverage.nonpass||!out.records.some(r=>r.id===style.anchorId))return {...composeCreativeCases(cases,args.budgetChars),styleFallbackReason:'BUDGET_CONTRAST_INCOMPLETE'};
 return {...out,style:{anchorId:style.anchorId,sourceRevision:style.sourceRevision,builtAt:style.builtAt,indexedCount:style.indexedCount},note:'Original owner-rated drafts. mStyleDistance proximity is precomputed around an actual seed, not a new draft embedding or quality verdict. Both pass and fail examples are retained with current exact body and verdict checked. Compare the actual language; do not imitate or infer approval.'};
}
module.exports={compose,context,composeCreativeCases,creativeReferences};
