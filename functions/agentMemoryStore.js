'use strict';
const crypto = require('node:crypto');
const {getDocumentDb,FieldValue,FieldPath}=require('./documentDb');
const db=()=>getDocumentDb(process.env.AGENT_IDEAS_DATABASE_ID||'(default)');
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const required=(value,max,name)=>{
  if(typeof value!=='string'||!value.trim()||value.length>max)throw fail(name+' is required, max '+max);
  return value.trim();
};
function optional(value,max,name){
  return value===undefined||value===''?'':required(value,max,name);
}
function strings(value,max,n,name){
  if(value===undefined)return [];
  if(!Array.isArray(value)||value.length>max)throw fail('Invalid '+name);
  return [...new Set(value.map(v=>required(v,n,name)))];
}
const idValid=id=>typeof id==='string'&&/^[0-9a-f]{64}$/.test(id);
const serialize=(doc)=>{const v=doc.data();return {id:doc.id,...v,createdAt:v.createdAt?.toDate?.()?.toISOString()||v.createdAt};};
async function save(input={}){
  if(input.confirm!==true)throw fail('confirm=true required');
  const kind=input.kind;
  if(!['research','experience','hypothesis'].includes(kind))throw fail('Invalid memory kind');
  const entry={
    kind,title:required(input.title,220,'title'),observation:required(input.observation,12000,'observation'),
    inference:optional(input.inference,12000,'inference'),counterexamples:optional(input.counterexamples,6000,'counterexamples'),
    application:optional(input.application,6000,'application'),validation:optional(input.validation,6000,'validation'),
    domains:strings(input.domains,12,80,'domains'),sourceUrls:strings(input.sourceUrls,20,1000,'sourceUrls'),
    materialIds:strings(input.materialIds,20,64,'materialIds'),legacyEventIds:strings(input.legacyEventIds,20,160,'legacyEventIds'),
    status:'candidate',space:'agent-memory'
  };
  if(!entry.domains.length)throw fail('At least one domain required');
  if(entry.materialIds.some(id=>!idValid(id)))throw fail('Invalid material ID');
  for(const url of entry.sourceUrls){try{if(!['https:','http:'].includes(new URL(url).protocol))throw Error()}catch{throw fail('Invalid source URL')}}
  if(!entry.materialIds.length&&!entry.sourceUrls.length&&!entry.legacyEventIds.length&&kind==='research')throw fail('Research requires source evidence');
  const id=hash(JSON.stringify(entry)),d=db(),ref=d.collection('agentMemories').doc(id);
  await d.runTransaction(async tx=>{
    const existing=await tx.get(ref);
    if(existing.exists)return;
    const sources=await Promise.all(entry.materialIds.map(id=>tx.get(d.collection('learningMaterials').doc(id))));
    if(sources.some(x=>!x.exists))throw fail('Source material not found',409);
    tx.set(ref,{...entry,createdAt:FieldValue.serverTimestamp()});
  });
  return serialize(await ref.get());
}
async function get(input={}){
  if(!idValid(input.id))throw fail('Invalid memory ID');
  const snap=await db().collection('agentMemories').doc(input.id).get();
  if(!snap.exists)throw fail('Memory not found',404);
  return serialize(snap);
}
async function list(input={},discovery={}){
  const limit=Math.min(Math.max(Math.floor(Number(input.limit)||20),1),50),d=db();
  const collection=d.collection('agentMemories');
  const domain=input.domain?required(input.domain,80,'domain'):'';
  const search=String(input.query||'').toLowerCase().trim();
  const knowledgeOnly=discovery.knowledgeOnly===true;
  const isKnowledgeMemory=require('./memoryEligibility').isKnowledgeMemory;
  const source=knowledgeOnly&&typeof collection.knowledgeMemories==='function'?collection.knowledgeMemories():collection;
  const base=source.orderBy('createdAt','desc').orderBy(FieldPath.documentId(),'desc');
  let cursor=null;
  if(input.before){
    if(!idValid(input.before))throw fail('Invalid cursor');
    cursor=await collection.doc(input.before).get();
    if(!cursor.exists)throw fail('Cursor not found',404);
  }
  // Preserve the original first-page cost. Only skip empty filtered pages,
  // with a finite scan budget and a cursor at the last consumed document.
  const scanTerms=Array.isArray(discovery.scanTerms)?discovery.scanTerms.slice(0,8):[];
  const defaultBudget=domain||search||scanTerms.length?1000:limit;
  const budget=Number.isInteger(discovery.scanBudget)?Math.min(defaultBudget,Math.max(1,discovery.scanBudget)):defaultBudget;
  const terms=Array.isArray(discovery.matchTerms)?discovery.matchTerms.slice(0,20):[];
  const normalize=s=>String(s??'').normalize('NFKC').toLowerCase();
  // Legacy metadata may predate the current save schema. Do not invent a
  // domain from a scalar or let one malformed record abort the entire scan.
  const stringArray=value=>Array.isArray(value)?value.filter(x=>typeof x==='string'):[];
  const items=[];
  let scanned=0, reads=0, exhausted=false;
  while(scanned<budget&&(scanTerms.length||items.length===0)){
    const size=Math.min(scanned===0?limit:100,budget-scanned);
    const q=cursor?base.startAfter(cursor.data().createdAt,cursor.id):base;
    const snap=await q.limit(size).get();
    reads+=snap.docs.length;
    if(!snap.docs.length){exhausted=true;break;}
    let consumed=0;
    for(const doc of snap.docs){
      cursor=doc;scanned++;consumed++;
      const v=serialize(doc);
      if(knowledgeOnly&&!isKnowledgeMemory(v))continue;
      const domains=stringArray(v.domains),sourceUrls=stringArray(v.sourceUrls),materialIds=stringArray(v.materialIds),legacyEventIds=stringArray(v.legacyEventIds);
      const full=[v.id,v.title,v.observation,v.inference,v.counterexamples,v.application,v.validation,...domains,...sourceUrls,...materialIds,...legacyEventIds].join(' ');
      const hay=normalize(full);
      if((!domain||domains.includes(domain))&&(!search||hay.includes(normalize(search)))&&(!scanTerms.length||(!['archived','rejected'].includes(v.status)&&scanTerms.some(t=>hay.includes(normalize(t)))))){
        const {id,kind,title,status,createdAt}=v;
        items.push({id,kind,title,domains,status,createdAt,materialIds,sourceUrls,...(input.preview===true?{preview:{observation:String(v.observation||'').slice(0,360),inference:String(v.inference||'').slice(0,360),validation:String(v.validation||'').slice(0,320)}}:{}),...(terms.length?{matchedTerms:terms.filter(t=>hay.includes(normalize(t)))}:{})});
      }
      if(!scanTerms.length&&items.length===limit)break;
    }
    if(consumed===snap.docs.length&&snap.docs.length<size){exhausted=true;break;}
  }
  return {items,count:items.length,nextCursor:exhausted?null:cursor?.id||null,...(terms.length||discovery.scanBudget!==undefined?{readCount:reads,cursorReads:input.before?1:0}: {})};
}
module.exports={save,get,list};
