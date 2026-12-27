const { EDITS_SCHEMA } = require('./textEdits');
const {DESTINATIONS}=require('./consumerModelHandoff');
const string=(description,maxLength)=>({type:'string',description,maxLength});
const obj=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false});
const skillFields={
 id:string('Stable skill slug',90),
 title:string('Skill display name',220),
 summary:string('ChatGPT skill objective',1100),
 triggers:{type:'array',items:{type:'string'},maxItems:25},
 body:string('Full executable chat Skill Markdown; canonical body is stored in My Portal DB.',45000),
 importProvenance:string('Optional one-time import provenance, not source of truth',350),
 skillType:{type:'string',enum:['standard','intelligence'],description:'Intelligence Skill is a normal versioned Skill subtype, not another registry.'},
 status:{type:'string',enum:['available','paused','archived']},

};
const tools=[
 {name:'chat_skill_list',description:'List My Portal DB canonical chat Skills separately from Agent HQ Manager/Worker Methods. Returns metadata only; use chat_skill_get for full instructions.',
 inputSchema:obj({}),annotations:{readOnlyHint:true}},
 {name:'chat_skill_get',description:'Read the executable Skill body (latest dojo-released version, otherwise Registry latest). Also resolve selected task-conditional shared Skill links by canonical ID at execution, with no historical version pins. Set intent=technical_edit or serious_creation to avoid loading humour in unrelated character tasks. mode=edit returns draft metadata and should not be used for execution.',
 inputSchema:obj({id:string('Skill slug',90),mode:{type:'string',enum:['execution','edit'],default:'execution'},
  intent:{type:'string',enum:['character_ideation','serious_creation','technical_edit','humor_ideation','personal_voice','distribution']},
  includeRelations:{type:'boolean',default:true},
  referencesOnly:{type:'boolean',description:'Return only Skill revision and its reference manifest; no Skill body or dependencies.'},
  referencePaths:{type:'array',maxItems:8,items:string('Exact references/name.ext path',180),description:'Explicitly fetch selected reference texts for the selected approved or draft Skill version; never auto-load all reference bodies.'},
  consumerModelId:string('Explicitly selected consumer model ID (no guessing from the Skill title).',64),
  consumerModelHandoff:obj({destination:{type:'string',enum:DESTINATIONS},
    caseIds:{type:'array',minItems:1,maxItems:5,items:string('Source-local case ID',80)}},
    ['destination','caseIds']),
  topic:string('Current production task or material for relevance-ranked qualitative examples.',500),hypothesisIds:{type:'array',maxItems:8,items:{type:'string',maxLength:20}},
  consumerModelVersion:string('Optional frozen consumer model version for reproducible evaluation.',12)},['id']),annotations:{readOnlyHint:true}},
 {name:'chat_skill_upsert',description:'Create or update the canonical full ChatGPT Skill text in My Portal DB; revision-checked, keeps immutable version snapshots. Does not install it in ChatGPT. If an improvement research record (exploration base) owns the approval gate for this skill, execution keeps using the approved version: the result carries dojoNotice, and the new version must be released there (exploration_method_version_set) with its evidence before jobs use it. New skills need id, title and body. For a small change to an existing skill pass bodyEdits instead of the whole body.',
 inputSchema:obj({skill:obj(skillFields,['id']),bodyEdits:{...EDITS_SCHEMA,description:'Change part of the stored body without resending it: exact {find, replace} pairs, each find occurring exactly once. With bodyEdits, skill needs only id; other fields keep their stored value unless passed.'},referenceEdits:{type:'array',minItems:1,maxItems:32,description:'Optional attached textual references, versioned atomically with the Skill. With referenceEdits alone, skill needs only id.',items:obj({path:string('references/name.ext',180),content:string('Text content (maximum 256000 UTF-8 bytes)',256000),description:string('When to use the material',400),remove:{type:'boolean'}},['path'])},expectedRevision:{type:'integer',minimum:0},changeReason:string('Why the skill changed',800),confirm:{type:'boolean'}},['skill','expectedRevision','confirm']),
 annotations:{readOnlyHint:false,destructiveHint:false}},
 {name:'chat_skill_relation_policy_get',description:'Read versioned relation policy for a canonical Chat Skill. DB is authoritative once published; a legacy compatibility policy may be shown before migration. Execution loads related Skills by newest dojo-approved version and respects task intents.',
 inputSchema:obj({id:string('Source Skill ID',90)},['id']),annotations:{readOnlyHint:true}},
 {name:'chat_skill_relation_policy_publish',description:'Publish a new immutable version of a Chat Skill relation policy. Requires explicit confirmation, expected revision and change reason. Relation targets must be named in the approved source Skill body. Changing a relation requires a passed case benchmark. This does not edit the original Skill body or bypass its dojo release.',
 inputSchema:obj({
  policy:obj({
   id:string('Source Skill ID',90),
   defaultIntent:{type:'string',enum:['character_ideation','serious_creation','technical_edit','humor_ideation','personal_voice','distribution']},
   relations:{type:'array',maxItems:25,items:obj({
    skillId:string('Canonical related Skill ID',90),
    requiredness:{type:'string',enum:['required','recommended','optional']},
    intents:{type:'array',minItems:1,maxItems:6,items:{type:'string',enum:['character_ideation','serious_creation','technical_edit','humor_ideation','personal_voice','distribution']}},
    rationale:string('Why this relation applies; must be grounded in source body',700),
   },['skillId','requiredness','intents','rationale'])},
   resources:{type:'array',maxItems:16,description:'Structured external dependencies; these are preflight references, not proof a tool was called.',items:obj({
     kind:{type:'string',enum:['tool','consumer_model']},
     id:string('Canonical tool name, or audience for a selected consumer model.',90),
     requiredness:{type:'string',enum:['required','recommended','optional']},
     intents:{type:'array',minItems:1,maxItems:6,items:{type:'string',
       enum:['character_ideation','serious_creation','technical_edit','humor_ideation','personal_voice','distribution']}},
     rationale:string('Why the approved source Skill needs this resource.',700),
   },['kind','id','requiredness','intents','rationale'])}
  },['id','relations']),
  expectedRevision:{type:'integer',minimum:0},changeReason:string('What changed and why',800),
  benchmark:obj({passed:{type:'boolean'},ref:string('Evidence reference for relationship revision',600),cases:string('Concrete approval/failure cases',1000)},['passed','ref','cases']),
  confirm:{type:'boolean'}
 },['policy','expectedRevision','changeReason','confirm']),annotations:{readOnlyHint:false,destructiveHint:false}},
 {name:'chat_skill_versions',description:'Read version history of canonical chat Skill instructions stored in My Portal DB.',
 inputSchema:obj({id:string('Skill slug',90)},['id']),annotations:{readOnlyHint:true}},

];
module.exports={TOOLS:tools};
