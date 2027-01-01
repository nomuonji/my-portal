'use strict';

// Optional, internal read projection. The caller chooses the model, version and
// source-local cases. A projection does not authorize publication or spending.
const DESTINATIONS = Object.freeze([
  'keywords', 'sites', 'social', 'video', 'affiliate', 'alchemy',
  'learning', 'curio', 'measurement',
]);

function validateHandoff(request, version) {
  if (!request || typeof request !== 'object' || Array.isArray(request))
    throw Error('Valid handoff object required');
  if (typeof version !== 'string' || !/^\d+(?:\.\d+){0,2}$/.test(version))
    throw Error('An exact consumer model version is required for handoff');
  if (!DESTINATIONS.includes(request.destination)) throw Error('Invalid handoff destination');
  const ids=request.caseIds;
  if (!Array.isArray(ids) || ids.length<1 || ids.length>5 ||
      ids.some(id=>typeof id!=='string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/.test(id)) ||
      new Set(ids).size!==ids.length) throw Error('Provide 1 to 5 unique source-local case IDs');
}

function sourceUrl(value) {
  try {
    const url=new URL(value);
    return ['https:','http:'].includes(url.protocol) && !url.username && !url.password
      ? url.href : null;
  } catch { return null; }
}

function buildConsumerHandoff(model, request, version) {
  validateHandoff(request,version);
  if (!model?.id || model.version!==version) throw Error('Consumer model version mismatch');
  const graph=model.definition?.marketGraph;
  if (!Array.isArray(graph?.cases) || !Array.isArray(graph?.entities))
    throw Error('Consumer model has no source-local market graph');
  const entities=new Map(graph.entities.map(entity=>[entity.id,entity]));
  if (entities.size!==graph.entities.length) throw Error('Ambiguous consumer entity IDs');
  const cases=request.caseIds.map(id=>{
    const matches=graph.cases.filter(c=>c.id===id);
    if(matches.length!==1) throw Error('Unknown or ambiguous consumer case: '+id);
    const c=matches[0], url=sourceUrl(c.sourceUrl);
    const steps=Array.isArray(c.steps)?c.steps:[];
    return {
      id:c.id, sourceId:c.sourceId||null, sourceUrl:url, checkedAt:c.checkedAt||null,
      period:c.period||null, evidenceLabel:c.evidenceLabel||'UNKNOWN',
      denominator:Number.isFinite(c.denominator)?c.denominator:null,
      order:c.order||null, limit:c.limit||null,
      steps:steps.slice(0,20).map(step=>({
        action:step.action||null, entityId:step.entity||null,
        entityName:entities.get(step.entity)?.name||null, detail:step.detail||null,
      })),
      stepsTruncated:steps.length>20,
      warnings:[
        ...(!url?['source_url_unavailable']:[]),
        ...(!c.checkedAt?['source_check_date_unavailable']:[]),
        ...(!c.limit?['case_limit_unavailable']:[]),
        ...(steps.some(step=>!entities.has(step.entity))?['entity_not_found']:[]),
      ],
    };
  });
  const selected=new Set(request.caseIds);
  const useCases=model.definition?.marketApplication?.useCases;
  const applications=(Array.isArray(useCases)?useCases:[])
    .filter(c=>Array.isArray(c.caseRefs)&&c.caseRefs.some(id=>selected.has(id)));
  const distribution=graph.distribution||{};
  return {
    model:{id:model.id,name:model.name||null,version:model.version,
      revision:model.revision??null,status:model.status||null,role:model.role||null},
    destination:request.destination,cases,
    applicationHypotheses:applications.slice(0,10),
    applicationsTruncated:applications.length>10,
    distribution:{status:distribution.status||'UNKNOWN',n:distribution.n??null,
      scope:distribution.scope||null,uncertainty:distribution.uncertainty||null},
    warnings:[
      'Source-local reports do not establish population rates, purchase intent or causality.',
      'A model reference does not authorize publication, spending or a placement.',
      ...(model.status!=='active'?['This model version is not active.']:[]),
      ...(model.revision==null?['Model revision unavailable.']:[]),
    ],
  };
}

module.exports={DESTINATIONS,validateHandoff,buildConsumerHandoff};
