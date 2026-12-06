'use strict';
const {createHmac,timingSafeEqual}=require('node:crypto');
const {createAuthConfig}=require('./mcpAuthConfig');
const action='style-benchmark-input',domain='my-portal:creative-style-benchmark:v1';
function sign(key,time){return createHmac('sha256',key).update(domain+'\n'+action+'\n'+time+'\n{}').digest('hex');}
function makeProof(env,now=Date.now()){const t=String(now);return {'x-style-time':t,'x-style-signature':sign(createAuthConfig(env).signingKey(),t)};}
function verifyProof(env,body,t,s,now=Date.now()){
 const key=createAuthConfig(env).configuredSigningKey();
 if(!key||body!=='{}'||typeof t!=='string'||!/^\d{13}$/.test(t)||Math.abs(now-Number(t))>120000||typeof s!=='string'||!/^[a-f0-9]{64}$/.test(s))return false;
 return timingSafeEqual(Buffer.from(s,'hex'),Buffer.from(sign(key,t),'hex'));
}
module.exports={makeProof,verifyProof,action};
