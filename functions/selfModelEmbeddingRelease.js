'use strict';
// Fixed owner-only embedding transfer. The private signing key is never sent.
// Each request is bound to its action, exact body digest and short validity window.
const {createHmac,createHash,timingSafeEqual}=require('node:crypto');
const {createAuthConfig}=require('./mcpAuthConfig');
const ACTIONS=new Set(['status','input','begin','batch','finalize','verify','search-probe']);
const LIMIT=4500000;
function sig(key,action,time,body){return createHmac('sha256',key).update('my-portal:self-model:embedding-sync:v2\n'+action+'\n'+time+'\n'+createHash('sha256').update(body,'utf8').digest('hex')).digest('hex');}
function makeProof(env,action,body,now=Date.now()){
 if(!ACTIONS.has(action)||typeof body!=='string'||Buffer.byteLength(body)>LIMIT)throw Error('SELF_MODEL_EMBEDDING_TRANSFER_CAPACITY');
 const timestamp=String(now),signature=sig(createAuthConfig(env).signingKey(),action,timestamp,body);
 return {'x-worldview-timestamp':timestamp,'x-worldview-signature':signature};
}
function verifyProof(env,action,body,timestamp,signature,now=Date.now()){
 const key=createAuthConfig(env).configuredSigningKey();
 if(!key||!ACTIONS.has(action)||typeof body!=='string'||Buffer.byteLength(body)>LIMIT||typeof timestamp!=='string'||!/^\d{13}$/.test(timestamp)||Math.abs(now-Number(timestamp))>120000||typeof signature!=='string'||!/^[a-f0-9]{64}$/.test(signature))return false;
 return timingSafeEqual(Buffer.from(signature,'hex'),Buffer.from(sig(key,action,timestamp,body),'hex'));
}
module.exports={makeProof,verifyProof,LIMIT};
