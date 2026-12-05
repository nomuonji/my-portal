'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const release=require('../functions/worldMarketRelease'),self=require('../functions/selfModelRelease');
const now=1800000000000;
const env=n=>n==='AGENT_IDEAS_MCP_SIGNING_KEY'?'synthetic-test-key-'.repeat(4):undefined;
test('release proof accepts exact signed request only; no cross-purpose reuse',()=>{
 const proof=release.makeProof(env,now);
 assert.equal(release.verifyProof(proof,env,now),true);
 assert.equal(release.verifyProof({},env,now),false);
 assert.equal(release.verifyProof(null,env,now),false);
 assert.equal(release.verifyProof({...proof,modelId:'arbitrary'},env,now),false);
 assert.equal(release.verifyProof({...proof,timestamp:String(now+1)},env,now),false);
 assert.equal(release.verifyProof(proof,env,now+120001),false);
 assert.equal(release.verifyProof(proof,()=>undefined,now),false);
 assert.equal(release.verifyProof(proof,n=>n==='AGENT_IDEAS_MCP_SIGNING_KEY'?'different-test-key-'.repeat(4):undefined,now),false);
 assert.equal(release.verifyProof(self.makeProof(env,now),env,now),false);
 assert.equal(self.verifyProof(proof,env,now),false);
});
