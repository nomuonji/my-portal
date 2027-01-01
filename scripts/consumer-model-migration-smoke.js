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

test('expanded search preserves case boundaries and separates source actions from other entity actions',()=>{
 const model={id:'m',version:'0.1',revision:1,status:'active',definition:{marketGraph:{entities:[{id:'creator',name:'Example creator',type:'youtube_channel'},{id:'a',name:'Product A',type:'product'},{id:'b',name:'Product B',type:'product'}],cases:[{id:'one',order:'partial_order',sourceUrl:'https://example.invalid/private-source',steps:[{entity:'creator',action:'WATCH_REPORTED'},{entity:'a',action:'PURCHASE_REPORTED',detail:'private body'},{entity:'a',action:'PURCHASE_REPORTED'}]},{id:'two',order:'co_use_unordered',steps:[{entity:'creator',action:'WATCH_REPORTED'},{entity:'b',action:'DECLINE_REPORTED'}]},{id:'three',steps:[{entity:'a',action:'DECLINE_REPORTED'}]}]}}};
 const all=searchMarketEntities([model],{query:'Example creator',match:'exact',includeRelatedActions:true});
 assert.equal(all.items[0].caseCount,2);
 assert.deepEqual(all.items[0].cases.map(c=>[c.caseId,c.order,c.related.map(r=>[r.entityId,r.action])]),[['one','partial_order',[['a','PURCHASE_REPORTED']]],['two','co_use_unordered',[['b','DECLINE_REPORTED']]]]);
 const decline=searchMarketEntities([model],{query:'Example creator',match:'exact',relatedAction:'DECLINE_REPORTED'});
 assert.equal(decline.items[0].caseCount,1);assert.equal(decline.items[0].cases[0].related[0].entityId,'b');
 assert.equal(searchMarketEntities([model],{query:'Example creator',action:'PURCHASE_REPORTED'}).total,0);
 assert.equal(searchMarketEntities([model],{query:'Example creator',relatedAction:'WATCH_REPORTED'}).total,0);
 assert.equal(JSON.stringify(all).includes('private body'),false);assert.equal(JSON.stringify(all).includes('private-source'),false);
 assert.throws(()=>searchMarketEntities([model],{query:'Example creator',includeRelatedActions:true,limit:11}),/limit/);
 const g=model.definition.marketGraph;for(let i=0;i<15;i++){g.entities.push({id:'extra'+i,name:'extra'+i,type:'product'});g.cases[0].steps.push({entity:'extra'+i,action:'USE_REPORTED'});}
 for(let i=0;i<5;i++)g.cases.push({id:'z'+i,steps:[{entity:'creator',action:'WATCH_REPORTED'}]});
 const bounded=searchMarketEntities([model],{query:'Example creator',includeRelatedActions:true});assert.equal(bounded.items[0].cases.length,5);assert.equal(bounded.items[0].casesTruncated,true);assert.equal(bounded.items[0].cases[0].related.length,12);assert.equal(bounded.items[0].cases[0].relatedTruncated,true);
});
