'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Module=require('node:module');
const {planEdits,select,MAX_BYTES,decodeBundle}=require('../functions/skillReferences');
const path='references/lexical-stock.json';
function fixture(){
 const docs=new Map(), reads=[];
 function ref(key){return {get:async()=>{reads.push(key);return {id:key.split('/').pop(),exists:docs.has(key),data:()=>docs.get(key)}},collection:n=>({doc:id=>ref(key+'/'+n+'/'+id)}) ,key};}
 const db={collection:n=>({doc:id=>ref(n+'/'+id)}),runTransaction:async f=>{const writes=[];const r=await f({get:r=>r.get(),set:(r,v)=>writes.push([r.key,v])});for(const [k,v] of writes)docs.set(k,v);return r;}};
 return {db,docs,reads};
}
test('validate paths, byte limits, duplicate paths and remove semantics',()=>{
 assert.throws(()=>planEdits([],[{path:'references/../secret.json',content:'x'}]),/Invalid reference path/);
 assert.throws(()=>planEdits([],[{path,content:'あ'.repeat(Math.floor(MAX_BYTES/3)+1)}]),/UTF-8 bytes/);
 assert.throws(()=>planEdits([],[{path,content:'x'},{path,content:'y'}]),/Duplicate/);
 assert.throws(()=>planEdits([],[{path,remove:true}]),/Invalid reference removal/);
 const a=planEdits([],[{path,content:'日本語'}]);
 assert.equal(a.manifest[0].sizeBytes,9);
 assert.equal(planEdits(a.manifest,[{path,remove:true}]).manifest.length,0);
});
test('normal manifest read never reads blobs; explicit read only loads selected and checks integrity',async()=>{
 const {db,docs,reads}=fixture();
 const a=planEdits([],[{path,content:'古い教材'},{path:'references/examples.md',content:'別の教材'}]);
 for(const [h,b] of a.blobs)docs.set('chatSkills/example/references/'+h,b);
 const skill={id:'example',revision:1,body:'instruction',referenceManifest:a.manifest};
 const normal=await select(db,skill);
 assert.equal(normal.references,undefined);assert.equal(reads.length,0);
 const chosen=await select(db,skill,{referencePaths:[path],referencesOnly:true});
 assert.equal(chosen.body,undefined);assert.equal(chosen.references[0].content,'古い教材');assert.equal(reads.length,1);
 await assert.rejects(select(db,skill,{referencePaths:['references/missing.md']}),/not found/);
 const h=a.manifest.find(f=>f.path===path).sha256;
 docs.set('chatSkills/example/references/'+h,{content:'corrupt'});
 await assert.rejects(select(db,skill,{referencePaths:[path]}),/corrupt/);
});
test('registry writes preserve old manifests, honor approved release, and reject stale edits',async()=>{
 const {db,docs,reads}=fixture();
 const original=Module._load;
 let released=null;
 Module._load=function(request,parent,isMain){
  if(parent?.filename?.endsWith('/functions/chatContextRegistry.js')){
   if(request==='./documentDb')return {getDocumentDb:()=>db,FieldValue:{serverTimestamp:()=>new Date()}};
   if(request==='./explorationBaseStore')return {trainersOf:async()=>released?[{releasedVersion:released,title:'test',baseId:'test'}]:[]};
  }
  return original.call(this,request,parent,isMain);
 };
 try{
  const registry=require('../functions/chatContextRegistry');
  const skill={id:'example',title:'Example',body:'A'.repeat(80)};
  await registry.upsertSkill({skill,referenceEdits:[{path,content:'旧教材'}],expectedRevision:0,confirm:true});
  released=1;
  const update=await registry.upsertSkill({skill:{id:'example'},referenceEdits:[{path,content:'新教材'}],expectedRevision:1,confirm:true});
  assert.equal(update.revision,2);assert.equal(update.body,skill.body);
  const before=reads.length;
  const plain=await registry.getSkill({id:'example'});
  assert.ok(!plain.references);
  assert.equal(reads.slice(before).filter(k=>k.includes('/references/')).length,0);
  const approved=await registry.getExecutableSkill({id:'example',includeRelations:false,referencesOnly:true,referencePaths:[path]});
  assert.equal(approved.revision,1);assert.equal(approved.references[0].content,'旧教材');
  const draft=await registry.getSkill({id:'example',referencePaths:[path],referencesOnly:true});
  assert.equal(draft.revision,2);assert.equal(draft.references[0].content,'新教材');
  await registry.upsertSkill({skill:{...skill,body:'B'.repeat(80)},expectedRevision:2,confirm:true});
  assert.equal((await registry.getSkill({id:'example',referencePaths:[path]})).references[0].content,'新教材');
  await assert.rejects(registry.upsertSkill({skill:{id:'example'},referenceEdits:[{path,remove:true}],expectedRevision:2,confirm:true}),/conflict/);
  await registry.upsertSkill({skill:{id:'example'},referenceEdits:[{path,remove:true}],expectedRevision:3,confirm:true});
  assert.equal((await registry.getSkill({id:'example'})).referenceManifest.length,0);
  assert.equal((await registry.getExecutableSkill({id:'example',referencesOnly:true,referencePaths:[path]})).references[0].content,'旧教材');
  assert.equal(docs.get('chatSkillVersions/example__000001').referenceManifest.length,1);
  const portable='<!-- my-portal-skill-bundle-v1 -->\n'+JSON.stringify({body:skill.body,referenceEdits:[{path,content:'移管教材'}]});
  const imported=await registry.upsertSkill({skill:{...skill,body:portable},expectedRevision:4,confirm:true});
  assert.equal(imported.body,skill.body);
  assert.equal((await registry.getSkill({id:'example',referencePaths:[path]})).references[0].content,'移管教材');
  assert.equal((await registry.getExecutableSkill({id:'example',referencesOnly:true,referencePaths:[path]})).references[0].content,'旧教材');
  // A body-only rewrite must not erase discovery metadata or reactivate a paused Skill.
  const rich={id:'metadata-example',title:'Metadata example',summary:'Unique searchable knowledge',triggers:['unique-query'],status:'paused',skillType:'intelligence',body:'Original instructions '.repeat(5)};
  await registry.upsertSkill({skill:rich,expectedRevision:0,confirm:true});
  const rewritten='Rewritten instructions '.repeat(4).trim();
  const kept=await registry.upsertSkill({skill:{id:rich.id,body:rewritten},expectedRevision:1,confirm:true});
  assert.equal(kept.title,rich.title);
  assert.equal(kept.summary,rich.summary);
  assert.deepEqual(kept.triggers,rich.triggers);
  assert.equal(kept.status,'paused');
  assert.equal(kept.skillType,'intelligence');
  assert.equal(kept.body,rewritten);
  assert.equal(kept.revision,2);
  await assert.rejects(registry.upsertSkill({skill:{id:rich.id,body:rewritten,summary:'stale'},expectedRevision:1,confirm:true}),/conflict/);
  const cleared=await registry.upsertSkill({skill:{id:rich.id,body:rewritten,summary:'',triggers:[],status:'available',skillType:'standard'},expectedRevision:2,confirm:true});
  assert.equal(cleared.summary,'');
  assert.deepEqual(cleared.triggers,[]);
  assert.equal(cleared.status,'available');
  assert.equal(cleared.skillType,'standard');
  const v2=docs.get('chatSkillVersions/metadata-example__000002');
  assert.equal(v2.summary,rich.summary);
  assert.deepEqual(v2.triggers,rich.triggers);
  assert.equal(v2.status,'paused');
  assert.equal(decodeBundle('ordinary Markdown'),null);
  assert.throws(()=>decodeBundle('<!-- my-portal-skill-bundle-v1 -->\ninvalid'),/Invalid Skill bundle/);
  await assert.rejects(registry.upsertSkill({skill:{...skill,body:portable},referenceEdits:[{path,content:'ambiguous'}],expectedRevision:5,confirm:true}),/either a Skill bundle/);
 } finally {Module._load=original;}
});
