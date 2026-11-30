'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const data=new Map();let sequence=0;
const clone=x=>structuredClone(x);
const ref=(c,i)=>({id:i,key:c+'/'+i,get:async()=>snap(c+'/'+i,i)});
const snap=(key,id)=>({id,exists:data.has(key),data:()=>clone(data.get(key))});
const collection=c=>({doc:i=>ref(c,i||'generated-'+(++sequence)),get:async()=>query(c),where:(field,op,value)=>({get:async()=>query(c,field,value)})});
function query(c,field,value){const docs=[...data].filter(([k,v])=>k.startsWith(c+'/')&&(!field||v[field]===value)).map(([k])=>snap(k,k.split('/')[1]));return {docs,size:docs.length};}
function writes(){const pending=[];return {get:async r=>r.get(),set:(r,v)=>pending.push(()=>data.set(r.key,clone(v))),update:(r,v)=>pending.push(()=>data.set(r.key,{...data.get(r.key),...clone(v)})),commit:async()=>pending.forEach(f=>f())};}
const fake={collection,batch:writes,runTransaction:async fn=>{const tx=writes();const result=await fn(tx);await tx.commit();return result;}};
const modulePath=require.resolve('../functions/documentDb');
require.cache[modulePath]={id:modulePath,filename:modulePath,loaded:true,exports:{getDocumentDb:()=>fake,FieldValue:{serverTimestamp:()=>new Date().toISOString()}}};
const store=require('../functions/promptStore');
test('separate registry preserves exact prompt text and rejects stale revisions',async()=>{
  const created=await store.create({title:'test',content:'  original\n',confirm:true});
  const id=created.item.id;
  assert.equal(created.current.content,'  original\n');
  assert.equal(data.has('outputs/'+id),false);
  const updated=await store.save({id,expectedRevision:1,content:'new',changeSummary:'why',confirm:true},true);
  assert.deepEqual(updated.versions.map(v=>v.content),['new','  original\n']);
  await assert.rejects(store.save({id,expectedRevision:1,content:'stale',changeSummary:'why',confirm:true},true),/Revision conflict/);
  assert.equal((await store.get({id})).current.content,'new');
});
test('migration copies exact history, archives only the three known sources, and is idempotent',async()=>{
  const ids=['CUkIc7P4uq4fDGb9p8YM','6z4YYZY0xI1A8VuuBKJd','Po1fRi9yz4gkQSUkZ3jD'];
  for(const id of ids){
    data.set('outputs/'+id,{title:id,type:'prompt',status:'active',metadata:{provenance:'reconstructed_from_available_conversation_context'},currentVersion:1,versionCount:1});
    data.set('output_versions/'+id+'__v000001',{outputId:id,versionNumber:1,content:'  prompt\n',changeSummary:'source'});
  }
  data.set('outputs/unrelated',{type:'prompt',status:'active'});
  const result=await store.migrate({confirm:true});
  assert.equal(result.results.length,3);
  for(const id of ids){assert.equal((await store.get({id})).current.content,'  prompt\n');assert.equal(data.get('outputs/'+id).metadata.migratedToPromptId,id);assert.equal(data.get('outputs/'+id).status,'archived');}
  assert.equal(data.get('outputs/unrelated').status,'active');
  assert.ok((await store.migrate({confirm:true})).results.every(r=>r.result==='already_migrated'));
});
