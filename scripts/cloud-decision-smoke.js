'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs');
const {rank,validate,requestBody,parse,TOOLS,editorialRank}=require('../functions/cloudDecision');
const configProvider=()=>({account:'a'.repeat(32),token:'fixture-token'});
const input=(suffix='')=>({nonSensitive:true,task:'Resolve concurrent duplicate database records '+suffix,criterion:'Directly fixes the root cause',candidates:[{id:'internal-id-a',description:'Unique constraint plus atomic transaction'},{id:'internal-id-b',description:'Rephrase a headline'}]});
const good=(a=.91,b=.08)=>({success:true,result:{model:'clef-flash',answers:{c0:{type:'noul',noul:a},c1:{type:'noul',noul:b}},usage:{input_tokens:350,output_tokens:0}}});
const response=body=>({ok:true,json:async()=>body});
test('no network without explicit attestation, free configuration, valid bounded input, or on obvious credentials',async()=>{
 let calls=0;const fetcher=async()=>{calls++;return response(good());};
 for(const x of [{...input(),nonSensitive:false},{...input(),task:'Bearer abcdefghijklmnopqrst'},{...input(),task:'a'.repeat(501)},{...input(),candidates:[input().candidates[0],input().candidates[0]]},{...input(),extra:'secret'}]){
  assert.equal((await rank(x,{configProvider,fetcher})).mode,'unavailable');
 }
 assert.equal((await rank(input(),{configProvider:()=>null,fetcher})).reason,'FREE_CONFIGURATION_REQUIRED');
 assert.equal((await rank(input(),{configProvider:()=>{throw Error('secret')},fetcher})).reason,'FREE_CONFIGURATION_REQUIRED');
 assert.equal(calls,0);
});
test('actual transport maps anonymous candidate labels, preserves local IDs and ranks validated answers',async()=>{
 let calls=0;const args=input('transport');
 const r=await rank(args,{configProvider,fetcher:async(url,opt)=>{
  calls++;assert.match(url,/\/ai\/run\/@cf\/cloudflare\/clef-flash$/);
  assert.equal(opt.redirect,'error');assert.equal(opt.headers.Authorization,'Bearer fixture-token');
  assert.ok(!opt.body.includes('internal-id-'));assert.ok(!opt.body.includes('fixture-token'));
  const body=JSON.parse(opt.body);assert.equal(body.model,'clef-flash');assert.deepEqual(Object.keys(body.questions),['c0','c1']);
  return response(good(.15,.89));
 }});
 assert.equal(calls,1);assert.equal(r.advisoryOnly,true);assert.deepEqual(r.results,[{id:'internal-id-b',score:.89},{id:'internal-id-a',score:.15}]);
 assert.equal(r.inputTokens,350);assert.equal(r.estimatedNeurons,350*3455/1000000);
});
test('cache reuses only identical generic content, remaps IDs, expires, and coalesces requests',async()=>{
 let calls=0,time=1000;const deps={configProvider,now:()=>time,fetcher:async()=>{calls++;return response(good());}};
 const args=input('cache');
 const [a,b]=await Promise.all([rank(args,deps),rank(args,deps)]);assert.equal(calls,1);assert.equal(a.results[0].score,b.results[0].score);
 const c=await rank({...args,candidates:args.candidates.map((x,i)=>({...x,id:'different-'+i}))},deps);
 assert.equal(c.cached,true);assert.equal(c.inputTokens,0);assert.equal(c.results[0].id,'different-0');
 time+=600001;await rank(args,deps);assert.equal(calls,2);
 await rank({...args,criterion:'Different criterion'},deps);assert.equal(calls,3);
});
test('provider rejection, malformed scores, missing questions and transport exceptions never approve or retry',async()=>{
 const cases=[
  [async()=>({ok:false,status:429}),'FREE_LIMIT_OR_RATE_LIMIT'],
  [async()=>({ok:false,status:402}),'FREE_LIMIT_OR_RATE_LIMIT'],
  [async()=>({ok:false,status:403}),'PROVIDER_UNAVAILABLE'],
  [async()=>response(good(1.1,.2)),'INVALID_PROVIDER_RESPONSE'],
  [async()=>response({...good(),result:{...good().result,answers:{c0:{type:'noul',noul:.5}}}}),'INVALID_PROVIDER_RESPONSE'],
  [async()=>response({...good(),result:{...good().result,model:'unexpected'}}),'INVALID_PROVIDER_RESPONSE'],
  [async()=>{throw Error('fixture-token')},'PROVIDER_UNAVAILABLE']
 ];
 for(let i=0;i<cases.length;i++){let calls=0;const [f,reason]=cases[i];const r=await rank(input('failure-'+i),{configProvider,fetcher:async(...a)=>{calls++;return f(...a);}});assert.equal(r.reason,reason);assert.deepEqual(r.results,[]);assert.equal(calls,1);assert.ok(!JSON.stringify(r).includes('fixture-token'));}
});
test('MCP exposes advisory-only tool and opt-in knowledge result without replacing lexical or condition fields',()=>{
 assert.equal(TOOLS[0].annotations.readOnlyHint,true);
 const schema=require('../functions/worldMapToolSchemas').TOOLS.find(t=>t.name==='knowledge_resolve').inputSchema.properties.decisionRank;
 assert.deepEqual(schema.required,['nonSensitive','task','criterion','candidates']);
 const src=fs.readFileSync(require.resolve('../netlify/functions/mcp.mts'),'utf8');
 assert.match(src,/name==="decision_rank"[\s\S]*?requireSecureAccess[\s\S]*?mcpOwner[\s\S]*?cloudDecision\.rank/);
 assert.match(src,/const \{decisionRank,\.\.\.args\}=message\.params\.arguments/);
 assert.match(src,/const lexical=await knowledgeResolver\.resolve\(args\)/);
 assert.match(src,/structured\(\{\.\.\.lexical,\.\.\.additions\}\)/);
});


test('editorial MCP uses existing owner authorization and exact shared risk function',()=>{
 const tool=TOOLS.find(t=>t.name==='editorial_quality_check');
 assert.equal(tool.annotations.readOnlyHint,true);
 assert.equal(tool.inputSchema.additionalProperties,false);
 assert.equal(tool.inputSchema.properties.excerpts.maxItems,4);
 const src=fs.readFileSync(require.resolve('../netlify/functions/mcp.mts'),'utf8');
 assert.match(src,/if\(name==="editorial_quality_check"\)\{\s*ensureFirebaseAdmin\(\);\s*xResearch\.requireSecureAccess\([^\n]+\);\s*await selfModel\.mcpOwner\(getAuth\(\),auth\);\s*return[^\n]+cloudDecision\.editorialRank\(message\.params\?\.arguments\)/);
});
test('editorial immediate check validates risks, preserves excerpt order, and does not call provider on invalid input',async()=>{
 let calls=0;const deps={configProvider,fetcher:async(url,opt)=>{
  calls++;assert.match(url,/\/ai\/run\/@cf\/cloudflare\/clef-flash$/);
  const body=JSON.parse(opt.body);
  assert.deepEqual(Object.keys(body.state),['page0','page1']);
  assert.equal(body.state.page0,'Generic introduction and filler example for publication.');
  assert.equal(body.state.page1,'Concrete worked example with explicitly hypothetical dates.');
  assert.deepEqual(Object.keys(body.questions),['c0','c1','c2','c3']);
  return response({success:true,result:{model:'clef-flash',answers:Object.fromEntries([.81,.23,.12,.07].map((n,i)=>['c'+i,{type:'noul',noul:n}])),usage:{input_tokens:412,output_tokens:0}}});
 }};
 for(const x of [{nonSensitive:false,excerpts:['example']},{nonSensitive:true,excerpts:['電話番号：0123456789']},{nonSensitive:true,excerpts:['a'.repeat(1801)]},{nonSensitive:true,excerpts:['example'],privateRecord:'forbidden'}]){
  assert.equal((await editorialRank(x,deps)).reason,'INVALID_OR_UNSANITIZED_INPUT');
 }
 assert.equal(calls,0);
 const input={nonSensitive:true,excerpts:['Generic introduction and filler example for publication.','Concrete worked example with explicitly hypothetical dates.']};
 const actual=await editorialRank(input,deps);
 assert.equal(actual.advisoryOnly,true);
 assert.deepEqual(actual.results,[{valueRisk:.81,claimRisk:.23},{valueRisk:.12,claimRisk:.07}]);
 assert.equal(actual.inputTokens,412);assert.equal(calls,1);
 const again=await editorialRank(input,deps);
 assert.equal(again.cached,true);assert.equal(calls,1);
 const unavailable=await editorialRank({nonSensitive:true,excerpts:['Different public-facing example']},{configProvider,fetcher:async()=>({ok:false,status:429})});
 assert.equal(unavailable.reason,'FREE_LIMIT_OR_RATE_LIMIT');assert.deepEqual(unavailable.results,[]);
});
