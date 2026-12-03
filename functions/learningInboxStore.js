'use strict';
const crypto = require('node:crypto');
const { getDocumentDb, FieldPath } = require('./documentDb');
const db = () => getDocumentDb(process.env.AGENT_IDEAS_DATABASE_ID || '(default)');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const materialRef = (d,id) => d.collection('learningMaterials').doc(id);
const fail = (message,status=400) => Object.assign(new Error(message),{status});
// Retired handoff: retain only historical readers. No new submission, key, or receive operations.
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
module.exports={list,materials,getMaterial};
