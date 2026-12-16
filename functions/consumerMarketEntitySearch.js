'use strict';

// Internal, authenticated read-only search. Current versions only; historical retrieval
// stays in consumer_model_get. Names are matches, never cross-model identity assertions.
const norm = value => String(value ?? '').normalize('NFKC').toLowerCase().trim().replace(/\s+/g,' ');
function searchMarketEntities(models,input={}) {
  const query=norm(input.query), mode=input.match||'contains';
  if(!query || query.length>200 || !['exact','contains'].includes(mode)) throw Error('Valid query and match required');
  if(mode==='contains' && query.length<2) throw Error('Use exact match for one-character query');
  const relatedAction=String(input.relatedAction||'').trim();
  const expanded=input.includeRelatedActions===true||Boolean(relatedAction);
  const maxLimit=expanded?10:100, caseLimit=expanded?5:20;
  const limit=input.limit??(expanded?10:25);
  if(!Number.isInteger(limit)||limit<1||limit>maxLimit)throw Error('Invalid limit for search mode');
  const type=norm(input.entityType), action=String(input.action||'').trim();
  const matches=[]; let graphCount=0, entityCount=0, caseCount=0;
  for(const m of models){
    if(m.status!=='active')continue;
    const g=m.definition?.marketGraph;
    if(!Array.isArray(g?.entities)||!Array.isArray(g?.cases))continue;
    graphCount++;entityCount+=g.entities.length;caseCount+=g.cases.length;
    const byEntity=new Map(), caseById=new Map(), entitiesById=new Map(g.entities.map(e=>[e.id,e]));
    for(const c of g.cases){
      caseById.set(c.id,c);
      for(const step of c.steps||[]){
        if(!step.entity||!step.action)continue;
        let cases=byEntity.get(step.entity);
        if(!cases)byEntity.set(step.entity,cases=new Map());
        let ref=cases.get(c.id);
        if(!ref)cases.set(c.id,ref={caseId:c.id,actions:new Set()});
        ref.actions.add(step.action);
      }
    }
    for(const e of g.entities){
      const name=norm(e.name), id=norm(e.id);
      const exact=name===query||id===query;
      if(!exact&&(mode==='exact'||(!name.includes(query)&&!id.includes(query))))continue;
      if(type&&norm(e.type)!==type)continue;
      const relatedRows=c=>{
        const rows=[],seen=new Set();
        for(const step of caseById.get(c.caseId)?.steps||[]){
          if(step.entity===e.id||!step.action||(relatedAction&&step.action!==relatedAction))continue;
          const target=entitiesById.get(step.entity);
          if(!target)continue;
          const key=JSON.stringify([target.id,step.action]);
          if(seen.has(key))continue;
          seen.add(key);rows.push({entityId:target.id,name:target.name,entityType:target.type,action:step.action});
        }
        return rows;
      };
      const refs=[...(byEntity.get(e.id)?.values()||[])].filter(c=>(!action||c.actions.has(action))&&(!relatedAction||relatedRows(c).length>0));
      if((action||relatedAction)&&!refs.length)continue;
      refs.sort((a,b)=>String(a.caseId).localeCompare(String(b.caseId)));
      matches.push({exact,modelId:m.id,version:m.version,revision:m.revision,entityId:e.id,name:e.name,entityType:e.type,identityStatus:e.identityStatus??null,caseCount:refs.length,cases:refs.slice(0,caseLimit).map(c=>{
        const result={caseId:c.caseId,actions:[...c.actions].sort()};
        if(expanded){
          const rows=relatedRows(c),order=caseById.get(c.caseId)?.order;
          Object.assign(result,{order:typeof order==='string'?order:'unknown',relatedCount:rows.length,related:rows.slice(0,12),relatedTruncated:rows.length>12});
        }
        return result;
      }),casesTruncated:refs.length>caseLimit});
    }
  }
  matches.sort((a,b)=>Number(b.exact)-Number(a.exact)||a.modelId.localeCompare(b.modelId)||a.entityId.localeCompare(b.entityId));
  return {scope:'active_current_market_graphs',query,match:mode,coverage:{graphCount,entityCount,caseCount},total:matches.length,truncated:matches.length>limit,items:matches.slice(0,limit),...(expanded?{relatedScope:'other entities in the same recorded case only; no causal or cross-person link',relatedAction:relatedAction||null,caseLimit,relatedLimit:12}:{}),interpretation:'Name matches are candidates only. Cases are source-local reports, not population rates or causal effects. Resolve modelId/version with consumer_model_get for original evidence and limitations.'};
}
module.exports={searchMarketEntities};
