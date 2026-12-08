'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {digestEntry,retire,validate,replacement}=require('../functions/guideV88Archive');
function fixture(part){
 const data={kind:'experience',title:`Agent Guide v88 原文バックアップ ${part}/2（再構成前）`,observation:'private original '.repeat(part+5),inference:'restore only',counterexamples:'',application:'restore pair',validation:'old version',domains:['guide-rollback'],sourceUrls:[],materialIds:[],legacyEventIds:[],status:'candidate',space:'agent-memory',createdAt:'2026-12-01T00:00:00Z',extra:'keep'};
 return {data,target:{id:digestEntry(data),part,chars:data.observation.length}};
}
// Real SQLite semantics, not a mocked transaction. Simulate a concurrent
// mutation immediately before the compare-and-swap statement.
function mock(values){
 const {DatabaseSync}=require('node:sqlite');
 const sqlite=new DatabaseSync(':memory:');
 sqlite.exec('CREATE TABLE portal_documents(collection_path TEXT,document_id TEXT,data_json TEXT,created_at TEXT,updated_at TEXT,PRIMARY KEY(collection_path,document_id))');
 const insert=sqlite.prepare('INSERT INTO portal_documents VALUES(?,?,?,?,?)');
 for(const x of values)insert.run('agentMemories',x.target.id,JSON.stringify(x.data),'original','original');
 // Same ID in another collection must not be altered.
 if(values.length)insert.run('other',values[0].target.id,JSON.stringify(values[0].data),'original','original');
 const db={sqlite,beforeWrite:null,rows:{get(id){const r=sqlite.prepare("SELECT data_json FROM portal_documents WHERE collection_path='agentMemories' AND document_id=?").get(id);return r?JSON.parse(r.data_json):undefined;}},
 async all(sql,...args){if(sql.startsWith('WITH matched')&&this.beforeWrite)this.beforeWrite();return sqlite.prepare(sql).all(...args);}};
 return db;
}
test('verified two-part archival compacts original observations, preserves ID/time/metadata, and is idempotent',async()=>{
 const fixtures=[fixture(1),fixture(2)],db=mock(fixtures),targets=fixtures.map(x=>x.target);
 const before=fixtures.reduce((n,x)=>n+x.data.observation.length,0);
 const result=await retire(db,targets);
 assert.equal(result.changed,2);
 let after=0;for(const x of fixtures){
  const row=db.rows.get(x.target.id);assert.equal(row.status,'archived');assert.equal(row.createdAt,x.data.createdAt);
  assert.equal(row.extra,'keep');assert.notEqual(row.observation,x.data.observation);
  assert.deepEqual(row.archiveRef,replacement(x.target).archiveRef);assert.equal(validate(row,x.target),null);after+=row.observation.length;
 }
 assert.equal(result.removedObservationChars,before-after);
 assert.deepEqual(await retire(db,targets),{changed:0,removedObservationChars:0});
});
test('wrong hash, missing part, wrong status/domain and forged archive pointer fail closed before any update',async()=>{
 for(const mutate of [
  x=>{x.data.observation+='!';},x=>{x.data.inference+='!';},
  x=>{x.data.status='accepted';},x=>{x.data.domains=['ordinary-research'];},
  x=>{x.data={...x.data,...replacement(x.target),archiveRef:{sourceId:'wrong'}};}
 ]){
  const a=fixture(1),b=fixture(2);mutate(b);const db=mock([a,b]);
  await assert.rejects(()=>retire(db,[a.target,b.target]));
  assert.deepEqual(db.rows.get(a.target.id),a.data);
 }
 const a=fixture(1),b=fixture(2),db=mock([a]);await assert.rejects(()=>retire(db,[a.target,b.target]));assert.deepEqual(db.rows.get(a.target.id),a.data);
});

test('atomic CAS refuses a concurrent change to either part and leaves the other untouched',async()=>{
 for(const changedIndex of [0,1]){
  const a=fixture(1),b=fixture(2),fixtures=[a,b],db=mock(fixtures),t=fixtures[changedIndex],other=fixtures[1-changedIndex];
  db.beforeWrite=()=>db.sqlite.prepare("UPDATE portal_documents SET data_json=? WHERE collection_path='agentMemories' AND document_id=?").run(JSON.stringify({...t.data,extra:'concurrent'}),t.target.id);
  await assert.rejects(()=>retire(db,[a.target,b.target]),/ARCHIVE_CONCURRENT_CHANGE/);
  assert.deepEqual(db.rows.get(other.target.id),other.data);
  assert.equal(db.rows.get(t.target.id).extra,'concurrent');
  assert.equal(db.rows.get(t.target.id).status,'candidate');
  assert.deepEqual(JSON.parse(db.sqlite.prepare("SELECT data_json FROM portal_documents WHERE collection_path='other'").get().data_json),a.data);
 }
});
test('a same-ID row in another collection remains unchanged on successful archival',async()=>{
 const a=fixture(1),b=fixture(2),db=mock([a,b]);await retire(db,[a.target,b.target]);
 assert.deepEqual(JSON.parse(db.sqlite.prepare("SELECT data_json FROM portal_documents WHERE collection_path='other'").get().data_json),a.data);
 assert.equal(db.sqlite.prepare("SELECT created_at FROM portal_documents WHERE collection_path='agentMemories' AND document_id=?").get(a.target.id).created_at,'original');
});

test('archive proof is exact-body, dedicated-purpose, expiring and rejects missing configuration',()=>{
 const {makeProof,verifyProof,BODY}=require('../functions/guideV88Archive');
 const config={AGENT_IDEAS_MCP_SIGNING_KEY:'test-secret-only-at-least-thirty-two-characters',AGENT_IDEAS_MCP_ACCESS_KEY_HASH:'a'.repeat(64)};
 const env=k=>config[k],t=Date.UTC(2026,11,9);
 const p=makeProof(env,t),ts=p['x-guide-archive-time'],sig=p['x-guide-archive-signature'];
 assert.equal(verifyProof(env,BODY,ts,sig,t),true);
 for(const body of ['{}','{"confirm":false}','{"confirm":true,"id":"other"}'])assert.equal(verifyProof(env,body,ts,sig,t),false);
 assert.equal(verifyProof(env,BODY,ts,sig,t+120001),false);
 assert.equal(verifyProof(env,BODY,ts,'0'.repeat(64),t),false);
 assert.equal(verifyProof(()=>undefined,BODY,ts,sig,t),false);
 const vector=require('../functions/knowledgeVectorRelease').makeProof(env,'knowledge-status','{}',t);
 assert.equal(verifyProof(env,BODY,vector['x-knowledge-time'],vector['x-knowledge-signature'],t),false);
});
