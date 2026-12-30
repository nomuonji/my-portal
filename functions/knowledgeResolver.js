'use strict';
// Read federation; no new persistence, embeddings, or release authority.
const {projectConditions}=require('./contextConditions');
const structuralMemory=require('./structuralMemory');
const DEFAULT_KINDS=["skill","pack","context","problem","research","memory"];
const KINDS=[...DEFAULT_KINDS,"taste"];
const normalized=v=>String(v??"").normalize("NFKC").toLowerCase().trim();
const SELF_DEVELOPMENT_IDS=["W1Ezf9gmcFe7nwYePmd0","autonomous-capability-development","agent-agenda"];
// Explicit, unscoped manual execution commands, not mentions or status queries.
function selfDevelopmentTask(task){
 const q=normalized(task).replace(/[。！!]+$/u,"").trim();
 return /^(?:my\s*portal(?:の|で)?\s*)?(?:dreaming|自己研鑽|自己改善)(?:\s*(?:を|の)?\s*(?:(?:最後まで|丁寧に|徹底的に|じっくり|時間をかけて)\s*)*(?:続き(?:を)?|続行|再開|して|する|やって|進めて|実行して|お願いします)(?:\s*(?:して|やって|進めて|お願いします))?)?$/u.test(q);
}

// Generic query scaffolding is not evidence of a mechanism match.
const incidental=/^(?:こと|ため|もの|よう|する|した|です|ます|ない|ある|これ|それ|について|あり|なる|向け|方法|新た|仕組み|お願い|the|and|for|with|how|what|my|portal|agent|os)$/;
function searchTerms(input){
 const q=normalized(input.query);
 if(!q||q.length>500)throw Error("query must be 1–500 characters");
 if(input.terms!==undefined&&(!Array.isArray(input.terms)||input.terms.length>8||input.terms.some(t=>typeof t!=="string"||!t.trim()||t.length>80)))throw Error("terms must contain at most 8 nonempty phrases, each <=80 characters");
 const explicit=(input.terms||[]).map(normalized);
 // Exact task aliases resolve canonical authorities rather than incidental
 // occurrences of 続き. Explicit mechanism terms retain normal discovery.
 if(selfDevelopmentTask(q)&&!explicit.length)return SELF_DEVELOPMENT_IDS.map(normalized);
 const segments=Array.from(new Intl.Segmenter("ja",{granularity:"word"}).segment(q));
 const meaningful=x=>x?.isWordLike&&x.segment.length>=2&&!incidental.test(x.segment);
 const words=segments.filter(meaningful).map(x=>x.segment);
 // Preserve adjacent Japanese mechanism phrases and a conservative common
 // prefix for inflected compound verbs (e.g. 受け渡す / 受け渡し).
 const compounds=[];
 for(let i=1;i<segments.length;i++){
  const a=segments[i-1],b=segments[i];
  if(!meaningful(a)||!meaningful(b)||a.index+a.segment.length!==b.index||!/\p{Script=Han}/u.test(a.segment)||!/\p{Script=Han}/u.test(b.segment))continue;
  const pair=a.segment+b.segment;
  if(/[\p{Script=Hiragana}]$/u.test(b.segment)&&pair.length>=4)compounds.push(pair.slice(0,-1));
  compounds.push(pair);
 }
 return [...new Set([...explicit,q,...compounds.slice(0,6),...words])].slice(0,20);
}

const {isKnowledgeMemory}=require('./memoryEligibility');
function project(data){
 const out=[];
 const add=(kind,x,body,read,extra={})=>{if(!x?.id||!x?.title)return;out.push({kind,id:x.id,title:x.title,summary:String(x.summary||"").slice(0,240),revision:x.revision??x.currentVersionNumber??null,status:x.status??null,read,...extra,searchText:[body].flat(Infinity).filter(Boolean).join(" ")})};
 for(const x of data.skills||[])if(x.status==="available")add("skill",x,[x.summary,x.triggers],{tool:"chat_skill_get",args:{id:x.id}},{authority:"execution version resolved by reader"});
 for(const x of data.packs||[])if(x.status==="active")add("pack",x,[x.summary,x.entrySkillId,x.skills?.map(s=>[s.skillId,s.role,s.stage])],{tool:"skill_pack_get",args:{id:x.id,resolve:true,manifestOnly:true}},{authority:"registry candidate metadata; execution topology checked separately",registryVersion:x.currentVersionNumber??null,registryEntrySkillId:x.entrySkillId??null,candidateRead:{tool:"skill_pack_get",args:{id:x.id}}});
 for(const c of data.contexts||[]){
  if(c.status!=="active"||c.id==="life-direction-model"||c.id==="private-agent-context"||structuralMemory.tagged(c))continue;
  const active=c.improvement?.mode==="active";
  add("context",c,[c.summary,c.purpose,c.domains,c.scopeRefs,c.projectIds,...(active?[]:[c.decisions,c.currentState,c.nextActions])],{tool:"context_get",args:{id:c.id,includeHistory:false}},{authority:active?"current structured position; legacy prose historical":"current context; verify freshness",decisionText:active?"":String(c.decisions||"")});
  if(active)for(const p of c.improvement.problems||[]){
   if(p.status==="resolved"||p.status==="parked")continue;
   add("problem",{id:c.id+":"+p.id,title:p.title,summary:p.goal,revision:c.revision,status:p.status},[p.origin,p.goal,p.criteria?.map(k=>k.text),p.nextAction],{tool:"improvement_get",args:{contextId:c.id}},{contextId:c.id,problemId:p.id,authority:"canonical active problem; not a solution"});
  }
 }
 for(const x of data.research||[])if(x.status==="active")add("research",x,[x.summary,x.outcome?.statement,x.target?.id,x.lastRun?.objective,x.lastRun?.summary],{tool:"exploration_base_get",args:{id:x.id,view:"brief"}},{authority:"research contract and observations; hypotheses not adopted automatically",targetId:x.target?.id??null});
 for(const x of data.memory||[])if(isKnowledgeMemory(x))add("memory",{...x,summary:""},[x.domains,x.preview?.observation,x.preview?.inference,x.preview?.validation,x.sourceUrls,x.materialIds,x.matchedTerms],{tool:"agent_memory_get",args:{id:x.id}},{authority:"research candidate only; not approved knowledge"});
 for(const x of data.taste||[])if(x.status==="active"&&x.evidenceKind==="explicit_user")add("taste",{...x,summary:x.detail},[x.target?.key,x.target?.label,x.facets,x.topicKey],{tool:"taste_evidence_get",args:{id:x.id}},{authority:"explicit user evidence; applies only to recorded target and scope",direction:x.direction,target:x.target??null,caveat:x.caveat??"",appliesTo:x.appliesTo??[]});
 return out;
}

function rank(entries,terms,limit,explicit=[]){
 const priority=new Set(explicit.map(normalized));
 const priorityOrder=[...priority];
 const frequencies=new Map(terms.map(t=>[t,entries.filter(e=>normalized([e.title,e.id,e.summary,e.searchText].join(' ')).includes(t)).length]));
 const rarity=t=>1+Math.log((entries.length+1)/((frequencies.get(t)||0)+1));
 const rows=entries.map(e=>{
  const title=normalized(e.title),id=normalized(e.id),summary=normalized(e.summary),body=normalized(e.searchText),decision=normalized(e.decisionText);
  const matched=terms.filter(t=>title.includes(t)||id.includes(t)||summary.includes(t)||body.includes(t));
  const score=matched.reduce((s,t)=>s+(id===t?20:title.includes(t)||id.includes(t)?8:summary.includes(t)?4:decision.includes(t)?3:1)*(t.length>=4?1.3:1)*(priority.size?(priority.has(t)?(2.5+0.5*(priorityOrder.length-priorityOrder.indexOf(t)-1)/Math.max(1,priorityOrder.length-1))*rarity(t):0.35):rarity(t)),0);
  // Explicit terms take precedence over incidental matches in long project descriptions.
  // Do not hide query-only hits (synonyms may be absent from the explicit list).
  const explicitHits=matched.filter(t=>priority.has(t)&&!incidental.test(t));
  const strong=explicitHits.some(t=>id===t||title.includes(t)||summary.includes(t));
  const useful=matched.some(t=>!incidental.test(t)&&(priority.size===0||priority.has(t)||title.includes(t)||id.includes(t)||summary.includes(t)));
  const rankedScore=!useful?0:score*(priority.size&&!explicitHits.length?0.35:1)*(strong&&['skill','pack'].includes(e.kind)?1.4:1)*(1+0.45*Math.max(0,explicitHits.length-1));
  const {searchText,decisionText,...safe}=e;
  const matchedDecisionTerms=matched.filter(t=>decision.includes(t)&&!incidental.test(t));
  return {...safe,matchedTerms:matched,...(matchedDecisionTerms.length?{matchedDecisionTerms}:{}),score:Math.round(rankedScore*10)/10};
 }).filter(e=>e.score>0).sort((a,b)=>b.score-a.score||a.kind.localeCompare(b.kind)||a.id.localeCompare(b.id));
 const seen=new Set();
 return rows.filter(x=>{const k=x.kind+":"+x.id;if(seen.has(k))return false;seen.add(k);return true}).slice(0,limit);
}

// Explicit Context identity is stronger than incidental keyword relevance.
 // Reuse canonical registry rows: new named projects need no bespoke code route.
function namedContexts(contexts,query){
 const q=normalized(query);
 const hasName=(name,allowOpaqueId=false)=>{
  const n=normalized(name);
  if(n.length<4)return false;
  if(/^[a-z0-9 _-]+$/.test(n)){
   if(n.length<5||(!allowOpaqueId&&/^[a-z0-9]{15,}$/.test(n)))return false;
   for(let i=q.indexOf(n);i!==-1;i=q.indexOf(n,i+1)){
    if(!/[a-z0-9_-]/.test(q[i-1]||"")&&!/[a-z0-9_-]/.test(q[i+n.length]||""))return true;
   }
   return false;
  }
  return q.includes(n);
 };
 return contexts.filter(c=>c.status==="active"&&!structuralMemory.tagged(c)&&!["private-agent-context","life-direction-model"].includes(c.id)&&
  (hasName(c.id,true)||hasName(normalized(c.title).split("|")[0].replace(/\s*\([^()]*\)\s*$/u,"").trim())));
}
// Cross-project recognition is an advisory view of live Contexts, not a
// second registry or a condition authority. Explicit aliases are curated by
// Dreaming; do not infer affinity merely from overlapping project IDs.
function portfolioRecallTask(task,phase){
 const q=normalized(task);
 if(!q||["evaluation","publication"].includes(phase)||selfDevelopmentTask(q))return false;
 if(/(?:\bapi\b|認証|デプロイ|ビルド|エラー|ci\/cd|コード修正|削除|権限|字幕.{0,15}(?:だけ|のみ)|音声.{0,15}(?:だけ|のみ))/i.test(q))return false;
 return /(?:企画|戦略|新規|新しい|市場|需要|収益化|マネタイズ|集客|商品化|販売|転用|活用|組み合わせ|横断|展開|伸ば|改善策|教材.{0,10}(?:作る|作成|制作|作って)|事業.{0,10}(?:考え|始め|作|改善)|(?:動画|ショート).{0,12}(?:作る|作成|制作|作って)|\b(?:strategy|plan|launch|monetiz\w*|reuse|audience)\b)/i.test(q);
}
function portfolioRecall(contexts,task,phase,coverage){
 if(!portfolioRecallTask(task,phase)||!coverage)return null;
 const q=normalized(task);
 const targets=(contexts||[]).filter(c=>c.status==="active"&&!["private-agent-context","life-direction-model"].includes(c.id)&&
  Array.isArray(c.domains)&&!c.domains.includes("private-agent-context")&&!c.domains.includes("private")&&c.domains.includes("portfolio-routing"))
 .map(c=>{
  const aliases=[...new Set(c.domains.filter(x=>typeof x==="string"&&x.startsWith("recall:")).map(x=>normalized(x.slice(7))))].filter(x=>x.length>=2);
  const matches=aliases.filter(a=>{
   if(!/^[a-z0-9 _-]+$/.test(a))return q.includes(a);
   for(let i=q.indexOf(a);i!==-1;i=q.indexOf(a,i+1)){
    if(!/[a-z0-9_-]/.test(q[i-1]||"")&&!/[a-z0-9_-]/.test(q[i+a.length]||""))return true;
   }
   return false;
  });
  return {c,matches,score:matches.reduce((n,a)=>n+Math.min(a.length,24),0)};
 }).filter(x=>x.matches.length).sort((a,b)=>b.score-a.score||a.c.id.localeCompare(b.c.id));
 return {status:coverage.status,targets:targets.slice(0,3).map(({c,matches})=>({contextId:c.id,title:c.title,revision:c.revision,matchedAliases:matches,read:{tool:"context_get",args:{id:c.id,includeHistory:false}}})),...(targets.length>3?{truncated:true}:{}),note:"Related cross-project recognition only. Read relevant current Contexts, then their canonical sources. This does not set condition scope, authorize execution, or establish that an asset is available."};
}
// Bootstrap uses the existing indexed domain lookup instead of enumerating
// all Contexts. General knowledge_resolve reuses its already loaded rows.
async function resolvePortfolioRecall(task,phase,load=input=>require('./contextRegistry').list(input)){
 if(!portfolioRecallTask(task,phase))return null;
 try{
  const result=await load({domain:"portfolio-routing",currentOnly:true});
  if(!Array.isArray(result?.items))throw Error("invalid portfolio source");
  return portfolioRecall(result.items,task,phase,{status:result.items.length>=250?"possibly_truncated":"loaded"});
 }catch{
  return portfolioRecall([],task,phase,{status:"unavailable"});
 }
}
// Keep legacy Context bodies and their evidence. Suppress only a redundant
// read when the exact current Context pointer is already in structural recall.
// A missing/invalid graph or uncovered alias retains the previous fallback.
function dedupePortfolio(portfolio,graph){
 if(!portfolio||graph?.status!=='loaded')return portfolio;
 const exact=new Set((graph.sourceReads||[]).filter(r=>r.tool==='context_get'&&r.args?.includeHistory===false).map(r=>r.args.id));
 const covered=portfolio.targets.filter(t=>exact.has(t.contextId));
 if(!covered.length)return portfolio;
 return {...portfolio,targets:portfolio.targets.filter(t=>!exact.has(t.contextId)),coveredByStructural:covered.map(t=>({contextId:t.contextId,title:t.title,revision:t.revision,matchedAliases:t.matchedAliases})),note:portfolio.note+' Exact duplicate read pointers are available in structuralMemory.sourceReads; uncovered legacy aliases remain fallback.'};
}
async function resolveRecognition(task,phase){
 if(!portfolioRecallTask(task,phase))return null;
 const [portfolio,graph]=await Promise.all([resolvePortfolioRecall(task,phase),structuralMemory.resolve(task)]);
 return {...dedupePortfolio(portfolio,graph),structuralMemory:graph};
}
function createResolver(sources){
 return async function resolve(input={}){
  const terms=searchTerms(input);
  if(input.phase!==undefined&&!DECISION_PHASES.includes(input.phase))throw Error("invalid phase");
  const limit=input.limit??12,pages=input.memoryPages??1;
  if(!Number.isInteger(limit)||limit<1||limit>30||!Number.isInteger(pages)||pages<0||pages>4)throw Error("invalid limit or memoryPages");
  const kinds=input.kinds??DEFAULT_KINDS;
  if(!Array.isArray(kinds)||!kinds.length||kinds.some(k=>!KINDS.includes(k)))throw Error("invalid kinds");
  const data={},coverage={};
  const load=async(key,fn,cap)=>{try{const r=await fn();if(!Array.isArray(r.items))throw Error("invalid source response");data[key]=r.items;coverage[key]={status:cap&&r.items.length>=cap?"possibly_truncated":"loaded",count:r.items.length}}catch{coverage[key]={status:"unavailable"}}};
  const jobs=[];
  if(kinds.includes("skill"))jobs.push(load("skills",sources.skills,250));
  if(kinds.includes("pack"))jobs.push(load("packs",sources.packs,100));
  if(kinds.includes("context")||kinds.includes("problem"))jobs.push(load("contexts",sources.contexts,250));
  if(kinds.includes("research"))jobs.push(load("research",sources.research,200));
  if(kinds.includes("taste"))jobs.push(load("taste",sources.taste,300));
  if(kinds.includes("memory")&&pages>0)jobs.push((async()=>{
    let before,items=[],readCount=0;
    const explicit=(input.terms||[]).map(normalized);
    try{
      for(let i=0;i<pages;i++){
        const r=await sources.memory({limit:50,preview:true,...(before?{before}:{})},{matchTerms:terms,knowledgeOnly:true});
        if(!Array.isArray(r.items))throw Error("invalid source response");
        items.push(...r.items);readCount+=r.readCount??r.items.length;
        if(!r.nextCursor){before=null;break;}
        if(r.nextCursor===before)throw Error("repeated cursor");before=r.nextCursor;
      }
      const recentCursor=before??null;
      const eligible=isKnowledgeMemory;
      const matches=(e,t)=>normalized(e.title).includes(t)||normalized(e.id).includes(t)||normalized([e.domains,e.sourceUrls,e.materialIds,e.preview?.observation,e.preview?.inference,e.preview?.validation,e.matchedTerms].flat(Infinity).join(" ")).includes(t);
      const missing=explicit.filter(t=>!items.some(e=>eligible(e)&&matches(e,t)));
      let fallback=null;
      if(before&&missing.length){
        try{
          const r=await sources.memory({limit:50,preview:true,before},{matchTerms:terms,scanTerms:missing,scanBudget:200,knowledgeOnly:true});
          if(!Array.isArray(r.items))throw Error("invalid source response");
          items.push(...r.items);readCount+=r.readCount??r.items.length;
          fallback={terms:missing,status:r.nextCursor?"bounded":"exhausted",count:r.items.length,nextCursor:r.nextCursor??null,readCount:r.readCount??null,cursorReads:r.cursorReads??null};
        }catch{fallback={terms:missing,status:"unavailable"}}
      }
      data.memory=items.filter(e=>eligible(e)&&(!explicit.length||explicit.some(t=>matches(e,t))));
      coverage.memory={status:recentCursor?"bounded_recent_window":"loaded",count:items.length,matchedCount:data.memory.length,nextCursor:recentCursor,readCount,unmatchedTerms:explicit.filter(t=>!data.memory.some(e=>matches(e,t))),...(fallback?{fallback}: {})};
    }catch{data.memory=items;coverage.memory={status:items.length?"partial":"unavailable",count:items.length,readCount}}
  })());
  else if(kinds.includes("memory"))coverage.memory={status:"not_requested",count:0};
  await Promise.all(jobs);
  const entries=project(data).filter(e=>kinds.includes(e.kind));
  const named=namedContexts(data.contexts||[],input.query);
  // A unique explicit identity is the authoritative target even if generic
  // keyword matches in long documents would otherwise push it out of the list.
  const ranked=rank(entries,terms,entries.length,input.terms||[]);
  let results=ranked.slice(0,limit);
  if(named.length===1){
   const explicit=ranked.find(x=>x.kind==='context'&&x.id===named[0].id);
   if(explicit)results=[{...explicit,matchReason:'explicit_context_identity'},...ranked.filter(x=>x!==explicit)].slice(0,limit);
  }
  // Check only returned Pack matches, not the entire registry or Skill bodies.
  if(sources.packManifest)await Promise.all(results.filter(e=>e.kind==="pack").map(async e=>{
    try{
      const r=await sources.packManifest(e.read.args);
      const d=r.definition;
      if(!d||!Number.isInteger(d.versionNumber)||!r.versionPolicy)throw Error("invalid manifest");
      const differs=e.registryVersion!==null&&d.versionNumber!==e.registryVersion;
      e.executionSelection={status:differs?"older_authorized_topology":"resolved",versionNumber:d.versionNumber,entrySkillId:d.entrySkillId??null,title:d.title??null,versionPolicy:r.versionPolicy};
      if(differs)e.authority="matched registry candidate differs from authorized execution topology; do not execute it as the candidate";
    }catch(error){
      e.executionSelection={status:/no released dojo version/i.test(String(error?.message||error))?"unreleased":"unavailable"};
      e.authority="candidate discovery only; no verified executable topology";
    }
  }));
  const decision=decisionProjection(input.query,input.phase);
  const portfolio=portfolioRecall(data.contexts,input.query,input.phase,coverage.contexts);
  if(portfolio){
   const graph=structuralMemory.recall(data.contexts,input.query);
   if(graph.status!=='not_configured'||sources.structuralMemory)decision.structuralMemory=graph.status==='loaded'?graph:sources.structuralMemory?await sources.structuralMemory(input.query):graph;
   decision.portfolioResolution=dedupePortfolio(portfolio,decision.structuralMemory);
  }
  const contextTargets=named.map(c=>({contextId:c.id,title:c.title,revision:c.revision,conditionStatus:projectConditions(c)?.status||'legacy_decisions',read:{tool:'context_get',args:{id:c.id,includeHistory:false}},...(c.improvement?.mode==='active'?{continuation:{tool:'improvement_plan',args:{contextId:c.id}}}:{})}));
  if(contextTargets.length)decision.contextResolution={status:contextTargets.length===1?'explicit_target':'ambiguous',targets:contextTargets,note:'Use the current Context decisions even when no structured condition list exists. Active structured improvement uses its canonical plan. Ambiguity is not approval; do not merge unrelated constraints.'};
  // Unique explicitly named target is authoritative for condition scope, even
  // if a generic revenue/creative route also matched. Ambiguity is not approval.
  if(named.length===1){
   const id=named[0].id;
   const existing=decision.decisionReads||[];
   const direct=existing.find(x=>x.read.tool==='context_get'&&x.read.args.id===id)||{when:input.phase||existing[0]?.when||'ideation',read:{tool:'context_get',args:{id,includeHistory:false}},why:'依頼に明示された担当Contextの現行決定・条件・現在地。採否・作業再開前に復元し、適用範囲を照合する'};
   decision.decisionReads=[direct,...existing.filter(x=>x!==direct)].slice(0,8);
  }
  const routed=new Set((decision.decisionReads||[]).filter(x=>x.read.tool==='context_get').map(x=>x.read.args.id));
  const scoped=named.length===1&&projectConditions(named[0])?new Set([named[0].id]):named.length>1?new Set():routed;
  const conditionSets=(data.contexts||[]).filter(c=>c.status==='active'&&scoped.has(c.id)&&!['private-agent-context','life-direction-model'].includes(c.id)).map(projectConditions).filter(Boolean);
  const conditionCandidates=results.filter(x=>x.kind==='context'&&!scoped.has(x.id)).flatMap(x=>{const set=projectConditions((data.contexts||[]).find(c=>c.id===x.id));return set?[{contextId:x.id,revision:set.revision,status:set.status,count:set.items.length,read:x.read}]:[];});
  return {query:input.query,terms,results,coverage,...decision,...(routed.size||conditionCandidates.length||named.length?{conditionResolution:{coverage:coverage.contexts?.status||'not_requested',sets:conditionSets,candidates:conditionCandidates,readContextIds:[...scoped],...(named.length>1?{scopeAmbiguous:named.map(c=>({contextId:c.id,read:{tool:'context_get',args:{id:c.id,includeHistory:false}}}))}:{}),...(named.length===1?{scopeSource:'explicit_context_identity'}:{}),note:'Apply only conditions whose scope fits the task. Missing or invalid lists are not approval. Use context_get for current canonical conditions and context_conditions_check for completeness.'}}:{}),method:"lexical metadata/selected current fields; no semantic completeness claim",note:"Discovery only. Follow each read pointer for current authoritative instructions and evidence; registry metadata is not an approval or solution. Empty results do not establish absence."};
 };
}

const resolve=createResolver({skills:()=>require('./chatContextRegistry').listSkills(),packs:()=>require('./skillPackRegistry').list(),packManifest:args=>require('./skillPackRegistry').get(args),contexts:()=>require('./contextRegistry').list({}),structuralMemory:task=>structuralMemory.resolve(task),research:()=>require('./explorationBaseStore').list({}),memory:(args,discovery)=>require('./agentMemoryStore').list(args,discovery),taste:()=>readTaste()});
// Reuse at existing execution reads. No verdict inference, automatic state
// transition, new persistence, or requirement to load every Skill.
const CREATIVE_RE=/企画|創作|集客コンテンツ|投稿作成|商品発掘|動画制作|コンテンツ制作|記事制作|creative|content creation/i;
// Decision-time read pointers, not a new skill registry or permission gate.
const skillRead=id=>({tool:"chat_skill_get",args:{id}});
const DECISION_PHASES=["ideation","production","evaluation","publication","revision"];
// Match the actual user vocabulary and intent, not just formal skill titles.
// A domain mention alone (e.g. API status) does not imply creative production.
const SOCIAL_DOMAIN_RE=/(?:ついオペ|ツイオペ|tweets\s*operator|threads|sns|x投稿|xの投稿|ツイート|バズ投稿)/i;
const SOCIAL_CONTENT_RE=/(?:投稿|下書き|ネタ|文体|創作|補充|原稿)/i;
const SOCIAL_TASK_RE=/(?:作[成る]|作って|書[くい]|制作|独立創作|補充|改善|改稿|品質|レベル|面白|ネタ探し|企画|添削|審査)/i;
const OPERATIONAL_RE=/(?:api|認証|同期|デプロイ|投稿時刻|スケジュール|接続|エラー|ビルド|ci\/cd|コード修正|削除|権限)/i;
const socialCreation=t=>(SOCIAL_DOMAIN_RE.test(t)||/投稿.{0,8}(?:ネタ|下書き|文体)/.test(t))&&SOCIAL_CONTENT_RE.test(t)&&SOCIAL_TASK_RE.test(t)&&!OPERATIONAL_RE.test(t);
// Outcome-language is often the only intent signal in a real request. Match a
// domain AND an outcome, not the domain name alone; never route a status query.
const OUTCOME_RE=/(?:改善|改稿|品質|レベル|面白く|増や|伸ば|高め|上げ|向上|制作|作成|作って|企画|発掘|探索|稼[ぐぎげ]|収益化|売れる|勝てる|考えて|利確|実行)/i;
// Explicit portfolio-level intent, not a generic optimization/status keyword.
const PORTFOLIO_RE=/(?:全体最適|システム全体.{0,12}(?:最適|連携|活用)|(?:全システム|システム).{0,8}(?:横断活用|フル活用)|既存(?:機能|資産|能力).{0,12}横断活用)/i;
const ALCHEMY_RE=/(?:錬金|利確|利益確定)/i;
const portfolioTask=t=>PORTFOLIO_RE.test(t)&&!OPERATIONAL_RE.test(t);
function outcomeDomains(t){
 if(!OUTCOME_RE.test(t)||OPERATIONAL_RE.test(t))return {};
 return {
  curio:/\bcurio\b|キュリオ/i.test(t),
  growth:/(?:サイト|seo|ブログ|lp).{0,20}(?:集客|流入|検索順位|アクセス|売上)|(?:集客|流入|検索順位|アクセス).{0,20}(?:サイト|seo|ブログ)/i.test(t),
  youtube:/(?:youtube|ユーチューブ).{0,24}(?:再生|登録者|視聴|企画|チャンネル)|(?:再生数|視聴者).{0,24}youtube/i.test(t),
  revenue:/(?:収益|マネタイズ|稼[ぐぎげ]|利確|金脈|錬金|アフィリエイト).{0,32}(?:競合|市場|案|改善|探索|発掘|増や|伸ば|勝て|実行|考え|設計)|(?:競合|市場).{0,24}(?:収益|マネタイズ|稼[ぐぎげ]|金脈)|(?:金ない|お金がない).{0,50}(?:競合|勝てる|稼[ぐぎげ])/i.test(t)||ALCHEMY_RE.test(t),
  learning:/(?:教材|学習コンテンツ)/.test(t)
 };
}
function decisionReads(task,phase){
 const t=normalized(task);
 if(selfDevelopmentTask(t)){
  const when=phase||"revision";
  return [
   {when,read:{tool:"chat_skill_get",args:{id:"autonomous-capability-development"}},why:"手動自己研鑽・Dreamingの現行実行版。知識代謝・未精査領域・創発・実務検証を同じ長期目的として扱う"},
   {when,read:{tool:"context_get",args:{id:"agent-agenda",includeHistory:false}},why:"本人の上位目的と優先順位・権限を復元"},
   {when,read:{tool:"context_get",args:{id:"W1Ezf9gmcFe7nwYePmd0",includeHistory:false}},why:"親目的・現在地カード・精査範囲・横断仮説を復元。単発の小実験やカーソル保存は親終了ではない。可能な次操作を選択して実行"}
  ];
 }

 const technical=/エントロピー|実装基盤|システム修復|技術修正|技術作業|technical fix|ci\/cd|ビルド失敗/i.test(t);
 const social=socialCreation(t);
 // Standalone authoring is explicitly distinct from the formally approved Pack.
 // Do not import market planning or evaluation into the author's input.
 const standalone=social&&(!phase||phase==="production")&&
   /独立創作|独立投稿作成|独立した投稿(?:を)?(?:作|書)|(?:この|指定(?:された)?)題材(?:で|から)/.test(t)&&
   /創作|作[成る]|作って|書[くい]|制作/.test(t)&&
   !/pack|パック|道場|改善システム|承認版|本番|公開|配信|予約|下書き補充|運用|ツイオペ|ついオペ|tweets\s*operator|審査|評価|改稿|改善|市場|調査|ネタ探し/i.test(t);
 if(standalone)return [{when:"production",read:skillRead("social-post-creation"),why:"指定題材の独立創作。正式Pack実行・研究提出・審査・公開は別契約"}];
 // A narrowly specified technical revision is not a request to re-ideate,
 // research an audience, or run a whole creative Pack.
 const videoEdit=/(?:動画|ショート|映像|shorts|mp4)/i.test(t)&&
   /(?:字幕|テロップ|音声|音量|bgm|pts|タイミング|同期|フレーム)/i.test(t)&&
   /(?:だけ|のみ|変更せず|本編固定|そのまま)/.test(t)&&
   /(?:修正|直して|調整|差し替|差替|改修|再編集)/.test(t)&&
   !/新規|企画|台本|脚本|発想|市場|公開|投稿|配信|広告|道場|pack|パック|承認|権限|審査|評価/i.test(t);
 if(videoEdit&&(!phase||phase==="revision"))return [{when:"revision",read:{tool:"chat_skill_get",args:{id:"short-form-video-direction",includeRelations:false,referencePaths:["references/media-integrity-evidence.md"]}},why:"既存映像の限定技術修正。本編を変えず、画素・PTS・音声時刻・同期の既存反証を参照。企画と公開は別契約"}];
 const skit=/3d\s*(?:寸劇|コント)/i.test(t)&&/(?:新規|発想|企画|台本|脚本|制作|作[成る]|作って)/.test(t)&&
   !/公開|配信|投稿|広告|認証|権限|削除|接続|エラー|技術修正|技術作業/i.test(t);
 if(skit&&(!phase||["ideation","production"].includes(phase))){
   const when=phase||(/台本|脚本|制作|作[成る]|作って/.test(t)?"production":"ideation");
   return [
     {when,read:{tool:"skill_pack_get",args:{id:"video-production-intelligence",resolve:true,manifestOnly:true}},why:"現行承認動画Packと3Dコントの工程を解決。必須Skill・本人評価ゲート維持"},
     {when,read:{tool:"chat_skill_get",args:{id:"short-form-video-direction",referencePaths:["references/three-dimensional-skits.md"]}},why:"3D寸劇専用の発想証跡・現実整合・本人選定・コメディ成立の契約を取得"},
     {when,read:skillRead("creative-thinking"),why:"3D寸劇の現行承認発想ゲートを取得。旧版・一般的な本文審査で代用しない"}
   ];
 }
 const domains=outcomeDomains(t);
 const portfolio=portfolioTask(t);
 const alchemy=ALCHEMY_RE.test(t)&&OUTCOME_RE.test(t)&&!OPERATIONAL_RE.test(t);
 const creative=social||domains.curio||domains.growth||domains.youtube||domains.revenue||domains.learning||CREATIVE_RE.test(t)||/バズ投稿|ネタ探し|動画企画|記事企画|コンセプト|マネタイズ案|収益化案/i.test(t);
 const market=social||domains.growth||domains.youtube||domains.revenue||/集客|市場探索|市場調査|購買市場|購買動機|売れた商材|商品発掘|広告|アフィリエイト|マネタイズ案|収益化案|seo|バズ|視聴者|読者|顧客/i.test(t);
 const personal=/本人評価|本人の好み|センス|curio|寒い|つまらな|ユーモア|大喜利/i.test(t);
 const editorial=domains.growth||/記事|サイト編集|seo|ランディングページ|lp制作/i.test(t);
 const xSource=/(?:x\/twitter|twitter|x投稿|xの投稿|参考投稿).{0,24}(?:取得|検索|収集|分析|教材化|復元)|(?:取得|検索|収集|分析).{0,24}(?:x投稿|xの投稿|参考投稿)/i.test(t);
 const failure=/スロップ|slop|凡庸|同じ失敗|手戻り|低独自性/i.test(t)||(creative&&/既視感|ありきたり|独自性.{0,8}(?:ない|不足)|(?:内容|企画|中身).{0,12}薄い|つまらな|退屈/.test(t));
 const selected=phase||(/公開前|掲載前|配信前|投稿前|公開審査/.test(t)?"publication":/独立評価|品質審査|対照検証|本人評価/.test(t)?"evaluation":(/改善|改稿|スロップ|slop|レベル.{0,5}上げ|品質向上|面白くしたい|増やしたい|伸ばしたい/.test(t)||failure)?"revision":/制作|執筆|作成|作って|補充|書いて/.test(t)?"production":"ideation");
 if(!DECISION_PHASES.includes(selected))throw Error("invalid phase");
 const reads=[],add=(read,why)=>{if(!reads.some(x=>JSON.stringify(x.read)===JSON.stringify(read)))reads.push({when:selected,read,why})};
 // Information-pool admission is a distinct owner contract, not business approval.
 // Explicit task names and the owner's shorthand are routed before generic revenue advice.
 if(/情報プール|information[- ]pool|ベクトルエッジ探索/i.test(t)){
  add({tool:"context_get",args:{id:"information-pool",includeHistory:false}},"情報プール収録の本人条件を復元し、事業案の最終採否と混同しない。採用前に根拠付きで照合");
  return reads;
 }
 // Resolve the existing execution contract before broad creative advice.
 // For cross-system requests with a concrete commercial target, keep the
 // limited read budget on the target, rather than loading portfolio registries.
 if(!technical&&(domains.revenue||alchemy)){
  add({tool:"context_get",args:{id:"alchemy-system",includeHistory:false}},"現行の収益ボトルネック・実証済み成果・次操作と固有エッジ・複利性・初期実行容易性等の条件一覧を復元し、企画・評価に適用する");
  add(skillRead("alchemy-execution"),"商材・集客・配信・成約・入金を既存Operator間で接続し、次の実行可能な操作を選ぶ。企画だけで終了しない");
 }
 if(portfolio&&!technical&&!Object.values(domains).some(Boolean)&&!social){
  add({tool:"context_get",args:{id:"agent-agenda",includeHistory:false}},"人生の目的・重要課題・対象外を含む本人の制約を先に復元し、局所タスクでなく成果への寄与で候補を比較");
  add({tool:"control_plane_overview",args:{limit:35,includeLinear:false}},"対象内の既存実行案件・所有・障害だけ確認し、対象外の運用は監査せず、重複作業や不要な管理を避ける");
  add({tool:"context_get",args:{id:"W1Ezf9gmcFe7nwYePmd0",includeHistory:false}},"既存の横断改善・失敗・未検証事項から実成果を変える施策を選択");
  if(OUTCOME_RE.test(t))add(skillRead("autonomous-capability-development"),"現行維持・置換・別課題を実成果と機会費用で比較し、最小の有益な実操作と検証を実施");
 }
 if(xSource&&!technical)add(skillRead("x-post-retrieval"),"X原典の取得・検証より先");
 if(failure){
  add(skillRead("primary-source-writing-gate"),"既知の失敗を再診断する前");
  add({tool:"context_get",args:{id:"XqUO9k5sELcRiiVTnsZr",includeHistory:false}},"過去の失敗機構を再利用");
 }
 if(technical)return reads;
 // Owner-directed self-understanding is a distinct, bounded private use.
 // Do not route private data into market research, public writing, or routine work.
 const ownerActivity=/(?:俺|私|僕|自分|本人)(?:に合う|に向いている|に向いた|にふさわしい).{0,16}(?:活動|生き方|人生|役割|仕事)|(?:俺|私|僕|自分|本人)(?:は|が)何を(?:すべき|なすべき)|(?:俺|私|僕|自分|本人)の(?:人生設計|人生の方向性|生き方|活動方針)/.test(t);
 const ownerReflection=(ownerActivity||/(?:俺|私|僕|自分|本人)の(?:人生|思想|価値観|自己理解|自己モデル)|(?:俺|私|僕|自分|本人)について.{0,12}(?:自己理解|人生設計|思想|価値観)/.test(t))
  && !market && !social && !OPERATIONAL_RE.test(t) && !/公開|第三者|投稿|広告|営業|顧客|記事|翻訳|学術|宣伝|ターゲティング|説得|プロフィール/.test(t);
 const worldMechanism=/(?:世界モデル|半ポリフォニー|社会モデル|多声的創作|社会風刺|界隈形成|sf(?:作家|小説|作品|の世界|を)|社会(?:現象|構造|制度)|(?:人物|主体|集団|文化|制度|人間関係).{0,16}(?:相互作用|利害|認識差|衝突|変化))/.test(t);
 if(!OPERATIONAL_RE.test(t)&&selected!=="publication"){
  if(ownerReflection){
   add({tool:"self_model_context",args:{query:ownerActivity?"現実の活動・役割・人生の方向性を選ぶ際の価値観と制約":"考え方の根拠・価値判断・未解決の葛藤",purpose:ownerActivity?"activity":"thinking",budgetChars:3600}},"本人向けの私的判断に限り、関連する価値観・根拠・葛藤を取得。必要な場合だけ個人情報を含まない機序に抽象化して追加検索し、類似度を賛同度と扱わない。公開や第三者への利用は不可");
   if(ownerActivity){
    add({tool:"context_get",args:{id:"curio-editorial-workflow",includeHistory:false}},"本人の活動・文化選択なら嗜好の実例を必要時に比較");
    add({tool:"context_get",args:{id:"personal-edge-inventory",includeHistory:false}},"本人の活動選択なら実行可能な保有資産を確認");
   }
  }
  if(!social&&(worldMechanism||(ownerReflection&&ownerActivity)))add(skillRead("consumer-model-context"),"関係・制度・文化が結論を変えるとき、適切な社会モデル参照と主体モデルを選択し相互作用を考える。実測と合成を区別");
 }
 if(social){
  add({tool:"skill_pack_get",args:{id:"viral-post-pack",resolve:true,manifestOnly:true}},"投稿制作に使える承認版を解決。候補版を無断採用しない");
  if(/ついオペ|ツイオペ|tweets\s*operator/i.test(t)||/下書き|補充/.test(t))add({tool:"context_get",args:{id:"q0ySa5XOqGvywnNtjpmU",includeHistory:false}},"運用方針・在庫・権限を既存正本で確認");
  if(selected==="revision")add({tool:"improvement_plan",args:{contextId:"ZDwVrySLVx0PjlqdyxDK"}},"既存の投稿創作改善・不採用施策を確認してから変更");
  if(["ideation","production","revision"].includes(selected))add(skillRead("consumer-model-context"),"読者モデルを企画・選別側で使用。社会的な利害・規範・反応の連鎖が題材に重要なら関連社会モデルも選択参照");
  add(skillRead("social-post-quality-gate"),"投稿本文の独立した品質判定");
 }
 // Prioritize existing domain-specific authority and complementary knowledge
 // before broad creative advice; a pointer does not authorize execution.
 if(domains.curio)add({tool:"context_get",args:{id:"curio-editorial-workflow",includeHistory:false}},"本人評価・実物の正負例と編集方針を復元");
 if(domains.growth){add(skillRead("traffic-distribution-discovery"),"実際の集客導線と競合を観測");add(skillRead("editorial-quality"),"記事の独自価値と既存成果を確認");}
 if(domains.youtube)add({tool:"skill_pack_get",args:{id:"youtube-view-growth-intelligence",resolve:true,manifestOnly:true}},"企画・実績分析を既存承認版へ接続");
 if(domains.revenue){add({tool:"skill_pack_get",args:{id:"monetization-intelligence",resolve:true,manifestOnly:true}},"既存の集客から初入金までの承認版を解決");add(skillRead("market-research-orchestrator"),"競合・支払い・販路の実証");}
 if(domains.learning)add(skillRead("comprehension-design"),"教材の理解・認知負荷の設計");
 if(market&&(creative||/市場探索|市場調査|購買市場|購買動機/.test(t))&&["ideation","production","revision","evaluation"].includes(selected))add(skillRead("consumer-model-context"),"対象読者・顧客の理解が必要な判断で使用。実測と区別");
 if(creative&&["ideation","revision"].includes(selected)){
  add(skillRead("human-md-creative-intelligence"),"候補を作る・選ぶ前");
  add(skillRead("primary-source-writing-gate"),"凡庸案と原典を先に照合");
  if(market||/事業|sns|動画|サイト/.test(t))add({tool:"context_get",args:{id:"personal-edge-inventory",includeHistory:false}},"事業・コンテンツ企画の保有エッジ");
 }
 if(personal&&creative&&["ideation","revision","evaluation"].includes(selected)){
  add(skillRead("personal-taste-and-media-accounts"),"本人評価の対象範囲を解釈");
  add({tool:"taste_evidence_list",args:{domain:"ideas",evidenceKind:"explicit_user",limit:30}},"実物の選定・評価より先に関連する本人評価を確認");
 }
 if(creative&&selected==="production")add(skillRead("primary-source-writing-gate"),"着手する本文・制作物の素材と独自価値を確認");
 if(editorial)add(skillRead("editorial-quality"),"企画・完成稿・公開可否の編集判断");
 if(/マネタイズ案|収益化案/.test(t)&&["ideation","revision"].includes(selected))add({tool:"skill_pack_get",args:{id:"monetization-intelligence",resolve:true,manifestOnly:true}},"承認済みの収益企画Packを先に解決");
 if(selected==="publication"&&(editorial||/public cms|公開記事/.test(t)))add(skillRead("public-content-publishing"),"公開操作より先に既存権限・審査・正本を照合");
 return reads.slice(0,8);
}
function decisionProjection(task,phase){const reads=decisionReads(task,phase);return reads.length?{decisionReads:reads}:{};}
function executionScope(result){
 const b=result.brief, w=result.workItem, a=result.attempt;
 if(!b&&!w&&!a)return null;
 const attempts=b?.recentAttempts||[];
 const metadata=w?.metadata||{};
 const keys=new Set([...attempts.map(a=>a.id),a?.id,a?.previousAttemptId,w?.id,...(Array.isArray(metadata.relatedAttemptIds)?metadata.relatedAttemptIds:[])].filter(Boolean));
 const title=[b?.section?.title,b?.current?.title,w?.title,w?.objective,a?.action,a?.operationKey].filter(Boolean).join(" ");
 const text=[title,w?.resultSummary,...(w?.nextActions||[]),...attempts.map(a=>a.operationKey)].filter(Boolean).join(" ");
 const technical=w&&/エントロピー|再発防止|実装基盤|システム修復|技術修正|technical fix/i.test(w.title||"");
 return {keys,text,title,creative:!technical&&(CREATIVE_RE.test(title)||socialCreation(normalized(title))||Object.values(outcomeDomains(normalized(title))).some(Boolean)),decisionTask:a?[a.action,a.operationKey].filter(Boolean).join(" "):[w?.title,w?.objective,w?.nextActions?.[0],b?.current?.title,b?.current?.nextAction,b?.section?.title].filter(Boolean).join(" ")};
}
function matchExecutionTaste(scope,items){
 const hay=normalized(scope.text);
 return items.filter(x=>x.status==="active"&&x.evidenceKind==="explicit_user"&&x.target?.kind==="item"&&x.direction==="dislike").flatMap(x=>{
  const key=x.target.key;
  const exact=key&&(scope.keys.has(key)||(key.length>=12&&hay.includes(normalized(key))));
  if(!exact)return [];
  return [{evidenceId:x.id,revision:x.revision,title:x.title,direction:x.direction,target:x.target,caveat:x.caveat||"",match:"exact_reference",read:{tool:"taste_evidence_get",args:{id:x.id}}}];
 }).slice(0,8);
}
async function readTaste(){
 return require('./personalTasteStore').list({limit:300,scanLimit:450,evidenceKind:"explicit_user"});
}
async function executionAdvice(result,loadTaste=keys=>require("./personalTasteStore").findByTargetKeys(keys)){
 const scope=executionScope(result);
 if(!scope)return null;
 // Technical and routine work with no linked attempt must not receive private
 // taste records. A linked attempt or creative scope justifies a bounded read.
 const linked=!!result.brief?.recentAttempts?.length||!!result.workItem?.metadata?.relatedAttemptIds?.length||!!result.attempt?.previousAttemptId;
 const nextReads=decisionReads(scope.decisionTask).filter(x=>!['self_model_get','self_model_context','self_model_search'].includes(x.read.tool));
 if(!scope.creative&&!linked)return nextReads.length?{decisionReads:nextReads,note:"Use relevant read pointers at the indicated decision before acting; skip already read sources."}:null;
 const skillRefs=nextReads.map(x=>x.read).filter(x=>x.tool==="chat_skill_get");
 try{
  const r=await loadTaste([...scope.keys]);
  if(!Array.isArray(r.items))throw Error("invalid taste response");
  const negative=matchExecutionTaste(scope,r.items);
  if(negative.length&&scope.creative)for(const id of ["primary-source-writing-gate","human-md-creative-intelligence","personal-taste-and-media-accounts","editorial-quality"])if(!skillRefs.some(x=>x.args.id===id))skillRefs.push(skillRead(id));
  return {skillRefs,decisionReads:nextReads,negative,coverage:{status:r.coverage??"exact_keys",readCount:r.readCount??null,count:r.items.length},note:negative.length?"Known explicit rejection of a related item: do not treat its prior completion as permission to resume production. Reassess the actual target; diagnostic or materially different work may continue. Do not generalize the verdict to the parent problem.":"No exact related rejection found among referenced targets. This is not approval. Read relevant Skill bodies before creative decisions; retain all existing gates."};
 }catch{
  return {skillRefs,decisionReads:nextReads,negative:[],coverage:{status:"unavailable"},note:"Taste evidence unavailable; do not infer approval. Use canonical reads when available."};
 }
}
async function withClaimAdvice(item,loadTaste){
 const advice=await executionAdvice({workItem:item},loadTaste);
 return advice?{executionKnowledge:advice,...item}:item;
}
async function withExecutionAdvice(result,loadTaste){
 const advice=await executionAdvice(result,loadTaste);
 return advice?{executionKnowledge:advice,...result}:result;
}
module.exports={resolve,createResolver,project,isKnowledgeMemory,rank,searchTerms,executionScope,matchExecutionTaste,executionAdvice,withExecutionAdvice,withClaimAdvice,decisionReads,decisionProjection,selfDevelopmentTask,portfolioRecallTask,resolvePortfolioRecall,resolveRecognition,dedupePortfolio,DECISION_PHASES};
