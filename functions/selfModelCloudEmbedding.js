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
 if(!Array.isArray(texts)||!texts.length||texts.length>32||texts.some(t=>typeof t!=='string'||!t.trim()||Array.from(t).length>1200))err('SELF_MODEL_EMBEDDING_INVALID');
 const input=texts.map(t=>role==='query'?'task: search result | query: '+t:'title: none | text: '+t);
 let response;
 try{response=await fetcher('https://api.cloudflare.com/client/v4/accounts/'+c.account+'/ai/run/'+helper.MODEL.model,{method:'POST',headers:{Authorization:'Bearer '+c.token,'Content-Type':'application/json'},body:JSON.stringify({input,dimensions:768,encoding_format:'float'}),redirect:'error',signal:AbortSignal.timeout(8000)});}catch{err('SELF_MODEL_EMBEDDING_PROVIDER_UNAVAILABLE',503);}
 if(!response.ok)err([402,429].includes(response.status)?'SELF_MODEL_EMBEDDING_FREE_LIMIT':'SELF_MODEL_EMBEDDING_PROVIDER_UNAVAILABLE',503);
 const body=await response.json().catch(()=>null),result=body?.result??body;
 if(body?.success===false||result?.model!==helper.MODEL.model||!Array.isArray(result.data)||result.data.length!==texts.length)err('SELF_MODEL_EMBEDDING_PROVIDER_INVALID',503);
 const ordered=[...result.data].sort((a,b)=>a.index-b.index);
 if(ordered.some((r,i)=>r.index!==i))err('SELF_MODEL_EMBEDDING_PROVIDER_INVALID',503);
 return ordered.map(r=>normalize(r.embedding));
}
// Deterministic two-component PCA by power iteration on centered vectors; never use display coordinates for retrieval.
function project(vectors){
 const d=768,n=vectors.length,mean=Array(d).fill(0);for(const v of vectors)for(let j=0;j<d;j++)mean[j]+=v[j]/n;
 const centered=vectors.map(v=>v.map((x,j)=>x-mean[j]));
 const axes=[];
 for(let k=0;k<2;k++){
  let a=Array.from({length:d},(_,i)=>Math.sin((i+1)*(k+1)*1.618));
  const orth=x=>{for(const b of axes){const p=dot(x,b);x=x.map((v,i)=>v-p*b[i]);}const norm=Math.sqrt(dot(x,x));return norm>1e-12?x.map(v=>v/norm):Array(d).fill(0);};
  a=orth(a);
  for(let step=0;step<24;step++){
   const next=Array(d).fill(0);for(const v of centered){const p=dot(v,a);for(let j=0;j<d;j++)next[j]+=p*v[j];}
   a=orth(next);
  }
  axes.push(a);
 }
 return centered.map(v=>axes.map(a=>dot(v,a)));
}
async function sync(uid,deps={}){
 if(!config(deps.read||env))err('SELF_MODEL_EMBEDDING_SETUP_REQUIRED',409);
 const input=await store.embeddingInput(uid),rows=input.source.preparedChunks;
 const vectors=new Map((input.prior?.rows||[]).map(r=>[r.sha256,r.vector]));
 const missing=[...new Map(rows.filter(r=>!vectors.has(r.sha256)).map(r=>[r.sha256,r.text])).entries()];
 if(missing.length>200)err('SELF_MODEL_EMBEDDING_BATCH_CAPACITY',409);
 // Limit concurrency, no automatic retries or paid fallback. All data remain in server-side pipes.
 const batches=[];for(let i=0;i<missing.length;i+=32)batches.push(missing.slice(i,i+32));
 for(let i=0;i<batches.length;i+=3)await Promise.all(batches.slice(i,i+3).map(async batch=>{const vals=await embed(batch.map(x=>x[1]),'document',deps);batch.forEach((x,j)=>vectors.set(x[0],vals[j]));}));
 const v=rows.map(r=>vectors.get(r.sha256)),xy=project(v);
 const result={schemaVersion:2,embedding:helper.MODEL,sourceRevision:input.source.revision,rows:rows.map(({text,...r},i)=>({...r,vector:encode(v[i]),x:xy[i][0],y:xy[i][1]}))};
 const saved=await store.saveEmbeddingIndex(uid,result);
 const verified=await store.getEmbeddingIndex(uid);
 if(verified.status!=='ready'||verified.index.sourceRevision!==saved.sourceRevision||verified.recordCount!==input.source.records.length||verified.index.rows.length!==rows.length)err('SELF_MODEL_EMBEDDING_READBACK_MISMATCH',409);
 return {...saved,recomputed:missing.length,verified:true};
}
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
   if(index.status!=='ready'){await sync(uid,deps);index=await store.getEmbeddingIndex(uid);}
   if(index.status==='ready')mode='semantic';
  }catch(e){reason=/^SELF_MODEL_[A-Z_]+$/.test(e?.message||'')?e.message:'SELF_MODEL_EMBEDDING_UNAVAILABLE';}
 }else reason='SELF_MODEL_EMBEDDING_SETUP_REQUIRED';
 source=(await store.embeddingInput(uid)).source;
 if(mode==='semantic'&&index.index.sourceRevision!==source.revision){mode='lexical';reason='SELF_MODEL_REVISION_CONFLICT';}
 let q=null;
 if(mode==='semantic'){try{[q]=await embed([query],'query',deps);}catch(e){mode='lexical';reason=e.message;}}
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
module.exports={config,embed,normalize,encode,project,search,sync,lexical};
