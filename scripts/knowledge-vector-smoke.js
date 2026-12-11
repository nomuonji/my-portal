'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const k=require('../functions/knowledgeVectorStore'),cloud=require('../functions/selfModelCloudEmbedding');
const {makeProof,verifyProof}=require('../functions/knowledgeVectorRelease');
function fake(){
 const docs=new Map();
 const db={collection(name){return {doc:id=>ref(name+'/'+id)};},async runTransaction(fn){
  const writes=[],tx={get:r=>r.get(),set:(r,v)=>writes.push(()=>docs.set(r.path,structuredClone(v))),delete:r=>writes.push(()=>docs.delete(r.path))};
  const res=await fn(tx);writes.forEach(x=>x());return res;
 }};
 function ref(path){return {path,id:path.split('/').at(-1),get:async()=>({exists:docs.has(path),data:()=>structuredClone(docs.get(path)),id:path.split('/').at(-1),ref:ref(path)}),collection:name=>({doc:id=>ref(path+'/'+name+'/'+id)})};}
 return {db,docs};
}
const packed=()=>{const b=Buffer.alloc(768);b.writeInt8(127,0);return b.toString('base64');};
const vector=()=>{const q=Array(768).fill(0);q[0]=1;return q;};
const canaries=()=>Array(3).fill(cloud.encode(vector()));
test('quantized similarity, normalization, malformed vectors and projection separation',()=>{
 assert.equal(k.similarity(vector(),packed()),1);
 assert.throws(()=>k.packed(Buffer.alloc(768).toString('base64')));
 const a=k.memory({id:'a',title:'題材',observation:'原文',status:'candidate'});
 assert.ok(a.text.includes('原文'));assert.equal(k.memory({id:'a',title:'x',status:'rejected'}),null);
 assert.equal(k.attempt({id:'a',kind:'dojo_run_ref',status:'finished',result:'x',outcome:'effective'},'c'),null);
 const b=k.attempt({id:'a',status:'finished',action:'操作',result:'結果',outcome:'ineffective'},'c');
 assert.deepEqual(k.pointer(b),{tool:'improvement_attempt_list',args:{contextId:'c',attemptId:'a'}});
 assert.equal(k.catalogEntries({contexts:[{id:'life-direction-model',title:'secret',status:'active'},{id:'dot-chige-secretary',title:'secret',status:'active'}]}).length,0);
});
test('staged generations publish atomically and search returns only live verified pointers',async()=>{
 const {db,docs}=fake(),uid='owner',g='a'.repeat(32),h='b'.repeat(32);
 const rows=[k.memory({id:'first',title:'First',observation:'first'}),k.memory({id:'second',title:'Second',observation:'second'})];
 const load=async()=>({rows,coverage:{memoryIndexed:2}});
 assert.equal((await k.status(uid,db)).status,'missing');
 await k.prepare(uid,{generation:g},db,load);
 await assert.rejects(()=>k.finalize(uid,{generation:g,canaries:canaries()},db),/INCOMPLETE/);
 await assert.rejects(()=>k.batch(uid,{generation:g,ordinal:0,rows:rows.map(r=>({key:r.key,sha256:'bad',vector:packed()}))},db),/INVALID/);
 await k.batch(uid,{generation:g,ordinal:0,rows:rows.map(r=>({key:r.key,sha256:r.sha256,vector:packed()}))},db);
 assert.equal((await k.status(uid,db)).status,'missing');
 assert.equal((await k.finalize(uid,{generation:g,canaries:canaries()},db)).count,2);
 assert.equal((await k.status('other',db)).status,'missing');
 const found=await k.search(uid,{query:'public task',limit:2},{database:db,query:async()=>vector(),hydrate:async x=>x.id==='first'?{title:'live'}:null});
 assert.deepEqual(found.results.map(x=>x.read.args.id),['first']);assert.equal(found.staleOrUnavailable,1);
 assert.ok(!JSON.stringify(found).includes(packed()));
 const b=await k.prepare(uid,{generation:h},db,load);assert.equal(b.prior.generation,g);
 assert.equal((await k.status(uid,db)).generation,g);
 await k.batch(uid,{generation:h,ordinal:0,rows:rows.map(r=>({key:r.key,sha256:r.sha256,vector:packed()}))},db);
 await k.finalize(uid,{generation:h,canaries:canaries()},db);
 assert.equal((await k.status(uid,db)).generation,h);assert.ok(![...docs.keys()].some(x=>x.endsWith('-'+g+'-0')));
});
test('signature exact action body and time binding',()=>{
 const env=n=>n==='AGENT_IDEAS_MCP_SIGNING_KEY'?'synthetic-test-key-012345678901234567890':undefined;
 const now=1700000000000,p=makeProof(env,'knowledge-prepare','{}',now),t=p['x-knowledge-time'],s=p['x-knowledge-signature'];
 assert.equal(verifyProof(env,'knowledge-prepare','{}',t,s,now),true);
 assert.equal(verifyProof(env,'knowledge-status','{}',t,s,now),false);
 assert.equal(verifyProof(env,'knowledge-prepare','{ }',t,s,now),false);
 assert.equal(verifyProof(env,'knowledge-prepare','{}',t,s,now+120001),false);
});

test('Dreaming: operational SIWC records are excluded from the semantic corpus, not genuine findings',()=>{
 const r={id:'receipt',kind:'experience',title:'SIWC provider receipt 0123456789ab',domains:['viral-content','submarine-execution'],status:'candidate',observation:'providerResponseId'};
 assert.equal(k.memory(r),null);
 assert.equal(k.memory({...r,title:'SIWC local text experiment: gpt-6-luna'}),null);
 assert.ok(k.memory({...r,title:'SIWC result: actual counterexample'}));
 assert.ok(k.memory({...r,kind:'research'}));
});
test('Dreaming: historical novelty comparisons cannot consume an unfiltered vector generation',async()=>{
 const {db}=fake(),uid='owner',g='c'.repeat(32),h='d'.repeat(32);
 const rows=[k.memory({id:'evidence',title:'Observed result',observation:'counterexample'})];
 for(const [generation,coverage] of [[g,{}],[h,{memoryPolicy:require('../functions/memoryEligibility').MEMORY_POLICY}]]){
   await k.prepare(uid,{generation},db,async()=>({rows,coverage}));
   await k.batch(uid,{generation,ordinal:0,rows:rows.map(r=>({key:r.key,sha256:r.sha256,vector:packed()}))},db);
   await k.finalize(uid,{generation,canaries:canaries()},db);
   const snap=await k.researchSnapshot(uid,db);
   assert.equal(snap.status,generation===g?'stale':'ready');
   if(generation===h)assert.equal(snap.indexedCount,1);
 }
});

test('preflight-only plans are not semantic findings; mixed experiment evidence remains eligible',()=>{
 const base={id:'p',kind:'hypothesis',title:'Experiment',domains:['viral-post','human-web-voice','selection'],status:'candidate'};
 const observation='実行前固定JSON='+JSON.stringify({planKey:'p',model:'m',maxOutputTokens:1024,tasks:{a:'task'},sources:{},arms:[{lane:'a'}]});
 assert.equal(k.memory({...base,observation}),null);
 assert.ok(k.memory({...base,observation:observation+'\nObserved output: a concrete finding'}));
 assert.ok(k.memory({...base,kind:'research',observation}));
 assert.ok(k.memory({...base,observation:'An ordinary research hypothesis'}));
});

test('structural semantic projection includes documented neighbors, preserves identity, excludes retired and hypotheses',()=>{
 const node=(id,label,type='brand',lifecycle='active')=>({id,label,type,lifecycle,aliases:[],refs:['context:fixture']});
 const graph={status:'loaded',revision:4,nodes:[node('brand:reading','Annotated text'),node('asset:gloss','inline explanations','asset'),node('brand:guess','hypothetical partner'),node('brand:old','retired subject','brand','retired'),node('repo:owner/repo','implementation','repository')],edges:[
  {from:'brand:reading',to:'asset:gloss',state:'documented',rel:'uses_asset',note:'contextual language learning'},
  {from:'brand:reading',to:'brand:guess',state:'hypothesis',rel:'may_reuse',note:'unverified sales'},
  {from:'brand:reading',to:'brand:old',state:'documented',rel:'relates_to',note:'retired label'}
 ]};
 const rows=k.structuralEntries(graph),reading=rows.find(x=>x.id==='brand:reading');
 assert.ok(reading.text.includes('inline explanations'));
 assert.ok(reading.text.includes('contextual language learning'));
 assert.ok(!reading.text.includes('unverified sales'));
 assert.ok(!reading.text.includes('retired subject'));
 assert.ok(!rows.some(x=>x.id==='brand:old'));
 assert.ok(rows.some(x=>x.id==='repo:owner/repo'));
 assert.deepEqual(k.pointer(reading),{tool:'world_map_get',args:{detail:'structure',task:'brand:reading'}});
 const changed={...graph,edges:graph.edges.map(e=>e.note==='contextual language learning'?{...e,note:'changed meaning'}:e)};
 assert.notEqual(k.structuralEntries(changed).find(x=>x.id===reading.id).sha256,reading.sha256);
});
test('structural candidates stay separate, reject low similarity and stale projections, preserve ordinary results',async()=>{
 const {db}=fake(),uid='owner',g='e'.repeat(32);
 const rows=[
  k.entry('context','normal','Normal context','regular knowledge'),
  k.entry('entity','brand:reading','Reading','annotation'),
  k.entry('entity','brand:stale','Stale','outdated'),
  k.entry('entity','brand:irrelevant','Irrelevant','garden'),
  k.entry('entity','repo:owner/reading','Reading repo','technical pointer',{entityType:'repository'}),
  k.entry('entity','space:opaque','Opaque space','provenance',{entityType:'space'}),
  k.entry('entity','brand:near','Unrelated near neighbor','telescope',{entityType:'brand'})
 ];
 const negative=Buffer.alloc(768);negative.writeInt8(127,1);
 const near=Buffer.alloc(768);near.writeInt8(103,0);near.writeInt8(127,1); // cosine .630, above previous floor
 assert.ok(k.similarity(vector(),near.toString('base64'))>0.60&&k.similarity(vector(),near.toString('base64'))<0.65);
 await k.prepare(uid,{generation:g},db,async()=>({rows,coverage:{catalog:{structuralMemory:{status:'loaded',revision:4,entities:6}}}}));
 await k.batch(uid,{generation:g,ordinal:0,rows:rows.map(r=>({key:r.key,sha256:r.sha256,vector:r.id==='brand:irrelevant'?negative.toString('base64'):r.id==='brand:near'?near.toString('base64'):packed()}))},db);
 await k.finalize(uid,{generation:g,canaries:canaries()},db);
 const deps={database:db,query:async()=>vector(),hydrate:async x=>x.id==='brand:stale'?null:{title:'live'}};
 const plain=await k.search(uid,{query:'public task',kinds:['context'],limit:2},deps);
 const enhanced=await k.search(uid,{query:'public task',kinds:['context'],limit:2,includeStructural:true},deps);
 assert.deepEqual(enhanced.results,plain.results);
 assert.deepEqual(enhanced.structuralCandidates.results.map(x=>x.id),['brand:reading']);
 assert.equal(enhanced.structuralCandidates.staleOrUnavailable,1);
 assert.equal(enhanced.structuralCandidates.indexedRevision,4);
 assert.deepEqual(enhanced.structuralCandidates.results[0].read,{tool:'world_map_get',args:{detail:'structure',task:'brand:reading'}});
 assert.ok(!plain.structuralCandidates);
});
