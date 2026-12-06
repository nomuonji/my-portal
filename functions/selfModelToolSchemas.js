'use strict';
const {kinds}=require('./selfModelSchema');
const obj=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false});
const string={type:'string'};
const record=obj({id:string,kind:{enum:[...kinds]},data:{type:'object'}},['id','kind','data']);
const common={expectedRevision:{type:'integer',minimum:1},idempotencyKey:{type:'string',minLength:8,maxLength:160},reason:{type:'string',maxLength:600}};
const tool=(name,description,inputSchema,readOnlyHint)=>({name,description,inputSchema,annotations:{readOnlyHint,destructiveHint:false,openWorldHint:false}});
const TOOLS=[
 tool('self_model_creative_references','For the owner’s private SNS creation, select a compact contrast of actual owner-rated full trial drafts. Default lexical/hypothesis relevance; opt-in style mode retrieves precomputed mStyleDistance neighbors of an existing rated draft, with live text and verdict checks. Does not change releases or replace mandatory quality gates. No external inference.',obj({topic:{type:'string',minLength:1,maxLength:500},budgetChars:{type:'integer',minimum:800,maximum:6000},referenceMode:{enum:['lexical','style']},styleAnchorId:{type:'string',pattern:'^T-[0-9]+$'}},['topic']),true),
 tool('self_model_context','Compose a bounded private generation context for the owner: task-relevant records, source evidence, core axes, observations and unresolved tensions. One query embedding; no raw vectors or new database. Use for owner-requested thinking or creative work, not external profiling. Do not send private evidence as the query.',obj({query:{type:'string',minLength:1,maxLength:1000},purpose:{enum:['thinking','creative','activity']},budgetChars:{type:'integer',minimum:1500,maximum:12000}},['query']),true),
 tool('self_model_search','Search the owner-authorized private worldview by meaning for owner-requested thinking or creative tasks; returns records with provenance and related evidence. Uses approved Cloudflare query embedding against GitHub Actions generated vectors or explicitly labeled lexical fallback. Never use for external profiling.',obj({query:{type:'string',minLength:1,maxLength:1000},kind:{enum:[...kinds]},limit:{type:'integer',minimum:1,maximum:20},includeSuperseded:{type:'boolean'}},['query']),true),
 tool('self_model_embedding_status','Check private worldview index freshness and provider configuration without generating embeddings.',obj({}),true),
 tool('self_model_get','Read a page of the owner-authorized private Self Model. Only for the owner’s requested self-understanding; never use private values in external research queries.',obj({kind:{enum:[...kinds]},cursor:string,limit:{type:'integer',minimum:1,maximum:100}}),true),
 tool('self_model_observe','Append owner statements or experiences with actual sources; hypotheses must remain hypotheses. Never infer sensitive traits.',obj({...common,records:{type:'array',minItems:1,maxItems:30,items:record}},['expectedRevision','idempotencyKey','reason','records']),false),
 tool('self_model_revise','Update typed model records with provenance. New axis versions and observations must use new IDs. Uses the existing authenticated My Portal connection.',obj({...common,operations:{type:'array',minItems:1,maxItems:30,items:obj({op:{const:'upsert'},record},['op','record'])}},['expectedRevision','idempotencyKey','reason','operations']),false),
 tool('self_model_exploration_plan','Read unresolved questions for comparing real activities, not for political targeting or external profiling.',obj({}),true),
 tool('self_model_initialize','Initialize the owner’s native model from the protected legacy context, idempotently.',obj({}),false),
];
module.exports={TOOLS};
