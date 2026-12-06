'use strict';
const {kinds}=require('./selfModelSchema');
const obj=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false});
const string={type:'string'};
const record=obj({id:string,kind:{enum:[...kinds]},data:{type:'object'}},['id','kind','data']);
const common={expectedRevision:{type:'integer',minimum:1},idempotencyKey:{type:'string',minLength:8,maxLength:160},reason:{type:'string',maxLength:600}};
const tool=(name,description,inputSchema,readOnlyHint)=>({name,description,inputSchema,annotations:{readOnlyHint,destructiveHint:false,openWorldHint:false}});
const TOOLS=[
 tool('self_model_search','Search the owner-authorized private worldview by meaning for owner-requested thinking or creative tasks; returns records with provenance and related evidence. Uses approved Cloudflare embedding or explicitly labeled lexical fallback. Never use for external profiling.',obj({query:{type:'string',minLength:1,maxLength:1000},kind:{enum:[...kinds]},limit:{type:'integer',minimum:1,maximum:20},includeSuperseded:{type:'boolean'}},['query']),false),
 tool('self_model_embedding_sync','Refresh the private derived index using confirmed-free Cloudflare AI only; never change the owner source.',obj({}),false),
 tool('self_model_embedding_status','Check private worldview index freshness and provider configuration without generating embeddings.',obj({}),true),
 tool('self_model_get','Read a page of the owner-authorized private Self Model. Only for the owner’s requested self-understanding; never use private values in external research queries.',obj({kind:{enum:[...kinds]},cursor:string,limit:{type:'integer',minimum:1,maximum:100}}),true),
 tool('self_model_observe','Append owner statements or experiences with actual sources; hypotheses must remain hypotheses. Never infer sensitive traits.',obj({...common,records:{type:'array',minItems:1,maxItems:30,items:record}},['expectedRevision','idempotencyKey','reason','records']),false),
 tool('self_model_revise','Update typed model records with provenance. New axis versions and observations must use new IDs. Uses the existing authenticated My Portal connection.',obj({...common,operations:{type:'array',minItems:1,maxItems:30,items:obj({op:{const:'upsert'},record},['op','record'])}},['expectedRevision','idempotencyKey','reason','operations']),false),
 tool('self_model_exploration_plan','Read unresolved questions for comparing real activities, not for political targeting or external profiling.',obj({}),true),
 tool('self_model_initialize','Initialize the owner’s native model from the protected legacy context, idempotently.',obj({}),false),
];
module.exports={TOOLS};
