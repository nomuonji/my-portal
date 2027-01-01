'use strict';
// Dedicated result integrity key, NOT a user credential, OAuth token, or
// provider secret. The public key is pinned only at the existing Sites writer.
const {createHash,createPrivateKey,createPublicKey,sign}=require('node:crypto');
const PRIVATE_KEY_ENV='MY46_PUBLIC_RECEIPT_ED25519_PRIVATE_KEY';
const VERSION='my46-public-clef-receipt-v1';
const ISSUER='my-portal:editorial_quality_check';
const MODEL='@cf/cloudflare/clef-flash';
const RUBRIC='reader-value-v3',V1='bounded-excerpt-v1',V3='full-article-if-fits-v3';
const hex=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const obj=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v,keys)=>obj(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const canonical=v=>Array.isArray(v)?v.map(canonical):obj(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const canonicalJson=v=>JSON.stringify(canonical(v));
const sha=v=>createHash('sha256').update(v).digest('hex');
const contextKeys=['siteId','repository','canonicalUrl','fullSha','bodyExtractorVersion'];
const contextSchema={type:'object',additionalProperties:false,required:contextKeys,properties:{
 siteId:{type:'string',pattern:'^[A-Za-z0-9_-]{1,100}$'},
 repository:{type:'string',minLength:3,maxLength:201},
 canonicalUrl:{type:'string',minLength:1,maxLength:500},
 fullSha:{type:'string',pattern:'^[a-f0-9]{64}$'},
 bodyExtractorVersion:{anyOf:[{type:'null'},{type:'string',pattern:'^[a-z0-9-]{1,100}$'}]}
}};
function validContext(c,excerpt,policy){
 if(!exact(c,contextKeys)||typeof c.siteId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(c.siteId)||
  typeof c.repository!=='string'||!/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/.test(c.repository)||c.repository.split('/').some(x=>x==='.'||x==='..')||
  !hex(c.fullSha)||typeof excerpt!=='string'||!excerpt||/[\uD800-\uDFFF]/u.test(excerpt)||![V1,V3].includes(policy)||
  !(c.bodyExtractorVersion===null||typeof c.bodyExtractorVersion==='string'&&/^[a-z0-9-]{1,100}$/.test(c.bodyExtractorVersion))||
  (policy===V3&&sha(excerpt)!==c.fullSha))return false;
 try{
  const u=new URL(c.canonicalUrl),path=decodeURIComponent(u.pathname);
  // This context is a binding, not a server-side URL fetch or publication
  // claim. The receiving writer still verifies the actual registered origin,
  // canonical/indexable live body and exact deterministic sample.
  return typeof c.canonicalUrl==='string'&&c.canonicalUrl.length<=500&&u.href===c.canonicalUrl&&u.protocol==='https:'&&!/[?#]/.test(c.canonicalUrl)&&!/%(?:2f|5c|25)/i.test(u.pathname)&&!/\/{2,}/.test(u.pathname)&&
   (/^(?:[a-z0-9-]+\.)+antonbase\.com$/.test(u.hostname)||['ja.kokeniwa.net','en.kokeniwa.net','english-learner.pages.dev','inkya-deck.pages.dev','curio-elq.pages.dev','the-annotated-world.pages.dev'].includes(u.hostname))&&
   !/(?:porn|jav|fuzoku|adult|actress|sexless|cheat|medical|diagnos|patient|personality|症例|人物|医療|病気)/i.test(path)&&
   !u.username&&!u.password&&!u.port&&!u.search&&!u.hash&&u.pathname!=='/'&&u.pathname.length<=300&&
   !/[\\\x00-\x1f]/.test(path)&&!/(?:^|\/)(?:admin|api|login|account|private|draft|preview|search|tag|tags|category|categories|author|authors|profile|users|checkout|cart)(?:\/|$)/i.test(path);
 }catch{return false;}
}
const env=n=>{try{return process.env[n]||globalThis.Netlify?.env?.get(n)||'';}catch{return process.env[n]||'';}};
function readSigner(read=env){
 try{
  const raw=read(PRIVATE_KEY_ENV);
  if(typeof raw!=='string'||raw.length>2048||!/^[A-Za-z0-9+/]+={0,2}$/.test(raw)||raw.length%4!==0)return null;
  const bytes=Buffer.from(raw,'base64');
  if(bytes.toString('base64')!==raw)return null;
  const key=createPrivateKey({key:bytes,format:'der',type:'pkcs8'});
  if(key.asymmetricKeyType!=='ed25519')return null;
  const keyId=sha(createPublicKey(key).export({type:'spki',format:'der'}));
  return {key,keyId};
 }catch{return null;}
}
const risk=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1;
function issueReceipt(signer,args,base,witness,providerPayload){
 const c=args.receiptContext,excerpt=args.excerpts[0],policy=args.samplePolicyVersion??V1;
 if(!signer||!validContext(c,excerpt,policy)||base?.mode!=='advisory'||base.model!==MODEL||
   base.check!=='editorial_quality_check'||base.rubricVersion!==RUBRIC||base.primaryRisk!=='valueRisk'||base.advisoryOnly!==true||
   base.cached!==false||!Number.isSafeInteger(base.inputTokens)||base.inputTokens<1||base.inputTokens>24576||
   base.estimatedNeurons!==base.inputTokens*3455/1000000||!Array.isArray(base.results)||base.results.length!==1||
   !exact(base.results[0],['valueRisk','claimRisk'])||!risk(base.results[0].valueRisk)||!risk(base.results[0].claimRisk)||
   !witness||!hex(witness.providerResponseJsonSha)||!Number.isFinite(witness.receivedAt))return null;
 try{
  const standard={nonSensitive:true,excerpts:[excerpt],...(policy===V3?{samplePolicyVersion:V3}:{})};
  const identity={version:VERSION,issuer:ISSUER,model:MODEL,rubricVersion:RUBRIC,samplePolicyVersion:policy,
   ...Object.fromEntries(contextKeys.map(k=>[k,c[k]])),excerptSha:sha(excerpt)};
  const payload={...identity,receiptId:sha(canonicalJson(identity)),scoredAt:new Date(witness.receivedAt).toISOString(),
   cached:false,inputTokens:base.inputTokens,estimatedNeurons:base.estimatedNeurons,
   ...base.results[0],standardRequestSha:sha(JSON.stringify(standard)),standardResponseSha:sha(JSON.stringify(base)),
   providerRequestSha:sha(JSON.stringify(providerPayload)),providerResponseJsonSha:witness.providerResponseJsonSha,
   portalArgumentsSha:sha(JSON.stringify(args))};
  return {payload,keyId:signer.keyId,signature:sign(null,Buffer.from(canonicalJson(payload)),signer.key).toString('base64url')};
 }catch{return null;}
}
function signingStatus(read=env){const signer=readSigner(read);return {configured:!!signer,keyId:signer?.keyId??null};}
module.exports={signingStatus,PRIVATE_KEY_ENV,VERSION,ISSUER,V1,V3,contextSchema,validContext,readSigner,issueReceipt,canonicalJson,sha};
