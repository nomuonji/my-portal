'use strict';
// Social mechanism core: all states are synthetic. Actors receive only their
// own view; a provider proposes an action, never directly mutates the world.
const {object,integer,identifier,normalizeRef,draw,fail,MAX_MONEY}=require('./worldMarketEngine');
const {resolvePinnedModel}=require('./worldMarketService');
const cmp=(a,b)=>a.localeCompare(b,'en');
const copy=x=>JSON.parse(JSON.stringify(x));
const text=(v,n,max=2000)=>{if(typeof v!=='string'||!v.trim()||v.length>max)fail(n);return v;};
function arr(v,n,max,fn){if(!Array.isArray(v)||v.length>max)fail(n+' size');return v.map(fn);}
function unique(v,key,n){if(new Set(v.map(key)).size!==v.length)fail('duplicate '+n);return v;}
function ids(v,n,max){return unique(arr(v,n,max,x=>identifier(x,n)),x=>x,n).sort(cmp);}
function normalizeSocial(raw){
  object(raw,'social',['seed','rounds','actors','facts','relations','institutions','bargaining']);
  const seed=integer(raw.seed,'seed',0,0xffffffff),rounds=integer(raw.rounds,'rounds',1,20);
  const actors=unique(arr(raw.actors,'actors',20,a=>{
    object(a,'actor',['id','goal','voice','balance','modelRefs']);
    return {id:identifier(a.id,'actor'),goal:text(a.goal,'goal'),voice:text(a.voice,'voice'),
      balance:integer(a.balance,'balance',0,MAX_MONEY),
      modelRefs:unique(arr(a.modelRefs,'modelRefs',8,normalizeRef),r=>r.id,'actor model').sort((a,b)=>cmp(a.id,b.id))};
  }),a=>a.id,'actor').sort((a,b)=>cmp(a.id,b.id));
  if(actors.length<2)fail('at least two actors required');
  const actorIds=actors.map(a=>a.id);
  const requireActor=id=>{if(!actorIds.includes(id))fail('unknown actor');return id;};
  const facts=unique(arr(raw.facts,'facts',100,f=>{
    object(f,'fact',['id','text','audience']);
    return {id:identifier(f.id,'fact'),text:text(f.text,'fact text'),
      audience:f.audience==='public'?'public':ids(f.audience,'audience',20).map(requireActor)};
  }),f=>f.id,'fact').sort((a,b)=>cmp(a.id,b.id));
  const relations=unique(arr(raw.relations,'relations',200,r=>{
    object(r,'relation',['from','to','kind']);
    if(r.from===r.to)fail('self relation');
    return {from:requireActor(r.from),to:requireActor(r.to),kind:identifier(r.kind,'relation kind')};
  }),r=>JSON.stringify([r.from,r.to]),'relation').sort((a,b)=>cmp(JSON.stringify(a),JSON.stringify(b)));
  const institutions=unique(arr(raw.institutions,'institutions',20,i=>{
    object(i,'institution',['id','members','rule','pool','grant','perRound','requiresFact']);
    if(i.requiresFact!==null&&!facts.some(f=>f.id===i.requiresFact))fail('unknown institution fact');
    return {id:identifier(i.id,'institution'),members:ids(i.members,'members',20).map(requireActor),rule:text(i.rule,'rule'),
      pool:integer(i.pool,'pool',0,MAX_MONEY),grant:integer(i.grant,'grant',1,MAX_MONEY),
      perRound:integer(i.perRound,'perRound',1,20),requiresFact:i.requiresFact};
  }),i=>i.id,'institution').sort((a,b)=>cmp(a.id,b.id));
  if(raw.bargaining!==undefined&&raw.bargaining!=='ultimatum')fail('unsupported bargaining rule');
  return {seed,rounds,actors,facts,relations,institutions,...(raw.bargaining?{bargaining:raw.bargaining}:{})};
}
const pickText=v=>typeof v==='string'?v.slice(0,2000):undefined;
const strings=v=>Array.isArray(v)?v.filter(x=>typeof x==='string').slice(0,20).map(pickText):[];
function projectModel(model){
  // Do not expose source voice quotes, private taste cross-links, raw data or
  // other actor models. Existing definition is qualitative evidence, not a person.
  return {id:model.id,version:model.version,revision:model.revision,name:pickText(model.name),
    summary:pickText(model.summary),definition:pickText(model.definition?.model),
    notAssumed:Array.isArray(model.definition?.notAssumed)?model.definition.notAssumed.filter(x=>typeof x==='string').slice(0,20).map(pickText):[],
    objectives:{reach:strings(model.objectives?.reach),conversion:strings(model.objectives?.conversion),separationRule:pickText(model.objectives?.separationRule)},
    preferences:{like:strings(model.preferences?.like),avoid:strings(model.preferences?.avoid)},
    thinking:Array.isArray(model.thinking)?model.thinking.slice(0,30).filter(x=>typeof x?.statement==='string').map(x=>({
      statement:pickText(x.statement),label:typeof x.label==='string'?x.label:'UNKNOWN',evidenceRefs:strings(x.evidenceRefs)})):[],
    compositeExamples:Array.isArray(model.personas)?model.personas.filter(p=>p.isComposite===true).slice(0,8).map(p=>({
      key:pickText(p.key),situation:pickText(p.situation),phrases:strings(p.phrases),wants:strings(p.wants),avoids:strings(p.avoids),
      label:'SYNTHETIC_COMPOSITE_NOT_OBSERVED_PERSON'})):[],
    antiPatterns:strings(model.antiPatterns),
    label:'QUALITATIVE_MODEL_NOT_PERSON_OR_MEASURED_PROBABILITY'};
}
async function runSocial(raw,{provider,resolver,stopBeforeRound}={}){
  if(typeof provider!=='function')fail('actor action provider required');
  const scenario=normalizeSocial(raw),{seed,rounds,actors,facts,relations,institutions}=scenario;
  const cutoff=stopBeforeRound===undefined?rounds:integer(stopBeforeRound,'stopBeforeRound',0,rounds);
  const profiles=new Map(),cache=new Map();
  for(const a of actors){
    const p=[];
    for(const ref of a.modelRefs){
      const key=JSON.stringify(ref);
      if(!cache.has(key))cache.set(key,projectModel(await resolvePinnedModel(ref,resolver)));
      p.push(cache.get(key));
    }
    profiles.set(a.id,p);
  }
  const state=new Map(actors.map(a=>[a.id,{balance:a.balance,
    knowledge:new Map(facts.filter(f=>f.audience==='public'||f.audience.includes(a.id)).map(f=>['fact:'+f.id,{id:'fact:'+f.id,kind:'WORLD_FACT',text:f.text}])),
    beliefs:new Map(),events:[]}]));
  const pools=new Map(institutions.map(i=>[i.id,i.pool]));
  const initialTotal=actors.reduce((s,a)=>s+a.balance,0)+institutions.reduce((s,i)=>s+i.pool,0);
  const events=[],proposals=[],actionJournal=[],escrow=new Map();
  let forfeited=0;
  function record(round,kind,actor,detail,recipients){
    const e={id:'event:'+events.length,round,kind,actor,...detail};events.push(e);
    for(const id of new Set(recipients))state.get(id).events.push(e);
    return e;
  }
  const view=(a,round)=>{
    const s=state.get(a.id);
    return copy({round,roundsRemaining:rounds-round,actor:{id:a.id,goal:a.goal,voice:a.voice,balance:s.balance,models:profiles.get(a.id)},
      knowledge:[...s.knowledge.values()],beliefs:[...s.beliefs.values()],
      relations:relations.filter(r=>r.from===a.id||r.to===a.id),
      institutions:institutions.filter(i=>i.members.includes(a.id)).map(({id,rule,grant,perRound})=>({id,rule,grant,perRound})),
      events:s.events,...(scenario.bargaining?{bargaining:scenario.bargaining,pendingOffers:[...escrow.values()].filter(o=>o.from===a.id||o.to===a.id)}:{})});
  };
  function validate(a,s,p,round){
    if(!p||typeof p!=='object'||Array.isArray(p))fail('invalid proposal');
    const known=[...s.knowledge.keys(),...s.beliefs.keys()];
    const refs=v=>{
      const a=arr(v,'evidence',20,x=>text(x,'evidence id',128));
      if(new Set(a).size!==a.length||a.some(x=>!known.includes(x)))fail('unknown evidence');
      return a;
    };
    if(p.kind==='pass'){object(p,'pass',['kind']);return {kind:'pass'};}
    if(p.kind==='interpret'){
      object(p,'interpret',['kind','text','evidence']);
      return {kind:p.kind,text:text(p.text,'belief'),evidence:refs(p.evidence)};
    }
    if(p.kind==='message'){
      object(p,'message',['kind','to','text','evidence']);
      if(!relations.some(r=>r.from===a.id&&r.to===p.to))fail('no directed communication relation');
      return {kind:p.kind,to:p.to,text:text(p.text,'message'),evidence:refs(p.evidence)};
    }
    if(p.kind==='claim'){
      object(p,'claim',['kind','institutionId','evidence']);
      const i=institutions.find(i=>i.id===p.institutionId&&i.members.includes(a.id));
      if(!i)fail('institution access denied');
      const evidence=refs(p.evidence);
      // A message about a permission is not the permission itself.
      if(i.requiresFact&&!evidence.includes('fact:'+i.requiresFact))fail('institution evidence required');
      return {kind:p.kind,institutionId:i.id,evidence};
    }
    if(p.kind==='offer'){
      object(p,'offer',['kind','to','pot','share']);
      if(scenario.bargaining!=='ultimatum'||round>=rounds-1)fail('bargaining unavailable');
      if(!relations.some(r=>r.from===a.id&&r.to===p.to))fail('no directed offer relation');
      const pot=integer(p.pot,'pot',1,MAX_MONEY);
      return {kind:p.kind,to:p.to,pot,share:integer(p.share,'share',0,pot)};
    }
    if(p.kind==='respond'){
      object(p,'respond',['kind','offerId','accept']);
      const o=escrow.get(p.offerId);
      if(scenario.bargaining!=='ultimatum'||!o||o.to!==a.id||o.respondRound!==round||typeof p.accept!=='boolean')fail('invalid offer response');
      return {kind:p.kind,offerId:p.offerId,accept:p.accept};
    }
    if(p.kind==='transfer'){
      object(p,'transfer',['kind','to','amount']);
      if(!relations.some(r=>r.from===a.id&&r.to===p.to))fail('no directed transfer relation');
      return {kind:p.kind,to:p.to,amount:integer(p.amount,'amount',1,MAX_MONEY)};
    }
    fail('unknown action');
  }
  for(let round=0;round<cutoff;round++){
    // Snapshot all actor views before any proposal is applied. Provider gets a
    // detached copy; cross-actor isolation inside the provider is its contract.
    const views=actors.map(a=>view(a,round));
    const pending=await Promise.all(actors.map(async (a,i)=>{
      try{return {a,p:validate(a,state.get(a.id),await provider(views[i]),round)};}
      catch(e){return {a,error:'PROPOSAL_REJECTED'};}
    }));
    // No same-round use of newly received transfers/claims or newly heard facts.
    const spendable=new Map(actors.map(a=>[a.id,state.get(a.id).balance]));
    const granted=new Map(institutions.map(i=>[i.id,0]));
    pending.sort((a,b)=>draw(seed,a.a.id,'social:'+round)-draw(seed,b.a.id,'social:'+round)||cmp(a.a.id,b.a.id));
    for(const {a,p,error} of pending){
      const s=state.get(a.id);
      actionJournal.push({round,actor:a.id,action:error?null:p});
      if(error){record(round,'rejected',a.id,{reason:error},[a.id]);continue;}
      proposals.push({round,actor:a.id,action:p});
      if(p.kind==='pass')continue;
      if(p.kind==='interpret'){
        const e=record(round,'belief',a.id,{text:p.text,evidence:p.evidence},[a.id]);
        s.beliefs.set(e.id,{id:e.id,kind:'SUBJECTIVE_BELIEF',text:p.text,evidence:p.evidence});
      }else if(p.kind==='message'){
        const e=record(round,'message',a.id,{to:p.to,text:p.text},[a.id,p.to]);
        // Evidence IDs are internal to the speaker. Receiver obtains a report,
        // never the referenced private facts or a verified world fact.
        state.get(p.to).knowledge.set(e.id,{id:e.id,kind:'REPORTED_CLAIM',from:a.id,text:p.text});
      }else if(p.kind==='claim'){
        const i=institutions.find(i=>i.id===p.institutionId);
        if(granted.get(i.id)>=i.perRound||pools.get(i.id)<i.grant){
          record(round,'claim-denied',a.id,{institutionId:i.id,reason:'capacity'},[a.id]);continue;
        }
        pools.set(i.id,pools.get(i.id)-i.grant);granted.set(i.id,granted.get(i.id)+1);
        s.balance+=i.grant;record(round,'claim-granted',a.id,{institutionId:i.id,amount:i.grant},[a.id]);
      }else if(p.kind==='offer'){
        if(spendable.get(a.id)<p.pot){record(round,'offer-denied',a.id,{reason:'insufficient opening balance'},[a.id]);continue;}
        spendable.set(a.id,spendable.get(a.id)-p.pot);s.balance-=p.pot;
        const o={id:'offer:'+round+':'+a.id,from:a.id,to:p.to,pot:p.pot,share:p.share,respondRound:round+1};
        escrow.set(o.id,o);
        record(round,'offer-created',a.id,{offer:{...o}},[a.id,p.to]);
      }else if(p.kind==='respond'){
        const o=escrow.get(p.offerId);
        escrow.delete(o.id);
        if(p.accept){state.get(o.from).balance+=o.pot-o.share;s.balance+=o.share;}
        else forfeited+=o.pot;
        record(round,p.accept?'offer-accepted':'offer-rejected',a.id,{offerId:o.id,from:o.from,to:o.to,pot:o.pot,share:o.share},[o.from,o.to]);
      }else if(p.kind==='transfer'){
        if(spendable.get(a.id)<p.amount){record(round,'transfer-denied',a.id,{reason:'insufficient opening balance'},[a.id]);continue;}
        spendable.set(a.id,spendable.get(a.id)-p.amount);s.balance-=p.amount;state.get(p.to).balance+=p.amount;
        record(round,'transfer',a.id,{to:p.to,amount:p.amount},[a.id,p.to]);
      }
    }
    for(const o of escrow.values())if(o.respondRound===round){
      escrow.delete(o.id);forfeited+=o.pot;
      record(round,'offer-expired',o.from,{offerId:o.id,from:o.from,to:o.to,pot:o.pot,share:o.share},[o.from,o.to]);
    }
    const total=[...state.values()].reduce((t,s)=>t+s.balance,0)+[...pools.values()].reduce((t,n)=>t+n,0)+[...escrow.values()].reduce((t,o)=>t+o.pot,0)+forfeited;
    if(total!==initialTotal||[...state.values()].some(s=>s.balance<0))throw Error('SOCIAL_RESOURCE_INVARIANT');
  }
  return {label:'SYNTHETIC_SOCIAL_TRACE',engineVersion:'0.3.0',scenario,proposals,actionJournal,events,
    actors:actors.map(a=>view(a,cutoff)),pools:Object.fromEntries(pools),initialTotal,...(scenario.bargaining?{forfeited,pendingOffers:[...escrow.values()]}:{}),
    limitations:['All actors, world facts, relationships and institutional rules are scenario constructions.',
      'Provider must isolate actor calls; input isolation does not guarantee independence of the provider or prevent guessed information.',
      'Claims and beliefs are not verified facts, and recorded private trace is not a public actor view.',
      'These limited grant/transfer/bargaining mechanisms are not a general social model or validated human behavior.']};
}
module.exports={normalizeSocial,projectModel,runSocial};
