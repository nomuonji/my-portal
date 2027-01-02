const test=require('node:test');
const assert=require('node:assert/strict');
const {readFetch}=require('./netlify-release');

test('retries transient read failures and returns the successful response',async()=>{
  let calls=0;const waits=[];
  const response={status:401};
  const fetchImpl=async()=>{
    calls++;
    if(calls===1)throw Object.assign(new Error('network'),{cause:{code:'ECONNRESET'}});
    if(calls===2)return {status:503,body:{cancel:async()=>{}}};
    return response;
  };
  assert.equal(await readFetch('https://example.test/mcp',{},1000,fetchImpl,async ms=>waits.push(ms)),response);
  assert.equal(calls,3);assert.deepEqual(waits,[1500,4000]);
});

test('does not retry authentication failures',async()=>{
  let calls=0;
  const r=await readFetch('https://example.test/mcp',{},1000,async()=>{calls++;return {status:401}},async()=>{});
  assert.equal(r.status,401);assert.equal(calls,1);
});

test('bounds retries and omits query strings from network errors',async()=>{
  let calls=0;
  await assert.rejects(readFetch('https://example.test/check?secret=hidden',{},1000,async()=>{
    calls++;throw Object.assign(new Error('network'),{cause:{code:'ECONNRESET'}});
  },async()=>{}),error=>error.message==='Read check failed for https://example.test/check (ECONNRESET)');
  assert.equal(calls,3);
});
