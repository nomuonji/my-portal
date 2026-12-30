const { EDITS_SCHEMA } = require('./textEdits');
const {rankSchema}=require('./cloudDecision');
const ROUTE = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string', minLength: 1, maxLength: 100 },
    title: { type: 'string', minLength: 1, maxLength: 140 },
    description: { type: 'string', maxLength: 750 },
    keywords: { type: 'array', items: { type: 'string' }, maxItems: 25 },
    primary: { type: 'string', maxLength: 150 },
    projectId: { type: ['string', 'null'], maxLength: 160 },
    scopeRefs: {type:'array',minItems:1,maxItems:30,uniqueItems:true,items:{type:'string',maxLength:180}},
    tools: { type: 'array', items: { type: 'string' }, maxItems: 20 },
    spaceIds: { type: 'array', items: { type: 'string' }, maxItems: 20 },
    boundary: { type: 'string', maxLength: 1000 },
    url: { type: ['string', 'null'], maxLength: 500 },
  },
  required: ['id', 'title'],
};
const TOOLS = [
  {
    name: 'knowledge_resolve',
    description: 'Before a substantive new plan, creative selection, changed strategy or repeated failure, use this if the relevant existing Skill/Context is not known. Discover existing Skills, Packs, Contexts, active improvement problems, research contracts and recent Agent Memory candidates by problem mechanism. Returns decision-time read pointers when relevant; no extra tool is required to obtain them. Explicitly select kind taste to search active explicit user judgments; not searched by default. Read-only discovery, not an approval decision. Supply concrete mechanism phrases in terms; follow the returned canonical read pointers. Results are lexical and bounded, not proof of absence. Optional semanticQuery adds owner-authorized semantic read pointers for indexed knowledge and past attempts; do not send private facts or original text to the query provider.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {
      query: { type: 'string', minLength: 1, maxLength: 500 },
      terms: { type: 'array', maxItems: 8, items: { type: 'string', minLength: 1, maxLength: 80 }, description: 'Mechanism phrases and alternate vocabulary, weighted above incidental query words.' },
      kinds: { type: 'array', minItems: 1, maxItems: 7, uniqueItems: true, items: { type: 'string', enum: ['skill','pack','context','problem','research','memory','taste'] } },
      phase: { type: 'string', enum: ['ideation','production','evaluation','publication','revision'], description: 'Optional current decision stage; omit to infer conservatively.' },
      limit: { type: 'integer', minimum: 1, maximum: 30, default: 12 },
      memoryPages: { type: 'integer', minimum: 0, maximum: 4, default: 1, description: 'Recent pages of 50; 0 skips lexical memory. Unmatched explicit terms are searched together in at most 200 extra records. Coverage reports the range and document reads.' },
      semanticQuery: { type: 'string', minLength: 1, maxLength: 500, description: 'Optional non-sensitive generic mechanism phrase sent to existing free query embedding provider. Never include private original text, personal facts, credentials, or secrets. Returns independent semantic candidates, not authority.' },
      decisionRank: {...rankSchema,description:'Optional explicit sanitized candidate comparison. Separate advisory scores only; never overrides lexical results, semantic results, mandatory canonical reads or conditions.'},
    }, required: ['query'] },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'world_map_get',
    description: 'FIRST ENTRYPOINT for user-specific project conversations. Read world_map_get once first, then FOLLOW its agentGuide.instructions (the canonical, editable bootstrap protocol stored in My Portal, not ChatGPT custom instructions). Use detail=bootstrap for new chats: full canonical Agent Guide and routing boundaries without enumerating registries. For a substantive project task, optionally include task and phase to receive relevant route and decision-time pointers in the same call. Read specialized indexes only when needed. Omit detail for the existing compact index compatibility path. This is not a Space and does not change scheduled Managers or Workers.',
    inputSchema: { type: 'object', properties: { detail: { type: 'string', enum: ['bootstrap', 'guide', 'compact', 'full', 'overview', 'tree', 'structure'], description: 'structure: structural memory manifest/integrity and legacy ID map; optional task retrieves bounded provenance-bearing graph paths. bootstrap: Guide and routes; an opted-in guide can expose conditional sections on demand. guide: read the full canonical Guide or one section by sectionId. compact (default): existing all-registry index. full: detailed index. overview: compact Context/Dojo briefs plus complete canonical treeText (legacy-client compatibility). tree: full ready-to-display plain-text treeText and coverage/counts only; preferred for ChatGPT/Dot global progress queries, no reconstruction.' }, sectionId: {type:'string',minLength:1,maxLength:64,description:'For detail=guide, read one conditional section. Omit for the full Guide.'}, task: {type:'string',maxLength:500,description:'Optional current substantive project task for bootstrap routing; omit for ordinary questions.'}, phase:{type:'string',enum:['ideation','production','evaluation','publication','revision'],description:'Optional current decision stage for task routing.'} }, additionalProperties: false },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'world_map_update',
    description: 'Revision-checked update for World Home routes/boundaries and the canonical agentGuide bootstrap instructions. Agent Guide governs chat initialization; not scheduled Manager/Worker instructions. Does not change connected Operators, Projects, Spaces or Skills.',
    inputSchema: {
      type: 'object', additionalProperties: false,
      properties: {
        agentGuideEdits: { ...EDITS_SCHEMA, description: 'Change part of the stored Agent Guide instructions without resending them: exact {find, replace} pairs, each find occurring exactly once. Use instead of agentGuide for small edits.' },
        expectedRevision: { type: 'integer', minimum: 0 },
        routes: { type: 'array', maxItems: 80, items: ROUTE },
        hiddenRouteIds: { type: 'array', maxItems: 100, items: { type: 'string' } },
        boundaries: { type: 'array', maxItems: 40, items: { type: 'string' } },
        agentGuide: { type: 'object', additionalProperties: false, description: 'Canonical ChatGPT conversation bootstrap rules stored in World Home. Not instructions for autonomous Manager/Worker.', properties: {
          title: {type:'string',minLength:1,maxLength:150},
          instructions: {type:'string',minLength:250,maxLength:20000},
          minimalCustomInstruction: {type:'string',minLength:1,maxLength:350},
        }, required:['title','instructions','minimalCustomInstruction'] },
        confirm: { type: 'boolean', description: 'Confirm explicit authority to edit the navigation directory, not to change underlying systems.' },
      },
      required: ['expectedRevision', 'confirm'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
];
module.exports = { TOOLS };
