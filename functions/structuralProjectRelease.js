'use strict';
// Domain-separated, short-lived proof: fixed owner and fixed staged import, no arbitrary payload.
const {createHmac,timingSafeEqual}=require('node:crypto');
const {createAuthConfig}=require('./mcpAuthConfig');
const ACTION='my-portal:structural-project:release-retire-refs:v1';
const sign=(key,time)=>createHmac('sha256',key).update(ACTION+'\n'+time).digest('hex');
function makeProof(env,now=Date.now()){
 const key=createAuthConfig(env).signingKey(),timestamp=String(now);
 return {timestamp,signature:sign(key,timestamp)};
}
function verifyProof(body,env,now=Date.now()){
 const key=createAuthConfig(env).configuredSigningKey();
 if(!key||!body||Object.keys(body).sort().join(',')!=='signature,timestamp'||typeof body.timestamp!=='string'||!/^\d{13}$/.test(body.timestamp)||Math.abs(now-Number(body.timestamp))>120000||typeof body.signature!=='string'||!/^[a-f0-9]{64}$/.test(body.signature))return false;
 return timingSafeEqual(Buffer.from(sign(key,body.timestamp),'hex'),Buffer.from(body.signature,'hex'));
}
const scope=require('./executionScopes');
const WORK_ITEM='Q4VbKTsNasuLib3G7xxy';
async function retireApprovedReferences(db=require('./documentDb').getDocumentDb(process.env.AGENT_IDEAS_DATABASE_ID||'(default)')){
 // Fixed, user-authorized one-time operation. No caller-selected IDs,
 // collections, arbitrary updates or source deletion. Old archive must be
 // verified even though this step only moves active references.
 const ref=db.collection('memos/agent-control/workItems').doc(WORK_ITEM);
 const snap=await ref.get(),migration=snap.exists?snap.data().metadata?.structuralMemoryMigration:null;
 if(migration?.archiveLocation?.verifiedCount!==11||migration?.referenceRetirementApproved!==true)throw Error('STRUCTURAL_RELEASE_NOT_APPROVED');
 const preview=await scope.retireReferences({},db);
 const stats=Object.values(preview.kinds);
 if(stats.some(s=>s.blocked.length))throw Error('STRUCTURAL_RELEASE_UNRESOLVED_SCOPE');
 const applied=await scope.retireReferences({limit:100,apply:true,confirm:true},db);
 const after=await scope.retireReferences({},db);
 const counts=Object.fromEntries(Object.entries(after.kinds).map(([k,s])=>[k,{pending:s.pending,busy:s.busy,blocked:s.blocked.length}]));
 return {verified:Object.values(counts).every(s=>s.pending===0),written:applied.written,graphRevision:after.graphRevision,counts};
}
module.exports={makeProof,verifyProof,retireApprovedReferences};
