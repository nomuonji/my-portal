const store=require('./improvementStore');
const str=(n)=>({type:'string',maxLength:n,minLength:1});
const arr=(n,items)=>({type:'array',maxItems:n,items});
const obj=(properties,required=[])=>({type:'object',additionalProperties:false,properties,required});
const id=str(160),refs=arr(50,str(500));
const base={contextId:id,expectedRevision:{type:'integer',minimum:1},confirm:{type:'boolean'}};
const tool=(name,description,properties,required,readOnly=false)=>({name,description,inputSchema:obj(properties,required),annotations:{readOnlyHint:readOnly,destructiveHint:false}});
const mut=(name,description,properties,required)=>tool(name,description,{...base,...properties},['contextId','expectedRevision','confirm',...required]);
const TOOLS=[
 tool('improvement_get','Restore the structured problem origin, hierarchy, resolution conditions and focus. Shadow records are not yet canonical.',{contextId:id},['contextId'],true),
 mut('improvement_problem_add','Add a structured problem with stable origin and explicit resolution criteria. Does not change focus.',{problem:obj({id,parentId:id,title:str(220),origin:str(3000),goal:str(2000),criteria:arr(20,obj({id,text:str(2000),requiresHuman:{type:'boolean'}},['id','text'])),nextAction:str(2000),sourceRefs:refs},['id','title','origin','goal','criteria'])},['problem']),
 mut('improvement_problem_change','Update status, focus or next action with revision check and reason. Resolution requires evidence for each criterion; human-gated criteria fail closed.',{problemId:id,status:{type:'string',enum:store.statuses},focus:{type:'boolean'},nextAction:{type:'string',maxLength:2000},reason:str(2000),evidence:arr(20,obj({criterionId:id,refs,finding:str(2000)},['criterionId','refs','finding']))},['problemId','reason']),
 mut('improvement_activate','Switch validated shadow data to canonical position. Requires migration verification references; legacy Context text remains preserved.',{reason:str(2000),migrationEvidence:refs},['reason','migrationEvidence']),
 mut('improvement_attempt_start','Register a proposed operation before execution; repeated operation keys require a reason and prior attempt review. No effect or solution is presumed.',{problemId:id,attemptId:id,operationKey:str(1000),conditions:str(1000),action:str(3000),hypothesis:str(2000),expectedEffect:str(2000),retryReason:str(2000),sourceRefs:refs},['problemId','attemptId','operationKey','conditions','action','expectedEffect']),
 mut('improvement_attempt_finish','Record observed result, outcome and evidence for an attempt exactly once. Does not resolve its problem.',{attemptId:id,outcome:{type:'string',enum:store.outcomes},result:str(4000),evidenceRefs:refs},['attemptId','outcome','result','evidenceRefs']),
 tool('improvement_attempt_list','Read a specific attempt or paginated history before selecting the next action.',{contextId:id,problemId:id,attemptId:id,beforeSequence:{type:'integer',minimum:1},limit:{type:'integer',minimum:1,maximum:100}},['contextId'],true)
];
const handlers={improvement_get:store.get,improvement_problem_add:store.addProblem,improvement_problem_change:store.changeProblem,improvement_activate:store.activate,improvement_attempt_start:store.startAttempt,improvement_attempt_finish:store.finishAttempt,improvement_attempt_list:store.attempts};
module.exports={TOOLS,handlers};
