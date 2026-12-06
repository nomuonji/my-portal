'use strict';
const {createHmac,createHash,timingSafeEqual}=require('node:crypto');
const {createAuthConfig}=require('./mcpAuthConfig');
const action='style-benchmark-input',domain='my-portal:creative-style-benchmark:v1';
function sign(key,time){return createHmac('sha256',key).update(domain+'\n'+action+'\n'+time+'\n{}').digest('hex');}
function makeProof(env,now=Date.now()){const t=String(now);return {'x-style-time':t,'x-style-signature':sign(createAuthConfig(env).signingKey(),t)};}
function verifyProof(env,body,t,s,now=Date.now()){
 const key=createAuthConfig(env).configuredSigningKey();
 if(!key||body!=='{}'||typeof t!=='string'||!/^\d{13}$/.test(t)||Math.abs(now-Number(t))>120000||typeof s!=='string'||!/^[a-f0-9]{64}$/.test(s))return false;
 return timingSafeEqual(Buffer.from(s,'hex'),Buffer.from(sign(key,t),'hex'));
}
const graphActions=new Set(['style-reference-status','style-reference-publish']);
const GRAPH_LIMIT=650000;
function graphSign(key,name,body,t){return createHmac('sha256',key).update('my-portal:creative-style-reference:v1\n'+name+'\n'+t+'\n'+createHash('sha256').update(body).digest('hex')).digest('hex');}
function makeGraphProof(env,name,body,now=Date.now()){
 if(!graphActions.has(name)||typeof body!=='string'||Buffer.byteLength(body)>GRAPH_LIMIT)throw Error('STYLE_REFERENCE_INVALID');
 const t=String(now);return {'x-style-graph-time':t,'x-style-graph-signature':graphSign(createAuthConfig(env).signingKey(),name,body,t)};
}
function verifyGraphProof(env,name,body,t,s,now=Date.now()){
 const key=createAuthConfig(env).configuredSigningKey();
 if(!key||!graphActions.has(name)||typeof body!=='string'||Buffer.byteLength(body)>GRAPH_LIMIT||typeof t!=='string'||!/^\d{13}$/.test(t)||Math.abs(now-Number(t))>120000||typeof s!=='string'||!/^[a-f0-9]{64}$/.test(s))return false;
 return timingSafeEqual(Buffer.from(s,'hex'),Buffer.from(graphSign(key,name,body,t),'hex'));
}
module.exports={makeProof,verifyProof,action,makeGraphProof,verifyGraphProof,graphActions,GRAPH_LIMIT};
