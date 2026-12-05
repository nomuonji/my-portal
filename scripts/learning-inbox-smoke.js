'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const crypto = require('node:crypto');
const docs = new Map();
let failCommit = false;
const ref = (collection,id) => ({id,path:collection+'/'+id,get:async()=>snapshot(collection+'/'+id),set:async data=>docs.set(collection+'/'+id,data)});
function snapshot(path){const value=docs.get(path);return {id:path.split('/').pop(),exists:value!==undefined,data:()=>value};}
const db = {
 collection:name=>({doc:id=>ref(name,id)}),
 runTransaction:async action=>{
   const writes=[];
   const result=await action({get:r=>r.get(),set:(r,v)=>writes.push(()=>docs.set(r.path,v)),delete:r=>writes.push(()=>docs.delete(r.path))});
   if(failCommit)throw Error('simulated commit failure');
   writes.forEach(w=>w());return result;
 }
};
const old=Module._load;
let store, memory;
try {
 Module._load=function(name,parent,isMain){
   if(name==='./documentDb'&&['learningInboxStore.js','agentMemoryStore.js'].some(name=>parent.filename.endsWith(name)))return {getDocumentDb:()=>db,FieldValue:{serverTimestamp:()=>new Date()},FieldPath:{documentId:()=> '__name__'}};
   return old.call(this,name,parent,isMain);
 };
 store=require('../functions/learningInboxStore');
 memory=require('../functions/agentMemoryStore');
} finally {Module._load=old;}
function historical(post, collection='learningMaterials') {
 const raw=JSON.stringify(post),id=crypto.createHash('sha256').update(raw).digest('hex');
 docs.set(collection+'/'+id,{id,raw,postKey:post.platform+':'+post.postId,sourceUrl:post.url,truncated:!!post.truncated,space:'agent-memory',learningStatus:'unverified',receivedAt:new Date()});
 return id;
}
test('manual capture has no inbox enqueue or receive operations; historical integrity is preserved',async()=>{
 assert.deepEqual(Object.keys(store).sort(),['getMaterial','list','materials','rotateKey','submitRequest']);
 const post={platform:'x',postId:'123',url:'https://x.com/example/status/123',text:'観測原典🙂'.repeat(1800),author:{handle:'@example'},media:[{type:'image',url:'https://pbs.twimg.com/media/example'}],quoted:{text:'quote'},truncated:true};
 const id=historical(post);
 const pending=historical({...post,postId:'pending'},'learningInbox');
 const before=[...docs.entries()];
 const saved=await store.getMaterial({id});
 assert.deepEqual(saved.post,post);
 assert.equal(saved.learningStatus,'unverified');
 assert.deepEqual([...docs.entries()],before);
 assert.equal(docs.has('learningInbox/'+pending),true);
 await assert.rejects(store.getMaterial({id:'a'.repeat(64)}),/not found/);
 const original=docs.get('learningMaterials/'+id);
 docs.set('learningMaterials/'+id,{...original,raw:'tampered'});
 await assert.rejects(store.getMaterial({id}),/integrity failure/);
 docs.set('learningMaterials/'+id,original);
});

test('research memory retains evidence link and cannot self-promote',async()=>{
 const item={id:historical({platform:'x',postId:'456',url:'https://x.com/example/status/456',text:'source observation'})};
 const entry={kind:'research',title:'Evidence',observation:'Observed',inference:'Hypothesis',domains:['marketing'],materialIds:[item.id],status:'adopted',confirm:true};
 const first=await memory.save(entry);
 assert.equal(first.status,'candidate');
 assert.deepEqual(first.materialIds,[item.id]);
 assert.equal((await memory.save(entry)).id,first.id);
 assert.equal((await memory.get({id:first.id})).observation,'Observed');
 await assert.rejects(memory.save({...entry,materialIds:['a'.repeat(64)]}),/not found/);
 await assert.rejects(memory.save({...entry,materialIds:[]}),/requires source/);
});

test('manual clipper accepts the existing scoped key, saves source immediately, and never enqueues',async()=>{
 const key='learn-existing-test-key-12345';
 docs.set('learningInboxConfig/sender',{keyHash:crypto.createHash('sha256').update(key).digest('hex')});
 const submit=(body,token=key,method='POST')=>store.submitRequest(new Request('https://example.test/api/agent-ideas/learning-inbox',{method,headers:{Authorization:'Bearer '+token},...(method==='POST'?{body:JSON.stringify(body)}:{})}));
 const post={platform:'x',postId:'1234567890',url:'https://x.com/example/status/1234567890',text:'Manual source\n原文',truncated:false,author:{handle:'@example'}};
 const before=[...docs.entries()];
 await assert.rejects(submit(post,'wrong'),e=>e.status===401);
 await assert.rejects(submit(post,key,'GET'),e=>e.status===405);
 assert.deepEqual(await submit({ping:true}),{ok:true,scope:'learning-inbox-submit'});
 await assert.rejects(submit({...post,truncated:true}),e=>e.status===400);
 await assert.rejects(submit({...post,articleIncomplete:true}),e=>e.status===400);
 await assert.rejects(submit({...post,url:'https://example.test/status/1234567890'}),e=>e.status===400);
 await assert.rejects(submit({...post,text:'x'.repeat(160001)}),e=>e.status===413);
 assert.deepEqual([...docs.entries()],before);
 failCommit=true;
 try{await assert.rejects(submit(post),/simulated commit failure/);}finally{failCommit=false;}
 assert.deepEqual([...docs.entries()],before);
 const first=await submit(post);
 assert.equal(first.ok,true);
 assert.equal(first.status,'received');
 assert.equal(first.duplicate,false);
 const item=await store.getMaterial({id:first.id});
 assert.equal(item.post.text,post.text);
 assert.equal(item.sourceUrl,post.url);
 assert.equal(item.learningStatus,'unverified');
 assert.deepEqual(await submit(post),{...first,duplicate:true});
 assert.deepEqual([...docs.keys()].filter(k=>k.startsWith('learningInbox/')),before.map(([k])=>k).filter(k=>k.startsWith('learningInbox/')));
 const rotated=await store.rotateKey();
 assert.match(rotated.key,/^learn-[a-f0-9]{64}$/);
 assert.equal(docs.get('learningInboxConfig/sender').keyHash,crypto.createHash('sha256').update(rotated.key).digest('hex'));
 await assert.rejects(submit({ping:true}),e=>e.status===401);
 assert.equal((await submit({ping:true},rotated.key)).ok,true);
});
