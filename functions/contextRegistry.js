/* Project/domain-scoped Contexts. Independent of human Thinking Spaces and Agent HQ Methods.
 * Legacy assistant-owned Spaces are copied idempotently, never deleted or repurposed.
 * The collection 'contexts' is canonical after import; legacy Space is provenance only.
 */
const { getDocumentDb, FieldValue } = require('./documentDb');
const crypto = require('node:crypto');
const {projectConditions,checkConditions,conditionChanges}=require('./contextConditions');
const {LEGACY:SELF_MODEL_CONTEXT,publicContext}=require('./selfModelSchema');
const entityScopes=require('./executionScopes');
const db = () => getDocumentDb(process.env.AGENT_IDEAS_DATABASE_ID || '(default)');
const CONTEXTS = 'contexts';
const EVENTS = 'contextEvents';
const LEGACY_NOTES = 'aiContextNotes';
const key = value => String(value ?? '').trim();
const txt = (v,n=5000) => key(v).slice(0,n);
const strings=(a,n=20,max=150)=>[...new Set((Array.isArray(a)?a:[]).slice(0,n).map(v=>txt(v,max)).filter(Boolean))];
const iso = value=>value?.toDate?.()?.toISOString?.() || (typeof value==='string'?value:null);
const allowedKinds=['decision','correction','handoff','finding','update'];
const projectHints = {
 'QUZEAo2LJ7c4XhaMGBj2':['site-operations'],
 'iDHh01GdWNCE2g1Ce8xy':['knowledge-institute','site-operations'],
 'YDdXPTFVRe1lSmb9GwgF':['knowledge-institute','learning-os'],
 'A0GZ73VhZjmw58m5vlWM':['culture-institute'],
 'dCl9tY6FgwkmMsamDUah':['my-portal'],
 'DUTU7pufFyVmxj3sipK1':['my-portal','site-operations'],
 'KnZRTsVtjG2NdHUooHHE':['site-operations','my-portal'],
 'z67CXA9Ce6JAuGmlyCwG':['my-portal'],
};
const normalizeTitle = s=>txt(s,220).replace(/^AI側[：:]\s*/, '');
function serialize(doc) {
 const d=typeof doc.data==='function'?doc.data():doc;
 return publicContext({id:doc.id, title:d.title,summary:d.summary||'',purpose:d.purpose||'',
  decisions:d.decisions||'',currentState:d.currentState||'',nextActions:d.nextActions||'',
  projectIds:d.projectIds||[],...(d.historicalProjectIds?{historicalProjectIds:d.historicalProjectIds}:{}),...(d.scopeBinding?{scopeRefs:d.scopeRefs||[],scopeBinding:d.scopeBinding}:{}),domains:d.domains||[],status:d.status||'active',
  legacySpaceId:d.legacySpaceId||null,source:d.source||null,revision:Number(d.revision)||0,
  createdAt:iso(d.createdAt),updatedAt:iso(d.updatedAt),...(d.improvement?{improvement:d.improvement}:{})});
}
// Never feed pre-migration position prose back into a current execution read.
// The audit view retains it, and the structured improvement remains untouched.
function currentView(context) {
 if(context.improvement?.mode!=='active')return context;
 const {currentState,nextActions,...current}=context;
 return {...current,canonicalPosition:require('./improvementStore').position(context.improvement),legacyTextHistorical:true};
}
function clean(input={},id='') {
 const title=txt(input.title,220);if(!title)throw new Error('Context title required');
 const projectIds=strings(input.projectIds,30,140);
 const domains=strings(input.domains,30,100);
 if(!projectIds.length&&!domains.length&&!input.scopeRefs?.length)throw new Error('A Context needs a scopeRef or domain (legacy projectId accepted during migration)');
 let currentState=key(input.currentState);
 if(id==='global-purpose-hierarchy'){
   // A truncated JSON document would silently switch every consumer to fallback.
   if(currentState.length>65536)throw Error('Purpose hierarchy exceeds 65536 characters');
   require('./globalOverview').validateHierarchy(JSON.parse(currentState));
 }else currentState=currentState.slice(0,6500);
 return {title,summary:txt(input.summary,2000),purpose:txt(input.purpose,2500),
  decisions:txt(input.decisions,6500),currentState,
  nextActions:txt(input.nextActions,3500),projectIds,domains,
  status:['active','paused','archived'].includes(input.status)?input.status:'active'};
}
function legacyDoc(space) {
 const current=Array.isArray(space.nextActions)?space.nextActions.join('\n'):txt(space.nextActions);
 return {
   title:normalizeTitle(space.title),summary:txt(space.summary,2000),purpose:txt(space.goal,2500),
   decisions:txt(space.currentBrief,6500),currentState:txt(space.currentBrief,6500),
   nextActions:txt(current,3500),projectIds:projectHints[space.id]||[],
   domains:strings(space.domains?.length?space.domains:space.tags?.slice(0,4),30,100).length?
    strings(space.domains?.length?space.domains:space.tags?.slice(0,4),30,100):['general'],
   status:space.status==='archived'?'archived':'active',
   legacySpaceId:space.id,
   source:{kind:'legacy-assistant-space',id:space.id,importedAt:'2026-10-10'},
 };
}
// A one-time, idempotent COPY into the new collection. Legacy material stays untouched.
async function migrateLegacy({knownIds}={}) {
 const snap=await db().collection('spaces').where('themeOwner','==','assistant').limit(250).get();
 const eligible=snap.docs.filter(d=>d.data().themeOwner==='assistant' && d.data().status!=='archived');
 const missing=eligible.filter(doc=>!knownIds||!knownIds.has('legacy-'+doc.id));
 let imported=0;
 for(const doc of missing){
   const ref=db().collection(CONTEXTS).doc('legacy-'+doc.id);
   await db().runTransaction(async tx=>{
     const old=await tx.get(ref);
     if(old.exists)return;
     tx.set(ref,{...legacyDoc({id:doc.id,...doc.data()}),revision:1,
       createdAt:FieldValue.serverTimestamp(),updatedAt:FieldValue.serverTimestamp()});
     imported+=1;
   });
 }
 return {eligible:eligible.length,checked:missing.length,imported,scanned:snap.docs.length};
}
async function list(input={}) {
 // Legacy Spaces are provenance, not a live registry. Persist completion across
 // serverless cold starts; a failed or potentially truncated migration is retried.
 const database=db();
 const marker=database.collection('portalContextAtlas').doc('contextLegacyImport-v1');
 const migrationState=await marker.get();
 if(!migrationState.exists){
   const migration=await migrateLegacy();
   if(migration.scanned<250)await marker.set({completed:true,completedAt:FieldValue.serverTimestamp()});
 }
 const projectId=txt(input.projectId,140),domain=txt(input.domain,100);
 // Use one indexed array filter (Firestore allows one array-contains per query).
 // Apply the second filter locally to preserve intersection semantics.
 let query=database.collection(CONTEXTS);
 // Exclude retired records before the registry cap and transport on Turso.
 // Preserve historical rows without explicit status (serialize defaults them to active).
 if(input.includeArchived!==true&&typeof query.currentContexts==='function')query=query.currentContexts();
 // Legacy filters are exact historical lookups, not active ownership.
 let serialized;
 if(projectId){
   const matches=await Promise.all(['projectIds','historicalProjectIds'].map(field=>query.where(field,'array-contains',projectId).limit(251).get()));
   if(matches.some(x=>x.docs.length>250))throw Error('Historical Context lookup exceeds bounded scan');
   serialized=[...new Map(matches.flatMap(x=>x.docs).map(d=>[d.id,serialize(d)])).values()];
 }else{
   if(domain)query=query.where('domains','array-contains',domain);
   serialized=(await query.limit(250).get()).docs.map(serialize);
 }
 // Normal list stays an indexed lightweight read. Resolve missing bindings
 // only for explicit entity filtering/projection; persisted bindings need no graph read.
 const rows=input.scopeRef||input.includeScopeProjection===true?await entityScopes.projectManyRows(serialized,'contexts',database):serialized;
 const items=rows.filter(x=>(!input.scopeRef||entityScopes.containsScope(x,input.scopeRef))&&(!projectId||entityScopes.legacyReadMatches(x,projectId)) &&
 (!domain||x.domains.includes(domain)) && (input.includeArchived===true||x.status!=='archived'))
 .sort((a,b)=>a.title.localeCompare(b.title));
 return {items:input.currentOnly===true&&input.includeArchived!==true?items.map(currentView):items,count:items.length,filters:{projectId:projectId||null,domain:domain||null,scopeRef:input.scopeRef||null},
   sourceOfTruth:'contexts collection',legacyPolicy:'non-destructive copy, old Spaces only for provenance'};
}
async function listEvents(input={}) {
 const contextId=txt(input.contextId,160);
 if(!contextId)throw new Error('contextId required');
 if(contextId===SELF_MODEL_CONTEXT)return {items:[],count:0,contextId,private:true};
 const cap=Math.min(Math.max(Number(input.limit)||75,1),100);
 const oldId=contextId.startsWith('legacy-')?contextId.slice(7):null;
 // Exact event links remain resolvable after the recent-history window rolls over.
 if(input.eventId!==undefined){
   const eventId=key(input.eventId);
   if(!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,159}$/.test(eventId))throw new Error('Invalid event ID');
   let event;
   if(eventId.startsWith('legacy-note-')||eventId.startsWith('legacy-decision-')){
     if(!oldId)throw new Error('Context event not found');
     const note=eventId.startsWith('legacy-note-');
     const rawId=eventId.slice(note?'legacy-note-'.length:'legacy-decision-'.length);
     if(!rawId)throw new Error('Invalid event ID');
     const doc=await db().collection(note?LEGACY_NOTES:'decisions').doc(rawId).get();
     if(!doc.exists||doc.data().spaceId!==oldId)throw new Error('Context event not found');
     const d=doc.data();
     event=note?{id:eventId,...d,contextId,createdAt:iso(d.createdAt),provenance:'legacy-ai-context-note'}:
       {id:eventId,contextId,spaceId:d.spaceId,kind:'decision',summary:txt(d.decision+' — '+d.reason,1000),
        detail:txt(d.reason,5000),source:'My Portal legacy decision',createdAt:iso(d.createdAt),
        status:d.status||'active',provenance:'legacy-space-decision'};
   }else{
     const doc=await db().collection(EVENTS).doc(eventId).get();
     if(!doc.exists||doc.data().contextId!==contextId)throw new Error('Context event not found');
     event={id:doc.id,...doc.data(),createdAt:iso(doc.data().createdAt)};
   }
   return {items:[event],count:1,contextId,legacyNotesIncluded:Boolean(oldId)};
 }
 const empty={docs:[]};
 const [newSnap,legacySnap,decisionsSnap]=await Promise.all([
   db().collection(EVENTS).where('contextId','==',contextId).limit(1000).get(),
   oldId?db().collection(LEGACY_NOTES).where('spaceId','==',oldId).limit(250).get():empty,
   oldId?db().collection('decisions').where('spaceId','==',oldId).limit(250).get():empty
 ]);
 const newItems=newSnap.docs.map(d=>({id:d.id,...d.data(),createdAt:iso(d.data().createdAt)}))
   .filter(x=>x.contextId===contextId);
 // Keep old discussion notes visible without changing their original ownership.
 const oldItems=legacySnap.docs.map(d=>({id:'legacy-note-'+d.id,...d.data(),
   contextId,createdAt:iso(d.data().createdAt),provenance:'legacy-ai-context-note'}))
   .filter(x=>oldId && x.spaceId===oldId);
 // Decisions previously attached to AI-owned Spaces remain available as historic evidence.
 // They are not copied into or edited as human Thinking Spaces.
 const decisionItems=decisionsSnap.docs.map(d=>({
   id:'legacy-decision-'+d.id,contextId,spaceId:d.data().spaceId,
   kind:'decision',summary:txt(d.data().decision+' — '+d.data().reason,1000),
   detail:txt(d.data().reason,5000),source:'My Portal legacy decision',
   createdAt:iso(d.data().createdAt),status:d.data().status||'active',
   provenance:'legacy-space-decision'
 })).filter(x=>oldId&&x.spaceId===oldId);
 const items=[...newItems,...oldItems,...decisionItems].sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||''))).slice(0,cap);
 return {items,count:items.length,contextId,legacyNotesIncluded:Boolean(oldId)};
}
async function get(input={}) {
 const id=txt(input.id||input.contextId,160);if(!id)throw new Error('Context id required');
 let snap=await db().collection(CONTEXTS).doc(id).get();
 if(!snap.exists&&id.startsWith('legacy-')){await migrateLegacy();snap=await db().collection(CONTEXTS).doc(id).get();}
 if(!snap.exists)throw new Error('Context not found');
 const projectIds=entityScopes.historicalProjects(snap.data());
 const historyIncluded=input.includeHistory!==false;
 const history=historyIncluded&&input.includeEvents!==false?await listEvents({contextId:id}):{items:[]};
 const serialized=serialize(snap);
 const context=input.includeScopeProjection===true?(await entityScopes.projectManyRows([serialized],'contexts',db()))[0]:serialized;
 const conditionSet=projectConditions(context);
 return {context:{...(historyIncluded?context:currentView(context)),...(conditionSet?{conditionSet}:{})},...(snap.data().improvement?.mode==='active'?{canonicalPosition:require('./improvementStore').position(snap.data().improvement),legacyTextHistorical:true}:{}),history:history.items,historyIncluded:historyIncluded&&input.includeEvents!==false,
  linkedProjects:projectIds.map(id=>({id,name:id,historical:true}))};
}
async function save(input={},options={}) {
 if(input.confirm!==true)throw new Error('confirm=true required');
 const id=txt(input.id,160);
 if(id&&!/^[a-z0-9A-Z][a-zA-Z0-9_-]{0,159}$/.test(id))throw new Error('Invalid context id');
 if(id===SELF_MODEL_CONTEXT)throw new Error('Use owner-authorized Self Model tools');
 const data=clean(input.context||{},id);
 const conditionSet=projectConditions({...data,id});
 if(conditionSet?.status==='invalid')throw Error('Invalid current condition list: '+JSON.stringify(conditionSet.issues));
 if(conditionSet&&String(input.context?.decisions||'').trim().length>6500)throw Error('Condition list exceeds decisions limit');
 const expected=Number(input.expectedRevision ?? 0);
 if(!Number.isInteger(expected)||expected<0)throw new Error('Expected revision must be a nonnegative integer');
 const ref=id?db().collection(CONTEXTS).doc(id):db().collection(CONTEXTS).doc();
 await db().runTransaction(async tx=>{
   const snap=await tx.get(ref);
   const old=snap.exists?snap.data():{};
   if((Number(old.revision)||0)!==expected)throw new Error('Context revision conflict');
   await require('./structuralMemory').guardSave(tx,db(),ref.id,old,data,input.context);
   if(data.status==='archived'&&old.status!=='archived'&&old.improvement?.mode==='active'){const graph=await require('./improvementCrossGraph').load(tx,ref.id);if(graph.docs.has(ref.id))throw Error('Remove cross-context relations before archiving');}
   if(old.improvement?.mode==='active'){
     for(const k of ['currentState','nextActions']){
       // Omitted historical fields in a current-view round trip are not deletion.
       if(Object.prototype.hasOwnProperty.call(input.context||{},k)&&data[k]!==old[k])
         throw new Error('Structured improvement is canonical; use improvement tools for position changes');
       data[k]=old[k]||'';
     }
   }
   const suppliedScope=Object.prototype.hasOwnProperty.call(input.context||{},'scopeRefs');
   // An old editor may round-trip its former exact Project IDs; keep the
   // migrated explicit scope rather than revive its obsolete association.
   if(!suppliedScope&&old.scopeBinding?.status==='explicit'&&!old.projectIds?.length&&data.projectIds.length&&data.projectIds.every(p=>old.historicalProjectIds?.includes(p)))data.projectIds=[];
   const scope=await entityScopes.manyForSave({...old,id:ref.id},{...data,id:ref.id,...(suppliedScope?{scopeRefs:input.context.scopeRefs}:{})},'contexts',db(),tx);
   const native=await entityScopes.nativeWrite({...data,...scope,id:ref.id,historicalProjectIds:entityScopes.historicalProjects(old)},'contexts',db(),tx);
   const changes=conditionChanges(projectConditions(old),conditionSet);
   const conditionReason=txt(input.conditionChangeReason,1000);
   if(changes.some(c=>c.operation!=='added')&&!conditionReason)throw Error('conditionChangeReason required to revise or remove current conditions');
   if(changes.length){
     const eventId=crypto.createHash('sha256').update(ref.id+'|conditions|'+(expected+1)).digest('hex');
     tx.set(db().collection(EVENTS).doc(eventId),{contextId:ref.id,kind:'decision',
       summary:'条件一覧更新: '+changes.map(c=>c.id+' '+c.operation).join(', ').slice(0,950),
       detail:conditionReason||'Current condition list added through revision-checked Context save.',
       conditionChanges:changes,contextRevision:expected+1,source:'context-save',sourceUrl:'',createdAt:FieldValue.serverTimestamp()});
   }
   tx.set(ref,{...data,...scope,...(old.historicalProjectIds?{historicalProjectIds:old.historicalProjectIds}:{}),...native,...(old.improvement?{improvement:old.improvement}:{}),source:old.source||{kind:'chat-context'},legacySpaceId:old.legacySpaceId||null,
     revision:expected+1,createdAt:old.createdAt||FieldValue.serverTimestamp(),updatedAt:FieldValue.serverTimestamp()});
 });
 return get({id:ref.id,includeHistory:options.includeHistory!==false,includeEvents:options.includeEvents!==false});
}
async function addEvent(input={}) {
 if(input.confirm!==true)throw new Error('confirm=true required');
 const contextId=txt(input.contextId,160),summary=txt(input.summary,1000);
 if(!contextId||!summary)throw new Error('contextId and summary required');
 if(contextId===SELF_MODEL_CONTEXT)throw new Error('Use owner-authorized Self Model tools');
 let parent=await db().collection(CONTEXTS).doc(contextId).get();
 if(!parent.exists&&contextId.startsWith('legacy-')){await migrateLegacy();parent=await db().collection(CONTEXTS).doc(contextId).get();}
 if(!parent.exists)throw new Error('Context not found');
 const kind=allowedKinds.includes(input.kind)?input.kind:'handoff';
 const idem=txt(input.idempotencyKey,160);
 const id=idem?crypto.createHash('sha256').update(contextId+'|'+idem).digest('hex'):null;
 const ref=id?db().collection(EVENTS).doc(id):db().collection(EVENTS).doc();
 await db().runTransaction(async tx=>{
   const snap=await tx.get(ref);
   if(snap.exists)return;
   tx.set(ref,{contextId,kind,summary,detail:txt(input.detail,5000),source:txt(input.source,200)||'chat',
     sourceUrl:txt(input.sourceUrl,1000),createdAt:FieldValue.serverTimestamp()});
   // Enqueue the owner's Room message in the same transaction as the message.
   // The original event remains the source of truth.
   if(contextId==='chige-room-inbox'&&txt(input.source,200)==='workspace-user') {
     tx.set(db().collection('taskIntakeInbox').doc(ref.id),{
       eventId:ref.id,state:'pending',createdAt:FieldValue.serverTimestamp()
     });
   }
 });
 const snap=await ref.get();
 return {id:ref.id,...snap.data(),createdAt:iso(snap.data().createdAt)};
}
async function remove(input={}) {
 if(input.confirm!==true)throw new Error('confirm=true required');
 const id=txt(input.id,160);
 if(!/^[a-z0-9A-Z][a-zA-Z0-9_-]{0,159}$/.test(id))throw new Error('Invalid context id');
 if(id===SELF_MODEL_CONTEXT)throw new Error('Use owner-authorized Self Model tools');
 const expected=Number(input.expectedRevision);
 if(!Number.isInteger(expected)||expected<0)throw new Error('Expected revision must be a nonnegative integer');
 const ref=db().collection(CONTEXTS).doc(id);
 const snap=await ref.get();
 if(!snap.exists)throw new Error('Context not found: '+id);
 const current=snap.data();
 if((Number(current.revision)||0)!==expected)throw new Error('Context revision conflict; reload before deleting');
 if(current.improvement)throw new Error('Context with structured improvement history cannot be permanently deleted');
 if(current.status!=='archived')throw new Error('Only archived Contexts can be permanently deleted');
 const events=await db().collection(EVENTS).where('contextId','==',id).limit(1001).get();
 if(events.docs.length>1000)throw new Error('More than 1000 Context events found; deletion needs a reviewed batch');
 for(let i=0;i<events.docs.length;i+=25) {
  await Promise.all(events.docs.slice(i,i+25).map(doc=>doc.ref.delete()));
 }
 await ref.delete();
 return {id,title:current.title,deletedEvents:events.docs.length,deleted:true,legacySourcesPreserved:true};
}
// Read exact task registry entries without history or project reads.
async function explorationCatalogRefs(ids){
 const unique=[...new Set(ids)];
 if(unique.length>20||unique.some(id=>!(/^[A-Za-z0-9][A-Za-z0-9_-]{0,159}$/.test(id))))throw Error('Invalid catalog refs');
 const database=db(),snapshots=await Promise.all(unique.map(id=>database.collection(CONTEXTS).doc(id).get()));
 return snapshots.filter(s=>s.exists&&s.id!=='private-agent-context').map(s=>{
  const c=serialize(s);return {id:c.id,title:c.title,summary:c.summary,status:c.status,domains:c.domains,revision:c.revision,scopeRefs:c.scopeRefs||[],scopeBinding:c.scopeBinding||null};
 });
}
async function checkCurrentConditions(input={}){
 const {context}=await get({id:input.id,includeHistory:false});
 if(context.status!=='active')return {status:'unavailable',reason:'context_not_active',items:[]};
 return checkConditions(context.conditionSet,input);
}
module.exports={list,get,save,remove,listEvents,addEvent,migrateLegacy,clean,legacyDoc,projectHints,checkCurrentConditions,explorationCatalogRefs};
