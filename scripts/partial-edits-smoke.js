'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { applyTextEdits } = require('../functions/textEdits');

test('applyTextEdits changes exactly the named passage', () => {
  const text = 'Read the Method `abc`.\nThen write.\nThen write again.';
  assert.equal(applyTextEdits(text, [{ find: 'Method `abc`', replace: 'Chat Skill `xyz`' }], 'edits'), 'Read the Chat Skill `xyz`.\nThen write.\nThen write again.');
  assert.equal(applyTextEdits(text, [{ find: '\nThen write again.', replace: '' }], 'edits'), 'Read the Method `abc`.\nThen write.');
  assert.equal(applyTextEdits('a b', [{ find: 'a', replace: 'b' }, { find: 'b b', replace: 'c' }], 'edits'), 'c', 'edits apply in order');
});

test('applyTextEdits refuses anything ambiguous', () => {
  assert.throws(() => applyTextEdits('one two', [{ find: 'three', replace: 'x' }], 'edits'), /text not found/);
  assert.throws(() => applyTextEdits('Then write. Then write.', [{ find: 'Then write.', replace: 'x' }], 'edits'), /more than once/);
  assert.throws(() => applyTextEdits('abc', [], 'edits'), /non-empty array/);
  assert.throws(() => applyTextEdits('abc', [{ find: '', replace: 'x' }], 'edits'), /find is required/);
  assert.throws(() => applyTextEdits('abc', [{ find: 'a' }], 'edits'), /replace must be a string/);
});

test('Context save preserves omitted fields and owner conditions; explicit clears retain existing gates', async () => {
  const dbPath=require.resolve('../functions/documentDb'), registryPath=require.resolve('../functions/contextRegistry');
  const oldDb=require.cache[dbPath], oldRegistry=require.cache[registryPath];
  const original={title:'Original',summary:'Summary',purpose:'Purpose',decisions:'## 条件一覧\n- C-01｜禁止｜Do not publish',currentState:'State',nextActions:'Next',projectIds:['project'],domains:['domain'],status:'paused',revision:7,source:{kind:'chat-context'},createdAt:'2026-01-01'};
  const documents=new Map([['contexts/sample',structuredClone(original)]]);
  const ref=(collection,id)=>({id,key:collection+'/'+id,get:async()=>snapshot(collection+'/'+id)});
  const snapshot=key=>({id:key.split('/').pop(),exists:documents.has(key),data:()=>structuredClone(documents.get(key))});
  const db={collection:name=>({doc:id=>ref(name,id)}),runTransaction:async fn=>{
    const writes=[];
    await fn({get:async r=>snapshot(r.key),set:(r,data)=>writes.push([r.key,structuredClone(data)])});
    for(const [key,data] of writes)documents.set(key,data);
  }};
  require.cache[dbPath]={id:dbPath,filename:dbPath,loaded:true,exports:{getDocumentDb:()=>db,FieldValue:{serverTimestamp:()=> '2026-01-02'}}};
  delete require.cache[registryPath];
  try {
    const registry=require(registryPath);
    const save=(revision,context,extra={})=>registry.save({id:'sample',confirm:true,expectedRevision:revision,context,...extra},{includeHistory:false});
    await save(7,{title:'Original',currentState:'Updated'});
    const updated=documents.get('contexts/sample');
    for(const k of ['summary','purpose','decisions','nextActions','projectIds','domains','status','source','createdAt'])assert.deepEqual(updated[k],original[k],k);
    assert.equal(updated.currentState,'Updated');
    assert.equal(updated.revision,8);
    await assert.rejects(save(7,{title:'Original',summary:'stale'}),/revision conflict/);
    await assert.rejects(save(8,{title:'Original',decisions:''}),/conditionChangeReason required/);
    assert.deepEqual(documents.get('contexts/sample'),updated);
    await save(8,{title:'Original',summary:''});
    assert.equal(documents.get('contexts/sample').summary,'');
    assert.equal(documents.get('contexts/sample').purpose,'Purpose');
    await save(9,{title:'Original',decisions:''},{conditionChangeReason:'Owner-authorized synthetic test'});
    assert.equal(documents.get('contexts/sample').decisions,'');
    assert.ok([...documents.keys()].some(k=>k.startsWith('contextEvents/')));
    await assert.rejects(save(10,{title:'Original',projectIds:[],domains:[]}),/at least one/);
    await assert.rejects(registry.save({id:'new',confirm:true,expectedRevision:0,context:{title:'New'}},{includeHistory:false}),/at least one/);
    const structured={...documents.get('contexts/sample'),improvement:{mode:'active'},currentState:'Historical',nextActions:'Historical next'};
    documents.set('contexts/sample',structured);
    await assert.rejects(save(10,{title:'Original',currentState:'Invalid replacement'}),/Structured improvement is canonical/);
    assert.deepEqual(documents.get('contexts/sample'),structured);
  } finally {
    if(oldDb)require.cache[dbPath]=oldDb;else delete require.cache[dbPath];
    if(oldRegistry)require.cache[registryPath]=oldRegistry;else delete require.cache[registryPath];
  }
});
