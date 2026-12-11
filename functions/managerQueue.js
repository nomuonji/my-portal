'use strict';
// Explicit queue assignment is independent of structural recognition and
// organization permission. Legacy alias is input compatibility, not a lookup
// of a Project document. Existing scope-only and unrestricted jobs retain
// their old behavior until an explicit verified cutover.
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o||{},k);
const equal=(a,b)=>JSON.stringify(a??null)===JSON.stringify(b??null);
const fail=s=>{throw Error('Manager queue: '+s)};
const managers='memos/agent-control/managerJobs',workItems='memos/agent-control/workItems',runs='memos/agent-control/managerRuns';
const idOk=s=>typeof s==='string'&&s.length>0&&s.length<=160&&/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(s);
const visible=x=>x.sourceType!=='system_incident'&&!['archived','done','cancelled'].includes(x.status);
function contract(job){
 const c=job?.metadata?.queueRouting;
 if(c===undefined||c===null)return null;
 if(c.version!==1||c.mode!=='assigned'||(c.legacyAlias!==null&&!idOk(c.legacyAlias)))fail('invalid queue routing contract');
 return {version:1,mode:'assigned',legacyAlias:c.legacyAlias};
}
function refs(item){
 const a=item?.metadata?.queueManagerIds;
 if(a===undefined)return [];
 if(!Array.isArray(a)||a.length>30||!a.every(idOk)||new Set(a).size!==a.length)fail('invalid manager assignment IDs');
 return [...a].sort();
}
function matches(job,item){
 try{const c=contract(job);return c?refs(item).includes(job.id):null;}catch{return false;}
}
function legacyAssignments(projectId,jobs){
 if(!projectId)return [];
 return jobs.filter(j=>j.status==='active'&&(contract(j)?.legacyAlias||j.projectId)===projectId).map(j=>j.id).sort();
}
async function rows(db,tx,path,limit=1000){
 const q=db.collection(path).limit(limit+1),s=await tx.get(q);
 if(s.docs.length>limit)fail('incomplete bounded scan of '+path);
 return s.docs.map(d=>({...d.data(),id:d.id}));
}
async function createMetadata(payload,db,tx,origin=null){
 const md={...payload.metadata};
 const jobs=await rows(db,tx,managers,100);
 let selected;
 if(own(md,'queueManagerIds')){
  selected=refs({metadata:md});
  if(selected.some(id=>!jobs.some(j=>j.id===id&&j.status==='active')))fail('unknown or inactive Manager assignment');
  if(origin&&contract(origin.job)&&!origin.legacyOverride&&selected.some(id=>id!==origin.job.id))fail('generated work outside assigned Manager');
  if(origin?.legacyOverride&&!equal(selected,legacyAssignments(payload.projectId,jobs)))fail('legacy override conflicts with explicit manager assignment');
  // During cutover, a legacy Manager still reads the old partition. Reject
  // invisible work rather than accepting an explicit ID that it cannot see.
  for(const id of selected){
   const job=jobs.find(j=>j.id===id);
   if(!contract(job)&&job.projectId&&job.projectId!==payload.projectId)fail('legacy Manager requires matching project partition until cutover');
  }
 }else if(origin&&contract(origin.job)&&!origin.legacyOverride){
  selected=[origin.job.id];
 }else selected=legacyAssignments(payload.projectId,jobs);
 return {...md,queueManagerIds:selected};
}
async function patchMetadata(current,update,patch,db,tx){
 const metadataChanged=own(update,'metadata'),projectChanged=own(update,'projectId')&&(update.projectId||null)!==(current.projectId||null);
 if(!metadataChanged&&!projectChanged)return;
 const md=metadataChanged?{...update.metadata}:{...current.metadata};
 // Full metadata replacement cannot silently lose the independent queue assignment.
 const supplied=own(patch.metadataPatch,'queueManagerIds')||own(patch.metadata,'queueManagerIds');
 if(!supplied&&!projectChanged){
  if(own(current.metadata,'queueManagerIds'))md.queueManagerIds=refs(current);
  if(metadataChanged)update.metadata=md;
  return;
 }
 const jobs=await rows(db,tx,managers,100);
 const selected=supplied?refs({metadata:md}):legacyAssignments(update.projectId,jobs);
 if(selected.some(id=>!jobs.some(j=>j.id===id&&j.status==='active')))fail('unknown or inactive Manager assignment');
 if(current.status==='running'&&!equal(selected,refs(current)))fail('cannot reassign a running Work Item');
 update.metadata={...md,queueManagerIds:selected};
}
function parity(job,items){
 const a=items.filter(visible).filter(x=>x.projectId===job.projectId).map(x=>x.id).sort();
 const b=items.filter(visible).filter(x=>refs(x).includes(job.id)).map(x=>x.id).sort();
 return {ok:equal(a,b),legacyCount:a.length,assignedCount:b.length,missing:a.filter(id=>!b.includes(id)),extra:b.filter(id=>!a.includes(id))};
}
async function validateManagerUpdate(current,update,patch,id,db,tx){
 if(!own(update,'metadata')&&!own(update,'projectId'))return;
 const old=contract(current);
 const md=own(update,'metadata')?{...update.metadata}:{...current.metadata};
 const explicitlySupplied=own(patch.metadataPatch,'queueRouting')||own(patch.metadata,'queueRouting');
 if(old&&!explicitlySupplied)md.queueRouting=old;
 const next=contract({metadata:md});
 if(old){
  if(!equal(old,next))fail('active queue contract cannot be changed by generic metadata update');
  if(own(update,'projectId')&&(update.projectId||null)!==(current.projectId||null)){
   if(!old.legacyAlias||current.projectId!==old.legacyAlias||update.projectId!==null)fail('assigned Manager legacy partition may only be cleared');
   if(!Number.isInteger(patch._expectedRevision)||patch._expectedRevision<1)fail('revision-checked native cutover required');
   if(!current.scopeRefs?.length||!equal(current.scopeRefs,update.scopeRefs)||update.scopeBinding?.status!=='explicit'||update.scopeBinding.legacyProjectId!==null)fail('native cutover must preserve the exact resolved scope');
   if((await rows(db,tx,runs)).some(r=>r.managerJobId===id&&['ready','running'].includes(r.status)))fail('close existing Manager Runs before native cutover');
  }
  if(own(update,'metadata'))update.metadata=md;
  return;
 }
 if(!next)return;
 if(!Number.isInteger(patch._expectedRevision)||patch._expectedRevision<1)fail('revision-checked cutover required');
 if(current.status!=='active'||!current.projectId||current.projectId!==next.legacyAlias||own(update,'projectId')&&update.projectId!==current.projectId)fail('cutover requires the existing active legacy partition');
 const open=(await rows(db,tx,runs)).some(r=>r.managerJobId===id&&['ready','running'].includes(r.status));
 if(open)fail('close existing Manager Runs before queue cutover');
 const check=parity({...current,id},await rows(db,tx,workItems));
 if(!check.ok)fail('queue parity failed: '+JSON.stringify(check).slice(0,1000));
 update.metadata={...md,queueRouting:next};
}
function assertRunContract(job,run){
 if(!run)return;
 if(!equal(contract(job),run.queueRouting||null))fail('Manager queue contract changed after run start');
}
module.exports={contract,refs,matches,legacyAssignments,createMetadata,patchMetadata,parity,validateManagerUpdate,assertRunContract};
