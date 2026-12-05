'use strict';
// Read federation; no new persistence, embeddings, or release authority.
const KINDS=["skill","pack","context","problem","research","memory"];
const normalized=v=>String(v??"").normalize("NFKC").toLowerCase().trim();
function searchTerms(input){
 const q=normalized(input.query);
 if(!q||q.length>500)throw Error("query must be 1–500 characters");
 if(input.terms!==undefined&&(!Array.isArray(input.terms)||input.terms.length>8||input.terms.some(t=>typeof t!=="string"||!t.trim()||t.length>80)))throw Error("terms must contain at most 8 nonempty phrases, each <=80 characters");
 const explicit=(input.terms||[]).map(normalized);
 const words=Array.from(new Intl.Segmenter("ja",{granularity:"word"}).segment(q)).filter(x=>x.isWordLike).map(x=>x.segment).filter(x=>x.length>=2&&!/^(こと|ため|もの|よう|する|した|です|ます|ない|ある|これ|それ|について|the|and|for|with|how|what)$/.test(x));
 return [...new Set([...explicit,q,...words])].slice(0,20);
}

function project(data){
 const out=[];
 const add=(kind,x,body,read,extra={})=>{if(!x?.id||!x?.title)return;out.push({kind,id:x.id,title:x.title,summary:String(x.summary||"").slice(0,240),revision:x.revision??x.currentVersionNumber??null,status:x.status??null,read,...extra,searchText:[body].flat(Infinity).filter(Boolean).join(" ")})};
 for(const x of data.skills||[])if(x.status==="available")add("skill",x,[x.summary,x.triggers],{tool:"chat_skill_get",args:{id:x.id}},{authority:"execution version resolved by reader"});
 for(const x of data.packs||[])if(x.status==="active")add("pack",x,[x.summary,x.entrySkillId,x.skills?.map(s=>[s.skillId,s.role,s.stage])],{tool:"skill_pack_get",args:{id:x.id,resolve:true,manifestOnly:true}},{authority:"registry candidate metadata; execution topology checked separately",registryVersion:x.currentVersionNumber??null,registryEntrySkillId:x.entrySkillId??null,candidateRead:{tool:"skill_pack_get",args:{id:x.id}}});
 for(const c of data.contexts||[]){
  if(c.status!=="active"||c.id==="life-direction-model"||c.id==="private-agent-context")continue;
  const active=c.improvement?.mode==="active";
  add("context",c,[c.summary,c.purpose,c.domains,c.projectIds,...(active?[]:[c.decisions,c.currentState,c.nextActions])],{tool:"context_get",args:{id:c.id,includeHistory:false}},{authority:active?"current structured position; legacy prose historical":"current context; verify freshness"});
  if(active)for(const p of c.improvement.problems||[]){
   if(p.status==="resolved"||p.status==="parked")continue;
   add("problem",{id:c.id+":"+p.id,title:p.title,summary:p.goal,revision:c.revision,status:p.status},[p.origin,p.goal,p.criteria?.map(k=>k.text),p.nextAction],{tool:"improvement_get",args:{contextId:c.id}},{contextId:c.id,problemId:p.id,authority:"canonical active problem; not a solution"});
  }
 }
 for(const x of data.research||[])if(x.status==="active")add("research",x,[x.summary,x.outcome?.statement,x.target?.id,x.lastRun?.objective,x.lastRun?.summary],{tool:"exploration_base_get",args:{id:x.id,view:"brief"}},{authority:"research contract and observations; hypotheses not adopted automatically",targetId:x.target?.id??null});
 for(const x of data.memory||[])if(x.status!=="archived"&&x.status!=="rejected")add("memory",{...x,summary:""},[x.domains,x.preview?.observation,x.preview?.inference,x.preview?.validation,x.sourceUrls,x.materialIds,x.matchedTerms],{tool:"agent_memory_get",args:{id:x.id}},{authority:"research candidate only; not approved knowledge"});
 return out;
}

function rank(entries,terms,limit,explicit=[]){
 const priority=new Set(explicit.map(normalized));
 const priorityOrder=[...priority];
 const frequencies=new Map([...priority].map(t=>[t,entries.filter(e=>normalized([e.title,e.id,e.summary,e.searchText].join(' ')).includes(t)).length]));
 const rows=entries.map(e=>{
  const title=normalized(e.title),id=normalized(e.id),summary=normalized(e.summary),body=normalized(e.searchText);
  const matched=terms.filter(t=>title.includes(t)||id.includes(t)||summary.includes(t)||body.includes(t));
  const score=matched.reduce((s,t)=>s+(id===t?20:title.includes(t)||id.includes(t)?8:summary.includes(t)?4:1)*(t.length>=4?1.3:1)*(priority.size?(priority.has(t)?(2.5+0.5*(priorityOrder.length-priorityOrder.indexOf(t)-1)/Math.max(1,priorityOrder.length-1))*(1+Math.log((entries.length+1)/((frequencies.get(t)||0)+1))):0.6):1),0);
  const {searchText,...safe}=e;
  return {...safe,matchedTerms:matched,score:Math.round(score*10)/10};
 }).filter(e=>e.score>0).sort((a,b)=>b.score-a.score||a.kind.localeCompare(b.kind)||a.id.localeCompare(b.id));
 const seen=new Set();
 return rows.filter(x=>{const k=x.kind+":"+x.id;if(seen.has(k))return false;seen.add(k);return true}).slice(0,limit);
}

function createResolver(sources){
 return async function resolve(input={}){
  const terms=searchTerms(input);
  const limit=input.limit??12,pages=input.memoryPages??1;
  if(!Number.isInteger(limit)||limit<1||limit>30||!Number.isInteger(pages)||pages<0||pages>4)throw Error("invalid limit or memoryPages");
  const kinds=input.kinds??KINDS;
  if(!Array.isArray(kinds)||!kinds.length||kinds.some(k=>!KINDS.includes(k)))throw Error("invalid kinds");
  const data={},coverage={};
  const load=async(key,fn,cap)=>{try{const r=await fn();if(!Array.isArray(r.items))throw Error("invalid source response");data[key]=r.items;coverage[key]={status:cap&&r.items.length>=cap?"possibly_truncated":"loaded",count:r.items.length}}catch{coverage[key]={status:"unavailable"}}};
  const jobs=[];
  if(kinds.includes("skill"))jobs.push(load("skills",sources.skills,250));
  if(kinds.includes("pack"))jobs.push(load("packs",sources.packs,100));
  if(kinds.includes("context")||kinds.includes("problem"))jobs.push(load("contexts",sources.contexts,250));
  if(kinds.includes("research"))jobs.push(load("research",sources.research,200));
  if(kinds.includes("memory")&&pages>0)jobs.push((async()=>{
    let before,items=[],readCount=0;
    const explicit=(input.terms||[]).map(normalized);
    try{
      for(let i=0;i<pages;i++){
        const r=await sources.memory({limit:50,preview:true,...(before?{before}:{})},{matchTerms:terms});
        if(!Array.isArray(r.items))throw Error("invalid source response");
        items.push(...r.items);readCount+=r.readCount??r.items.length;
        if(!r.nextCursor){before=null;break;}
        if(r.nextCursor===before)throw Error("repeated cursor");before=r.nextCursor;
      }
      const recentCursor=before??null;
      const eligible=e=>!['archived','rejected'].includes(e.status);
      const matches=(e,t)=>normalized(e.title).includes(t)||normalized(e.id).includes(t)||normalized([e.domains,e.sourceUrls,e.materialIds,e.preview?.observation,e.preview?.inference,e.preview?.validation,e.matchedTerms].flat(Infinity).join(" ")).includes(t);
      const missing=explicit.filter(t=>!items.some(e=>eligible(e)&&matches(e,t)));
      let fallback=null;
      if(before&&missing.length){
        try{
          const r=await sources.memory({limit:50,preview:true,before},{matchTerms:terms,scanTerms:missing,scanBudget:200});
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
  const results=rank(entries,terms,limit,input.terms||[]);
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
  return {query:input.query,terms,results,coverage,method:"lexical metadata/selected current fields; no semantic completeness claim",note:"Discovery only. Follow each read pointer for current authoritative instructions and evidence; registry metadata is not an approval or solution. Empty results do not establish absence."};
 };
}

const resolve=createResolver({skills:()=>require('./chatContextRegistry').listSkills(),packs:()=>require('./skillPackRegistry').list(),packManifest:args=>require('./skillPackRegistry').get(args),contexts:()=>require('./contextRegistry').list({}),research:()=>require('./explorationBaseStore').list({}),memory:(args,discovery)=>require('./agentMemoryStore').list(args,discovery)});
module.exports={resolve,createResolver,project,rank,searchTerms};
