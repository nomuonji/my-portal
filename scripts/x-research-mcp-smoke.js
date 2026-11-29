const {test}=require('node:test');
const assert=require('node:assert/strict');
const {TOOLS,list,resolveOwnerUid,requireSecureAccess}=require('../functions/xResearchMcp');
const owner='owner-a';
const email='owner@example.com';
const auth={
  getUser:async uid=>({uid,disabled:false}),
  getUserByEmail:async e=>({uid:owner,email:e,emailVerified:true,disabled:false})
};
const cursorOf=row=>Buffer.from(JSON.stringify([row.savedAt,row.postId])).toString('base64url');
const makeRows=()=>Array.from({length:125},(_,i)=>({
  postId:String(1000+i),handle:i%9===0?'match_author':'example',
  url:'https://x.com/example/status/'+(1000+i),text:i%3===0?'needle '+i:'other '+i,
  savedAt:new Date(Date.UTC(2026,10,29,0,0,-i)).toISOString(),
  sources:{timeline:true},metrics:{likes:'300'},metricHistory:[{observedAt:'2026-11-29T00:00:00Z',metrics:{likes:'300'}}],
  research:{version:1,preset:'balanced'},provenance:{completeness:'legacy-response-unverified'},
  context:{author:{displayName:'Example',followersCount:30,userId:'private-fixture'}},
  archiveLikes:{text:'never expose'},captureKey:'never expose'
}));
function setup(){
  const rows=makeRows(),calls=[];
  const store={list:async(uid,cursor,dataset)=>{
    calls.push({uid,cursor,dataset});
    assert.equal(uid,owner);assert.equal(dataset,'timeline');
    const start=cursor?rows.findIndex(row=>cursorOf(row)===cursor)+1:0;
    assert.ok(!cursor||start>0,'valid continuation');
    const items=rows.slice(start,start+50);
    return {items,nextCursor:start+50<rows.length?cursorOf(items.at(-1)):null};
  }};
  return {rows,calls,dep:{auth,ownerEmail:email,store}};
}
test('owner must be verified by server configuration; tool cannot select another owner',async()=>{
  assert.equal(await resolveOwnerUid(auth,{ownerEmail:email}),owner);
  assert.equal(await resolveOwnerUid(auth,{ownerUid:owner}),owner);
  await assert.rejects(resolveOwnerUid(auth,{}),/not configured/);
  await assert.rejects(resolveOwnerUid({getUserByEmail:async()=>({uid:owner,email,emailVerified:false})},{ownerEmail:email}),/verified/);
  await assert.rejects(resolveOwnerUid({getUser:async()=>({uid:'other'})},{ownerUid:owner}),/verified/);
  await assert.rejects(resolveOwnerUid({getUser:async()=>({uid:owner,disabled:true})},{ownerUid:owner}),/verified/);
  const {dep,calls}=setup();
  await assert.rejects(list({ownerUid:'other'},dep),/Invalid/);
  await assert.rejects(list({dataset:'saved'},dep),/Invalid/);
  assert.equal(calls.length,0);
});
test('legacy fallback OAuth and unknown auth cannot access the private corpus',()=>{
  const key='x'.repeat(48),fallback='f'.repeat(64);
  assert.throws(()=>requireSecureAccess({kind:'access'},undefined,fallback),/dedicated/);
  assert.throws(()=>requireSecureAccess({kind:'access'},fallback,fallback),/dedicated/);
  assert.throws(()=>requireSecureAccess(null,key,fallback),/dedicated/);
  assert.doesNotThrow(()=>requireSecureAccess({kind:'access'},key,fallback));
  assert.doesNotThrow(()=>requireSecureAccess({kind:'access-key'},undefined,fallback));
  assert.equal(TOOLS[0].annotations.readOnlyHint,true);
});
test('pagination after a partial page and exact scan boundaries never skips matches',async()=>{
  const {rows,dep,calls}=setup();
  const actual=[];let cursor,iterations=0;
  do{
    const page=await list({query:'needle',limit:7,scanLimit:13,...(cursor?{cursor}:{})},dep);
    assert.ok(page.scanned<=13);
    assert.ok(page.returned<=7);
    actual.push(...page.items.map(x=>x.postId));
    cursor=page.nextCursor;
    assert.ok(++iterations<30);
    assert.equal(page.exhausted,!cursor);
  }while(cursor);
  assert.deepEqual(actual,rows.filter(r=>r.text.includes('needle')).map(r=>r.postId));
  assert.ok(calls.every(x=>x.uid===owner&&x.dataset==='timeline'));
});
test('continuation across 50-row storage pages and empty search results',async()=>{
  const {dep}=setup();
  const empty=await list({query:'not present',scanLimit:110},dep);
  assert.equal(empty.returned,0);assert.equal(empty.scanned,110);assert.ok(empty.nextCursor);
  const end=await list({query:'not present',cursor:empty.nextCursor},dep);
  assert.equal(end.scanned,15);assert.equal(end.nextCursor,null);assert.equal(end.exhausted,true);
});
test('projection preserves source evidence but excludes unrelated saved data and internal keys',async()=>{
  const {dep,rows}=setup();
  const page=await list({limit:1},dep);
  const p=page.items[0];
  assert.equal(p.text,rows[0].text);
  assert.equal(p.url,rows[0].url);
  assert.equal(p.lastMetricObservation.observedAt,'2026-11-29T00:00:00Z');
  assert.equal(p.provenance.completeness,'legacy-response-unverified');
  assert.equal(p.archiveLikes,undefined);assert.equal(p.captureKey,undefined);assert.equal(p.author.userId,undefined);
  assert.ok(page.nextCursor);
  await assert.rejects(list({limit:31},dep),/Invalid/);
  await assert.rejects(list({scanLimit:251},dep),/Invalid/);
});
