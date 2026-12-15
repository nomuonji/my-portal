'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');
const {seedFromLegacy,cleanRecord,validateLinks,publicContext}=require('../functions/selfModelSchema');
const seed={schemaVersion:2,evidence:[{id:'E1',kind:'explicit',statement:'A described a preference',source:'synthetic owner message'}],axes:[{id:'A1',version:1,domain:'activity',type:'bipolar',definition:'Synthetic axis',anchors:['quiet','busy'],position:null,desired:'try both',evidence:['E1']}],trajectory:[{id:'TR1',source:'E1',stages:[{order:1,time:null,selfDescription:'Earlier'},{order:2,time:null,selfDescription:'Later'}]}],roleModels:[{id:'RM1',kind:'person',label:'Fictional maker',identityStatus:'unresolved',evidence:['E1'],admiredAspects:null}],hypotheses:[{id:'H1',statement:'Possible affinity',status:'tentative',evidence:['E1']}],tensions:[{id:'T1',question:'Which approach?',axes:['A1']}],unknowns:['What role?']};
test('migration retains evidence, axes, qualitative aspirations, trajectories, role references and unknowns without inventing zero positions',()=>{
 const rows=seedFromLegacy(seed),obs=rows.find(x=>x.kind==='observation');assert.equal(rows.length,8);assert.equal(obs.data.aspect,'aspiration');assert.equal(obs.data.value,'try both');assert.equal(rows.filter(x=>x.kind==='observation').length,1);assert.equal(rows.find(x=>x.kind==='role_model').data.admiredAspects,null);assert.equal(rows.find(x=>x.kind==='trajectory').data.stages[0].time,null);assert.deepEqual(rows.find(x=>x.kind==='tension').data.axes,['A1']);
 assert.throws(()=>seedFromLegacy({...seed,schemaVersion:999}),/MIGRATION_SCHEMA/);
 assert.throws(()=>seedFromLegacy({...seed,evidence:[]}),/REFERENCE/);
});
test('unknown and zero are distinct; numeric observations require scale and explicit provenance',()=>{
 const evidence=cleanRecord({id:'E1',kind:'evidence',data:{evidenceKind:'self_report',statement:'Zero on the scale',source:'synthetic owner'}});
 const axis=cleanRecord({id:'A1',kind:'axis',data:{label:'axis',definition:'definition',type:'bipolar',version:1,anchors:['low','high'],scale:{min:-1,max:1}}});
 const observation={id:'O1',kind:'observation',data:{axisId:'A1',axisVersion:1,aspect:'position',valueState:'numeric',value:0,evidenceRefs:['E1']}};
 assert.doesNotThrow(()=>validateLinks([evidence,axis,cleanRecord(observation)]));assert.equal(cleanRecord(observation).data.value,0);
 assert.throws(()=>cleanRecord({...observation,data:{...observation.data,valueState:'unknown'}}));
 assert.throws(()=>validateLinks([evidence,axis,cleanRecord({...observation,data:{...observation.data,axisVersion:2}})]),/AXIS_VERSION/);
 assert.throws(()=>validateLinks([{...evidence,data:{...evidence.data,evidenceKind:'agent_hypothesis'}},axis,cleanRecord(observation)]),/EXPLICIT_REQUIRED/);
});
test('generic context projection never returns private text, roles or decisions',()=>{
 const c={id:'life-direction-model',title:'SECRET',summary:'SECRET',purpose:'SECRET',decisions:'SECRET',currentState:'SECRET',nextActions:'SECRET',improvement:{secret:'SECRET'},status:'active',revision:3};
 const out=publicContext(c);assert.equal(out.id,c.id);assert.equal(out.revision,3);assert.ok(!JSON.stringify(out).includes('SECRET'));assert.equal(publicContext({...c,id:'other'}).title,'SECRET');
});
test('invalid record shape, references and duplicate IDs fail closed',()=>{
 assert.throws(()=>cleanRecord({id:'a/b',kind:'axis',data:{}}));
 const rows=seedFromLegacy(seed);assert.throws(()=>validateLinks([...rows,rows[0]]));assert.throws(()=>validateLinks(rows.filter(r=>r.id!=='E1')),/REFERENCE/);
});

test('version lineage is explicit, not an overwrite or a change of scale in an old observation',()=>{
 const rows=seedFromLegacy(seed),axis=rows.find(r=>r.kind==='axis');
 const next=cleanRecord({id:'A2',kind:'axis',data:{...axis.data,version:2,supersedes:'A1'}});
 assert.doesNotThrow(()=>validateLinks([...rows,next]));
 assert.throws(()=>validateLinks([...rows,{...next,data:{...next.data,version:3}}]),/AXIS_VERSION/);
 assert.throws(()=>validateLinks([...rows,{...next,data:{...next.data,axisKey:'different'}}]),/AXIS_VERSION/);
});
test('store migration, retries, conflicting writes and shared authorization operate on actual store logic using transactional synthetic DB',async()=>{
 const {createHash}=require('node:crypto');
 const documents=new Map([['contexts/life-direction-model',{title:'Synthetic',summary:'Synthetic',purpose:'Synthetic',decisions:'Synthetic',currentState:JSON.stringify(seed),nextActions:'Synthetic',revision:3}]]);
 const copy=v=>v===undefined?undefined:JSON.parse(JSON.stringify(v));
 const snap=(key,value)=>({id:key.split('/').pop(),ref:{key},exists:value!==undefined,data:()=>copy(value)});
 const query=(name,filters=[],cap=10000,order=null,direction='asc',cursor=undefined)=>({name,filters,cap,order,direction,cursor,
  where(k,op,v){assert.equal(op,'==');return query(name,[...filters,[k,v]],cap,order,direction,cursor)},
  limit(n){return query(name,filters,n,order,direction,cursor)},orderBy(k,dir='asc'){return query(name,filters,cap,k,dir,cursor)},startAfter(v){return query(name,filters,cap,order,direction,v)},
  doc(id){return {key:name+'/'+id,get:async()=>snap(name+'/'+id,documents.get(name+'/'+id)),set:async(v)=>documents.set(name+'/'+id,copy(v))}},
  get:async()=>read(query(name,filters,cap,order,direction,cursor),documents)});
 const read=(ref,map)=>{if(ref.key)return snap(ref.key,map.get(ref.key));let rows=[...map.entries()].filter(([k,v])=>k.startsWith(ref.name+'/')&&ref.filters.every(([f,x])=>v[f]===x));if(ref.order)rows.sort((a,b)=>{const x=a[1][ref.order],y=b[1][ref.order];return (x<y?-1:x>y?1:0)*(ref.direction==='desc'?-1:1)});if(ref.cursor!==undefined)rows=rows.filter(([,v])=>ref.direction==='desc'?v[ref.order]<ref.cursor:v[ref.order]>ref.cursor);return {docs:rows.slice(0,ref.cap).map(([k,v])=>snap(k,v))}};
 let tail=Promise.resolve(),fail=false;
 const database={collection:query,runTransaction(fn){const run=tail.then(async()=>{const staged=new Map([...documents].map(([k,v])=>[k,copy(v)]));const tx={get:async r=>read(r,staged),set:(r,v)=>staged.set(r.key,copy(v)),delete:r=>staged.delete(r.key),update:(r,v)=>{if(!staged.has(r.key))throw Error('missing');staged.set(r.key,{...staged.get(r.key),...copy(v)})}};const out=await fn(tx);if(fail)throw Error('injected transaction failure');documents.clear();for(const x of staged)documents.set(...x);return out});tail=run.catch(()=>{});return run;}};
 const dbPath=require.resolve('../functions/documentDb'),ownerPath=require.resolve('../functions/xResearchMcp'),storePath=require.resolve('../functions/selfModelStore');const oldDb=require.cache[dbPath],oldOwner=require.cache[ownerPath],oldStore=require.cache[storePath];
 require.cache[dbPath]={id:dbPath,filename:dbPath,loaded:true,exports:{getDocumentDb:()=>database,backend:()=> 'turso',FieldValue:{serverTimestamp:()=>new Date().toISOString()}}};
 require.cache[ownerPath]={id:ownerPath,filename:ownerPath,loaded:true,exports:{resolveOwnerUid:async()=> 'owner'}};
 delete require.cache[storePath];
 try{
  const store=require(storePath),uid=await store.webOwner({}, {uid:'owner'});
  await assert.rejects(()=>store.webOwner({}, {uid:'other'}),/FORBIDDEN/);
  await assert.rejects(()=>store.mcpOwner({},null),/FORBIDDEN/);
  await assert.rejects(()=>store.mcpOwner({}, {kind:'refresh',clientId:'other'}),/FORBIDDEN/);
  await assert.rejects(()=>store.mcpOwner({}, {kind:'access'}),/FORBIDDEN/);
  const client={kind:'access',clientId:'test-client'};
  assert.equal(await store.mcpOwner({},client),uid);
  assert.equal(await store.mcpOwner({},{kind:'access-key',clientId:'direct'}),uid);
  assert.equal(store.pairing,undefined);assert.equal(store.setGrant,undefined);
  const {TOOLS}=require('../functions/selfModelToolSchemas');assert.ok(!TOOLS.some(t=>t.name==='self_model_client_fingerprint'));

  const migration=await store.initializeVerified(uid);assert.equal(migration.verified,true);assert.equal(migration.count,8);assert.equal((await store.initializeVerified(uid)).verified,true);assert.equal((await store.migrate(uid)).reused,true);
  assert.equal(documents.get('contexts/life-direction-model').revision,4);
  const embeddingHelper=require('../functions/selfModelEmbedding');
  const initialInput=await store.embeddingInput(uid);
  assert.equal(initialInput.source.revision,1);assert.equal(initialInput.source.records.length,8);assert.equal(new Set(initialInput.source.preparedChunks.map(x=>x.recordId)).size,8);
  assert.equal(initialInput.prior,null);
  assert.equal((await store.getEmbeddingIndex(uid)).status,'missing');
  const buffer=Buffer.alloc(3072);buffer.writeFloatLE(1,0);
  const derived={schemaVersion:2,embedding:embeddingHelper.MODEL,sourceRevision:1,canaries:embeddingHelper.CANARIES.map(()=>buffer.toString('base64')),rows:embeddingHelper.chunks(initialInput.source.records).map(x=>({...x,vector:buffer.toString('base64'),x:0,y:0}))};
  await assert.rejects(()=>store.saveEmbeddingIndex(uid,{...derived,rows:[{...derived.rows[0],sha256:'bad'}]}),/EMBEDDING_INVALID/);
  await assert.rejects(()=>store.saveEmbeddingIndex(uid,{...derived,rows:[{...derived.rows[0],vector:Buffer.alloc(3072).toString('base64')}]}),/EMBEDDING_INVALID/);
  await assert.rejects(()=>store.saveEmbeddingIndex('other',derived),/NOT_INITIALIZED/);
  const uploadId='a'.repeat(32);const header=await store.beginEmbeddingUpload(uid,{uploadId,sourceRevision:1,schemaVersion:2,embedding:derived.embedding,canaries:derived.canaries,rowCount:derived.rows.length});assert.equal(header.batchSize,16);
  await assert.rejects(()=>store.finalizeEmbeddingUpload(uid,{uploadId}),/UPLOAD_INCOMPLETE/);
  assert.equal((await store.getEmbeddingIndex(uid)).status,'missing');
  await assert.rejects(()=>store.uploadEmbeddingBatch(uid,{uploadId,ordinal:0,rows:derived.rows.map((x,i)=>i===0?{...x,sha256:'bad'}:x)}),/EMBEDDING_INVALID/);
  await store.uploadEmbeddingBatch(uid,{uploadId,ordinal:0,rows:derived.rows});
  assert.equal((await store.getEmbeddingIndex(uid)).status,'missing');
  assert.equal((await store.finalizeEmbeddingUpload(uid,{uploadId})).recordCount,8);assert.ok(![...documents.keys()].some(k=>k.startsWith('selfModelEmbeddingStaging/')));assert.ok([...documents.keys()].some(k=>k.startsWith('selfModelEmbeddingShards/')));
  const readback=await store.getEmbeddingIndex(uid);assert.equal(readback.status,'ready');assert.deepEqual(readback.index,derived);assert.equal(Object.keys(readback.texts).length,derived.rows.length);
  assert.equal((await store.embeddingInput(uid)).prior.rows[0].vector[0],1);
  assert.equal((await store.get(uid)).revision,1);assert.equal((await store.get(uid)).recordCount,8);
  const first=await store.get(uid,{limit:3});assert.equal(first.items.length,3);assert.ok(first.nextCursor);
  const second=await store.get(uid,{limit:100,cursor:first.nextCursor});assert.equal(second.items.length,5);
  assert.equal((await store.get('other')).initialized,false);
  const make=(id,key,expectedRevision=1)=>({expectedRevision,idempotencyKey:key,reason:'synthetic addition',operations:[{op:'upsert',record:{id,kind:'unknown',data:{question:'A new question',status:'open'}}}]});
  const a=make('unknown-a','test-key-a'),b=make('unknown-b','test-key-b');
  const results=await Promise.allSettled([store.revise(uid,a),store.revise(uid,b)]);
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.match(results.find(x=>x.status==='rejected').reason.message,/REVISION_CONFLICT/);
  assert.equal((await store.revise(uid,a)).reused,true);
  await assert.rejects(()=>store.revise(uid,{...a,reason:'different'}),/IDEMPOTENCY_CONFLICT/);
  assert.equal((await store.getEmbeddingIndex(uid)).status,'stale');
  await assert.rejects(()=>store.saveEmbeddingIndex(uid,derived),/REVISION_CONFLICT/);
  fail=true;await assert.rejects(()=>store.revise(uid,make('unknown-c','test-key-c',2)),/injected/);fail=false;
  assert.equal((await store.get(uid)).recordCount,9);assert.equal((await store.history(uid)).items.length,2);
  const exported=await store.exportModel(uid);assert.equal(exported.records.length,9);assert.equal(exported.events.length,2);assert.ok(!Object.hasOwn(exported.events[0],'ownerId'));
  const vector=await store.vector(uid);assert.deepEqual(vector.projections.position.values,[null]);assert.deepEqual(vector.projections.position.mask,[false]);
  await assert.rejects(()=>store.removeRecords(uid,{ids:['E1'],expectedRevision:2,reason:'remove',idempotencyKey:'remove-bad'}),/REFERENCE/);
  const removed=await store.removeRecords(uid,{ids:['unknown-a'],expectedRevision:2,reason:'remove synthetic',idempotencyKey:'remove-good'});assert.equal(removed.recordCount,8);assert.equal(removed.historyRetained,true);assert.equal((await store.getEmbeddingIndex(uid)).status,'missing');assert.equal((await store.embeddingInput(uid)).prior,null);assert.ok(![...documents.keys()].some(k=>k.startsWith('selfModelEmbeddingShards/')));
  await assert.rejects(()=>store.erase(uid,{expectedRevision:3,confirmation:'wrong'}),/INVALID/);
  documents.set('selfModelGrants/retired',{modelId:createHash('sha256').update(JSON.stringify(uid)).digest('hex'),ownerId:uid,active:false});
  const erased=await store.erase(uid,{expectedRevision:3,confirmation:'ERASE SELF MODEL'});assert.equal(erased.erased,true);assert.ok([...documents.keys()].every(k=>k==='contexts/life-direction-model'));assert.equal((await store.get(uid)).migrationAvailable,false);await assert.rejects(()=>store.migrate(uid),/SOURCE_ERASED/);
  assert.equal((await store.createEmpty(uid,{confirm:true})).recordCount,0);
 }finally{for(const [p,old] of [[dbPath,oldDb],[ownerPath,oldOwner],[storePath,oldStore]])if(old)require.cache[p]=old;else delete require.cache[p];}
});

test('release proof is limited to a fresh exact fixed-action request and does not accept owner selection',()=>{
 const {makeProof,verifyProof}=require('../functions/selfModelRelease');
 const now=1700000000000,key='synthetic-test-signing-key-01234567890123456789';
 const env=n=>n==='AGENT_IDEAS_MCP_SIGNING_KEY'?key:'';
 const proof=makeProof(env,now);assert.equal(verifyProof(proof,env,now),true);
 assert.equal(verifyProof(proof,env,now+120001),false);
 assert.equal(verifyProof({...proof,ownerId:'other'},env,now),false);
 assert.equal(verifyProof({...proof,timestamp:String(now+1)},env,now),false);
 assert.equal(verifyProof(proof,()=> 'different-synthetic-signing-key-0123456789',now),false);
 assert.equal(verifyProof(proof,()=>'',now),false);
});


test('signed transfer is action and body bound',()=>{
 const {makeProof,verifyProof}=require('../functions/selfModelEmbeddingRelease');
 const now=1700000000000,env=n=>n==='AGENT_IDEAS_MCP_SIGNING_KEY'?'synthetic-embedding-signing-key-0123456789':undefined;
 const p=makeProof(env,'batch','{}',now),ts=p['x-worldview-timestamp'],sig=p['x-worldview-signature'];
 assert.equal(verifyProof(env,'batch','{}',ts,sig,now),true);
 assert.equal(verifyProof(env,'input','{}',ts,sig,now),false);
 assert.equal(verifyProof(env,'batch','{} ',ts,sig,now),false);
 assert.equal(verifyProof(env,'batch','{}',ts,sig,now+120001),false);
});
test('Cloudflare is query-only and cross-runtime compatibility fails closed',async()=>{
 const cloud=require('../functions/selfModelCloudEmbedding'),helper=require('../functions/selfModelEmbedding');
 const read=n=>({WORLDVIEW_CF_ACCOUNT_ID:'a'.repeat(32),WORLDVIEW_CF_AI_TOKEN:'synthetic-token',WORLDVIEW_CF_FREE_ONLY:'confirmed-free'})[n];let calls=0;
 const unit=Array(768).fill(0);unit[0]=1;
 const fetcher=async(url,opts)=>{calls++;assert.match(url,/embeddinggemma-2$/);const b=JSON.parse(opts.body);assert.ok(b.input.every(t=>t.startsWith('task: search result | query: ')));return {ok:true,json:async()=>({success:true,result:{model:'@cf/google/embeddinggemma-2',data:b.input.map((_,index)=>({index,embedding:unit}))}})};};
 await assert.rejects(()=>cloud.embed(['source'],'document',{read,fetcher}),/QUERY_ONLY/);assert.equal(calls,0);
 await assert.rejects(()=>cloud.embed(['test'],'query',{read:()=>'',fetcher}),/SETUP_REQUIRED/);assert.equal(calls,0);
 const canaries=helper.CANARIES.map(()=>cloud.encode(unit));
 assert.deepEqual(await cloud.compatibleQuery('test',{canaries},{read,fetcher}),unit);
 const other=Array(768).fill(0);other[1]=1;
 await assert.rejects(()=>cloud.compatibleQuery('test',{canaries:helper.CANARIES.map(()=>cloud.encode(other))},{read,fetcher}),/INCOMPATIBLE/);
 await assert.rejects(()=>cloud.embed(['test'],'query',{read,fetcher:async()=>({ok:false,status:429})}),/FREE_LIMIT/);
});

test('generation context preserves evidence and tension under a hard character budget, skips superseded and oversized source without truncation',()=>{
 const {compose}=require('../functions/selfModelContext');
 const records=[
 {id:'a',kind:'axis',data:{core:true,label:'recognition',evidence:['e']}},
 {id:'e',kind:'evidence',data:{evidenceKind:'explicit',statement:'actual evidence',verbatim:true}},
 {id:'t',kind:'tension',data:{axes:['a'],question:'counterpoint',status:'open'}},
 {id:'o',kind:'observation',data:{axisId:'a',value:0,valueState:'known',supersedes:'old'}},
 {id:'old',kind:'observation',data:{axisId:'a',value:1}},
 {id:'long',kind:'evidence',data:{evidenceKind:'explicit',statement:'原'.repeat(3000),verbatim:true}},
 {id:'unrelated',kind:'axis',data:{core:true,label:'unrelated'}}];
 const ranked=[{record:records[0],score:.8},{record:records[5],score:.7},{record:records[4],score:.65}];
 const r=compose(records,ranked,{budgetChars:1500,purpose:'creative'});
 assert.ok(r.contextChars<=1500);assert.equal(r.records.find(x=>x.id==='e').data.statement,'actual evidence');assert.equal(r.records.find(x=>x.id==='e').originalTextVerified,true);
 assert.ok(r.records.some(x=>x.id==='t'));assert.ok(r.records.some(x=>x.id==='o'&&x.data.value===0));assert.ok(!r.records.some(x=>['old','long','unrelated'].includes(x.id)));assert.ok(r.omittedForBudget.includes('long'));
 const empty=compose(records,[],{budgetChars:1500});assert.equal(empty.records.length,0);
});
test('context uses one search and refuses a changing source revision',async()=>{
 const {context}=require('../functions/selfModelContext');let calls=0;
 const row={id:'a',kind:'axis',data:{label:'a'}};
 const search=async()=>{calls++;return {mode:'semantic',reason:null,sourceRevision:2,matches:[{record:row,score:.9}]};};
 const store={get:async()=>({revision:2,items:[row]})};const r=await context('owner',{query:'public topic'},{store,search});assert.equal(calls,1);assert.equal(r.records[0].id,'a');
 await assert.rejects(()=>context('owner',{query:'public topic'},{store:{get:async()=>({revision:3,items:[row]})},search}),/REVISION_CONFLICT/);
});

test('creative context does not propagate a broad exploration record into unrelated axes',()=>{
 const {compose}=require('../functions/selfModelContext');
 const records=[{id:'explore',kind:'exploration',data:{question:'broad plan',evidenceRefs:['unrelated']}},{id:'unrelated',kind:'evidence',data:{evidenceKind:'explicit',statement:'unrelated'}},{id:'target',kind:'axis',data:{label:'target'}}];
 const out=compose(records,[{record:records[0],score:.99},{record:records[2],score:.6}],{purpose:'creative',budgetChars:1500});
 assert.deepEqual(out.records.map(r=>r.id),['target']);
});

test('creative reference context preserves full rated texts and user verdicts, never promotes an unrated draft',async()=>{
 const {creativeReferences}=require('../functions/selfModelContext');
 const cases=[{id:'p',body:'合格本文\n  空白も保持。',verdict:'pass',userWords:'いい',relevance:1},{id:'f',body:'不採用の本文。',verdict:'fail',userWords:'ボツ',relevance:0},{id:'u',body:'未評価',verdict:null},{id:'long',body:'長'.repeat(1000),verdict:'pass'}];
 let called=0;const result=await creativeReferences('owner',{topic:'日常',budgetChars:800},{casebook:async args=>{called++;assert.equal(args.baseId,'viral-post-method-discovery');assert.equal(args.textOnly,true);return {baseId:args.baseId,releasedVersion:85,cases,retrieval:{mode:'task_conditioned_lexical_and_hypothesis'}};}});
 assert.equal(called,1);assert.equal(result.contextChars<=800,true);assert.deepEqual(result.records.map(x=>x.id),['p','f']);assert.equal(result.records[0].body,cases[0].body);assert.equal(result.records[1].userWords,'ボツ');assert.equal(result.records[1].relevance,0);assert.ok(result.omittedForBudget.includes('long'));
});

test('research discovery deduplicates exact public candidates, ranks relevance first and avoids repeated topics',async()=>{
 const {discover,validate}=require('../functions/researchVectorDiscovery');
 const q={query:'public objective',limit:3,candidates:[{id:'a',url:'https://example.com/a',summary:'a'},{id:'a2',url:'https://example.com/a#section',summary:'a again'},{id:'b',url:'https://example.com/b',summary:'b'},{id:'c',url:'https://example.com/c',summary:'c'},{id:'d',url:'https://example.com/d',summary:'d'}]};
 const v=(a,b,c)=>{const x=Array(768).fill(0);x[0]=a;x[1]=b;x[2]=c;return x;};
 let calls=0;
 const out=await discover('owner',q,{history:async()=>({status:'ready',rows:[v(0,1,0)],indexedCount:1,canaries:[]}),embed:async input=>{calls++;assert.deepEqual(input,['public objective','a','b','c','d']);return [v(1,0,0),v(.8,.6,0),v(.79,.613,0),v(.75,0,.661),v(0,1,0)];}});
 assert.equal(calls,1);assert.deepEqual(out.duplicates,['a2']);assert.deepEqual(out.selected.map(x=>x.id),['a','c','b']);assert.ok(out.excludedBelowRelevance.includes('d'));assert.ok(!('v' in out.selected[0]));assert.equal(out.worldview.status,'not_requested');
 assert.throws(()=>validate({...q,candidates:[...q.candidates,{id:'a',url:'https://example.com/other',summary:'x'}]}));
});
test('research discovery reports missing snapshot and provider failure without invented scores',async()=>{
 const {discover}=require('../functions/researchVectorDiscovery');
 const args={query:'public task',candidates:[{id:'a',url:'https://example.com/a',summary:'a'},{id:'b',url:'https://example.com/b',summary:'b'}]};
 const missing=await discover('owner',args,{history:async()=>({status:'missing'}),embed:async()=>{throw Error('must not call');}});
 assert.equal(missing.mode,'unavailable');
 const failure=await discover('owner',args,{history:async()=>({status:'ready',rows:[],canaries:[]}),embed:async()=>{throw Error('SELF_MODEL_EMBEDDING_FREE_LIMIT');}});
 assert.equal(failure.reason,'SELF_MODEL_EMBEDDING_FREE_LIMIT');assert.equal(failure.selected,undefined);
});

test('creative budget reserves contrasting verdicts even when the first example would crowd them out',()=>{
 const {composeCreativeCases}=require('../functions/selfModelContext');
 const cases=[{id:'long',body:'長'.repeat(690),verdict:'pass',userWords:'いい'},{id:'neg',body:'失'.repeat(170),verdict:'fail',userWords:'ボツ'},{id:'short',body:'短い合格\n 原文保持',verdict:'pass',userWords:'合格'}];
 const out=composeCreativeCases({cases},800);
 assert.deepEqual(out.records.map(x=>x.id),['neg','short']);assert.equal(out.records[1].body,cases[2].body);
 assert.equal(out.coverage.contrastStatus,'complete');assert.ok(out.contextChars<=800);assert.deepEqual(out.omittedForBudget,['long']);
 assert.equal(composeCreativeCases({cases:[cases[0],{...cases[1],body:'失'.repeat(650)}]},800).coverage.contrastStatus,'budget_insufficient');
 assert.equal(composeCreativeCases({cases:[cases[0]]},800).coverage.contrastStatus,'source_incomplete');
});
test('style context falls back if its anchor cannot fit with a contrast',async()=>{
 const {creativeReferences}=require('../functions/selfModelContext');
 const anchor={id:'T-1',body:'長'.repeat(690),verdict:'pass'},neg={id:'T-2',body:'失'.repeat(170),verdict:'fail'},pos={id:'T-3',body:'合格',verdict:'pass'};
 const out=await creativeReferences('owner',{topic:'日常',referenceMode:'style',styleAnchorId:'T-1',budgetChars:800},{casebook:async()=>({cases:[pos,neg],retrieval:{mode:'lexical'}}),styleContrast:async()=>({mode:'mstyle_seed_neighbors',anchorId:'T-1',cases:[anchor,neg,pos]})});
 assert.equal(out.styleFallbackReason,'BUDGET_CONTRAST_INCOMPLETE');assert.equal(out.retrievalMode,'lexical');assert.equal(out.coverage.contrastStatus,'complete');assert.equal(out.style,undefined);
});
