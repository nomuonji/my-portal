'use strict';
const {authenticate,boundedJson}=require('./editorialWorkflowAuth');
const {fulltextEditorialRank}=require('./cloudDecision');
const {buildFulltextFirestoreDraft}=require('./fulltextEditorialFirestoreDraft');
const AUD='my-portal:editorial-fulltext-preflight:v1';
const WORKFLOW='nomuonji/keywords/.github/workflows/clef-fulltext-preflight.yml@refs/heads/main';
const BASE='/internal/editorial-fulltext-preflight';
const check='editorial_fulltext_preflight';
const out=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
const hold=(status,reason)=>out(status,{mode:'unavailable',check,releaseDecision:'hold',reason});
const keys=['taskId','canonicalUrl','headSha','baseSha','renderTreeSha','fullSha','fullTextUtf8Bytes','rubricVersion','policyVersion','policyDigest','requestSha'];
const exactKeys=(obj,allowed)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===allowed.length&&allowed.every(k=>Object.hasOwn(obj,k));
async function handle(request,{mode,allocationId,getDb,readProofSources,sourceConfig,
 auth=bearer=>authenticate(bearer,{scope:{aud:AUD,workflow:WORKFLOW,events:['workflow_dispatch']}}),rank=fulltextEditorialRank}={}){
 if(!['score_only','qualified_gate'].includes(mode))return hold(503,'FULLTEXT_ROUTE_DISABLED');
 if(request.method!=='POST')return hold(405,'METHOD_NOT_ALLOWED');
 const path=new URL(request.url).pathname.replace(/\/+$/,'');
 if(path!==BASE&&path!==BASE+'/receipt')return hold(404,'NOT_FOUND');
 const bearer=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_.-]+)$/i)?.[1];
 if(!bearer)return hold(401,'CALLER_NOT_AUTHORIZED');
 let claims;try{claims=await auth(bearer);}catch{}
 if(!claims)return hold(401,'CALLER_NOT_AUTHORIZED');
 if(!/^application\/json(?:\s*;|\s*$)/i.test(request.headers.get('content-type')||''))return hold(415,'INVALID_CONTENT_TYPE');
 let input;try{input=await boundedJson(request,20000,true);}catch{return hold(400,'INVALID_BODY');}
 if(typeof getDb!=='function'||!/^[A-Za-z0-9_.-]{1,100}$/.test(allocationId||''))return hold(503,'FULLTEXT_SERVICE_AUTHORITY_UNCONFIGURED');
 const isReadback=path!==BASE;
 if(isReadback&&(!exactKeys(input,['receiptId','expected'])||!exactKeys(input.expected,keys)))return hold(400,'INVALID_RECEIPT_LOOKUP');
 try{
  const port=buildFulltextFirestoreDraft({db:await getDb(),allocationId,decisionMode:mode,readProofSources,sourceConfig,trustedCaller:{id:WORKFLOW}});
  if(isReadback){
   const receipt=await port.readVerifiedReceipt(input.receiptId,input.expected);
   return receipt?out(200,{receipt}):hold(404,'RECEIPT_UNAVAILABLE');
  }
  const result=await rank(input,port);
  return out(result.mode==='full_draft_scored'?200:/^(?:INVALID_|INPUT_LIMIT)/.test(result.reason)?400:
   result.reason==='FREE_LIMIT_OR_RATE_LIMIT'?429:503,result);
 }catch{return hold(503,'FULLTEXT_SERVICE_UNAVAILABLE');}
}
module.exports={AUD,WORKFLOW,BASE,handle};
