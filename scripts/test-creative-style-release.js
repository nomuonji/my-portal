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

test('graph signatures are separate and bind exact body and action',()=>{
 const {makeGraphProof,verifyGraphProof}=require('../functions/creativeStyleBenchmarkRelease');
 const env=n=>n==='AGENT_IDEAS_MCP_SIGNING_KEY'?'synthetic-signing-key-0123456789012345':'';
 const time=1700000000000,p=makeGraphProof(env,'style-reference-publish','{}',time),t=p['x-style-graph-time'],s=p['x-style-graph-signature'];
 assert.equal(verifyGraphProof(env,'style-reference-publish','{}',t,s,time),true);
 assert.equal(verifyGraphProof(env,'style-reference-status','{}',t,s,time),false);
 assert.equal(verifyGraphProof(env,'style-reference-publish','{ }',t,s,time),false);
});
test('graph rejects changed verdicts, common sources and stale text; never promotes proximity to verdict',async()=>{
 const store=require('../functions/creativeStyleReferenceStore'),{createHash}=require('node:crypto');
 const make=(id,verdict)=>({id,verdict,body:'本文'+id,runId:id,materialKey:id,sourceIds:[]});
 const rows=[make('T-1','pass'),make('T-2','fail'),make('T-3','pass')],source={revision:1,rows};
 const graph={version:1,model:store.MODEL,modelRevision:store.REVISION,sourceRevision:1,binaryEligible:3,duplicatesExcluded:0,overlengthExcluded:0,nodes:rows.map(r=>({id:r.id,verdict:r.verdict,sha256:createHash('sha256').update(r.body).digest('hex'),neighbors:rows.filter(x=>x.id!==r.id).map(x=>({id:x.id,score:.9}))}))};
 const valid=store.validate(graph,source);
 assert.throws(()=>store.validate(graph,{...source,rows:rows.map((r,i)=>i===0?{...r,verdict:'fail'}:r)}));
 assert.throws(()=>store.validate(graph,{...source,rows:rows.map((r,i)=>i===1?{...r,runId:rows[0].runId}:r)}));
 const database={collection:()=>({doc:()=>({get:async()=>({exists:true,data:()=>valid})})})};
 const a=await store.contrast('owner',{anchorId:'T-1'},{database,read:async()=>rows});
 assert.equal(a.mode,'mstyle_seed_neighbors');assert.deepEqual(a.cases.map(x=>x.id),['T-1','T-2','T-3']);
 const stale=await store.contrast('owner',{anchorId:'T-1'},{database,read:async()=>rows.map(r=>r.id==='T-2'?{...r,body:'変更'}:r)});
 assert.equal(stale.reason,'CONTRAST_INCOMPLETE');
});
