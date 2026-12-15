'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPortalReader, runProcessTurn } = require('./run-supervised-improvement');

test('REST reader follows real attempt pagination, retains section and uses the freshness endpoint', async () => {
  const called = [];
  const reader = createPortalReader('https://portal.example/api/agent-ideas', 'fixture-token', async (url, options) => {
    assert.equal(options.headers.Authorization,'Bearer fixture-token');
    assert.equal(options.redirect,'error');
    const r = url.searchParams.get('resource');
    called.push(r);
    if (r === 'improvement_attempts') {
      assert.equal(url.searchParams.get('sectionProblemId'),'parent');
      return {ok:true,json:async()=>url.searchParams.has('beforeSequence')?{items:[{id:'b'}],nextBeforeSequence:null}:{items:[{id:'a'}],nextBeforeSequence:12}};
    }
    return {ok:true,json:async()=>({verified:true})};
  });
  assert.deepEqual(await reader.readAttempts('ctx','parent'),[{id:'a'},{id:'b'}]);
  assert.deepEqual(await reader.verifyResolution('ctx','parent'),{verified:true});
  assert.deepEqual(called,['improvement_attempts','improvement_attempts','improvement_resolution_check']);
});

test('authorization failure is not retried; non-HTTPS and credential-bearing URLs rejected', async () => {
  let calls=0;
  const reader=createPortalReader('https://portal.example/api/agent-ideas','token',async()=>{calls++;return {ok:false,status:401}});
  await assert.rejects(()=>reader.readState('ctx'),/HTTP 401/);
  assert.equal(calls,1);
  assert.throws(()=>createPortalReader('http://portal.example/api/agent-ideas','token'),/trusted HTTPS/);
  assert.throws(()=>createPortalReader('https://user:secret@portal.example/api/agent-ideas','token'),/trusted HTTPS/);
});

test('actual subprocess receives the pinned request but not supervisor credential', {skip:process.platform==='win32'}, async () => {
  const prior=process.env.MY_PORTAL_ID_TOKEN;
  process.env.MY_PORTAL_ID_TOKEN='fixture-private';
  try {
    const script='let s="";process.stdin.on("data",x=>s+=x);process.stdin.on("end",()=>{let r=JSON.parse(s);console.log(JSON.stringify({status:"complete",section:r.sectionId,credentialLeaked:!!process.env.MY_PORTAL_ID_TOKEN}));});';
    const receipt=await runProcessTurn(process.execPath,['-e',script],{sectionId:'parent'},new AbortController().signal,5000);
    assert.deepEqual(receipt,{status:'complete',section:'parent',credentialLeaked:false});
  } finally {
    if(prior==null)delete process.env.MY_PORTAL_ID_TOKEN;else process.env.MY_PORTAL_ID_TOKEN=prior;
  }
});
test('nonzero exit and malformed receipts fail closed', {skip:process.platform==='win32'}, async () => {
  const signal=new AbortController().signal;
  await assert.rejects(()=>runProcessTurn(process.execPath,['-e','process.stdin.resume();process.stdin.on("end",()=>process.exit(42));'],{},signal,5000),/worker_nonzero_exit/);
  await assert.rejects(()=>runProcessTurn(process.execPath,['-e','process.stdin.resume();process.stdin.on("end",()=>console.log("not json"));'],{},signal,5000),/invalid_worker_receipt/);
});
