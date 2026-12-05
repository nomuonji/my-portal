'use strict';
const crypto = require('node:crypto');
const { getDocumentDb, FieldValue, FieldPath } = require('./documentDb');
const db = () => getDocumentDb(process.env.AGENT_IDEAS_DATABASE_ID || '(default)');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const materialRef = (d,id) => d.collection('learningMaterials').doc(id);
const fail = (message,status=400) => Object.assign(new Error(message),{status});
// Manual source capture only. No inbox creation, receive operation or scheduled job.
const configRef = d => d.collection('learningInboxConfig').doc('sender');
async function authorized(key) {
  if(typeof key!=='string'||key.length>100) return false;
  const s=await configRef(db()).get();
  const expected=s.data()?.keyHash;
  return typeof expected==='string' && /^[0-9a-f]{64}$/.test(expected) &&
    crypto.timingSafeEqual(Buffer.from(hash(key),'hex'),Buffer.from(expected,'hex'));
}

async function rotateKey() {
  const key='learn-'+crypto.randomBytes(32).toString('hex');
  await configRef(db()).set({keyHash:hash(key),updatedAt:FieldValue.serverTimestamp()});
  return {key,configured:true};
}
function normalize(post) {
  if(!post||typeof post!=='object'||Array.isArray(post)) throw fail('Invalid post');
  if(post.truncated!==false||post.articleIncomplete===true) throw fail('Complete source text required');
  const platform=post.platform, postId=post.postId;
  if(!['x','threads'].includes(platform)||typeof postId!=='string'||!(platform==='x'?/^\d{1,24}$/:/^[A-Za-z0-9_-]{1,100}$/).test(postId)) throw fail('Invalid post identity');
  let url; try{url=new URL(post.url)}catch{throw fail('Invalid post URL')}
  const host=platform==='x'?'x.com':'www.threads.com';
  const prefix=platform==='x'?'/status/':'/post/';
  if(url.protocol!=='https:'||url.hostname!==host||!url.pathname.endsWith(prefix+postId)||url.username||url.password||url.port) throw fail('Invalid post URL');
  if(typeof post.text!=='string'||(!post.text.trim()&&!(Array.isArray(post.media)&&post.media.length))) throw fail('Empty post');
  // Preserve the observed source fields; never store credentials or arbitrary extra fields.
  const raw=JSON.stringify({platform,postId,url:url.href,author:post.author||{},text:post.text,rawText:post.rawText||'',createdAt:post.createdAt||null,lang:post.lang||'',metrics:post.metrics||{},media:post.media||[],links:post.links||[],quoted:post.quoted||null,context:post.context||'',truncated:Boolean(post.truncated)});
  if(Buffer.byteLength(raw)>128000) throw fail('Post exceeds 128 KB',413);
  return {raw,postKey:platform+':'+postId,sourceUrl:url.href,truncated:Boolean(post.truncated),id:hash(raw)};
}

async function capture(post) {
  const item=normalize(post), d=db(), receipt=materialRef(d,item.id);
  return d.runTransaction(async tx=>{
    const saved=await tx.get(receipt);
    if(saved.exists){
      const v=saved.data();
      if(v.raw!==item.raw||hash(v.raw)!==item.id) throw fail('Material integrity conflict',409);
      return {id:item.id,status:'received',duplicate:true};
    }
    tx.set(receipt,{...item,space:'agent-memory',learningStatus:'unverified',receivedAt:FieldValue.serverTimestamp()});
    return {id:item.id,status:'received',duplicate:false};
  });
}
async function submitRequest(request) {
  if(request.method!=='POST') throw fail('Method not allowed',405);
  const match=/^Bearer ([^\s]+)$/i.exec(request.headers.get('authorization')||'');
  if(!match||!await authorized(match[1])) throw fail('Unauthorized',401);
  const raw=await request.text();
  if(Buffer.byteLength(raw)>160000) throw fail('Request exceeds size limit',413);
  let body;try{body=JSON.parse(raw);}catch{throw fail('Invalid JSON');}
  if(body&&body.ping===true&&Object.keys(body).length===1) return {ok:true,scope:'learning-inbox-submit'};
  return {ok:true,...await capture(body)};
}
// Keep historical inbox read-only.
async function list(input={}) {
  const limit=Math.min(Math.max(Math.floor(Number(input.limit)||10),1),30);
  const snap=await db().collection('learningInbox').orderBy('createdAt','asc').limit(limit).get();
  return {items:snap.docs.map(doc=>{const v=doc.data();return {id:doc.id,postKey:v.postKey,sourceUrl:v.sourceUrl,truncated:v.truncated,createdAt:v.createdAt?.toDate?.()?.toISOString()||v.createdAt};}),count:snap.docs.length};
}
function validId(id) {
  if(typeof id!=='string'||!(/^[0-9a-f]{64}$/).test(id)) throw fail('Invalid learning item id');
  return id;
}
async function materials(input={}) {
  const limit=Math.min(Math.max(Math.floor(Number(input.limit)||10),1),30);
  const d=db();
  let q=d.collection('learningMaterials').orderBy('receivedAt','desc').orderBy(FieldPath.documentId(),'desc');
  if(input.before){
    const cursor=await materialRef(d,validId(input.before)).get();
    if(!cursor.exists) throw fail('Cursor not found',404);
    q=q.startAfter(cursor.data().receivedAt,cursor.id);
  }
  const s=await q.limit(limit).get();
  return {items:s.docs.map(doc=>{const v=doc.data();return {id:doc.id,postKey:v.postKey,sourceUrl:v.sourceUrl,truncated:v.truncated,learningStatus:v.learningStatus,receivedAt:v.receivedAt?.toDate?.()?.toISOString()||v.receivedAt};}),count:s.docs.length};
}
async function getMaterial(input={}) {
  const id=validId(input.id), s=await materialRef(db(),id).get();
  if(!s.exists) throw fail('Learning material not found',404);
  const v=s.data();
  if(hash(v.raw)!==id) throw fail('Material integrity failure',409);
  return {id,space:'agent-memory',learningStatus:v.learningStatus,sourceUrl:v.sourceUrl,post:JSON.parse(v.raw)};
}
module.exports={list,materials,getMaterial,submitRequest,rotateKey};
