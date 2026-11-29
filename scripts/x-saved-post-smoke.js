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
