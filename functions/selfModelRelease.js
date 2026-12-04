'use strict';
// Domain-separated proof for the fixed, one-time owner migration operation.
// It cannot authorize model reads, arbitrary writes, or selection of a different owner.
const {createHmac,timingSafeEqual}=require('node:crypto');
const {createAuthConfig}=require('./mcpAuthConfig');
const ACTION='my-portal:self-model:release-initialize:v1';
function signature(key,time){return createHmac('sha256',key).update(ACTION+'\n'+time).digest('hex');}
function makeProof(env,now=Date.now()){
 const key=createAuthConfig(env).signingKey(),time=String(now);
 return {timestamp:time,signature:signature(key,time)};
}
function verifyProof(body,env,now=Date.now()){
 const key=createAuthConfig(env).configuredSigningKey();
 if(!key||!body||Object.keys(body).sort().join(',')!=='signature,timestamp'||typeof body.timestamp!=='string'||!/^\d{13}$/.test(body.timestamp)||Math.abs(now-Number(body.timestamp))>120000||typeof body.signature!=='string'||!/^([a-f0-9]{64})$/.test(body.signature))return false;
 return timingSafeEqual(Buffer.from(signature(key,body.timestamp),'hex'),Buffer.from(body.signature,'hex'));
}
module.exports={makeProof,verifyProof};
