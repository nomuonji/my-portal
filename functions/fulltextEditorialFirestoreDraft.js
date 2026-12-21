'use strict';
const {LOCAL_MAX}=require('./fulltextProviderCoverage');
const {resolveEvidence,proofMatchesCurrent,proofDigestOf,validSourceConfig}=require('./fulltextEditorialProofWriter');
// Prototype Firebase Admin adapter. No route imports or invokes it. Collection
// names below are new, explicitly provisioned contracts, not existing records.
// Declaring them does not grant Firestore access or approve an allocation.
const {createHash}=require('node:crypto');
const hash=x=>createHash('sha256').update(x).digest('hex');
const SHA=/^[0-9a-f]{64}$/;
const atom=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(x);
const uint=x=>Number.isSafeInteger(x)&&x>0;
const finite01=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=1;
const identityKeys=['taskId','canonicalUrl','headSha','baseSha','renderTreeSha','fullSha','fullTextUtf8Bytes'];
const evidenceKeys=['id','taskId','canonicalUrl','headSha','baseSha','renderTreeSha','fullSha','fullTextUtf8Bytes','rubricVersion','policyVersion','policyDigest','requestSha','model','submittedUtf8Bytes','localInputTokensUpperBound','valueRisk','claimRisk','inputTokens','reservationId','decision','coverageProof'];
const identityOf=v=>Object.fromEntries(identityKeys.map(k=>[k,v[k]]));
const identityHash=v=>hash(JSON.stringify(identityKeys.map(k=>v[k])));
const fail=()=>null;
// Order and schema marker are part of this service binding; do not trust a stored
// digest field in place of recomputing the current approved policy.
const policyFields=['state','freeOnly','isolation','approvalRef','dailyLaneIsolationEvidence',
 'providerMaxTokensIndependentlyBounded','callerId','policyVersion','rubricVersion',
 'dailyReservedInputTokens','maximumProviderInputTokensPerCall','decisionMode','coveragePolicy','calibrationRef','maximumReaderValueRisk','validUntilMs'];
const policyDigestOf=(allocationId,a)=>hash(JSON.stringify(['clef-fulltext-policy-digest-v2',allocationId,...policyFields.map(k=>a[k])]));
const dayMs=86400000, utcGuardMs=30000;
const safeDispatchTime=t=>Number.isSafeInteger(t)&&t>=0&&t%dayMs>=utcGuardMs&&t%dayMs<dayMs-utcGuardMs;
const fulltextModel='@cf/cloudflare/clef-flash';
function buildFulltextFirestoreDraft({db,allocationId,trustedCaller,decisionMode='score_only',readProofSources,sourceConfig,clock=Date.now}={}){
 if(!db||typeof db.doc!=='function'||typeof db.runTransaction!=='function'||
   !atom(allocationId)||!trustedCaller||typeof trustedCaller.id!=='string'||!trustedCaller.id.trim()){
   return {resolveApprovedInput:fail,reserveSharedFreeBudget:fail,beginReservedDispatch:fail,writeVerifiedReceipt:fail,readVerifiedReceipt:fail};
 }
 const sourceTrust={...sourceConfig,scoringCallerId:trustedCaller.id};
 const doc=(collection,id)=>db.doc(collection+'/'+id);
 const get=async(tx,ref)=>{const r=await tx.get(ref);return r.exists?r.data():null;};
 const allocation=doc('my46FulltextAllocation',allocationId);
 const nowDay=t=>new Date(t).toISOString().slice(0,10);
 function allocationValid(a,t){
  return a?.state==='approved'&&a?.freeOnly===true&&a?.isolation==='owner_reserved_disjoint_daily_lane'&&
    a?.providerMaxTokensIndependentlyBounded===true&&typeof a?.approvalRef==='string'&&!!a.approvalRef.trim()&&
    typeof a?.dailyLaneIsolationEvidence==='string'&&!!a.dailyLaneIsolationEvidence.trim()&&
    a?.callerId===trustedCaller.id&&atom(a.policyVersion)&&a.rubricVersion==='clef-complete-rendered-article-v1'&&
    uint(a.dailyReservedInputTokens)&&uint(a.maximumProviderInputTokensPerCall)&&
    a.maximumProviderInputTokensPerCall<=a.dailyReservedInputTokens&&a.decisionMode===decisionMode&&
    (decisionMode==='score_only'||(decisionMode==='qualified_gate'&&
      a.coveragePolicy==='accept_exact_request_with_conservative_bound'&&
      typeof a.calibrationRef==='string'&&!!a.calibrationRef.trim()&&finite01(a.maximumReaderValueRisk)))&&
    Number.isFinite(a.validUntilMs)&&t<a.validUntilMs;
 }
 const same=(a,b)=>!!a&&identityKeys.every(k=>a[k]===b[k]);
 async function authority(tx,identity,t,a){
   if(typeof readProofSources!=='function'||!validSourceConfig(sourceTrust)||!allocationValid(a,t))return null;
   const v=await get(tx,doc('my46FulltextPreviewProof',identityHash(identity)));
   const policyDigest=policyDigestOf(allocationId,a);
   if(!v||v.proofVersion!=='my46-preview-proof-v2'||!uint(v.taskRevision)||
     !same(v.identity,identity)||v.policyDigest!==policyDigest||
     !Number.isSafeInteger(v.validUntilMs)||t>=v.validUntilMs)return null;
   const target={taskId:identity.taskId,canonicalUrl:identity.canonicalUrl,taskRevision:v.taskRevision};
   // Must read the current canonical source records (not a cache or client
   // assertion) in the same trusted transaction as proof/ledger operations.
   const s=await readProofSources(tx,target);
   const now=clock();
   if(!s||!allocationValid(a,now))return null;
   const current=resolveEvidence(target,s.task,s.capture,s.approval,{
     callerId:a.callerId,policyVersion:a.policyVersion,policyDigest,rubricVersion:a.rubricVersion,validUntilMs:a.validUntilMs
   },sourceTrust,now);
   if(!proofMatchesCurrent(v,current))return null;
   return {identity:identityOf(v.identity),callerAuthorized:true,publicationIntended:true,verifiedNonSensitive:true,
     previewProofDigest:proofDigestOf(current),proofValidUntilMs:current.validUntilMs,
     rubricVersion:a.rubricVersion,policyVersion:a.policyVersion,policyDigest,decisionMode:a.decisionMode,
     coveragePolicy:a.coveragePolicy,calibrationRef:a.calibrationRef,maximumReaderValueRisk:a.maximumReaderValueRisk};
 }
 const expectedDecision=(valueRisk,a)=>a.decisionMode==='qualified_gate'&&valueRisk<=a.maximumReaderValueRisk?'pass':'hold';
 const port={
  async resolveApprovedInput(identity) {
    return db.runTransaction(async tx=>authority(tx,identity,clock(),await get(tx,allocation)));
  },
  async reserveSharedFreeBudget(binding, cost) {
   if(!SHA.test(binding?.requestSha??'')||!SHA.test(binding?.previewProofDigest??'')||cost?.model!==fulltextModel||
     !uint(cost?.boundedWireBytes)||cost.boundedWireBytes>16000||!uint(cost.localInputTokensUpperBound)||cost.localInputTokensUpperBound>LOCAL_MAX)return null;
   return db.runTransaction(async tx=>{
    const t=clock();if(!safeDispatchTime(t))return null;
    const day=nowDay(t),a=await get(tx,allocation);
    const approved=await authority(tx,binding,t,a);
    if(!a||cost.localInputTokensUpperBound>a.maximumProviderInputTokensPerCall||binding.policyVersion!==a.policyVersion||binding.policyDigest!==policyDigestOf(allocationId,a)||binding.rubricVersion!==a.rubricVersion||
       !approved||approved.previewProofDigest!==binding.previewProofDigest)return null;
    const key=hash(JSON.stringify([allocationId,day,identityHash(binding),binding.requestSha]));
    const hold=doc('my46FulltextReservation',key),counter=doc('my46FulltextDailyBudget',allocationId+'_'+day);
    const [existing,c]=await Promise.all([get(tx,hold),get(tx,counter)]);
    if(existing||clock()>=approved.proofValidUntilMs)return null; // no double-spend or replay after uncertain invocation
    if(c&&(c.day!==day||c.allocationId!==allocationId||!Number.isSafeInteger(c.reserved)||c.reserved<0))return null;
    const reserved=(c?.reserved??0)+a.maximumProviderInputTokensPerCall;
    if(!Number.isSafeInteger(reserved)||reserved>a.dailyReservedInputTokens)return null;
    tx.set(counter,{day,allocationId,reserved});
    tx.create(hold,{key,allocationId,day,owner:trustedCaller.id,requestSha:binding.requestSha,
      artifactKey:identityHash(binding),previewProofDigest:approved.previewProofDigest,localInputTokensUpperBound:cost.localInputTokensUpperBound,maxProviderInputTokens:a.maximumProviderInputTokensPerCall,
      policyVersion:a.policyVersion,policyDigest:binding.policyDigest,rubricVersion:a.rubricVersion,state:'reserved'});
    return {accepted:true,freeOnly:true,id:key,requestSha:binding.requestSha,policyDigest:binding.policyDigest,maxProviderInputTokens:a.maximumProviderInputTokensPerCall};
   });
  },
  async beginReservedDispatch(id,binding) {
   if(!SHA.test(id??'')||!binding)return false;
   const transactionDay=await db.runTransaction(async tx=>{
    const t=clock();if(!safeDispatchTime(t))return false;
    const hold=doc('my46FulltextReservation',id),a=await get(tx,allocation),r=await get(tx,hold);
    const approved=await authority(tx,binding,t,a);
    if(!r||r.state!=='reserved'||r.key!==id||r.allocationId!==allocationId||r.owner!==trustedCaller.id||
       r.day!==nowDay(t)||r.artifactKey!==identityHash(binding)||r.requestSha!==binding.requestSha||
       !approved||r.previewProofDigest!==approved.previewProofDigest||binding.previewProofDigest!==approved.previewProofDigest||r.policyVersion!==a.policyVersion||r.rubricVersion!==a.rubricVersion||
       r.policyDigest!==policyDigestOf(allocationId,a)||r.policyDigest!==binding.policyDigest||
       binding.policyVersion!==a.policyVersion||binding.rubricVersion!==a.rubricVersion||r.maxProviderInputTokens!==a.maximumProviderInputTokensPerCall)
      return false;
    const afterRead=clock();
    if(!safeDispatchTime(afterRead)||nowDay(afterRead)!==r.day||afterRead>=approved.proofValidUntilMs)return false;
    tx.set(hold,{...r,state:'dispatched',dispatchedAtMs:t});
    return {day:r.day,validUntilMs:approved.proofValidUntilMs};
   });
   const after=clock();
   return !!transactionDay&&safeDispatchTime(after)&&nowDay(after)===transactionDay.day&&after<transactionDay.validUntilMs;
  },
  async writeVerifiedReceipt(value, evidenceSha) {
   if(!value||!SHA.test(evidenceSha??'')||!SHA.test(value.reservationId??'')||
      Object.keys(value).length!==evidenceKeys.length-1||Object.keys(value).some(k=>!evidenceKeys.includes(k)||k==='id')||
      hash(JSON.stringify(value))!==evidenceSha||value.model!==fulltextModel||
      value.coverageProof!=='exact_request_sent_provider_state_unattested'||!finite01(value.valueRisk)||!finite01(value.claimRisk)||
      value.submittedUtf8Bytes!==value.fullTextUtf8Bytes)return null;
   const receiptRef=doc('my46FulltextReceipt',evidenceSha);
   const created=await db.runTransaction(async tx=>{
    const reservationRef=doc('my46FulltextReservation',value.reservationId);
    const t=clock(),a=await get(tx,allocation),r=await get(tx,reservationRef);
    const approved=await authority(tx,value,t,a);
    if(!a||!r||r.receiptId||r.state!=='dispatched'||r.key!==value.reservationId||r.allocationId!==allocationId||!approved||r.previewProofDigest!==approved.previewProofDigest||r.owner!==trustedCaller.id||
       r.day!==nowDay(t)||r.requestSha!==value.requestSha||r.artifactKey!==identityHash(value)||
       r.policyVersion!==a.policyVersion||r.rubricVersion!==a.rubricVersion||
       r.policyDigest!==policyDigestOf(allocationId,a)||r.policyDigest!==value.policyDigest||
       value.policyVersion!==a.policyVersion||value.rubricVersion!==a.rubricVersion||
       !Number.isSafeInteger(value.inputTokens)||value.inputTokens<1||value.inputTokens>r.maxProviderInputTokens||
       value.localInputTokensUpperBound!==r.localInputTokensUpperBound||value.decision!==expectedDecision(value.valueRisk,a)||
       await get(tx,receiptRef)||clock()>=approved.proofValidUntilMs)return false;
    tx.set(reservationRef,{...r,state:'recorded',receiptId:evidenceSha});
    tx.create(receiptRef,{owner:trustedCaller.id,allocationId,evidenceSha, evidenceJson:JSON.stringify(value)});
    return true;
   });
   if(!created)return null;
   const verified=await port.readVerifiedReceipt(evidenceSha,value);
   return verified?{id:evidenceSha,evidenceSha}:null;
  },
  async readVerifiedReceipt(id,expected) {
   if(!SHA.test(id??'')||!expected)return null;
   return db.runTransaction(async tx=>{
    const t=clock(),a=await get(tx,allocation),r=await get(tx,doc('my46FulltextReceipt',id));
    if(!r||r.owner!==trustedCaller.id||r.allocationId!==allocationId||r.evidenceSha!==id||
       typeof r.evidenceJson!=='string'||hash(r.evidenceJson)!==id)return null;
    let e;try{e=JSON.parse(r.evidenceJson);}catch{return null;}
    if(!e||!SHA.test(e.reservationId??''))return null;
    const held=await get(tx,doc('my46FulltextReservation',e.reservationId));
    const approved=await authority(tx,e,t,a);
    if(!a||!held||held.state!=='recorded'||held.receiptId!==id||held.key!==e.reservationId||
       held.allocationId!==allocationId||held.owner!==trustedCaller.id||held.artifactKey!==identityHash(e)||
       held.requestSha!==e.requestSha||held.policyDigest!==e.policyDigest||
       !Number.isSafeInteger(e.inputTokens)||e.inputTokens<1||e.inputTokens>held.maxProviderInputTokens||
       e.model!==fulltextModel||e.coverageProof!=='exact_request_sent_provider_state_unattested'||
       !finite01(e.valueRisk)||!finite01(e.claimRisk)||e.submittedUtf8Bytes!==e.fullTextUtf8Bytes||
       !uint(e.localInputTokensUpperBound)||e.localInputTokensUpperBound>LOCAL_MAX||e.localInputTokensUpperBound!==held.localInputTokensUpperBound||e.decision!==expectedDecision(e.valueRisk,a)||
       e.policyDigest!==expected.policyDigest||e.policyDigest!==policyDigestOf(allocationId,a)||!same(e,expected)||e.requestSha!==expected.requestSha||
       e.policyVersion!==expected.policyVersion||e.rubricVersion!==expected.rubricVersion||
       !approved||held.previewProofDigest!==approved.previewProofDigest||clock()>=approved.proofValidUntilMs||e.policyVersion!==a.policyVersion||e.rubricVersion!==a.rubricVersion)return null;
    return {id,evidenceSha:id,...e};
   });
  }
 };
 return port;
}
module.exports={policyDigestOf,buildFulltextFirestoreDraft};
