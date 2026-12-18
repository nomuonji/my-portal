const test=require('node:test');const assert=require('node:assert/strict');
const {roleOf,groupOf,cellEvidence,projectAxes}=require('../functions/consumerModelAxes');
const model=(id,version)=>({id:id+'-consumer',name:id,version});
test('human, decision lens, market, and unknown stay separate',()=>{
 assert.equal(roleOf('flappe-consumer'),'human');assert.equal(roleOf('daishu-consumer'),'situation');
 assert.equal(roleOf('coffee-home-brewing-consumer'),'market');assert.equal(groupOf('coffee-home-brewing-consumer'),'暮らし・食');
 assert.equal(roleOf('new-consumer'),'unclassified');
});
test('projection preserves version-pinned evidence and never fabricates a link',()=>{
 const input=[model('flappe','0.3'),model('otaku','0.7'),model('fashion-discovery','0.1'),model('game-play-purchase','0.1'),model('coffee-home-brewing','0.1'),model('new','0.1')];
 const result=projectAxes(input);assert.equal(result.items.length,input.length);assert.equal(result.axes.links.length,2);
 assert.equal(cellEvidence(input[0],input[2])[0].label,'HYPOTHESIS');
 assert.equal(cellEvidence(input[1],input[3])[0].label,'REPORTED');
 assert.deepEqual(cellEvidence(input[0],input[4]),[]);assert.deepEqual(cellEvidence(model('flappe','0.4'),input[2]),[]);
 assert.equal(input[0].axisRole,undefined);assert.equal(result.items.at(-1).axisRole,'unclassified');
});


const {parseIndex,loadIndex,loadDraft}=require('../functions/consumerModelResearchDrafts');
const idx='a'.repeat(64),e1='b'.repeat(64),e2='c'.repeat(64);
const contextId='market-atlas-product';
const draftIndex={id:idx,contextId,kind:'handoff',summary:'MA-13/14 人物モデル研究草案参照索引（試験）',detail:[
 'H-EXAMPLE-01 v0.1-draft | 生活の再設計 | 家電/教育/服飾 | 限定資料、人口不明 | eventId:'+e1,
 'H-EXAMPLE-02 v0.1-research | 地域参加 | 旅行/未知テーマ | 人口不明 | eventId:'+e2
].join('\n')};
test('draft catalogue is separate, and unresolved topics remain themes',()=>{
 const result=parseIndex(draftIndex,['home-appliance-consumer','travel-discovery-booking-consumer']);
 assert.equal(result.indexId,idx);
 assert.deepEqual(result.items.map(r=>[r.status,r.population]),[['REGISTRATION_PROPOSAL','UNKNOWN'],['RESEARCH','UNKNOWN']]);
 assert.deepEqual(result.items[0].marketTopics,[{topic:'家電',marketId:'home-appliance-consumer'},{topic:'教育',marketId:null},{topic:'服飾',marketId:null}]);
 assert.equal(result.items[1].marketTopics[1].marketId,null);
 assert.equal(result.items[0].eventId,e1);
 assert.equal(result.items[0].links,undefined);
 assert.throws(()=>parseIndex({...draftIndex,detail:draftIndex.detail+'\n'+draftIndex.detail.split('\n')[0]},[]),/duplicate/);
 assert.throws(()=>parseIndex({...draftIndex,contextId:'other'},[]),/Invalid/);
 assert.throws(()=>parseIndex({...draftIndex,detail:'H-BROKEN-01 unparseable'},[]),/Invalid/);
});
function registry(detail={id:e1,contextId,kind:'finding',summary:'限定事例',detail:'H-EXAMPLE-01 v0.1-draft\n根拠',sourceUrl:'https://example.com/source'}){
 const calls=[];
 return {calls,async get(args){calls.push(['get',args]);return {context:{nextActions:'参照索引 event '+idx+' から取得'}};},async listEvents(args){calls.push(['list',args]);return {items:[args.eventId===idx?draftIndex:detail]};}};
}
test('index and detail use exact pointers, not a history scan or arbitrary caller event',async()=>{
 const r=registry();
 const result=await loadIndex(r,['home-appliance-consumer']);
 assert.equal(result.items.length,2);
 assert.deepEqual(r.calls,[['get',{id:contextId,includeHistory:false,includeEvents:false}],['list',{contextId,eventId:idx}]]);
 r.calls.length=0;
 const d=await loadDraft(r,{id:'H-EXAMPLE-01',indexId:idx});
 assert.equal(d.detail,'H-EXAMPLE-01 v0.1-draft\n根拠');
 assert.equal(d.sourceUrl,'https://example.com/source');
 assert.deepEqual(r.calls.filter(c=>c[0]==='list').map(c=>c[1].eventId),[idx,e1]);
 r.calls.length=0;
 await assert.rejects(loadDraft(r,{id:e1,indexId:idx}),/not found/);
 assert.deepEqual(r.calls.filter(c=>c[0]==='list').map(c=>c[1].eventId),[idx]);
 await assert.rejects(loadDraft(r,{id:'H-EXAMPLE-01',indexId:'d'.repeat(64)}),/更新/);
});
test('draft identity and scope mismatch are rejected',async()=>{
 for(const event of [{id:e1,contextId,kind:'finding',detail:'H-EXAMPLE-02 v0.1-draft'},{id:e1,contextId:'elsewhere',kind:'finding',detail:'H-EXAMPLE-01 v0.1-draft'},{id:e2,contextId,kind:'finding',detail:'H-EXAMPLE-01 v0.1-draft'}]){
  await assert.rejects(loadDraft(registry(event),{id:'H-EXAMPLE-01',indexId:idx}),/identity mismatch/);
 }
});


const {parseLedger,loadComparison,loadObservationSource}=require('../functions/consumerModelResearchDrafts');
const ledgerId='d'.repeat(64),suppId='e'.repeat(64);
const ledgerData={schema:1,personVersion:'v0.1-draft',marketSuffix:'-consumer',sourceLabel:'REPORTED_IN_SAVED_RESEARCH',population:'UNKNOWN',sourceEvents:{'H-EXAMPLE-01':e1},supplementalSourceEvents:{'H-EXAMPLE-01:C01':suppId},marketVersions:{'home-appliance':'0.1'},columns:['personId','caseId','marketBaseId','action','observation'],rows:[
 ['H-EXAMPLE-01','C01','home-appliance','NONPURCHASE','検討後に見送り'],
 ['H-EXAMPLE-01','C02','home-appliance','INTENT','購入を検討']
]};
const makeLedger=(data=ledgerData)=>({id:ledgerId,contextId,kind:'finding',detail:'限定研究\n'+JSON.stringify(data)});
const currentMarkets=[model('home-appliance','0.1')];
test('observations preserve nonpurchase, intention, supplemental provenance, and both version gates',()=>{
 const index=parseIndex(draftIndex,currentMarkets.map(m=>m.id));
 const obs=parseLedger(makeLedger(),index,currentMarkets);
 assert.deepEqual(obs.map(o=>[o.action,o.sourceEventId,o.personStatus,o.marketStatus]),[['NONPURCHASE',suppId,'MATCH','MATCH'],['INTENT',e1,'MATCH','MATCH']]);
 assert.equal(parseLedger(makeLedger(),index,[model('home-appliance','0.2')])[0].marketStatus,'STALE');
 assert.equal(parseLedger(makeLedger(),index,[])[0].marketStatus,'UNAVAILABLE');
 const revised=parseIndex({...draftIndex,detail:draftIndex.detail.replace('v0.1-draft','v0.2-draft')},[]);
 assert.equal(parseLedger(makeLedger(),revised,currentMarkets)[0].personStatus,'STALE');
 assert.equal(parseLedger(makeLedger(),{...index,items:index.items.map(r=>r.id==='H-EXAMPLE-01'?{...r,eventId:e2}:r)},currentMarkets)[0].personStatus,'STALE');
 assert.throws(()=>parseLedger(makeLedger({...ledgerData,rows:[ledgerData.rows[0],ledgerData.rows[0]]}),index,currentMarkets),/Duplicate/);
 assert.throws(()=>parseLedger(makeLedger({...ledgerData,rows:[['H-EXAMPLE-01','C01','home-appliance','GUESS','推測']]}),index,currentMarkets),/Invalid/);
 assert.throws(()=>parseLedger({...makeLedger(),contextId:'elsewhere'},index,currentMarkets),/Invalid/);
});
function observationRegistry({badLedger=false,badSource=false}={}){
 const calls=[];
 return {calls,async get(args){calls.push(['get',args]);return {context:{nextActions:'参照索引 event '+idx+' から取得。対応台帳 event '+ledgerId+' を読む'}};},
 async listEvents(args){calls.push(['list',args]);if(args.eventId===idx)return {items:[draftIndex]};
 if(args.eventId===ledgerId)return {items:[badLedger?{...makeLedger(),detail:'broken'}:makeLedger()]};
 if(args.eventId===suppId)return {items:[{id:suppId,contextId:badSource?'other':contextId,kind:'finding',summary:'補助資料',detail:'H-EXAMPLE-01 の事例 C01'}]};
 throw Error('Unexpected event');}};
}
test('comparison reads only exact current pointers and fails closed on malformed ledger',async()=>{
 const r=observationRegistry();
 const result=await loadComparison(r,currentMarkets);
 assert.equal(result.observations.length,2);
 assert.deepEqual(result.observationWarnings,[]);
 assert.deepEqual(r.calls.filter(c=>c[0]==='list').map(c=>c[1].eventId),[idx,ledgerId]);
 const broken=await loadComparison(observationRegistry({badLedger:true}),currentMarkets);
 assert.equal(broken.items.length,2);
 assert.equal(broken.observations.length,0);
 assert.equal(broken.observationWarnings.length,1);
});
test('observation source drilldown cannot fetch arbitrary events or use stale index',async()=>{
 const r=observationRegistry();
 const d=await loadObservationSource(r,{indexId:idx,id:ledgerId+':0'});
 assert.equal(d.eventId,suppId);
 assert.equal(d.caseId,'C01');
 assert.deepEqual(r.calls.filter(c=>c[0]==='list').map(c=>c[1].eventId),[idx,ledgerId,suppId]);
 r.calls.length=0;
 await assert.rejects(loadObservationSource(r,{indexId:idx,id:suppId}),/not found/);
 assert.deepEqual(r.calls.filter(c=>c[0]==='list').map(c=>c[1].eventId),[idx,ledgerId]);
 await assert.rejects(loadObservationSource(r,{indexId:e2,id:ledgerId+':0'}),/更新/);
 await assert.rejects(loadObservationSource(observationRegistry({badSource:true}),{indexId:idx,id:ledgerId+':0'}),/identity mismatch/);
});

test('actual cancellation and discontinued use remain distinct from nonpurchase and intent',()=>{
 const index=parseIndex(draftIndex,currentMarkets.map(m=>m.id));
 const extra=[['H-EXAMPLE-01','C02','home-appliance','CANCELLATION','契約を解約したとの報告'],['H-EXAMPLE-01','C02','home-appliance','DISCONTINUATION','利用をやめたが契約の有無は不明'],['H-EXAMPLE-01','C02','home-appliance','INTENT','解約を検討中']];
 const observations=parseLedger(makeLedger({...ledgerData,rows:[...ledgerData.rows,...extra]}),index,currentMarkets);
 assert.deepEqual(observations.map(o=>o.action),['NONPURCHASE','INTENT','CANCELLATION','DISCONTINUATION','INTENT']);
 assert.ok(observations.every(o=>o.personStatus==='MATCH'&&o.marketStatus==='MATCH'));
 assert.deepEqual(observations.slice(2).map(o=>o.sourceEventId),[e1,e1,e1]);
 assert.throws(()=>parseLedger(makeLedger({...ledgerData,rows:[['H-EXAMPLE-01','C02','home-appliance','CANCELLED_OR_INTENT','曖昧な状態']]}),index,currentMarkets),/Invalid/);
 assert.throws(()=>parseLedger(makeLedger({...ledgerData,rows:[extra[0],extra[0]]}),index,currentMarkets),/Duplicate/);
});
