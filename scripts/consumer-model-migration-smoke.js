'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {copyExactly}=require('../functions/consumerModelStore');
function memory(){
 const map=new Map();
 const snap=ref=>({exists:map.has(ref.path),data:()=>map.get(ref.path)});
 const coll=path=>({doc:id=>({path:path+'/'+id,collection:name=>coll(path+'/'+id+'/'+name)})});
 return {map,collection:coll,getAll:async(...refs)=>refs.map(snap),runTransaction:async f=>{const writes=[];await f({get:async ref=>snap(ref),set:(ref,data)=>writes.push([ref.path,data])});for(const [path,data] of writes)map.set(path,JSON.parse(JSON.stringify(data)));}};
}
test('migration preserves nested evidence and immutable version, retries safely, rejects conflicts before overwriting',async()=>{
 const d=memory();
 const rows=[{path:'consumerModels/example',data:{id:'example',searchEvidence:Array.from({length:138},(_,i)=>({keyword:'語'+i,volume:i===5?null:i}))}},{path:'consumerModels/example/versions/1.0',data:{id:'example',version:'1.0',frozenAt:'2026-11-02T00:00:00.000Z'}}];
 await copyExactly(d,rows);await copyExactly(d,rows);
 assert.deepEqual(d.map.get(rows[0].path),rows[0].data);
 assert.equal(d.map.size,2);
 await assert.rejects(copyExactly(d,[{path:rows[0].path,data:{id:'different'}}]),/conflict/);
 assert.deepEqual(d.map.get(rows[0].path),rows[0].data);
});

const {searchMarketEntities}=require('../functions/consumerMarketEntitySearch');
test('market entity search distinguishes same names, different models, and reported actions',()=>{
 const model=(id,name,status='active')=>({id,version:'0.1',revision:1,status,definition:{marketGraph:{entities:[{id:'channel',name,type:'youtube_channel'},{id:'item',name:'Example product',type:'product'}],cases:[{id:'case-1',sourceUrl:'https://example.invalid/private-source',steps:[{entity:'channel',action:'WATCH_REPORTED',detail:'never returned'},{entity:'item',action:'PURCHASE_REPORTED'}]},{id:'case-2',steps:[{entity:'channel',action:'SUBSCRIBE_REPORTED'}]}]}}});
 const models=[model('a-model','ＡＢＣ'),model('b-model','abc'),model('c-model','ABC','paused'),{id:'other',status:'active'}];
 const r=searchMarketEntities(models,{query:' abc ',match:'exact',action:'WATCH_REPORTED'});
 assert.equal(r.coverage.graphCount,2);
 assert.equal(r.total,2);
 assert.deepEqual(r.items.map(x=>x.modelId),['a-model','b-model']);
 assert.deepEqual(r.items[0].cases,[{caseId:'case-1',actions:['WATCH_REPORTED']}]);
 assert.equal(r.items[0].version,'0.1');
 assert.equal(JSON.stringify(r).includes('private-source'),false);
 assert.equal(JSON.stringify(r).includes('never returned'),false);
 assert.equal(searchMarketEntities(models,{query:'abc',action:'PURCHASE_REPORTED'}).total,0);
 assert.equal(searchMarketEntities(models,{query:'abc',entityType:'product'}).total,0);
 assert.equal(searchMarketEntities(models,{query:'ab',limit:1}).truncated,true);
 assert.throws(()=>searchMarketEntities(models,{query:'a'}),/exact/);
 assert.throws(()=>searchMarketEntities(models,{query:'abc',limit:101}),/limit/);
});
