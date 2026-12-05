'use strict';
// Domain-separated proof for a fixed read-only market reference smoke.
// Returns no model bodies and authorizes no other action.
const {createHmac,timingSafeEqual}=require('node:crypto');
const {createAuthConfig}=require('./mcpAuthConfig');
const ACTION='my-portal:world-market:release-verify:v1';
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
