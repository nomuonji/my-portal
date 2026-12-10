'use strict';
// Fixed one-time correction of an explicitly identified private manifest.
// The release request cannot select a Context, candidate, score or classification.
const {createHmac,timingSafeEqual,createHash}=require('node:crypto');
const {isDeepStrictEqual}=require('node:util');
const {createAuthConfig}=require('./mcpAuthConfig');
const contextId='alchemy-system',eventId='fc24f91ada332f733379af3c04322098e9eb6e60ea58d4a8233aead0b25ffe36',count=49,batchSize=7;
const classification='non_final_research',action='my-portal:candidate-classification-20261211:v1';
const validOffset=o=>Number.isInteger(o)&&o>=0&&o<count&&o%batchSize===0;
const valid=b=>b&&validOffset(b.offset)&&typeof b.timestamp==='string'&&/^\d{13}$/.test(b.timestamp);
const sign=(key,b)=>createHmac('sha256',key).update(action+'\n'+JSON.stringify([b.offset,b.timestamp])).digest('hex');
function makeProof(env,offset,now=Date.now()){
 const b={offset,timestamp:String(now)};
 if(!valid(b))throw Error('INVALID_CLASSIFICATION_REQUEST');
 return {...b,signature:sign(createAuthConfig(env).signingKey(),b)};
}
function verifyProof(env,b,now=Date.now()){
 const key=createAuthConfig(env).configuredSigningKey();
 return !!(key&&valid(b)&&Object.keys(b).sort().join(',')==='offset,signature,timestamp'&&Math.abs(now-Number(b.timestamp))<=120000&&typeof b.signature==='string'&&/^[a-f0-9]{64}$/.test(b.signature)&&timingSafeEqual(Buffer.from(sign(key,b),'hex'),Buffer.from(b.signature,'hex')));
}
function manifest(e){
 if(e?.id!==eventId||e.contextId!==contextId||e.kind!=='correction')throw Error('INVALID_SOURCE');
 const m=JSON.parse(e.detail),rows=m.rows;
 if(m.scope!=='exclude_non_final_research'||m.contextId!==contextId||m.count!==count||!Array.isArray(rows)||rows.length!==count||new Set(rows.map(x=>x.id)).size!==count||rows.some(x=>!x||!(/^[A-Za-z0-9][A-Za-z0-9_-]{0,159}$/).test(x.id)||![1,2].includes(x.evaluationCount))||rows.reduce((n,x)=>n+x.evaluationCount,0)!==57)throw Error('INVALID_MANIFEST');
 return {rows,sourceHash:createHash('sha256').update(e.detail).digest('hex')};
}
function checkCandidate(c,row){
 if(!c||c.id!==row.id||c.evaluationCount!==row.evaluationCount||c.latestHumanFeedback||c.humanFeedbackCount||!['candidate','control'].includes(c.kind))throw Error('CANDIDATE_CHANGED');
 if(c.kind==='control'&&(c.classification!==classification||c.classificationEventId!==eventId))throw Error('UNEXPECTED_CONTROL');
 if(c.kind==='candidate'&&c.classification)throw Error('UNEXPECTED_CLASSIFICATION');
}
function withoutClassification(c){const {kind,classification,classificationEventId,...v}=c;return v}
async function execute(offset,{registry=require('./contextRegistry'),store=require('./explorationCandidateStore'),database=require('./documentDb').getDocumentDb(process.env.AGENT_IDEAS_DATABASE_ID||'(default)')}={}){
 if(!validOffset(offset))throw Error('INVALID_OFFSET');
 const original=manifest((await registry.listEvents({contextId,eventId})).items[0]),rows=original.rows.slice(offset,offset+batchSize);
 const pre=await Promise.all(rows.map(row=>store.get({contextId,candidateId:row.id,limit:10},{database})));
 for(let i=0;i<rows.length;i++){
  checkCandidate(pre[i].candidate,rows[i]);
  if(pre[i].nextCursor||pre[i].evaluations.length!==rows[i].evaluationCount||pre[i].evaluations.some(e=>e.model!=='@cf/cloudflare/clef-flash'||e.provenance!=='caller-reported'))throw Error('EVALUATION_CHANGED');
 }
 const pool=database.collection('explorationCandidatePools').doc(contextId),refs=rows.map(r=>pool.collection('candidates').doc(r.id));
 const changed=await database.runTransaction(async tx=>{
  const snapshots=await Promise.all(refs.map(ref=>tx.get(ref)));let n=0;
  for(let i=0;i<rows.length;i++){
   const c=snapshots[i].exists?snapshots[i].data():null;
   checkCandidate(c,rows[i]);
   if(!isDeepStrictEqual(c,pre[i].candidate))throw Error('CONCURRENT_CHANGE');
  }
  for(let i=0;i<rows.length;i++){
   const c=snapshots[i].data();
   if(c.kind==='control')continue;
   tx.set(refs[i],{...c,kind:'control',classification,classificationEventId:eventId});
   n++;
  }
  return n;
 });
 const post=await Promise.all(rows.map(row=>store.get({contextId,candidateId:row.id,limit:10},{database})));
 for(let i=0;i<rows.length;i++){
  checkCandidate(post[i].candidate,rows[i]);
  if(post[i].candidate.kind!=='control'||!isDeepStrictEqual(withoutClassification(pre[i].candidate),withoutClassification(post[i].candidate))||!isDeepStrictEqual(pre[i].evaluations,post[i].evaluations))throw Error('READBACK_FAILED');
 }
 const again=manifest((await registry.listEvents({contextId,eventId})).items[0]);
 if(again.sourceHash!==original.sourceHash)throw Error('SOURCE_CHANGED');
 return {verified:true,offset,processed:rows.length,changed,evaluations:rows.reduce((n,r)=>n+r.evaluationCount,0),sourceHash:original.sourceHash,nextOffset:offset+rows.length<count?offset+rows.length:null};
}
module.exports={makeProof,verifyProof,manifest,execute,eventId,contextId,count,batchSize};
