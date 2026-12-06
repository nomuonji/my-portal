'use strict';
const helper=require('./selfModelEmbedding');
const store=require('./selfModelStore');
const {err}=require('./selfModelSchema');
const env=n=>{try{return process.env[n]||globalThis.Netlify?.env?.get(n)||'';}catch{return process.env[n]||'';}};
function config(read=env){
 const account=read('WORLDVIEW_CF_ACCOUNT_ID'),token=read('WORLDVIEW_CF_AI_TOKEN');
 if(!account||!token||!/^[a-f0-9]{32}$/i.test(account))return null;
 // Only an owner-confirmed Workers Free account may be used. Never enable paid plans.
 if(read('WORLDVIEW_CF_FREE_ONLY')!=='confirmed-free')return null;
 return {account,token};
}
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
function normalize(v){if(!Array.isArray(v)||v.length!==768||v.some(x=>typeof x!=='number'||!Number.isFinite(x)))err('SELF_MODEL_EMBEDDING_INVALID');const n=Math.sqrt(dot(v,v));if(!Number.isFinite(n)||n<=0)err('SELF_MODEL_EMBEDDING_INVALID');return v.map(x=>x/n);}
function encode(v){const b=Buffer.alloc(3072);v.forEach((x,i)=>b.writeFloatLE(x,i*4));return b.toString('base64');}
async function embed(texts,role,{read=env,fetcher=fetch}={}){
 const c=config(read);if(!c)err('SELF_MODEL_EMBEDDING_SETUP_REQUIRED',409);
 if(role!=='query')err('SELF_MODEL_EMBEDDING_QUERY_ONLY');
 if(!Array.isArray(texts)||!texts.length||texts.length>32||texts.some(t=>typeof t!=='string'||!t.trim()||Array.from(t).length>1200))err('SELF_MODEL_EMBEDDING_INVALID');
 const input=texts.map(t=>'task: search result | query: '+t);
 let response;
 try{response=await fetcher('https://api.cloudflare.com/client/v4/accounts/'+c.account+'/ai/run/@cf/google/embeddinggemma-2',{method:'POST',headers:{Authorization:'Bearer '+c.token,'Content-Type':'application/json'},body:JSON.stringify({input,dimensions:768,encoding_format:'float'}),redirect:'error',signal:AbortSignal.timeout(8000)});}catch{err('SELF_MODEL_EMBEDDING_PROVIDER_UNAVAILABLE',503);}
 if(!response.ok)err([402,429].includes(response.status)?'SELF_MODEL_EMBEDDING_FREE_LIMIT':'SELF_MODEL_EMBEDDING_PROVIDER_UNAVAILABLE',503);
 const body=await response.json().catch(()=>null),result=body?.result??body;
 if(body?.success===false||(result?.model&&result.model!=='@cf/google/embeddinggemma-2')||!Array.isArray(result.data)||result.data.length!==texts.length)err('SELF_MODEL_EMBEDDING_PROVIDER_INVALID',503);
 const ordered=[...result.data].sort((a,b)=>a.index-b.index);
 if(ordered.some((r,i)=>r.index!==i))err('SELF_MODEL_EMBEDDING_PROVIDER_INVALID',503);
 return ordered.map(r=>normalize(r.embedding));
}
// Public query canaries detect incompatible model revisions. No owner documents are sent to Cloudflare.
async function compatibleQueries(queries,index,deps={}){
 const vectors=await embed([...helper.CANARIES,...queries],'query',deps);
 const reference=index.canaries;
 if(!Array.isArray(reference)||reference.length!==helper.CANARIES.length)err('SELF_MODEL_EMBEDDING_COMPATIBILITY_REQUIRED',409);
 if(reference.some((v,i)=>dot(helper.decode(v),vectors[i])<0.99))err('SELF_MODEL_EMBEDDING_INCOMPATIBLE',409);
 return vectors.slice(helper.CANARIES.length);
}
async function compatibleQuery(query,index,deps={}){return (await compatibleQueries([query],index,deps))[0];}
function tokens(s){const t=s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu,'');const c=Array.from(t);return new Set(c.length<2?c:c.slice(1).map((x,i)=>c[i]+x));}
function lexical(q,s){const a=tokens(q),b=tokens(s);return [...a].filter(x=>b.has(x)).length/Math.max(1,a.size);}
async function search(uid,args={},deps={}){
 const query=args.query,limit=args.limit??8;
 if(typeof query!=='string'||!query.trim()||Array.from(query).length>1000||!Number.isInteger(limit)||limit<1||limit>20||(args.kind!==undefined&&!helper.LABELS[args.kind]))err('SELF_MODEL_INVALID');
 let mode='lexical',reason=null,source,index;
 // Refresh on demand after owner model changes; keep the same provider and representation.
 if(config(deps.read||env)){
  try{
   index=await store.getEmbeddingIndex(uid);
   if(index.status==='ready')mode='semantic';else reason='SELF_MODEL_EMBEDDING_INDEX_STALE';
  }catch(e){reason=/^SELF_MODEL_[A-Z_]+$/.test(e?.message||'')?e.message:'SELF_MODEL_EMBEDDING_UNAVAILABLE';}
 }else reason='SELF_MODEL_EMBEDDING_SETUP_REQUIRED';
 source=(await store.embeddingInput(uid)).source;
 if(mode==='semantic'&&index.index.sourceRevision!==source.revision){mode='lexical';reason='SELF_MODEL_REVISION_CONFLICT';}
 let q=null;
 if(mode==='semantic'){try{q=await compatibleQuery(query,index.index,deps);}catch(e){mode='lexical';reason=e.message;}}
 const byId=new Map(source.records.map(r=>[r.id,r])),best=new Map(),stored=new Map((index?.index?.rows||[]).map(r=>[r.id,r]));
 const superseded=new Set(source.records.map(r=>r.data.supersedes).filter(Boolean));
 for(const row of source.preparedChunks){
  if(args.kind&&row.recordKind!==args.kind||(!args.includeSuperseded&&superseded.has(row.recordId)))continue;
  const score=mode==='semantic'?dot(q,helper.decode(stored.get(row.id).vector)):lexical(query,row.text);
  if(mode==='lexical'&&score===0)continue;
  if(!best.has(row.recordId)||best.get(row.recordId).score<score)best.set(row.recordId,{record:byId.get(row.recordId),score,provenance:row.provenance,matchedText:row.text});
 }
 const matches=[...best.values()].sort((a,b)=>b.score-a.score).slice(0,limit);
 const related=new Map();
 for(const x of matches){const d=x.record.data;for(const id of [...(d.evidence||[]),...(d.evidenceRefs||[]),...(d.counterEvidenceRefs||[]),...(d.axes||[]),...(d.questionRefs||[]),...(d.aspectLinks||[]),d.axisId,d.roleModelId,d.supersedes].filter(Boolean)){if(byId.has(id)&&!matches.some(m=>m.record.id===id)&&related.size<20)related.set(id,byId.get(id));}}
 return {mode,reason,sourceRevision:source.revision,matches,related:[...related.values()],note:'Similarity is not agreement or owner endorsement. Hypotheses and open questions remain distinct.'};
}
module.exports={config,embed,normalize,encode,compatibleQuery,compatibleQueries,search,lexical};
