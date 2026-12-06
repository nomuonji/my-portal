'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
test('benchmark signature accepts only the dedicated empty-body fresh request',()=>{
 const {makeProof,verifyProof}=require('../functions/creativeStyleBenchmarkRelease');
 const env=k=>k==='AGENT_IDEAS_MCP_SIGNING_KEY'?'synthetic-signing-key-0123456789012345':'';
 const time=1700000000000,p=makeProof(env,time),t=p['x-style-time'],s=p['x-style-signature'];
 assert.equal(verifyProof(env,'{}',t,s,time),true);
 assert.equal(verifyProof(env,'{"baseId":"other"}',t,s,time),false);
 assert.equal(verifyProof(env,'{}',t,s,time+120001),false);
 const other=require('../functions/selfModelEmbeddingRelease').makeProof(env,'input','{}',time);
 assert.equal(verifyProof(env,'{}',other['x-worldview-timestamp'],other['x-worldview-signature'],time),false);
});
