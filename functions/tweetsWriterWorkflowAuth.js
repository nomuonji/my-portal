'use strict';
const {createPublicKey,verify}=require('node:crypto');
const ISS='https://token.actions.githubusercontent.com';
const AUD='my-portal:tweets-writer:v1';
const WORKFLOW='nomuonji/tweets/.github/workflows/buzz-harness-relay.yml@refs/heads/main';
const REPO='1080860740',OWNER='63096515';
const MAX_BODY=16000,MAX_TOKEN=12000;
const output=(body,status)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
let cachedKeys=[],expires=0,lastAttempt=0,pending=null;
async function githubKey(kid,fetcher=globalThis.fetch,now=Date.now){
 const at=now();let hit=cachedKeys.find(k=>k.kid===kid);
 if(hit&&at<expires)return hit;
 if(at-lastAttempt<30000&&!pending)return null;
 if(!pending){
  lastAttempt=at;
  pending=(async()=>{
   try{
    const res=await fetcher(ISS+'/.well-known/jwks',{redirect:'error',signal:AbortSignal.timeout(5000)});
    if(!res.ok)return;
    const doc=await res.json();
    if(Array.isArray(doc?.keys)&&doc.keys.length<=30){cachedKeys=doc.keys;expires=now()+300000;}
   }catch{/* fail closed */}
  })();
 }
 const work=pending;await work;if(pending===work)pending=null;
 return now()<expires?cachedKeys.find(k=>k.kid===kid)??null:null;
}
function trustedClaims(p,now=Date.now()){
 const t=Math.floor(now/1000);
 return p&&p.iss===ISS&&p.aud===AUD&&
  p.repository==='nomuonji/tweets'&&p.repository_id===REPO&&p.repository_owner_id===OWNER&&
  p.ref==='refs/heads/main'&&p.ref_type==='branch'&&p.workflow_ref===WORKFLOW&&
  (!p.job_workflow_ref||p.job_workflow_ref===WORKFLOW)&&
  p.runner_environment==='github-hosted'&&
  p.event_name==='schedule'&&
  ['repo:nomuonji/tweets:ref:refs/heads/main','repo:nomuonji@'+OWNER+'/tweets@'+REPO+':ref:refs/heads/main'].includes(p.sub)&&
  /^\d{1,30}$/.test(p.run_id||'')&&/^\d{1,8}$/.test(p.run_attempt||'')&&
  [p.exp,p.iat,p.nbf].every(Number.isInteger)&&p.exp>t&&p.nbf<=t+30&&p.iat<=t+30&&p.iat>=t-900&&p.exp-p.iat<=900;
}
async function authenticate(token,{keyProvider=githubKey,now=Date.now}={}){
 try{
  if(typeof token!=='string'||token.length>MAX_TOKEN)return null;
  const parts=token.split('.');
  if(parts.length!==3||parts.some(s=>!s||!/^[A-Za-z0-9_-]+$/.test(s)))return null;
  const h=JSON.parse(Buffer.from(parts[0],'base64url')),p=JSON.parse(Buffer.from(parts[1],'base64url'));
  if(h.alg!=='RS256'||typeof h.kid!=='string'||!/^[A-Za-z0-9_.-]{1,160}$/.test(h.kid)||!trustedClaims(p,now()))return null;
  const jwk=await keyProvider(h.kid);
  if(!jwk||jwk.kid!==h.kid||jwk.kty!=='RSA'||(jwk.alg&&jwk.alg!=='RS256')||(jwk.use&&jwk.use!=='sig'))return null;
  const key=createPublicKey({key:jwk,format:'jwk'});
  if(!verify('RSA-SHA256',Buffer.from(parts[0]+'.'+parts[1]),key,Buffer.from(parts[2],'base64url')))return null;
  return p;
 }catch{return null;}
}
module.exports={authenticate,trustedClaims};
