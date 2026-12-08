'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {digestEntry,retire,validate,replacement}=require('./retire-guide-v88-backups');
function fixture(part){
 const data={kind:'experience',title:`Agent Guide v88 原文バックアップ ${part}/2（再構成前）`,observation:'private original '.repeat(part+5),inference:'restore only',counterexamples:'',application:'restore pair',validation:'old version',domains:['guide-rollback'],sourceUrls:[],materialIds:[],legacyEventIds:[],status:'candidate',space:'agent-memory',createdAt:'2026-12-01T00:00:00Z',extra:'keep'};
 return {data,target:{id:digestEntry(data),part,chars:data.observation.length}};
}
function mock(values){
 const rows=new Map(values.map(x=>[x.target.id,structuredClone(x.data)]));
 return {rows,collection:name=>{assert.equal(name,'agentMemories');return {doc:id=>({id})}},async runTransaction(fn){
  const writes=[];
  let reading=false;
  const tx={get:async r=>{if(reading)throw Error('Concurrent requests on a transaction stream');reading=true;try{await Promise.resolve();return {exists:rows.has(r.id),data:()=>structuredClone(rows.get(r.id))};}finally{reading=false;}},update:(r,p)=>writes.push([r.id,p])};
  const result=await fn(tx);
  for(const [id,p] of writes)rows.set(id,{...rows.get(id),...p});
  return result;
 }};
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
