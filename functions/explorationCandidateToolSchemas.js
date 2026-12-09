'use strict';
const store=require('./explorationCandidateStore');
const s=(maxLength)=>({type:'string',minLength:1,maxLength});
const integer=(minimum,maximum)=>({type:'integer',minimum,maximum});
const score={type:'number',minimum:0,maximum:1};
const obj=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false});
const scope={contextId:s(160)};
const paging={limit:integer(1,50),cursor:s(2000)};
const defs=[
 ['exploration_conditions_get','Read only the current canonical condition rows and revision. Use exact condition IDs to guide Clef; never forward private condition text or source records to the provider. No context history.',obj(scope,['contextId']),store.conditionsGet,true],
 ['exploration_candidate_list','List compact candidate summaries by latest overall score or recency, within one Context. Search title/ID; follow nextCursor even when a filtered page is empty. No full evaluation histories.',obj({...scope,...paging,query:s(300),sort:{type:'string',enum:['score','recent']}},['contextId']),store.list,true],
 ['exploration_candidate_get','Get one candidate and paginated immutable evaluations. Legacy unknowns remain null. Scores are advisory, not adoption.',obj({...scope,...paging,candidateId:s(160)},['contextId','candidateId']),store.get,true],
 ['exploration_candidate_record','Persist one candidate evaluation using actual decision_rank results, or record explicit failure without scores. Supply current condition revision and stable evaluationId for idempotency; re-evaluations get a new ID. Never use for formal adoption. No automatic provider call.',obj({...scope,candidateId:s(160),evaluationId:s(160),title:s(300),expectedRevision:integer(0,2147483647),model:s(160),overall:obj({submit:score,reject:score},['submit','reject']),conditions:{type:'array',maxItems:100,items:obj({id:s(40),met:score,notMet:score},['id','met','notMet'])},axes:{type:'array',minItems:9,maxItems:9,items:integer(1,5)},evidence:s(16000),sourceUrls:{type:'array',maxItems:30,items:s(1000)},evaluatedAt:s(100),verdict:{type:'string',enum:['not_adopted','unverified','not_applicable']},failure:s(500),confirm:{type:'boolean'}},['contextId','candidateId','evaluationId','title','expectedRevision','evidence','confirm']),store.record,false],
 ['exploration_candidate_rank','Run and persist one Clef comparison using an exact current condition ID (omit for overall). Pass explicit sanitized public rank inputs only; scores advisory. Use one call per check, unique evaluationId per re-evaluation. Actual provider failures are saved, never fabricated. Private evidence is stored locally, not sent to Clef.',obj({...scope,candidateId:s(160),evaluationId:s(160),title:s(300),expectedRevision:integer(0,2147483647),conditionId:s(40),evidence:s(16000),rank:require('./cloudDecision').rankSchema,confirm:{type:'boolean'}},['contextId','candidateId','evaluationId','title','expectedRevision','evidence','rank','confirm']),store.rank,false],
 ['exploration_candidate_migrate_legacy','Explicit reviewed legacy alchemy migration. First preview without confirm. Then confirm=true and offsets returned by the tool. Retains original events; never re-scores. Only known reviewed historical inventory.',obj({...scope,confirm:{type:'boolean'},offset:integer(0,124)},['contextId']),store.migrate,false],
];
const TOOLS=defs.map(([name,description,inputSchema,,readOnlyHint])=>({name,description,inputSchema,annotations:{readOnlyHint,destructiveHint:false}}));
const handlers=Object.fromEntries(defs.map(([name,,,fn])=>[name,fn]));
module.exports={TOOLS,handlers};
