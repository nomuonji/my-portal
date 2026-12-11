'use strict';
// Domain-separated, short-lived proof: fixed owner and fixed staged import, no arbitrary payload.
const {createHmac,timingSafeEqual}=require('node:crypto');
const {createAuthConfig}=require('./mcpAuthConfig');
const ACTION='my-portal:market-reality:release-initialize:v1';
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
module.exports={makeProof,verifyProof};
