const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalize } = require('../functions/xSavedPostStore');
const post = {postId:'123',handle:'example',source:'likes',text:'test',media:[]};
test('canonical URL, displayed metrics, and partial marker',()=> {
 const p=normalize({...post,url:'https://evil.example',truncated:true,metrics:{likes:'1.2万',views:null}});
 assert.equal(p.url,'https://x.com/example/status/123');
 assert.equal(p.truncated,true);
 assert.deepEqual(p.metrics,{likes:'1.2万'});
});
test('long Unicode body and source metadata, no silent clipping',()=>{
 const text='😀'.repeat(25000);
 const p=normalize({...post,text,provenance:{textSourceField:'note_tweet.note_tweet_results.result.text',operation:'Bookmarks'},context:{quote:{postId:'456',handle:'other',text,provenance:{textSourceField:'note_tweet.note_tweet_results.result.text'}}}});
 assert.equal(p.text,text);assert.equal(p.provenance.textLengthCodePoints,25000);assert.equal(p.context.quote.text,text);
 assert.throws(()=>normalize({...post,text:text+'a'}));
});
test('rejects invalid ID, author, source and empty content',()=> {
 for(const patch of [{postId:'../x'},{handle:'evil.com'},{source:'home'},{text:''}]) assert.throws(()=>normalize({...post,...patch}));
});
test('only expected image CDN paths are retained',()=> {
 const p=normalize({...post,media:['https://pbs.twimg.com/media/a.jpg','https://pbs.twimg.com.evil.example/media/a.jpg','https://pbs.twimg.com/other/a.jpg']});
 assert.deepEqual(p.media,['https://pbs.twimg.com/media/a.jpg']);
});

test('scoped write key, duplicate merge, cross-user isolation and revocation', async () => {
  const dbModule = require('../functions/documentDb');
  const original = dbModule.getDocumentDb;
  const path = require.resolve('../functions/xSavedPostStore');
  const memory = new Map();
  const snapshot = key => ({ exists:memory.has(key),data:()=>structuredClone(memory.get(key)) });
  const ref = key => ({ key, set:async value=>memory.set(key,structuredClone(value)),delete:async()=>memory.delete(key) });
  dbModule.getDocumentDb = () => ({
    collection:name=>({doc:id=>ref(name+'/'+id)}),
    runTransaction:async callback=>callback({get:async r=>snapshot(r.key),set:(r,v)=>memory.set(r.key,structuredClone(v))})
  });
  delete require.cache[path];
  try {
    const store = require(path);
    const {token}=await store.issue('owner-a');
    await assert.rejects(store.capture(token+'a',post),{status:401});
    assert.equal((await store.capture(token,{...post,metrics:{likes:'12'},context:{author:{displayName:'Example',avatarUrl:'https://pbs.twimg.com/profile_images/a.jpg'},quote:{postId:'456',handle:'other',text:'full'},links:[{url:'https://example.com/a',label:'site'},{url:'javascript:alert(1)'}]}})).duplicate,false);
    assert.equal((await store.capture(token,{...post,source:'bookmarks',text:'cut',truncated:true,metrics:{likes:'15'},context:{quote:{postId:'456',handle:'other',text:'partial',truncated:true}}})).duplicate,true);
    const records = [...memory.entries()].filter(([k])=>k.startsWith('x_saved_posts_'));
    assert.equal(records.length,1);
    assert.equal(records[0][1].text,'test');
    assert.equal(records[0][1].context.author.displayName,'Example');
    assert.equal(records[0][1].context.quote.text,'full');
    assert.equal(records[0][1].context.links.length,1);
    assert.equal(records[0][1].metricHistory.length,2);
    assert.equal(records[0][1].metricHistory[0].metrics.likes,'12');
    assert.equal(records[0][1].metricHistory[1].metrics.likes,'15');
    assert.deepEqual(records[0][1].sources,{likes:true,bookmarks:true});
    const imported=await store.importLikes('owner-a',[{postId:'123',text:'archive preview'},{postId:'789',text:'archive body'},{postId:'999',text:''}],'2026-09-23T10:04:49Z');
    assert.deepEqual(imported,{ok:true,created:2,existing:1,missingText:1,total:3});
    assert.equal(memory.get(records[0][0]).text,'test');
    assert.equal(memory.get(records[0][0]).archiveLikes.text,'archive preview');
    const archived=[...memory.values()].find(p=>p.postId==='789');
    assert.equal(archived.handle,null);assert.equal(archived.textStatus,'archive-unverified');
    assert.equal((await store.importLikes('owner-a',[{postId:'789',text:'archive body'}],'2026-09-23T10:04:49Z')).created,0);
    await store.capture(token,{...post,postId:'789',text:'complete body'});
    const hydrated=[...memory.values()].find(p=>p.postId==='789');
    assert.equal(hydrated.handle,'example');assert.equal(hydrated.text,'complete body');assert.equal(hydrated.archiveLikes.text,'archive body');
    await assert.rejects(store.importLikes('owner-a',[{postId:'invalid',text:'bad'}],'2026-09-23T10:04:49Z'),{status:400});
    await store.remove('owner-a','789');await store.remove('owner-a','999');
    const long='long response '.repeat(100);
    const receipt=await store.capture(token,{...post,text:long,provenance:{textSourceField:'note_tweet.note_tweet_results.result.text',operation:'Bookmarks'}});
    assert.equal(receipt.verification.storedLengthUtf16,long.length);
    assert.equal(receipt.verification.submittedTextMatches,true);
    assert.equal(receipt.verification.completeness,'note-tweet-response');
    const downgrade=await store.capture(token,{...post,text:'short',truncated:false});
    assert.equal(downgrade.verification.submittedTextMatches,false);
    assert.equal(downgrade.verification.storedLengthUtf16,long.length);
    assert.equal(memory.get(records[0][0]).text,long);
    assert.equal(memory.get(records[0][0]).provenance.completeness,'note-tweet-response');
    const batch=await store.captureBatch(token,[{...post,source:'bookmarks',text:'preview',truncated:true},{...post,postId:'888',text:'new body'},{...post,postId:'bad'},{...post,postId:'888'}]);
    assert.equal(batch.results.length,4);
    assert.equal(batch.results[0].duplicate,true);
    assert.equal(batch.results[0].verification.submittedTextMatches,false);
    assert.equal(batch.results[1].duplicate,false);
    assert.equal(batch.results[1].postId,'888');
    assert.equal(batch.results[2].status,400);
    assert.equal(batch.results[3].status,400);
    assert.equal(memory.get(records[0][0]).text,long);
    await assert.rejects(store.captureBatch(token+'a',[post]),{status:401});
    await assert.rejects(store.captureBatch(token,Array(21).fill(post)),{status:400});
    await store.remove('owner-a','888');
    const candidate={...post,source:'timeline',text:'standalone text with useful engagement',research:{version:1,preset:'balanced'},metrics:{likes:'300',reposts:'20'}};
    const separate=await store.capture(token,candidate);
    assert.equal(separate.duplicate,false);
    assert.equal((await store.capture(token,candidate)).duplicate,true);
    const researchRecords=[...memory.entries()].filter(([k])=>k.startsWith('x_timeline_research_'));
    assert.equal(researchRecords.length,1);
    assert.deepEqual(researchRecords[0][1].sources,{timeline:true});
    assert.equal(researchRecords[0][1].research.preset,'balanced');
    assert.equal(memory.get(records[0][0]).text,long);
    await assert.rejects(store.capture(token,{...candidate,media:['https://pbs.twimg.com/media/a.jpg']}),{status:400});
    await assert.rejects(store.capture(token,{...candidate,truncated:true}),{status:400});
    await store.remove('owner-a','123','timeline');
    assert.equal(memory.has(researchRecords[0][0]),false);
    assert.equal(memory.has(records[0][0]),true);
    const other = await store.issue('owner-b');
    await store.capture(other.token,post);
    assert.equal([...memory.keys()].filter(k=>k.startsWith('x_saved_posts_')).length,2);
    await store.remove('owner-b','123');
    assert.equal(memory.has(records[0][0]),true);
    const next = await store.issue('owner-a');
    await assert.rejects(store.capture(token,post),{status:401});
    await store.revoke('owner-a');
    await assert.rejects(store.capture(next.token,post),{status:401});
  } finally {
    dbModule.getDocumentDb=original;
    delete require.cache[path];
  }
});
