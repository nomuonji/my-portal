'use strict';
const {getDocumentDb, FieldValue} = require('./documentDb');
const db = () => getDocumentDb('(default)');
const COLLECTION = 'prompts';
const VERSIONS = 'prompt_versions';
const LEGACY_IDS = ['CUkIc7P4uq4fDGb9p8YM','6z4YYZY0xI1A8VuuBKJd','Po1fRi9yz4gkQSUkZ3jD'];
function serialize(x) {
  if (x == null) return x;
  if (typeof x.toDate === 'function') return x.toDate().toISOString();
  if (Array.isArray(x)) return x.map(serialize);
  if (typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k,v])=>[k,serialize(v)]));
  return x;
}
const object = s => s.exists ? serialize({...s.data(),id:s.id}) : null;
const rows = s => s.docs.map(object);
function str(x,max,required=false,preserve=false) {
  if(x == null) x='';
  if(typeof x !== 'string' || x.length > max || (required && !x.trim())) throw new Error('Invalid text field (max '+max+')');
  return preserve ? x : x.trim();
}
function id(x) { const v=str(x,180,true); if(!/^[A-Za-z0-9_-]+$/.test(v)) throw new Error('Invalid ID'); return v; }
function tags(x=[]) { if(!Array.isArray(x)||x.length>40) throw new Error('Invalid tags');return [...new Set(x.map(v=>str(v,80)).filter(Boolean))]; }
function confirm(x) { if(x.confirm!==true) throw new Error('Explicit user confirmation required'); }
const versionId=(i,n)=>i+'__v'+String(n).padStart(6,'0');
const now=()=>FieldValue.serverTimestamp();
async function list(a={}) {
  const items=rows(await db().collection(COLLECTION).get());
  const q=str(a.query,500).toLowerCase();
  return {items:items.filter(x=>(a.includeArchived===true||x.status!=='archived')&&(!a.tag||x.tags?.includes(a.tag))&&(!q||[x.title,x.summary,...(x.tags||[])].join(' ').toLowerCase().includes(q))).sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt)))};
}
async function get(a={}) {
  const i=id(a.id), d=db();
  const item=object(await d.collection(COLLECTION).doc(i).get());
  if(!item)throw new Error('Prompt not found');
  const versions=rows(await d.collection(VERSIONS).where('promptId','==',i).get()).sort((a,b)=>b.versionNumber-a.versionNumber);
  return {item,versions,current:versions.find(v=>v.id===item.currentVersionId)||null};
}
async function create(a={}) {
  confirm(a);const d=db(),r=d.collection(COLLECTION).doc(),v=d.collection(VERSIONS).doc(versionId(r.id,1));
  const item={title:str(a.title,300,true),summary:str(a.summary,3000),tags:tags(a.tags),status:'active',currentVersion:1,currentVersionId:v.id,revision:1,createdAt:now(),updatedAt:now(),schemaVersion:1};
  const version={promptId:r.id,versionNumber:1,content:str(a.content,50000,true,true),changeSummary:str(a.changeSummary||'初版',2000),createdAt:now()};
  const batch=d.batch();batch.set(r,item);batch.set(v,version);await batch.commit();return get({id:r.id});
}
async function save(a={},newVersion=false) {
  confirm(a);const d=db(),i=id(a.id),r=d.collection(COLLECTION).doc(i);
  await d.runTransaction(async tx=>{
    const s=await tx.get(r);if(!s.exists)throw new Error('Prompt not found');
    const old=s.data();if(!Number.isInteger(a.expectedRevision)||old.revision!==a.expectedRevision)throw new Error('Revision conflict: reload first');
    const patch={updatedAt:now(),revision:old.revision+1};
    if(a.title!==undefined)patch.title=str(a.title,300,true);
    if(a.summary!==undefined)patch.summary=str(a.summary,3000);
    if(a.tags!==undefined)patch.tags=tags(a.tags);
    if(a.status!==undefined){if(!['active','archived'].includes(a.status))throw new Error('Invalid status');patch.status=a.status;}
    if(newVersion){
      if(old.status==='archived')throw new Error('Restore archived prompt first');
      const n=old.currentVersion+1,v=d.collection(VERSIONS).doc(versionId(i,n));
      tx.set(v,{promptId:i,versionNumber:n,content:str(a.content,50000,true,true),changeSummary:str(a.changeSummary,2000,true),createdAt:now()});
      patch.currentVersion=n;patch.currentVersionId=v.id;
    }
    tx.update(r,patch);
  });return get({id:i});
}
async function migrate(a={}) {
  confirm(a);const d=db(),results=[];
  for(const i of LEGACY_IDS){
    const src=d.collection('outputs').doc(i),dest=d.collection(COLLECTION).doc(i);
    const result=await d.runTransaction(async tx=>{
      const source=await tx.get(src),target=await tx.get(dest);
      if(target.exists){if(target.data().legacyOutputId!==i)throw new Error('Migration ID collision');return 'already_migrated';}
      if(!source.exists)throw new Error('Legacy source missing: '+i);
      const s=source.data();
      if(s.type!=='prompt'||s.metadata?.provenance!=='reconstructed_from_available_conversation_context')throw new Error('Unexpected source: '+i);
      const versions=await tx.get(d.collection('output_versions').where('outputId','==',i));
      const feedback=await tx.get(d.collection('output_feedback').where('outputId','==',i));
      if(feedback.size>0)throw new Error('Unexpected feedback; manual migration needed');
      const vs=versions.docs.map(v=>v.data());
      const current=vs.find(v=>v.versionNumber===s.currentVersion);
      if(!current||vs.length!==s.versionCount||new Set(vs.map(v=>v.versionNumber)).size!==vs.length||Math.max(...vs.map(v=>v.versionNumber))!==s.currentVersion)throw new Error('Legacy version mismatch');
      for(const v of vs) {
        str(v.content,50000,true,true);
        tx.set(d.collection(VERSIONS).doc(versionId(i,v.versionNumber)),{promptId:i,versionNumber:v.versionNumber,content:v.content,changeSummary:v.changeSummary||'',createdAt:v.createdAt||now(),legacyProvenance:s.metadata});
      }
      tx.set(dest,{title:s.title,summary:s.summary||'',tags:s.tags||[],status:s.status||'active',currentVersion:s.currentVersion,currentVersionId:versionId(i,s.currentVersion),revision:1,createdAt:s.createdAt||now(),updatedAt:now(),legacyOutputId:i,schemaVersion:1});
      tx.update(src,{status:'archived',metadata:{...s.metadata,migratedToPromptId:i},updatedAt:now()});
      return 'migrated';
    });
    const verified=await get({id:i});if(!verified.current)throw new Error('Migration verification failed');
    results.push({id:i,result,version:verified.item.currentVersion});
  }return {results};
}
const actions={prompt_list:list,prompt_get:get,prompt_create:create,prompt_update:a=>save(a),prompt_version_create:a=>save(a,true),prompt_migrate_legacy:migrate};
async function dispatch(name,args){if(!Object.prototype.hasOwnProperty.call(actions,name))throw new Error('Unknown prompt action');return actions[name](args);}
module.exports={dispatch,list,get,create,save,migrate,actions};
