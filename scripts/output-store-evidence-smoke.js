'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const rows = new Map();
let seq = 0, reads = 0;
const clone = x => x === undefined ? undefined : JSON.parse(JSON.stringify(x));
function snap(key, id) {
  return { id, exists: rows.has(key), data: () => clone(rows.get(key)) };
}
const db = {
  collection(name) {
    return {
      doc(id = 'generated-' + (++seq)) {
        const key = name + '/' + id;
        return { id, key, get: async () => snap(key, id) };
      },
      orderBy(field, direction) {
        assert.equal(field, 'updatedAt'); assert.equal(direction, 'desc');
        return { limit(n) { return { async get() {
          reads++;
          const docs = [...rows.keys()].filter(k => k.startsWith(name + '/'))
            .sort((a,b) => String(rows.get(b).updatedAt).localeCompare(String(rows.get(a).updatedAt)))
            .slice(0,n).map(k => snap(k,k.slice(name.length+1)));
          return { docs, size: docs.length };
        }}; }};
      }
    };
  },
  async runTransaction(fn) {
    const writes = [];
    await fn({
      get: ref => ref.get(),
      set: (ref, value) => writes.push([ref.key, clone(value)]),
      update: (ref, value) => writes.push([ref.key, {...rows.get(ref.key), ...clone(value)}])
    });
    for (const [key,value] of writes) rows.set(key,value);
  }
};
const dbPath = require.resolve('../functions/documentDb');
require.cache[dbPath] = {id:dbPath,filename:dbPath,loaded:true,exports:{
  getDocumentDb:()=>db,FieldValue:{serverTimestamp:()=> '2026-12-10T00:00:00Z'}
}};
const store = require('../functions/outputStore');
function seed() {
  rows.clear(); seq=0; reads=0;
  rows.set('outputs/o',{title:'old song',type:'song',currentVersion:2,ratingCount:0,ratingTotal:0,updatedAt:'2026-01-01'});
  rows.set('output_versions/o__v000001',{outputId:'o',versionNumber:1,content:'old lyric'});
  rows.set('output_versions/o__v000002',{outputId:'o',versionNumber:2,content:'new lyric'});
  rows.set('output_versions/other__v000001',{outputId:'other',versionNumber:1});
}
const input = {id:'o',versionId:'o__v000002',score:2,verdict:'reject',confirm:true};
test('mismatched version number fails atomically; no feedback or aggregate changes', async()=>{
  seed();const before=clone([...rows]);
  await assert.rejects(store.addFeedback({...input,versionNumber:1}),/versionNumber does not match versionId/);
  assert.deepEqual([...rows],before);
});
test('omitted number derives from exact version; legitimate older-version review stays older',async()=>{
  seed();
  const a=await store.addFeedback(input);
  assert.equal(a.feedback.versionNumber,2);
  assert.equal(a.feedback.versionId,input.versionId);
  const b=await store.addFeedback({...input,versionId:'o__v000001',versionNumber:1,score:4});
  assert.equal(b.feedback.versionNumber,1);
  assert.equal(b.item.ratingCount,2);
  assert.equal(b.item.ratingAverage,3);
  assert.equal(b.item.currentVersion,2);
});
test('wrong output or malformed stored version is rejected without writes',async()=>{
  seed();let before=clone([...rows]);
  await assert.rejects(store.addFeedback({...input,versionId:'other__v000001'}),/Version not found for output/);
  assert.deepEqual([...rows],before);
  rows.set('output_versions/o__v000002',{outputId:'o',versionNumber:null});
  before=clone([...rows]);
  await assert.rejects(store.addFeedback(input),/invalid versionNumber/);
  assert.deepEqual([...rows],before);
});
test('bounded zero is incomplete; expanded catalogue scan finds older output using one read each',async()=>{
  seed();
  rows.set('outputs/new',{title:'new song',type:'song',updatedAt:'2026-02-01'});
  const a=await store.list({query:'old song',limit:1,scanLimit:1});
  assert.equal(a.count,0);assert.equal(a.mayBeIncomplete,true);assert.equal(a.scanned,1);assert.equal(reads,1);
  const b=await store.list({query:'old song',limit:1,scanLimit:3});
  assert.equal(b.items[0].id,'o');assert.equal(b.mayBeIncomplete,false);assert.equal(reads,2);
  assert.equal(b.searchScope,'catalogue_metadata');
  const c=await store.list({query:'song',limit:1,scanLimit:3});
  assert.equal(c.count,1);assert.equal(c.mayBeIncomplete,true);assert.equal(reads,3);
  const d=await store.list({query:'new lyric',limit:3,scanLimit:3});
  assert.equal(d.count,0);assert.equal(d.mayBeIncomplete,false);assert.equal(d.searchScope,'catalogue_metadata');
});
