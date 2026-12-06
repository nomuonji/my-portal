'use strict';
const {createHmac,createHash,timingSafeEqual}=require('node:crypto');
const {createAuthConfig}=require('./mcpAuthConfig');
const actions=new Set(['knowledge-status','knowledge-prepare','knowledge-prior','knowledge-batch','knowledge-finalize']);
const LIMIT=1000000;
function sig(key,action,t,body){return createHmac('sha256',key).update('my-portal:knowledge-vector:v1\n'+action+'\n'+t+'\n'+createHash('sha256').update(body).digest('hex')).digest('hex');}
function makeProof(env,action,body,now=Date.now()){
 if(!actions.has(action)||typeof body!=='string'||Buffer.byteLength(body)>LIMIT)throw Error('KNOWLEDGE_VECTOR_INVALID');
 const t=String(now);return {'x-knowledge-time':t,'x-knowledge-signature':sig(createAuthConfig(env).signingKey(),action,t,body)};
}
function verifyProof(env,action,body,t,s,now=Date.now()){
 const key=createAuthConfig(env).configuredSigningKey();
 if(!key||!actions.has(action)||typeof body!=='string'||Buffer.byteLength(body)>LIMIT||typeof t!=='string'||!/^\d{13}$/.test(t)||Math.abs(now-Number(t))>120000||typeof s!=='string'||!/^[a-f0-9]{64}$/.test(s))return false;
 return timingSafeEqual(Buffer.from(s,'hex'),Buffer.from(sig(key,action,t,body),'hex'));
}
module.exports={actions,LIMIT,makeProof,verifyProof};
