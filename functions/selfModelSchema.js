'use strict';
const {createHash}=require('node:crypto');
const LEGACY='life-direction-model';
const kinds=new Set(['evidence','axis','observation','hypothesis','tension','trajectory','role_model','role_aspect','unknown','exploration']);
const idOk=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/.test(v);
function err(code,status=400){throw Object.assign(Error(code),{status});}
function plain(v){return v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype;}
function str(v,max=4000){return typeof v==='string'&&v.trim().length>0&&v.length<=max;}
function check(b,code='SELF_MODEL_INVALID'){if(!b)err(code);}
function validateJson(v,depth=0){check(depth<=10);if(v===null||typeof v==='boolean'||typeof v==='string'){if(typeof v==='string')check(v.length<=8000);return;}if(typeof v==='number'){check(Number.isFinite(v));return;}if(Array.isArray(v)){check(v.length<=100);for(const a of v)validateJson(a,depth+1);return;}check(plain(v));for(const [k,x] of Object.entries(v)){check(!['__proto__','constructor','prototype'].includes(k)&&k.length<=100);validateJson(x,depth+1);}}
const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
function cleanRecord(input){
 check(plain(input)&&idOk(input.id)&&kinds.has(input.kind)&&plain(input.data));
 check(Object.keys(input).every(k=>['id','kind','data'].includes(k)));
 const {id,kind,data}=input;validateJson(data);check(JSON.stringify(data).length<=24000);
 const text=(k)=>check(str(data[k]));
 if(kind==='evidence'){check(['explicit','explicit_reaction','self_report','experience_report','referenced_taste','referenced_profile','public_case','agent_hypothesis'].includes(data.evidenceKind));text('statement');text('source');}
 if(kind==='axis'){text('label');text('definition');if(data.axisKey!==undefined)check(idOk(data.axisKey));check(['bipolar','independent','categorical','open'].includes(data.type));check(Number.isInteger(data.version)&&data.version>=1);if(data.anchors!==undefined)check(Array.isArray(data.anchors));}
 if(kind==='observation'){check(idOk(data.axisId)&&Number.isInteger(data.axisVersion)&&data.axisVersion>=1);check(['position','aspiration','importance'].includes(data.aspect));check(['unknown','qualitative','numeric','categorical','mixed'].includes(data.valueState));if(data.valueState==='numeric')check(typeof data.value==='number'&&data.value>=-1&&data.value<=1);else if(data.valueState==='unknown')check(data.value===null);else check(data.value===null||typeof data.value==='string'||Array.isArray(data.value));}
 if(kind==='hypothesis')text('statement');
 if(kind==='tension'||kind==='unknown')text('question');
 if(kind==='trajectory'){check(Array.isArray(data.stages)&&data.stages.length>0);for(const s of data.stages)check(plain(s)&&str(s.selfDescription)&&Number.isInteger(s.order));check(new Set(data.stages.map(s=>s.order)).size===data.stages.length);}
 if(kind==='role_model'){text('label');check(['person','organization','activity','work','other'].includes(data.subjectKind));check(['aspirational','anti_reference','mixed','undetermined'].includes(data.relation));}
 if(kind==='role_aspect'){check(idOk(data.roleModelId));text('quality');check(['learn','avoid','ambivalent','unknown'].includes(data.stance));}
 if(kind==='exploration'){text('question');check(['proposed','considered','tried','reflected','closed'].includes(data.status));}
 for(const key of ['evidence','evidenceRefs','axes','aspectLinks','questionRefs','counterEvidenceRefs'])if(data[key]!==undefined)check(Array.isArray(data[key])&&data[key].every(idOk));
 return {id,kind,data:JSON.parse(JSON.stringify(data))};
}
function validateLinks(records){
 const by=new Map(records.map(r=>[r.id,r]));check(by.size===records.length);
 const versions=new Set();for(const r of records.filter(x=>x.kind==='axis')){const k=(r.data.axisKey||r.id)+'@'+r.data.version;check(!versions.has(k),'SELF_MODEL_DUPLICATE_AXIS_VERSION');versions.add(k);}
 const linked=(ids,kind)=>{for(const id of ids||[])check(by.get(id)?.kind===kind,'SELF_MODEL_REFERENCE');};
 for(const r of records){const d=r.data;
  if(d.supersedes){check(idOk(d.supersedes)&&d.supersedes!==r.id&&by.get(d.supersedes)?.kind===r.kind,'SELF_MODEL_LINEAGE');const previous=by.get(d.supersedes).data;if(r.kind==='axis')check((d.axisKey||r.id)===(previous.axisKey||d.supersedes)&&d.version===previous.version+1,'SELF_MODEL_AXIS_VERSION');if(r.kind==='observation')check(d.axisId===previous.axisId&&d.axisVersion===previous.axisVersion&&d.aspect===previous.aspect,'SELF_MODEL_LINEAGE');let cursor=r.id;const seen=new Set();while(cursor){check(!seen.has(cursor),'SELF_MODEL_LINEAGE_CYCLE');seen.add(cursor);cursor=by.get(cursor)?.data?.supersedes;}}
  linked(d.evidence,'evidence');linked(d.evidenceRefs,'evidence');linked(d.counterEvidenceRefs,'evidence');
  if(r.kind==='trajectory'&&d.source)linked([d.source],'evidence');
  if(r.kind==='tension')linked(d.axes,'axis');
  if(r.kind==='role_aspect')linked([d.roleModelId],'role_model');
  if(r.kind==='role_model')linked(d.aspectLinks,'role_aspect');
  if(r.kind==='observation'){
   linked([d.axisId],'axis');const a=by.get(d.axisId).data;check(a.version===d.axisVersion,'SELF_MODEL_AXIS_VERSION');
   const refs=d.evidenceRefs||[];check(refs.length>0,'SELF_MODEL_EVIDENCE_REQUIRED');
   // Numerics require anchored scale and actual explicit owner evidence; never infer positions.
   if(d.valueState==='numeric'){check(a.scale?.min===-1&&a.scale?.max===1&&a.anchors?.length>=2,'SELF_MODEL_SCALE_REQUIRED');check(refs.every(id=>['self_report','explicit','explicit_reaction'].includes(by.get(id).data.evidenceKind)),'SELF_MODEL_EXPLICIT_REQUIRED');}
  }
 }
}
function seedFromLegacy(state){
 check(plain(state)&&state.schemaVersion===2,'SELF_MODEL_MIGRATION_SCHEMA');
 const out=[];const put=(id,kind,data)=>out.push(cleanRecord({id,kind,data}));
 for(const {id,kind,...data} of state.evidence||[])put(id,'evidence',{...data,evidenceKind:kind});
 for(const {id,...data} of state.axes||[]){
  const {position,desired,current,importance,...definition}=data;
  put(id,'axis',{...definition,axisKey:id,label:definition.label||definition.definition});
  for(const [aspect,value] of [['position',current??position],['aspiration',desired],['importance',importance]]){
   if(value===undefined||value===null)continue;
   // Legacy descriptive positions are qualitative; never assign numeric guesses.
   check(typeof value==='string','SELF_MODEL_MIGRATION_VALUE');
   put(id+'-'+aspect,'observation',{axisId:id,axisVersion:definition.version,aspect,value,valueState:'qualitative',evidenceRefs:definition.evidence||[],effectiveTime:null});
  }
 }
 for(const {id,...data} of state.trajectory||[])put(id,'trajectory',data);
 for(const {id,...data} of state.hypotheses||[])put(id,'hypothesis',data);
 for(const {id,...data} of state.tensions||[])put(id,'tension',data);
 for(const {id,kind,...data} of state.roleModels||[])put(id,'role_model',{...data,subjectKind:kind,relation:'aspirational',aspectLinks:[]});
 (state.unknowns||[]).forEach((question,i)=>put('unknown-'+(i+1),'unknown',{question,status:'open'}));
 for(const {id,...data} of state.explorations||[])put(id,'exploration',data);
 check(out.length>0&&out.length<=150,'SELF_MODEL_MIGRATION_SIZE');validateLinks(out);return out;
}
function publicContext(c){if(c.id!==LEGACY)return c;return {id:c.id,title:'自己モデル',summary:'本人の方向性の探索・自己理解（詳細は専用画面）',purpose:'具体的な活動の発見と本人の判断による更新',decisions:'専用モデルの参照索引',currentState:'自己モデルの詳細は本人認可の専用経路から参照',nextActions:'事例を比較し、本人の反応・経験に基づいて更新',projectIds:c.projectIds||[],domains:['self-model'],status:c.status,revision:c.revision,createdAt:c.createdAt,updatedAt:c.updatedAt};}
function projection(records){const by={};for(const r of records){(by[r.kind]??=[]).push(r);}return by;}
module.exports={LEGACY,kinds,idOk,digest,cleanRecord,validateLinks,seedFromLegacy,publicContext,projection,err,check};
