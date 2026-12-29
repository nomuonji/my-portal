'use strict';

const STR = (description, maxLength = 2000) => ({ type: 'string', description, maxLength });
const PROPS = {
  title: STR('Concrete, appealing recommendation title; it may be an invitation to explore or play rather than a task or business action.', 180),
  ideaKey: STR('Stable topic identity across repeated runs. Reuse for the same underlying proposal, even if title changes.', 180),
  summary: STR('Explain the new experience, topic, activity or reconsideration. Personal/curiosity suggestions need not yield income, productivity or projects.', 2800),
  reason: STR('Why this matters now; distinguish actual evidence from inference.', 2500),
  nextStep: STR('For project recommendations, a concrete strategic next step; for personal/curiosity recommendations, an optional low-friction experience to try. Not all proposals are productivity tasks.', 1200),
  category: STR('Open-ended topic label: film, literature, travel, history, science, business, relationships, everyday life, etc. Not limited to established interests.', 70),
  lens: { type: 'string', enum: ['projects','personal','curiosity','cross-cutting'], description: 'projects=existing work, personal=private everyday life/leisure/habits without sensitive inferences, curiosity=new hobbies/cultural/scientific/artistic/intellectual interests, cross-cutting=meta-level reframing. Choose personal or curiosity for novel non-work suggestions; do not relabel them as work.' },
  priority: { type: 'string', enum: ['now', 'soon', 'explore'] },
  uncertainty: STR('Known gaps and uncertainties, if any.', 900),
  context: { type: 'array', maxItems: 14, items: STR('Relevant project, chat topic or decision key.', 160) },
  evidence: { type: 'array', maxItems: 8, items: { type: 'object',
    additionalProperties: false, properties: {
      label: STR('Source description; may describe a direct user decision.', 140),
      observation: STR('Concrete observation supporting the recommendation.', 700),
      url: STR('Verified source URL, optional.', 1000),
      checkedAt: STR('When this evidence was actually checked, optional.', 40),
    },
  } },
  origin: STR('Agent or source category, not a fabricated conversation ID.', 80),
};
const TOOLS = [
  {name:'todo_board',description:'Shared My Portal Workspace / Dots individual TODOs. Read on idle and after finishing. Read room.guide for policy. Check signals, decisionIds and metaIssues. Use room.meta for independent agent/harness failure records. Never infer closure from a KPI or a saved rule. Use only authorized lanes, never infer permissions from observations. Keep operational work moving while awaiting candidate decisions. Check comparable outcomes, correct repeated failures and verify the effect. Refresh stale evidence from its owner. nextId is a suggestion, not a claim. Linear holds loop parents. Create finite candidates with meta_proposal_create category todo (todo-human for human work), stable ideaKey, parent in context, evidence and nextStep with finish criteria. Present recommendedIds only after rechecking current ownership and remaining need. Only the user adopts. No duplicate HQ work.',
    inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:true}},
  {name:'todo_advance',description:'For adopted agent TODOs only. Use unique session actor and latest revision. Claim before work, renew within 30 minutes. Release with next step, block with unblock condition, finish with evidence. Resume returns blocked/expired to ready only after checking actual results and recording reason. No publication or other permission granted.',
    inputSchema:{type:'object',additionalProperties:false,required:['id','expectedRevision','actor','action'],
      properties:{id:STR('TODO ID',100),expectedRevision:{type:'integer',minimum:1},actor:STR('Unique session ID',100),
        action:{type:'string',enum:['claim','heartbeat','release','block','resume','finish']},note:STR('Evidence or handoff',1600)}},
    annotations:{readOnlyHint:false,destructiveHint:false}},

  { name: 'meta_proposal_list', description: 'Read the recent cross-chat strategic recommendation ledger and user feedback BEFORE suggesting new priorities. Unlike Agent HQ, it covers the entire user activity, including possible new directions. This does not read every ChatGPT conversation.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {
      limit: { type: 'integer', minimum: 1, maximum: 200 },
      status: { type: 'string', enum: ['new', 'considering', 'accepted', 'rejected', 'done'] },
    } }, annotations: { readOnlyHint: true },
  },
  { name: 'meta_proposal_get', description: 'Read one stored meta-level recommendation and its feedback.',
    inputSchema: { type: 'object', additionalProperties: false, properties: { id: STR('Proposal ID', 100) }, required: ['id'] },
    annotations: { readOnlyHint: true },
  },
  { name: 'meta_proposal_create', description: 'Chige focuses on edge monetization (SNS and site operations) and self-improvement. Include only the actual parent in context: alchemy-system, MY-47, MY-46 or W1Ezf9gmcFe7nwYePmd0 respectively. Other work remains searchable. For AI recommendations include separate evidence entries labeled 必要性 (user need or loss) and 現状 (observed unresolved gap), each with observation and ISO checkedAt. Only new now/soon AI tasks with both checked within 7 days can be featured. For finite TODO candidates set category todo or todo-human, stable ideaKey, scope and completion criteria. Store recommendations across projects AND hobbies, leisure, culture, entertainment, personal everyday life, new intellectual curiosities and surprising adjacent or distant interests. Do not make every recommendation a new app, monetization scheme or improvement to existing work. Avoid intrusive assumptions and sensitive inferences. Read meta_proposal_list first; rejected ideas must not be silently revived. Does not execute anything.',
    inputSchema: { type: 'object', additionalProperties: false, properties: PROPS,
      required: ['title','summary','reason','nextStep'] },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  { name: 'meta_proposal_feedback', description: 'Record the human decision and reason for a meta recommendation; use expectedRevision to prevent stale overwrites. Never infer human acceptance.',
    inputSchema: { type: 'object', additionalProperties: false, properties: {
      id: STR('Stored proposal ID', 100),
      status: { type: 'string', enum: ['new','considering','accepted','rejected','done'] },
      feedback: STR('User-written rationale or decision note', 1800),
      expectedRevision: { type: 'integer', minimum: 1 },
    }, required: ['id','status','expectedRevision'] },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
];
module.exports = { TOOLS };
