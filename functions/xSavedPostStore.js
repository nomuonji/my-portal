const { createHash, randomBytes, timingSafeEqual } = require('node:crypto');
const { getDocumentDb, FieldPath } = require('./documentDb');
const hash = value => createHash('sha256').update(value).digest('hex');
const ownerId = uid => hash(uid);
const keyRef = (db, owner) => db.collection('x_saved_capture_keys').doc(owner);
const postsRef = (db, owner, dataset='saved') => db.collection((dataset==='timeline'?'x_timeline_research_':'x_saved_posts_') + owner);
const database = () => getDocumentDb('(default)');
function invalid(message) { throw Object.assign(new Error(message), { status: 400 }); }
function unauthorized() { throw Object.assign(new Error('Unauthorized'), { status: 401 }); }

const clean = (v,max) => typeof v==='string' ? v.trim().slice(0,max) : '';
const obj = v => v && typeof v==='object' && !Array.isArray(v) ? v : {};
function safeUrl(value,host,path) {
  if(typeof value!=='string'||value.length>2000)return '';
  try {const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&(!host||u.hostname===host)&&(!path||path.test(u.pathname))?u.href:'';}catch{return '';}
}
function uniqueStrings(values,limit,max) {
  return Array.isArray(values)?[...new Set(values.map(v=>clean(v,max)).filter(Boolean))].slice(0,limit):[];
}
function mediaDetails(values) {
  return (Array.isArray(values)?values:[]).slice(0,12).flatMap(raw=>{
    const v=obj(raw),type=v.type;
    if(!['photo','video','gif'].includes(type))return [];
    const url=safeUrl(v.url,'pbs.twimg.com',/^\/(media|ext_tw_video_thumb|amplify_video_thumb|tweet_video_thumb)\//);
    const videoUrl=safeUrl(v.videoUrl,'video.twimg.com',/^\//);
    if(!url&&!videoUrl)return [];
    return [{type,...(url?{url}:{}),...(videoUrl?{videoUrl}:{}),...(clean(v.alt,1000)?{alt:clean(v.alt,1000)}:{}),...(numericId(v.mediaId)?{mediaId:v.mediaId}:{}),...Object.fromEntries(['width','height','durationMs'].filter(k=>Number.isSafeInteger(v[k])&&v[k]>=0).map(k=>[k,v[k]])),...(Array.isArray(v.videoVariants)?{videoVariants:v.videoVariants.slice(0,10).map(raw=>({contentType:clean(raw?.contentType,100),...(Number.isSafeInteger(raw?.bitrate)&&raw.bitrate>=0?{bitrate:raw.bitrate}:{})}))}:{})}];
  });
}
function context(raw) {
  const r=obj(raw),a=obj(r.author),q=obj(r.quote),out={};
  const author={};
  if(clean(a.displayName,300))author.displayName=clean(a.displayName,300);
  const avatar=safeUrl(a.avatarUrl,'pbs.twimg.com',/^\/profile_images\//);
  if(avatar)author.avatarUrl=avatar;
  if(typeof a.verified==='boolean')author.verified=a.verified;
  if(numericId(a.userId))author.userId=a.userId;
  if(clean(a.bio,4000))author.bio=clean(a.bio,4000);
  for(const k of ['followersCount','followingCount'])if(Number.isSafeInteger(a[k])&&a[k]>=0)author[k]=a[k];
  if(Object.keys(author).length)out.author=author;
  const links=(Array.isArray(r.links)?r.links:[]).slice(0,30).flatMap(raw=>{
    const v=obj(raw),url=safeUrl(v.url);
    return url?[{url,label:clean(v.label,300)}]:[];
  });
  if(links.length)out.links=links;
  for(const k of ['hashtags','mentions','replyTo']){const v=uniqueStrings(r[k],30,100);if(v.length)out[k]=v;}
  const media=mediaDetails(r.mediaDetails);if(media.length)out.mediaDetails=media;
  if(typeof q.postId==='string'&&/^\d{1,24}$/.test(q.postId)&&typeof q.handle==='string'&&/^[A-Za-z0-9_]{1,15}$/.test(q.handle)){
    out.quote={postId:q.postId,handle:q.handle,url:'https://x.com/'+q.handle+'/status/'+q.postId,text:bodyText(typeof q.text==='string'?q.text:''),truncated:q.truncated===true,mediaDetails:mediaDetails(q.mediaDetails),provenance:provenance(q.provenance,typeof q.text==='string'?q.text:'',q.truncated===true)};
    const at=clean(q.postedAt,100);if(Number.isFinite(Date.parse(at)))out.quote.postedAt=new Date(at).toISOString();
  }
  if(numericId(r.replyToPostId))out.replyToPostId=r.replyToPostId;
  if(clean(r.language,20))out.language=clean(r.language,20);
  const reply=clean(r.replyContext,1000);if(reply)out.replyContext=reply;
  const thread=clean(r.threadContext,1000);if(thread)out.threadContext=thread;
  if(Array.isArray(r.missing))out.missing=uniqueStrings(r.missing,20,80);
  return out;
}
function mergeContext(previous,next){
  const old=obj(previous),n=obj(next),merged={...old,...n};
  if(old.author||n.author)merged.author={...old.author,...n.author};
  if(old.quote&&n.quote&&old.quote.postId===n.quote.postId){
    merged.quote={...old.quote,...n.quote};
    preserveBody(old.quote,merged.quote);
    if(!n.quote.mediaDetails.length)merged.quote.mediaDetails=old.quote.mediaDetails||[];
  }
  return merged;
}
function metricHistory(previous,metrics,source,now){
  const history=Array.isArray(previous)?previous.slice(-99):[];
  if(!Object.keys(metrics).length)return Array.isArray(previous)?previous.slice(-100):[];
  return [...history,{observedAt:now,source,metrics}];
}


const MAX_TEXT=50000;
function bodyText(v){if(typeof v!=='string'||v.length>MAX_TEXT||Array.from(v).length>25000)invalid('Invalid or oversized post text');return v;}
function provenance(raw,text,truncated){
  const r=obj(raw);
  const field=['note_tweet.note_tweet_results.result.text','legacy.full_text','dom'].includes(r.textSourceField)?r.textSourceField:'dom';
  const observedAt=typeof r.observedAt==='string'&&Number.isFinite(Date.parse(r.observedAt))?new Date(r.observedAt).toISOString():null;
  return {textSourceField:field,textLengthUtf16:text.length,textLengthCodePoints:Array.from(text).length,completeness:field.startsWith('note_tweet')?'note-tweet-response':field==='legacy.full_text'?'legacy-response-unverified':truncated?'preview':'dom-unverified',...(observedAt?{observedAt}:{}),...(['Bookmarks','Likes'].includes(r.operation)?{operation:r.operation}:{})};
}
function textRank(p){const k=p?.provenance?.completeness;return k==='note-tweet-response'?4:k==='legacy-response-unverified'?2:k==='dom-unverified'?2:p?.textStatus==='archive-unverified'?1:p?.truncated?0:p?.text?2:0;}
function preserveBody(previous,fields){
  if(!previous?.text)return;
  const a=textRank(previous),b=textRank(fields);
  if(!fields.text||a>b||(a===b&&previous.text.length>fields.text.length)){
    fields.text=previous.text;fields.truncated=previous.truncated;
    fields.textStatus=previous.textStatus||(!previous.truncated?'captured':'preview');
    if(previous.provenance)fields.provenance=previous.provenance;else delete fields.provenance;
  }
}
const numericId=v=>typeof v==='string'&&/^\d{1,24}$/.test(v)?v:'';

function normalize(raw) {
  if (!raw || typeof raw !== 'object') invalid('Invalid post');
  const id = raw.postId;
  if (typeof id !== 'string' || !/^\d{1,24}$/.test(id)) invalid('Invalid post ID');
  if (!['likes','bookmarks','timeline'].includes(raw.source)) invalid('Invalid source');
  const handle = raw.handle;
  if (typeof handle !== 'string' || !/^[A-Za-z0-9_]{1,15}$/.test(handle)) invalid('Invalid author');
  const text = bodyText(raw.text);
  const media = Array.isArray(raw.media) ? [...new Set(raw.media.filter(u => {
    if (typeof u !== 'string' || u.length > 2000) return false;
    try { const p = new URL(u); return p.protocol === 'https:' && p.hostname === 'pbs.twimg.com' && !p.username && !p.password && !p.port && /^\/(media|ext_tw_video_thumb|amplify_video_thumb)\//.test(p.pathname); } catch { return false; }
  }))].slice(0, 8) : [];
  if (!text && !media.length) invalid('No displayed content');
  const postedAt = typeof raw.postedAt === 'string' && Number.isFinite(Date.parse(raw.postedAt)) ? new Date(raw.postedAt).toISOString() : null;
  const metrics = {};
  for (const k of ['likes','reposts','replies','bookmarks','views','quotes']) {
    const v = raw.metrics?.[k];
    if (typeof v === 'string' && v.length <= 80 && v.trim()) metrics[k] = v.trim();
  }
  const ctx=context(raw.context);
  let research;
  if(raw.source==='timeline'){
    const len=Array.from(text.trim()).length;
    if(len<12||len>500||raw.truncated===true||media.length||ctx.mediaDetails?.length||ctx.quote||ctx.links?.length||/https?:\/\//i.test(text))invalid('Timeline research requires standalone text');
    const rule=obj(raw.research);
    if(!['balanced','strict','discovery'].includes(rule.preset)||rule.version!==1)invalid('Invalid research rule');
    research={version:1,preset:rule.preset,kind:'text-engagement-candidate',metricSource:'displayed',...(Number.isFinite(rule.ageHours)&&rule.ageHours>=0?{ageHours:Math.round(rule.ageHours*10)/10}:{})};
  }
  return { ...(research?{research}:{}), postId:id, handle, url:'https://x.com/'+handle+'/status/'+id, text, media, postedAt, metrics, truncated:raw.truncated === true, provenance:provenance(raw.provenance,text,raw.truncated===true), context:ctx, source:raw.source };
}
async function issue(uid) {
  const owner = ownerId(uid);
  const token = 'xcap.' + owner + '.' + randomBytes(32).toString('hex');
  await keyRef(database(), owner).set({ digest:hash(token), issuedAt:new Date().toISOString() });
  return { token };
}
async function revoke(uid) {
  await keyRef(database(), ownerId(uid)).delete();
  return { ok:true };
}
function writeCapture(tx,ref,post,previous,now) {
    const { source, ...fields } = post;
    // A collapsed preview must not overwrite a previously captured complete body.
    fields.textStatus=fields.truncated?'preview':'captured';
    preserveBody(previous,fields);
    if (previous && !fields.media.length) fields.media = previous.media || [];
    if (previous && !fields.postedAt) fields.postedAt = previous.postedAt || null;
    fields.context=mergeContext(previous?.context,fields.context);
    if(previous?.archiveLikes)fields.archiveLikes=previous.archiveLikes;

    tx.set(ref, { ...fields, metricHistory:metricHistory(previous?.metricHistory,post.metrics,source,post.provenance.observedAt||now), metrics:{ ...previous?.metrics, ...fields.metrics }, sources:{ ...previous?.sources, [source]:true }, firstSavedAt:previous?.firstSavedAt || now, savedAt:now });
    return { ok:true, postId:post.postId, duplicate:Boolean(previous), verification:{
      version:1, source, textSourceField:fields.provenance?.textSourceField||null,
      completeness:fields.provenance?.completeness||fields.textStatus||null,
      storedLengthUtf16:fields.text.length, storedLengthCodePoints:Array.from(fields.text).length,
      submittedTextMatches:fields.text===post.text,
      quoteId:fields.context.quote?.postId||null,
      quoteLengthUtf16:fields.context.quote?.text?.length??null,
      quoteTextSourceField:fields.context.quote?.provenance?.textSourceField||null,
      metricFields:Object.keys(post.metrics), hasAuthorId:Boolean(fields.context.author?.userId),
      mediaCount:fields.context.mediaDetails?.length||0
    } };
}
async function captureBatch(token,rawPosts) {
  const match = /^xcap\.([a-f0-9]{64})\.[a-f0-9]{64}$/.exec(token || '');
  if (!match) unauthorized();
  if (!Array.isArray(rawPosts)||rawPosts.length<1||rawPosts.length>20)invalid('Expected 1–20 posts');
  const owner=match[1],db=database();
  return db.runTransaction(async tx=>{
    const key=await tx.get(keyRef(db,owner));
    const digest=key.exists&&key.data().digest;
    if(typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest)||!timingSafeEqual(Buffer.from(digest,'hex'),Buffer.from(hash(token),'hex')))unauthorized();
    const rows=[],results=new Array(rawPosts.length),seen=new Set();
    for(let index=0;index<rawPosts.length;index++){
      const raw=rawPosts[index];
      let post;
      try{
        post=normalize(raw);
        const seenKey=(post.source==='timeline'?'timeline':'saved')+':'+post.postId;
        if(seen.has(seenKey))invalid('Duplicate post ID in batch');
        seen.add(seenKey);
      }catch(error){
        if(error?.status!==400)throw error;
        results[index]={ok:false,index,status:400,error:error.message};
        continue;
      }
      const ref=postsRef(db,owner,post.source==='timeline'?'timeline':'saved').doc(post.postId);
      const snap=await tx.get(ref);
      rows.push({index,ref,post,previous:snap.exists?snap.data():null});
    }
    // Firestore requires all transaction reads to precede writes. Turso uses the same contract.
    const now=new Date().toISOString();
    for(const row of rows)results[row.index]={...writeCapture(tx,row.ref,row.post,row.previous,now),index:row.index};
    return {ok:true,results};
  });
}
async function capture(token,raw) {
  const result=(await captureBatch(token,[raw])).results[0];
  if(!result.ok)invalid(result.error);
  const {index,...receipt}=result;
  return receipt;
}
async function importLikes(uid, raw, archiveCapturedAt) {
  if(!Array.isArray(raw)||raw.length<1||raw.length>40)invalid('Expected 1–40 archive posts');
  if(typeof archiveCapturedAt!=='string'||!Number.isFinite(Date.parse(archiveCapturedAt)))invalid('Invalid archive date');
  const archiveAt=new Date(archiveCapturedAt).toISOString();
  const posts=new Map();
  for(const p of raw){
    if(typeof p?.postId!=='string'||!/^\d{1,24}$/.test(p.postId)||typeof p.text!=='string'||p.text.length>20000)invalid('Invalid archive post');
    if(posts.has(p.postId))invalid('Duplicate archive ID in batch');
    posts.set(p.postId,p.text);
  }
  const db=database(),collection=postsRef(db,ownerId(uid));
  return db.runTransaction(async tx=>{
    const reads=[];
    for(const [id,text] of posts){
      const ref=collection.doc(id),snap=await tx.get(ref);
      reads.push({id,text,ref,previous:snap.exists?snap.data():null});
    }
    let created=0,existing=0,missingText=0;
    const now=new Date().toISOString();
    for(const {id,text,ref,previous} of reads){
      if(!text.trim())missingText++;
      const archiveLikes={capturedAt:archiveAt,text};
      if(previous){
        existing++;
        const next={...previous,sources:{...previous.sources,likes:true},archiveLikes:previous.archiveLikes?.capturedAt>archiveAt?previous.archiveLikes:archiveLikes};
        if(!previous.text&&text.trim()){next.text=text;next.truncated=true;next.textStatus='archive-unverified';}
        tx.set(ref,next);
      }else{
        created++;
        tx.set(ref,{postId:id,handle:null,url:'https://x.com/i/web/status/'+id,text,media:[],postedAt:null,metrics:{},metricHistory:[],context:{missing:['投稿者','投稿日時','反応指標','メディア']},truncated:true,textStatus:text.trim()?'archive-unverified':'missing',sources:{likes:true},archiveLikes,firstSavedAt:now,savedAt:now});
      }
    }
    return {ok:true,created,existing,missingText,total:reads.length};
  });
}
async function list(uid, cursor, dataset='saved') {
  if(!['saved','timeline'].includes(dataset))invalid('Invalid dataset');
  let query = postsRef(database(), ownerId(uid),dataset).orderBy('savedAt','desc').orderBy(FieldPath.documentId(),'desc');
  if (cursor) {
    let parsed;
    try { parsed = JSON.parse(Buffer.from(cursor,'base64url').toString('utf8')); } catch { invalid('Invalid cursor'); }
    if (!Array.isArray(parsed) || !/^\d{1,24}$/.test(parsed[1]) || typeof parsed[0] !== 'string' || !Number.isFinite(Date.parse(parsed[0]))) invalid('Invalid cursor');
    query = query.startAfter(parsed[0], parsed[1]);
  }
  const snapshot = await query.limit(51).get();
  const items = snapshot.docs.slice(0,50).map(d => d.data());
  const last = items[items.length-1];
  return { items, nextCursor:snapshot.docs.length > 50 ? Buffer.from(JSON.stringify([last.savedAt,last.postId])).toString('base64url') : null };
}
async function remove(uid, id, dataset='saved') {
  if(!['saved','timeline'].includes(dataset))invalid('Invalid dataset');
  if (typeof id !== 'string' || !/^\d{1,24}$/.test(id)) invalid('Invalid post ID');
  await postsRef(database(), ownerId(uid),dataset).doc(id).delete();
  return { ok:true };
}
module.exports = { normalize, issue, revoke, capture, captureBatch, importLikes, list, remove };
