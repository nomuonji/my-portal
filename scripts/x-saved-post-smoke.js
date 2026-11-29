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
