'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs');
const {createHash}=require('node:crypto');
const {rank,rankMcp,validate,requestBody,parse,TOOLS,editorialPayload,editorialRank}=require('../functions/cloudDecision');
const editorialPayloadContract=require('../docs/clef-editorial-payload-contract-v1.json');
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
 assert.match(src,/name==="decision_rank"[\s\S]*?requireSecureAccess[\s\S]*?mcpOwner[\s\S]*?cloudDecision\.rankMcp/);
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
  return response({success:true,result:{model:'clef-flash',answers:Object.fromEntries([.19,.23,.88,.07].map((n,i)=>['c'+i,{type:'noul',noul:n}])),usage:{input_tokens:412,output_tokens:0}}});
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


test('editorial sanitizer accepts checksum-valid, labeled public ISBNs but still blocks unlabeled 13-digit numbers',async()=>{
 let calls=0;const deps={configProvider,fetcher:async(url,opt)=>{
  calls++;const body=JSON.parse(opt.body);
  assert.equal(body.state.page0,'書誌の ISBN は ISBN「9784823607509」です。');
  return response({success:true,result:{model:'clef-flash',answers:{c0:{type:'noul',noul:.84},c1:{type:'noul',noul:.07}},usage:{input_tokens:220,output_tokens:0}}});
 }};
 assert.equal((await editorialRank({nonSensitive:true,excerpts:['掲載番号 9784823607509']},deps)).reason,'INVALID_OR_UNSANITIZED_INPUT');
 const result=await editorialRank({nonSensitive:true,excerpts:['書誌の ISBN は ISBN「9784823607509」です。']},deps);
 assert.equal(result.check,'editorial_quality_check');
 assert.deepEqual(result.results,[{valueRisk:.16,claimRisk:.07}]);
 assert.equal(calls,1);
});

test('editorial sanitizer accepts ISBN labels used in Traditional and Simplified Chinese',async()=>{
 let captured='';const deps={configProvider,fetcher:async(url,opt)=>{
  captured=JSON.parse(opt.body).state.page0;
  return response(good(.84,.07));
 }};
 const result=await editorialRank({nonSensitive:true,excerpts:['ISBN為「9784065415238」']},deps);
 assert.equal(result.check,'editorial_quality_check');
 assert.equal(captured,'ISBN為「9784065415238」');
});

test('editorial workflow admits different substantive editions, not automatic retries or approval',async()=>{
 const description=TOOLS.find(t=>t.name==='editorial_quality_check').description;
 for(const guard of ['each completed revision once','genuinely improved new version','until the site or owner target is met','available free budget','Never resend an assessed excerpt','402/429','no substantive improvement','not approval','paid fallback'])assert.ok(description.includes(guard),guard);
 assert.doesNotMatch(description,/optionally recheck once/);
 let calls=0;
 const deps={configProvider,fetcher:async()=>{calls++;return calls===4?{ok:false,status:402}:response(good(.85,.1));}};
 const check=text=>editorialRank({nonSensitive:true,excerpts:[text]},deps);
 const originals=['A shop offers collection after noon.','Collection closes at four; later arrivals can choose delivery.','Friday collections close at three. Compare both options before booking.'];
 for(const text of originals){const r=await check(text);assert.equal(r.mode,'advisory');assert.equal(r.advisoryOnly,true);}
 assert.equal(calls,3);
 const cached=await check(originals[2]);assert.equal(cached.cached,true);assert.equal(calls,3);
 const stop=await check('Holiday collection follows separate hours; check the dated timetable.');
 assert.equal(stop.reason,'FREE_LIMIT_OR_RATE_LIMIT');assert.deepEqual(stop.results,[]);assert.equal(calls,4);
});

test('cached-catalog compatibility calls the identical native editorial scorer and preserves generic ranking',async()=>{
 let calls=0;
 const ex=['Reader guide: compare three plans; costs and cancellation deadlines differ.','A useful worked example.'];
 const args={nonSensitive:true,task:'editorial_quality_check',criterion:'public-excerpt-v1',candidates:[{id:'p0.0',description:ex[0].slice(0,25)},{id:'p0.1',description:ex[0].slice(25)},{id:'p1.0',description:ex[1]}]};
 const deps={configProvider,fetcher:async(url,opt)=>{
  calls++;
  const body=JSON.parse(opt.body);
  assert.deepEqual(body.state,{page0:ex[0],page1:ex[1]});
  assert.match(body.questions.c0.instructions,/PRIMARY editorial quality signal \(positive sufficiency\)/);
  assert.match(body.questions.c0.instructions,/Do not require peripheral facts/);
  assert.match(body.questions.c0.instructions,/consequential detail, step or limitation/);
  assert.match(body.questions.c1.instructions,/SECONDARY triage signal/);
  return response({success:true,result:{model:'clef-flash',answers:Object.fromEntries([.1,.4,.2,.3].map((n,i)=>['c'+i,{type:'noul',noul:n}])),usage:{input_tokens:400,output_tokens:0}}});
 }};
 const a=await rankMcp(args,deps);
 const b=await editorialRank({nonSensitive:true,excerpts:ex},deps);
 assert.equal(a.check,'editorial_quality_check');assert.equal(a.primaryRisk,'valueRisk');assert.equal(a.rubricVersion,'reader-value-v3');
 assert.deepEqual(a.results,[{valueRisk:.9,claimRisk:.4},{valueRisk:.8,claimRisk:.3}]);assert.deepEqual(a.results,b.results);assert.equal(calls,1);assert.equal(b.cached,true);
 const generic=await rankMcp(input('compat-regression'),{configProvider,fetcher:async()=>response(good(.8,.2))});
 assert.equal(generic.results[0].id,'internal-id-a');assert.equal(generic.check,undefined);
 const src=fs.readFileSync(require.resolve('../netlify/functions/mcp.mts'),'utf8');
 const version=src.match(/const SERVER_VERSION = "(\d+)\.(\d+)\.(\d+)-netlify"/);
 assert.ok(version&&(+version[1]>1||(+version[1]===1&&+version[2]>=26)),'legacy editorial scorer requires MCP >= 1.26');
 assert.match(src,/cloudDecision\.rankMcp\(message\.params\?\.arguments\)/);
 assert.match(src,/additions\.decision=await cloudDecision\.rank\(decisionRank\)/);
});
test('legacy compatibility refuses partial markers, missing attestation, out of order or oversized chunks and reconstructed sensitive text before inference',async()=>{
 let calls=0;const deps={configProvider,fetcher:async()=>{calls++;return response(good());}};
 const a={nonSensitive:true,task:'editorial_quality_check',criterion:'public-excerpt-v1',candidates:[{id:'p0.0',description:'public example'}]};
 const chunks=(...descs)=>descs.map((description,i)=>({id:'p0.'+i,description}));
 for(const x of [
  {...a,nonSensitive:false},{...a,criterion:'arbitrary'},{...a,extra:true},
  {...a,candidates:[{id:'p1.0',description:'wrong first page'}]},
  {...a,candidates:[...a.candidates,{id:'p0.2',description:'missing first part'}]},
  {...a,candidates:chunks('x'.repeat(351))},
  {...a,candidates:chunks(...Array(6).fill('x'.repeat(350)))},
  {...a,candidates:chunks('連絡先の電話番','号：0123456789')},
  {...a,candidates:chunks('example gh','p_abcdefghijklmnopqrstuvwxyz1234567890')}
 ])assert.equal((await rankMcp(x,deps)).reason,'INVALID_OR_UNSANITIZED_INPUT');
 assert.equal((await rankMcp(a,{...deps,configProvider:()=>null})).reason,'FREE_CONFIGURATION_REQUIRED');
 assert.equal(calls,0);
});

const contractHash=s=>createHash('sha256').update(s,'utf8').digest('hex');
const escapedTextBytes=excerpts=>excerpts.reduce((n,t)=>n+Buffer.byteLength(JSON.stringify(t),'utf8')-2,0);
const contractGood=count=>({success:true,result:{model:'clef-flash',answers:Object.fromEntries(Array.from({length:count*2},(_,i)=>['c'+i,{type:'noul',noul:.5}])),usage:{input_tokens:100,output_tokens:0}}});
test('current Clef native editorial JSON contract matches the pre-extraction fingerprints and actual transport',async()=>{
 const c=editorialPayloadContract;
 assert.equal(c.contractVersion,'clef-reader-value-v3-json-v1');
 assert.equal(c.rubricVersion,'reader-value-v3');
 assert.equal(c.providerModel,'clef-flash');
 assert.equal(c.maxExpandedProviderJsonBytes,16000);
 assert.equal(c.maxWorkflowJsonBytes,16000);
 const tool=TOOLS.find(t=>t.name==='editorial_quality_check');
 assert.equal(tool.inputSchema.properties.excerpts.items.maxLength,c.maxExcerptCodePoints);
 assert.equal(tool.inputSchema.properties.excerpts.maxItems,c.maxExcerpts);
 assert.equal(TOOLS.some(t=>t.name==='editorialPayload'),false);
 let calls=0;
 for(const fixture of c.canonicalPrefixFixtures){
  const excerpts=c.canonicalExcerpts.slice(0,fixture.cardinality),args={nonSensitive:true,excerpts};
  const workflow=JSON.stringify(args),provider=JSON.stringify(editorialPayload(excerpts));
  assert.equal(contractHash(provider),fixture.providerSha256);
  assert.equal(Buffer.byteLength(provider),fixture.expandedBytes);
  assert.equal(Buffer.byteLength(provider)-escapedTextBytes(excerpts),c.expandedOverheadByCardinality[fixture.cardinality-1]);
  assert.equal(contractHash(workflow),fixture.workflowBodySha256);
  assert.equal(Buffer.byteLength(workflow),fixture.workflowBytes);
  assert.equal(Buffer.byteLength(workflow)-escapedTextBytes(excerpts),c.workflowOverheadByCardinality[fixture.cardinality-1]);
  const out=await editorialRank(args,{configProvider:()=>({account:'fixture-editorial-contract',token:'fixture-token'}),fetcher:async(_url,opt)=>{
   calls++;assert.equal(opt.body,provider);assert.deepEqual(Object.values(JSON.parse(opt.body).state),excerpts);
   return response(contractGood(excerpts.length));
  }});
  assert.equal(out.rubricVersion,c.rubricVersion);assert.equal(out.cached,false);
  assert.equal(out.results.length,fixture.cardinality);
 }
 assert.equal(calls,c.maxExcerpts);
});
test('expanded editorial envelope counts Unicode JSON bytes and does not exceed its existing provider gate',async()=>{
 const c=editorialPayloadContract;
 const cases=['日'.repeat(1800),'😀'.repeat(1800),('"\\').repeat(900),'U\u2028line\u2029paragraph'];
 for(const t of cases){
  assert.equal(Array.from(t).length<=c.maxExcerptCodePoints,true);
  const body=JSON.stringify(editorialPayload([t]));
  assert.equal(Buffer.byteLength(body),escapedTextBytes([t])+c.expandedOverheadByCardinality[0]);
  assert.deepEqual(Object.values(JSON.parse(body).state),[t]);
 }
 let calls=0;
 for(const extra of [253,254,255]){
  const excerpts=['x'.repeat(1800),'日'.repeat(1800),'a'.repeat(1800),'b'.repeat(1800-extra)+'é'.repeat(extra)];
  const provider=JSON.stringify(editorialPayload(excerpts));
  assert.equal(Buffer.byteLength(provider),15746+extra);
  assert.ok(Buffer.byteLength(JSON.stringify({nonSensitive:true,excerpts}))<c.maxWorkflowJsonBytes);
  const result=await editorialRank({nonSensitive:true,excerpts},{configProvider:()=>({account:'fixture-editorial-edge',token:'fixture-token'}),fetcher:async(_url,opt)=>{
   calls++;assert.equal(opt.body,provider);return response(contractGood(excerpts.length));
  }});
  if(extra<255){assert.equal(result.mode,'advisory');assert.equal(result.cached,false);}
  else {assert.equal(result.reason,'INPUT_LIMIT');assert.deepEqual(result.results,[]);}
 }
 assert.equal(calls,2);
});
test('identical editorial request bytes still use existing cache; no new sample policy field is accepted',async()=>{
 let calls=0;
 const args={nonSensitive:true,excerpts:['Unique contract cache fixture — text with exact identity.']};
 const deps={configProvider:()=>({account:'fixture-editorial-cache-contract',token:'fixture-token'}),fetcher:async(_url,opt)=>{
  calls++;assert.equal(opt.body,JSON.stringify(editorialPayload(args.excerpts)));return response(contractGood(1));
 }};
 const first=await editorialRank(args,deps),second=await editorialRank(args,deps);
 assert.equal(first.cached,false);assert.equal(first.inputTokens,100);
 assert.equal(second.cached,true);assert.equal(second.inputTokens,0);assert.equal(second.estimatedNeurons,0);
 assert.deepEqual(second.results,first.results);
 const unknown=await editorialRank({...args,samplePolicyVersion:'full-if-fits-balanced-v2'},deps);
 assert.equal(unknown.reason,'INVALID_OR_UNSANITIZED_INPUT');
 assert.equal(calls,1);
});
