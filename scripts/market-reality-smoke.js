'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');
const {normalizeReport,reportFromCsv,idFor,totals,createStore}=require('../functions/marketRealityStore');
const meta={business:'synthetic',source:'example',series:'monthly',sourceType:'csv',sourceRef:'synthetic.csv',observedOn:'2026-12-01',periodLabel:'November',aggregation:'disjoint',columns:[['clicks','count','sum'],['revenue','JPY','sum'],['rate','%','none']]};
const row=(subject,from,to,values)=>[subject,from,to,null,null,null,null,values];
const sample={...meta,rows:[row('A','2026-11-01','2026-11-30',[3,0,0]),row('B','2026-11-01','2026-11-30',[7,null,2])]};
test('missing is not zero; no cross-report or ratio totals; rejects overlapping same subject',()=>{
 const n=normalizeReport(sample);assert.deepEqual(totals(n),[10,null,null]);assert.equal(totals(normalizeReport({...sample,aggregation:'none'})),null);
 assert.equal(idFor(n),idFor(normalizeReport({...sample,rows:[...sample.rows].reverse()})));
 assert.throws(()=>normalizeReport({...sample,rows:[...sample.rows,row('A','2026-11-02','2026-11-29',[1,0,0])]}));
 assert.throws(()=>normalizeReport({...sample,rows:[sample.rows[0],sample.rows[0]]}));
 assert.throws(()=>normalizeReport({...sample,observedOn:'2026-02-30'}));
 assert.throws(()=>normalizeReport({...sample,columns:[['rate','%','sum']],rows:[row('A','2026-11-01','2026-11-30',[1])]}));
 assert.throws(()=>normalizeReport({...sample,rows:[row('A','2026-11-01','2026-11-30',[1,'0',0])]}));
});
test('CSV quoted comma, line breaks, null vs zero and wrong headers',()=>{
 const csv='subject,from,to,paymentDate,periodLabel,currency,note,clicks,revenue,rate\r\n"A, B",2026-11-01,2026-11-30,,,,"hello\r\nworld",3,0,\r\n';
 const r=reportFromCsv(meta,csv);assert.equal(r.rows[0].subject,'A, B');assert.equal(r.rows[0].note,'hello\r\nworld');assert.deepEqual(r.rows[0].values,[3,0,null]);
 assert.throws(()=>reportFromCsv(meta,csv.replace('clicks','wrong')));assert.throws(()=>reportFromCsv(meta,csv.replace(',3,0,',',invalid,0,')));
});
test('immutable idempotent transactions, owner scope, pagination and migration read-back',async()=>{
 const docs=new Map();const clone=v=>v===undefined?v:JSON.parse(JSON.stringify(v));
 const ref=(path,id)=>({id,key:path+'/'+id,get:async()=>snap(path+'/'+id,id)});
 const snap=(key,id)=>({id,exists:docs.has(key),data:()=>clone(docs.get(key))});
 const query=(path,cap=10000,cursor=null)=>({doc:id=>ref(path,id),orderBy:(key,dir)=>{assert.equal(key,'id');assert.equal(dir,'desc');return query(path,cap,cursor);},limit:n=>query(path,n,cursor),startAfter:v=>query(path,cap,v),get:async()=>({docs:[...docs.entries()].filter(([k])=>k.startsWith(path+'/')&&k.slice(path.length+1).indexOf('/')<0&&(!cursor||k.slice(path.length+1)<cursor)).sort(([a],[b])=>b.localeCompare(a)).slice(0,cap).map(([k])=>snap(k,k.slice(path.length+1)))})});
 const db={collection:query,runTransaction:async fn=>{const pending=[];const r=await fn({get:r=>r.get(),set:(r,v)=>pending.push([r.key,clone(v)])});pending.forEach(([k,v])=>docs.set(k,v));return r;}};
 const store=createStore(()=>db);
 await assert.rejects(store.importReports('owner',{reports:[sample]}));
 const a=await store.importReports('owner',{confirm:true,reports:[sample]});assert.equal(a.created,1);
 const b=await store.importReports('owner',{confirm:true,reports:[sample]});assert.equal(b.reused,1);assert.deepEqual(a.ids,b.ids);
 assert.deepEqual((await store.get('owner',{id:a.ids[0]})).totals,[10,null,null]);
 assert.equal((await store.list('other')).items.length,0);await assert.rejects(store.get('other',{id:a.ids[0]}));
 const changed={...sample,observedOn:'2026-12-02'};
 docs.set('contexts/market-reality-db',{revision:3,currentState:JSON.stringify({kind:'market-reality-initial-import-v1',reports:[changed]})});
 const migration=await store.initialize('owner',{confirm:true});assert.equal(migration.created,1);assert.equal(migration.verified,true);
 const p=await store.list('owner',{limit:1});assert.equal(p.items.length,1);assert.ok(p.nextCursor);
 assert.equal((await store.list('owner',{cursor:p.nextCursor,limit:1})).items[0].id,a.ids[0]);
 assert.equal((await store.list('owner',{business:'not present'})).items.length,0);
 assert.equal((await store.initialize('owner',{confirm:true})).reused,1);
});

test('report identity is independent of Firestore map ordering and disjoint partial final period is safe',()=>{
 const n=normalizeReport(sample);
 const shuffled=JSON.parse(JSON.stringify(n),(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).reverse()):v);
 assert.equal(idFor(n),idFor(shuffled));
 const partial={...sample,rows:[row('A','2026-11-01','2026-11-30',[3,0,0]),row('A','2026-12-01',null,[7,2,0])]};
 assert.deepEqual(totals(normalizeReport(partial)),[10,2,null]);
 assert.throws(()=>normalizeReport({...partial,rows:[partial.rows[1],row('A','2026-12-05',null,[1,0,0])]}));
});
test('release proof is domain-separated, short lived, rejects tampering and missing configured key',()=>{
 const {makeProof,verifyProof}=require('../functions/marketRealityRelease');
 const other=require('../functions/selfModelRelease');
 const env=n=>n==='AGENT_IDEAS_MCP_SIGNING_KEY'?'synthetic-signing-key-for-test-only-123456789':undefined;
 const now=1760000000000,proof=makeProof(env,now);
 assert.equal(verifyProof(proof,env,now),true);
 assert.equal(verifyProof({},env,now),false);
 assert.equal(verifyProof({...proof,owner:'other'},env,now),false);
 assert.equal(verifyProof({...proof,timestamp:String(now+1)},env,now),false);
 assert.equal(verifyProof(proof,env,now+120001),false);
 assert.equal(verifyProof(other.makeProof(env,now),env,now),false);
 assert.equal(verifyProof(proof,()=>undefined,now),false);
});

test('search coverage and cursor are tied to the applied filter, not editor text',async()=>{
 const {initialListing,beginListing,completeListing,failListing,emptyListingMessage}=await import('../src/components/marketRealityListing.mjs');
 const owner='fixture-owner';
 const {createHash}=require('node:crypto');
 const prefix='marketReality/'+createHash('sha256').update(owner).digest('hex')+'/reports';
 const docs=Array.from({length:201},(_,i)=>{
  const id='2026-12-01-'+(201-i).toString(16).padStart(64,'0');
  return {id,data:()=>({id,ownerId:owner,report:{business:i===200?'target':'other',source:'fixture',series:'monthly',observedOn:'2026-12-01',rows:[{}]}})};
 });
 const query=(cap=10000,cursor=null)=>({
  orderBy:()=>query(cap,cursor),limit:n=>query(n,cursor),startAfter:v=>query(cap,v),
  get:async()=>({docs:docs.filter(d=>!cursor||d.id<cursor).slice(0,cap)})
 });
 const store=createStore(()=>({collection:path=>{assert.equal(path,prefix);return query();}}));
 assert.equal(emptyListingMessage(initialListing()),null);
 const draft={business:'target',source:''};
 const first=beginListing(initialListing(),draft);
 assert.equal(emptyListingMessage(first.state),null);
 draft.business='other';
 const partial=completeListing(first.state,await store.list(owner,first.args));
 assert.equal(partial.items.length,0);assert.ok(partial.nextCursor);
 assert.match(emptyListingMessage(partial),/続きの検索/);
 const second=beginListing(partial,draft,true);
 assert.deepEqual(second.args,{business:'target',cursor:partial.nextCursor});
 const failed=failListing(second.state,'503');
 assert.equal(emptyListingMessage(failed),null);
 assert.equal(failed.nextCursor,partial.nextCursor);
 assert.deepEqual(beginListing(failed,draft,true).args,second.args);
 const found=completeListing(second.state,await store.list(owner,second.args));
 assert.equal(found.items.length,1);assert.equal(found.items[0].business,'target');
 assert.equal(found.nextCursor,null);assert.equal(emptyListingMessage(found),null);
 const fresh=beginListing(found,{business:'absent'});
 assert.deepEqual(fresh.state.items,[]);assert.equal(fresh.state.nextCursor,null);
 assert.equal(emptyListingMessage(failListing(fresh.state,'403')),null);
 const emptyFirst=completeListing(fresh.state,await store.list(owner,fresh.args));
 assert.match(emptyListingMessage(emptyFirst),/続きの検索/);
 const finalRequest=beginListing(emptyFirst,{},true);
 const emptyFinal=completeListing(finalRequest.state,await store.list(owner,finalRequest.args));
 assert.equal(emptyListingMessage(emptyFinal),'一致するレポートなし');
 assert.throws(()=>beginListing(emptyFinal,{},true));
});
