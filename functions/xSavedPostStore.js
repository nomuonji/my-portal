const { createHash, randomBytes, timingSafeEqual } = require('node:crypto');
const { getDocumentDb, FieldPath } = require('./documentDb');
const hash = value => createHash('sha256').update(value).digest('hex');
const ownerId = uid => hash(uid);
const keyRef = (db, owner) => db.collection('x_saved_capture_keys').doc(owner);
const postsRef = (db, owner) => db.collection('x_saved_posts_' + owner);
const database = () => getDocumentDb('(default)');
function invalid(message) { throw Object.assign(new Error(message), { status: 400 }); }
function unauthorized() { throw Object.assign(new Error('Unauthorized'), { status: 401 }); }
function normalize(raw) {
  if (!raw || typeof raw !== 'object') invalid('Invalid post');
  const id = raw.postId;
  if (typeof id !== 'string' || !/^\d{1,24}$/.test(id)) invalid('Invalid post ID');
  if (!['likes','bookmarks'].includes(raw.source)) invalid('Invalid source');
  const handle = raw.handle;
  if (typeof handle !== 'string' || !/^[A-Za-z0-9_]{1,15}$/.test(handle)) invalid('Invalid author');
  if (typeof raw.text !== 'string' || raw.text.length > 20000) invalid('Invalid text');
  const text = raw.text.trim();
  const media = Array.isArray(raw.media) ? [...new Set(raw.media.filter(u => {
    if (typeof u !== 'string' || u.length > 2000) return false;
    try { const p = new URL(u); return p.protocol === 'https:' && p.hostname === 'pbs.twimg.com' && !p.username && !p.password && !p.port && /^\/(media|ext_tw_video_thumb|amplify_video_thumb)\//.test(p.pathname); } catch { return false; }
  }))].slice(0, 8) : [];
  if (!text && !media.length) invalid('No displayed content');
  const postedAt = typeof raw.postedAt === 'string' && Number.isFinite(Date.parse(raw.postedAt)) ? new Date(raw.postedAt).toISOString() : null;
  const metrics = {};
  for (const k of ['likes','reposts','replies','bookmarks','views']) {
    const v = raw.metrics?.[k];
    if (typeof v === 'string' && v.length <= 80 && v.trim()) metrics[k] = v.trim();
  }
  return { postId:id, handle, url:'https://x.com/'+handle+'/status/'+id, text, media, postedAt, metrics, truncated:raw.truncated === true, source:raw.source };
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
async function capture(token, raw) {
  const match = /^xcap\.([a-f0-9]{64})\.[a-f0-9]{64}$/.exec(token || '');
  if (!match) unauthorized();
  const owner = match[1];
  const db = database();
  return db.runTransaction(async tx => {
    const key = await tx.get(keyRef(db, owner));
    const digest = key.exists && key.data().digest;
    if (typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest) || !timingSafeEqual(Buffer.from(digest,'hex'), Buffer.from(hash(token),'hex'))) unauthorized();
    const post = normalize(raw);
    const ref = postsRef(db, owner).doc(post.postId);
    const snapshot = await tx.get(ref);
    const previous = snapshot.exists ? snapshot.data() : null;
    const { source, ...fields } = post;
    const now = new Date().toISOString();
    // A collapsed preview must not overwrite a previously captured complete body.
    if (previous && !previous.truncated && (fields.truncated || !fields.text)) {
      fields.text = previous.text;
      fields.truncated = false;
    }
    if (previous && !fields.media.length) fields.media = previous.media || [];
    if (previous && !fields.postedAt) fields.postedAt = previous.postedAt || null;
    tx.set(ref, { ...fields, metrics:{ ...previous?.metrics, ...fields.metrics }, sources:{ ...previous?.sources, [source]:true }, firstSavedAt:previous?.firstSavedAt || now, savedAt:now });
    return { ok:true, postId:post.postId, duplicate:Boolean(previous) };
  });
}
async function list(uid, cursor) {
  let query = postsRef(database(), ownerId(uid)).orderBy('savedAt','desc').orderBy(FieldPath.documentId(),'desc');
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
async function remove(uid, id) {
  if (typeof id !== 'string' || !/^\d{1,24}$/.test(id)) invalid('Invalid post ID');
  await postsRef(database(), ownerId(uid)).doc(id).delete();
  return { ok:true };
}
module.exports = { normalize, issue, revoke, capture, list, remove };
