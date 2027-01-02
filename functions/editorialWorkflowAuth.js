'use strict';
const {createPublicKey,verify}=require('node:crypto');
const {editorialRank}=require('./cloudDecision');
const {SHORT_BYTES,LONG_BYTES}=require('./clefLongInput');
const ISS='https://token.actions.githubusercontent.com';
const AUD='my-portal:editorial-triage:v1';
const WORKFLOW='nomuonji/keywords/.github/workflows/site-measurement.yml@refs/heads/main';
const REPO='1082746444',OWNER='63096515';
const MAX_TOKEN=12000;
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
  p.repository==='nomuonji/keywords'&&p.repository_id===REPO&&p.repository_owner_id===OWNER&&
  p.ref==='refs/heads/main'&&p.ref_type==='branch'&&p.workflow_ref===WORKFLOW&&
  (!p.job_workflow_ref||p.job_workflow_ref===WORKFLOW)&&
  p.runner_environment==='github-hosted'&&
  ['push','schedule','workflow_dispatch'].includes(p.event_name)&&
  ['repo:nomuonji/keywords:ref:refs/heads/main','repo:nomuonji@'+OWNER+'/keywords@'+REPO+':ref:refs/heads/main'].includes(p.sub)&&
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
async function boundedJson(request){
 if(!request.body||Number(request.headers.get('content-length')||0)>LONG_BYTES)throw Error('body_limit');
 const reader=request.body.getReader(),chunks=[];let bytes=0;
 try{while(true){const r=await reader.read();if(r.done)break;bytes+=r.value.byteLength;if(bytes>LONG_BYTES)throw Error('body_limit');chunks.push(r.value);}}
 finally{await reader.cancel().catch(()=>{});}
 const raw=Buffer.concat(chunks),args=JSON.parse(raw.toString('utf8'));
 const full=args?.samplePolicyVersion==='full-article-if-fits-v3';
 if(!full&&(bytes>SHORT_BYTES||Number(request.headers.get('content-length')||0)>SHORT_BYTES))throw Error('body_limit');
 // An explicit full body must never decode corrupt UTF-8 into replacement text.
 return full?JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw)):args;
}
// In-memory defense in depth per signed run; the caller also caps total bytes/requests.
// This is not a distributed quota ledger.
const runs=new Map();
async function handle(request,{auth=authenticate,rank=editorialRank,now=Date.now}={}){
 if(request.method!=='POST')return output({error:'method_not_allowed'},405);
 const bearer=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_.-]+)$/i)?.[1];
 const claims=await auth(bearer);
 if(!claims)return output({error:'unauthorized'},401);
 if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))return output({error:'invalid_content_type'},415);
 let args;
 try{args=await boundedJson(request);}catch{return output({error:'invalid_body'},400);}
 const key=claims.run_id+':'+claims.run_attempt,at=now();
 for(const [id,v] of runs)if(v.expires<at)runs.delete(id);
 if(!runs.has(key)&&runs.size>=64)return output({error:'busy'},429);
 const prior=runs.get(key)??{calls:0,bytes:0,expires:at+10800000};
 const size=Buffer.byteLength(JSON.stringify(args));
 if(prior.calls>=80||prior.bytes+size>500000)return output({error:'run_budget'},429);
 runs.set(key,{...prior,calls:prior.calls+1,bytes:prior.bytes+size});
 const result=await rank(args);
 return output(result,result.mode==='advisory'?200:result.reason==='INVALID_OR_UNSANITIZED_INPUT'||result.reason==='INPUT_LIMIT'?400:result.reason==='FREE_LIMIT_OR_RATE_LIMIT'?429:503);
}
module.exports={AUD,WORKFLOW,trustedClaims,authenticate,handle};
