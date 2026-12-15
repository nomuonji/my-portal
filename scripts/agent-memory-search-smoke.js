'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Module=require('node:module');
let docs=[],reads=0,calls=0;
const snap=v=>({id:v?.id,exists:!!v,data:()=>v});
const make=(offset=0,max=Infinity)=>({
 orderBy:()=>make(offset,max),
 startAfter:(time,id)=>{assert.equal(docs.find(x=>x.id===id).createdAt,time);return make(docs.findIndex(x=>x.id===id)+1,max);},
 limit:n=>make(offset,n),
 get:async()=>{const out=docs.slice(offset,offset+max);reads+=out.length;calls++;return {docs:out.map(snap)};},
 doc:id=>({get:async()=>snap(docs.find(x=>x.id===id))})
});
const old=Module._load;let list;
try{
 Module._load=function(name,parent,isMain){
   if(name==='./documentDb'&&parent.filename.endsWith('agentMemoryStore.js'))return {getDocumentDb:()=>({collection:()=>make()}),FieldPath:{documentId:()=> '__name__'}};
   return old.call(this,name,parent,isMain);
 };
 list=require('../functions/agentMemoryStore').list;
}finally{Module._load=old;}
const rows=Array.from({length:1205},(_,i)=>({id:(1205-i).toString(16).padStart(64,'0'),createdAt:'2026-12-01T00:00:00Z',title:i===650?'特別な証拠':i%13===0?'target':'other',domains:i%2===0?['even']:['odd'],sourceUrls:i===650?['https://example.com/source']:[],observation:''}));
function reset(values=rows){docs=values;reads=0;calls=0;}
test('deep evidence beyond first page',async()=>{reset();const r=await list({query:'特別な証拠',limit:1});assert.equal(r.items[0].id,rows[650].id);assert.equal(calls,8);});
test('no duplicates or skipped matches with ties and small limit',async()=>{reset();const got=[];let before;do{const r=await list({query:'target',domain:'even',limit:3,before});got.push(...r.items.map(x=>x.id));before=r.nextCursor;}while(before);assert.deepEqual(got,rows.filter(x=>x.title==='target'&&x.domains.includes('even')).map(x=>x.id));});
test('scan budget returns continuation; terminal absence is explicit',async()=>{reset();const r=await list({query:'missing'});assert.equal(r.count,0);assert.equal(r.nextCursor,rows[999].id);assert.equal(reads,1000);const second=await list({query:'missing',before:r.nextCursor});assert.equal(second.nextCursor,null);});
test('unfiltered reads stay bounded',async()=>{reset();const r=await list({limit:20});assert.equal(r.count,20);assert.equal(r.nextCursor,rows[19].id);assert.equal(reads,20);assert.equal(calls,1);});
test('original source URL search works',async()=>{reset();const r=await list({query:'example.com/source',limit:1});assert.equal(r.items[0].id,rows[650].id);});
test('cursor validation',async()=>{reset();await assert.rejects(list({before:'bad'}),/Invalid cursor/);await assert.rejects(list({before:'f'.repeat(64)}),/Cursor not found/);});
test('matching first page does not read deeper to fill limit',async()=>{reset();const r=await list({query:'target',limit:20});assert.equal(r.count,2);assert.equal(reads,20);assert.equal(calls,1);});
test('limit mid-batch does not skip matches',async()=>{reset(rows.map((x,i)=>({...x,title:i>=100&&i<150?'burst':'other'})));const r=await list({query:'burst',limit:3});assert.deepEqual(r.items.map(x=>x.id),rows.slice(100,103).map(x=>x.id));assert.equal(r.nextCursor,rows[102].id);const second=await list({query:'burst',limit:3,before:r.nextCursor});assert.deepEqual(second.items.map(x=>x.id),rows.slice(103,106).map(x=>x.id));});

test('discovery matches beyond preview and respects a bounded read budget',async()=>{
 const custom=rows.map((x,i)=>({...x,observation:i===115?'前置き'.repeat(200)+'代理指標を成果と混同':'',sourceUrls:i===115?['https://example.com/evidence']:[]}));
 reset(custom);
 const recent=await list({limit:50,preview:true},{matchTerms:['代理指標']});
 assert.equal(recent.readCount,50);
 assert.ok(recent.items.every(x=>x.matchedTerms.length===0));
 const deep=await list({query:'代理指標',before:recent.nextCursor,limit:20,preview:true},{matchTerms:['代理指標','example.com/evidence'],scanBudget:200});
 assert.equal(deep.items[0].id,custom[115].id);
 assert.deepEqual(deep.items[0].matchedTerms,['代理指標','example.com/evidence']);
 assert.ok(!deep.items[0].preview.observation.includes('代理指標'));
 assert.ok(deep.readCount<=200);
 reset(custom);
 const absent=await list({query:'absent',limit:20},{matchTerms:['absent'],scanBudget:200});
 assert.equal(absent.readCount,200);assert.equal(absent.nextCursor,custom[199].id);
});

test('one multi-term discovery scan finds distinct older mechanisms past noisy matches',async()=>{
 const custom=rows.map((x,i)=>({...x,title:i>=50&&i<110?'generic':i===115?'second-mechanism':i===215?'first-mechanism':'other',status:i===115||i===215?'candidate':i===90?'rejected':'candidate',observation:i===90?'first-mechanism':''}));
 reset(custom);
 const recent=await list({limit:50,preview:true},{matchTerms:['first-mechanism','second-mechanism','generic']});
 const deep=await list({before:recent.nextCursor,limit:50,preview:true},{matchTerms:['first-mechanism','second-mechanism','generic'],scanTerms:['first-mechanism','second-mechanism'],scanBudget:200});
 assert.deepEqual(deep.items.map(x=>x.id),[custom[115].id,custom[215].id]);
 assert.equal(deep.readCount,200);
 assert.equal(deep.cursorReads,1);
 assert.equal(deep.nextCursor,custom[249].id);
 assert.equal(reads,250);
});

test('Firestore-compatible discovery excludes receipts, preserves bounded continuation and audit access',async()=>{
 const {isKnowledgeMemory}=require('../functions/memoryEligibility');
 const custom=rows.slice(0,90).map((x,i)=>({...x,kind:'experience',status:'candidate',domains:['viral-content','submarine-execution'],title:i<60?'SIWC provider receipt '+i.toString(16).padStart(12,'0'):'finding '+i}));
 reset(custom);
 // Firestore-compatible fallback filters records without changing exact-ID/audit access.
 const audit=await list({limit:20});
 assert.equal(audit.items.length,20);
 assert.ok(audit.items.every(x=>!isKnowledgeMemory(x)));
 // The non-Turso compatibility path has a fixed recent-page budget. Its
 // explicit older-evidence scan must continue without skipping eligible rows.
 const recent=await list({limit:50,preview:true},{matchTerms:['finding'],knowledgeOnly:true});
 assert.equal(recent.count,0);assert.equal(recent.readCount,50);assert.equal(recent.nextCursor,custom[49].id);
 const result=await list({limit:50,preview:true,before:recent.nextCursor},{matchTerms:['finding'],scanTerms:['finding'],knowledgeOnly:true,scanBudget:100});
 assert.deepEqual(result.items.map(x=>x.id),custom.slice(60).map(x=>x.id));
 assert.equal(result.readCount,40);assert.equal(result.nextCursor,null);
});
test('SQLite discovery predicate matches the JS eligibility contract, including legacy missing fields',()=>{
 const {DatabaseSync}=require('node:sqlite');
 const {isKnowledgeMemory,knowledgeMemorySql}=require('../functions/memoryEligibility');
 const db=new DatabaseSync(':memory:');
 try{
  db.exec('CREATE TABLE docs (id INTEGER PRIMARY KEY, data_json TEXT NOT NULL)');
  const base={kind:'experience',domains:['viral-content','submarine-execution'],status:'candidate'};
  const cases=[
    {...base,title:'SIWC provider receipt abcdef012345'},
    {...base,title:'siwc PROVIDER receipt ABCDEF012345'},
    {...base,title:'SIWC provider receipt abcdef01234z'},
    {...base,title:'SIWC provider receipt abcdef0123456'},
    {...base,title:'SIWC local text experiment: gpt-6-luna'},
    {...base,title:'SIWC local text experiment: '},
    {...base,title:'SIWC local text experiment: a\nb'},
    {...base,title:'SIWC provider receipt abcdef012345',kind:'research'},
    {...base,title:'SIWC provider receipt abcdef012345',domains:['viral-content']},
    {...base,title:'finding',status:'archived'},
    {...base,title:'finding',status:'rejected'},
    {...base,title:'finding'},
    {title:'old record'},
    {title:'SIWC provider receipt abcdef012345',kind:'experience',domains:null},
  ];
  const plan={kind:'hypothesis',domains:['viral-post','human-web-voice','execution'],status:'candidate',
    title:'Frozen experiment',observation:'実行前固定JSON='+JSON.stringify({planKey:'p',model:'m',maxOutputTokens:1024,tasks:{a:'task'},sources:{},arms:[{lane:'a'}]})};
  cases.push(plan,{...plan,domains:['viral-post','human-web-voice','selection']},
    {...plan,observation:plan.observation+'\nActual result'}, {...plan,kind:'experience'},
    {...plan,observation:'実行前固定JSON={malformed'}, {...plan,observation:'実行前固定JSON=null'},
    {...plan,observation:'Hypothesis about a real problem'}, {...plan,domains:['viral-post']},
    {...plan,observation:plan.observation.replace('"tasks":{','"tasks":null,"other":{')},
    {...plan,observation:plan.observation.replace(/}$/,',"result":"completed"}')});
  assert.equal(isKnowledgeMemory(plan),false);
  assert.equal(isKnowledgeMemory({...plan,observation:plan.observation+'\nActual result'}),true);
  const guide={kind:'experience',status:'candidate',domains:['guide-rollback'],title:'Agent Guide v88 原文バックアップ 1/2（再構成前）'};
  cases.push(guide,{...guide,title:'Agent Guide v88 原文バックアップ 2/2（再構成前）'},{...guide,domains:['self-improvement']},{...guide,title:'Guide rollback research finding'});
  assert.equal(isKnowledgeMemory(guide),false);
  assert.equal(isKnowledgeMemory({...guide,title:'Guide rollback research finding'}),true);
  const insert=db.prepare('INSERT INTO docs(id,data_json) VALUES(?,?)');
  cases.forEach((v,i)=>insert.run(i,JSON.stringify(v)));
  const expected=cases.flatMap((x,i)=>isKnowledgeMemory(x)?[i]:[]);
  const selected=db.prepare('SELECT id FROM docs WHERE '+knowledgeMemorySql+' ORDER BY id').all().map(x=>x.id);
  assert.deepEqual(selected,expected);
  // A page of 20 receipts must not hide later relevant records or consume the transfer budget.
  for(let i=100;i<200;i++)insert.run(i,JSON.stringify({...base,title:'SIWC provider receipt '+i.toString(16).padStart(12,'0')}));
  insert.run(200,JSON.stringify({...base,title:'verified research finding'}));
  assert.equal(db.prepare('SELECT id FROM docs WHERE id>=100 AND '+knowledgeMemorySql+' ORDER BY id LIMIT 1').get().id,200);
 }finally{db.close();}
});

test('production Turso query path reads only eligible documents and keeps exact-ID and audit access',async()=>{
 const {DatabaseSync}=require('node:sqlite');
 const sqlite=new DatabaseSync(':memory:');
 const prior=Object.fromEntries(['PORTAL_DB_BACKEND','TURSO_DATABASE_URL','TURSO_AUTH_TOKEN'].map(k=>[k,process.env[k]]));
 process.env.PORTAL_DB_BACKEND='turso';process.env.TURSO_DATABASE_URL='libsql://test.invalid';process.env.TURSO_AUTH_TOKEN='test-only';
 let returned=0;
 const connection={batch:async statements=>{for(const s of statements)sqlite.exec(s);},all:async(sql,...args)=>{const out=sqlite.prepare(sql).all(...args);returned+=out.length;return out;},get:async(sql,...args)=>sqlite.prepare(sql).get(...args)};
 const loader=Module._load, memoryPath=require.resolve('../functions/agentMemoryStore'), memoryModule=require.cache[memoryPath];
 try{
  Module._load=function(name,parent,isMain){if(name==='@tursodatabase/serverless')return {connect:()=>connection};return loader.call(this,name,parent,isMain);};
  delete require.cache[memoryPath];
  const real=require('../functions/agentMemoryStore');
  const {getDocumentDb}=require('../functions/documentDb');
  const db=getDocumentDb('(default)');
  await db.collection('agentMemories').limit(1).get();
  const insert=sqlite.prepare('INSERT INTO portal_documents(collection_path,document_id,data_json,created_at,updated_at) VALUES(?,?,?,?,?)');
  const date='2026-12-01T00:00:00Z';
  const id=i=>i.toString(16).padStart(64,'0');
  for(let i=1;i<=130;i++){
   const doc={kind:'experience',domains:['viral-content','submarine-execution'],status:'candidate',createdAt:date,title:i<=30?'finding '+i:'SIWC provider receipt '+i.toString(16).padStart(12,'0')};
   insert.run('agentMemories',id(i),JSON.stringify(doc),date,date);
  }
  const plan={kind:'hypothesis',domains:['viral-post','human-web-voice','selection'],status:'candidate',createdAt:date,title:'Frozen plan',observation:'実行前固定JSON='+JSON.stringify({planKey:'p',model:'m',maxOutputTokens:1024,tasks:{a:'task'},sources:{},arms:[{lane:'a'}]})};
  insert.run('agentMemories',id(131),JSON.stringify(plan),date,date);
  assert.equal((await real.get({id:id(131)})).observation,plan.observation);
  const auditPlan=await real.list({limit:1});assert.equal(auditPlan.items[0].id,id(131));
  returned=0;
  const a=await real.list({limit:20,preview:true},{matchTerms:['finding'],knowledgeOnly:true});
  assert.deepEqual(a.items.map(x=>x.id),Array.from({length:20},(_,i)=>id(30-i)));
  assert.equal(a.readCount,20);assert.equal(returned,20);
  const b=await real.list({limit:20,preview:true,before:a.nextCursor},{matchTerms:['finding'],knowledgeOnly:true});
  assert.deepEqual(b.items.map(x=>x.id),Array.from({length:10},(_,i)=>id(10-i)));
  assert.equal(b.nextCursor,null);
  const audit=await real.list({limit:1});assert.equal(audit.items[0].id,id(131));
  assert.equal((await real.get({id:id(130)})).title,'SIWC provider receipt '+(130).toString(16).padStart(12,'0'));
  assert.throws(()=>db.collection('other').knowledgeMemories(),/Invalid memory discovery collection/);
  // Archived Contexts cannot consume the 250-row current registry window.
  insert.run('portalContextAtlas','contextLegacyImport-v1',JSON.stringify({completed:true}),date,date);
  for(let i=0;i<260;i++)insert.run('contexts','a'+String(i).padStart(3,'0'),JSON.stringify({title:'retired '+i,status:'archived',domains:['old']}),date,date);
  insert.run('contexts','z-current',JSON.stringify({title:'current',status:'active',domains:['test']}),date,date);
  insert.run('contexts','z-legacy',JSON.stringify({title:'legacy missing status',domains:['test']}),date,date);
  const contexts=require('../functions/contextRegistry');
  returned=0;
  const current=await contexts.list({});
  assert.deepEqual(current.items.map(x=>x.id),['z-current','z-legacy']);assert.equal(returned,2);
  const scoped=await contexts.list({domain:'test'});assert.equal(scoped.count,2);
  const auditContexts=await contexts.list({includeArchived:true});assert.ok(auditContexts.items.some(x=>x.status==='archived'));
  assert.throws(()=>db.collection('other').currentContexts(),/Invalid context discovery collection/);
  // Index construction uses the same pre-limit filter; ordinary audit remains separate.
  const window=await require('../functions/knowledgeVectorStore').memoryWindow(db);
  assert.equal(window.window,'eligible-before-cap');assert.equal(window.scanned,30);assert.equal(window.memories.length,30);assert.equal(window.more,false);
 }finally{
  Module._load=loader;require.cache[memoryPath]=memoryModule;
  for(const [k,v] of Object.entries(prior)){if(v===undefined)delete process.env[k];else process.env[k]=v;}
  sqlite.close();
 }
});

test('legacy malformed array metadata cannot hide valid evidence or invent a domain',async()=>{
  const custom=rows.slice(0,5).map((x,i)=>({...x,title:i===4?'根拠を確認':'legacy '+i,observation:i===1?'根拠を確認':'',domains:i===0?null:i===1?'test':i===2?undefined:i===3?[null,17,'other']:['test'],sourceUrls:i===0?{}:i===1?'https://example.com/legacy':i===2?null:i===3?[null,'https://example.com/valid']:['https://example.com/current'],materialIds:i===0?true:[],legacyEventIds:i===2?{}:[]}));
  reset(custom);
  const result=await list({query:'根拠を確認',limit:5,preview:true},{matchTerms:['根拠を確認'],knowledgeOnly:true});
  assert.deepEqual(result.items.map(x=>x.id),[custom[1].id,custom[4].id]);
  assert.deepEqual(result.items[0].domains,[]);
  assert.deepEqual(result.items[0].sourceUrls,[]);
  assert.deepEqual(result.items[1].domains,['test']);
  assert.equal(result.readCount,5);
  reset(custom);
  const scoped=await list({domain:'test',limit:5});
  assert.deepEqual(scoped.items.map(x=>x.id),[custom[4].id]);
  reset(custom);
  const all=await list({limit:5});
  assert.deepEqual(all.items.map(x=>x.id),custom.map(x=>x.id));
  assert.deepEqual(all.items[3].domains,['other']);
  assert.deepEqual(all.items[3].sourceUrls,['https://example.com/valid']);
  assert.equal(custom[1].domains,'test','source document not mutated');
});
