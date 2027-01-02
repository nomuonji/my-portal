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
 assert.equal(tool.inputSchema.else.properties.excerpts.items.maxLength,c.maxExcerptCodePoints);
 assert.equal(tool.inputSchema.properties.excerpts.items.maxLength,14729);
 assert.deepEqual(tool.inputSchema.if.required,['samplePolicyVersion']);
 assert.equal(tool.inputSchema.then.properties.excerpts.maxItems,1);
 assert.deepEqual(tool.inputSchema.properties.samplePolicyVersion.enum,['full-article-if-fits-v3']);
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
test('identical editorial request bytes still use existing cache; unknown sample policy fields are rejected',async()=>{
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

const fullPolicy='full-article-if-fits-v3';
const fullArgs=text=>({nonSensitive:true,excerpts:[text],samplePolicyVersion:fullPolicy});
test('explicit full body preserves complete content, provider prompt and exact result/meter; no marker in old schema results',async()=>{
 const text=Array.from({length:55},(_,i)=>'Section '+(i+1)+': an example with a concrete constraint and comparison.').join(' ');
 assert.ok(Array.from(text).length>1800);
 let calls=0;const deps={configProvider:()=>({account:'fixture-editorial-v3-full',token:'fixture-token'}),fetcher:async(_url,opt)=>{
  calls++;assert.equal(opt.body,JSON.stringify(editorialPayload([text])));assert.deepEqual(JSON.parse(opt.body).state,{page0:text});assert.equal(JSON.parse(opt.body).samplePolicyVersion,undefined);
  return response(contractGood(1));
 }};
 const old=await editorialRank({nonSensitive:true,excerpts:[text]},deps);assert.equal(old.reason,'INVALID_OR_UNSANITIZED_INPUT');assert.equal(calls,0);
 const result=await editorialRank(fullArgs(text),deps);
 assert.deepEqual(result,{mode:'advisory',model:'@cf/cloudflare/clef-flash',advisoryOnly:true,cached:false,inputTokens:100,estimatedNeurons:.3455,check:'editorial_quality_check',rubricVersion:'reader-value-v3',primaryRisk:'valueRisk',samplePolicyVersion:fullPolicy,results:[{valueRisk:.5,claimRisk:.5}]});
 assert.equal(calls,1);
});
test('full marker is exact, singleton, normalized and whole-body privacy guarded before inference',async()=>{
 let calls=0;const deps={configProvider:()=>({account:'fixture-v3-negative',token:'fixture-token'}),fetcher:async()=>{calls++;return response(contractGood(1));}};
 const text='A public article with its complete body.';
 const bad=[
  {...fullArgs(text),samplePolicyVersion:undefined},{...fullArgs(text),samplePolicyVersion:null},
  {...fullArgs(text),samplePolicyVersion:'bounded-excerpt-v1'},{...fullArgs(text),samplePolicyVersion:'full-if-fits-balanced-v2'},
  {...fullArgs(text),samplePolicyVersion:'FULL-ARTICLE-IF-FITS-V3'}, {...fullArgs(text),excerpts:[text,text]},
  {...fullArgs(text),excerpts:[]},{...fullArgs(text),excerpts:new Array(1)},{...fullArgs(text),excerpts:[null]},
  {...fullArgs(text),nonSensitive:false},{...fullArgs(text),model:'other'},{...fullArgs(text),chunks:[text]},
  fullArgs(' '+text),fullArgs(text+' '),fullArgs(text+'\n'+text),fullArgs(text+'  '+text),
  fullArgs('bad unicode \uD800'),fullArgs('bad unicode \uDC00'),
  fullArgs('ordinary public text '.repeat(101)+'email: somebody@example.com'),
  fullArgs('ordinary public text '.repeat(101)+'電話番号：01234567890'),
  fullArgs('ordinary public text '.repeat(101)+'number 1234567890123456'),
  fullArgs('ordinary public text '.repeat(101)+'Bearer abcdefghijklmnopqrst'),
 ];
 for(const args of bad){const result=await editorialRank(args,deps);assert.equal(result.reason,'INVALID_OR_UNSANITIZED_INPUT');assert.equal(result.samplePolicyVersion,undefined);}
 assert.equal(calls,0);
});
test('the old exact 16000-byte V3 path and 14729-codepoint bound remain unchanged',async()=>{
 let calls=0;const deps={configProvider:()=>({account:'fixture-v3-boundary',token:'fixture-token'}),fetcher:async(_url,opt)=>{
  calls++;assert.ok(Buffer.byteLength(opt.body)<=16000);return response(contractGood(1));
 }};
 const accepted=['x'.repeat(14729),'日'.repeat(4909)+'ab','😀'.repeat(3682)+'a',('"\\').repeat(3682)+'a'];
 for(const text of accepted){assert.equal(Buffer.byteLength(JSON.stringify(editorialPayload([text]))),16000);const r=await editorialRank(fullArgs(text),deps);assert.equal(r.mode,'advisory');assert.equal(r.samplePolicyVersion,fullPolicy);}
 const tooManyCodePoints=accepted[0]+'x';
 assert.equal(Buffer.byteLength(JSON.stringify(editorialPayload([tooManyCodePoints]))),16001);
 const r=await editorialRank(fullArgs(tooManyCodePoints),deps);assert.equal(r.mode,'unavailable');assert.equal(r.reason,'INVALID_OR_UNSANITIZED_INPUT');assert.deepEqual(r.results,[]);assert.equal(r.samplePolicyVersion,undefined);
 // The >16000-byte singleton path is independently tested with the pinned tokenizer.

 assert.equal(calls,4);
});
test('identical provider bytes share historical cache in both directions; new marker does not bypass free/rate limits',async()=>{
 let calls=0;const deps={configProvider:()=>({account:'fixture-v3-cache',token:'fixture-token'}),fetcher:async()=>{calls++;return response(contractGood(1));}};
 const a='An unchanged complete short public text with a specific purpose.';
 const b='Another unchanged complete short public text with a specific purpose.';
 const old1=await editorialRank({nonSensitive:true,excerpts:[a]},deps),new1=await editorialRank(fullArgs(a),deps);
 const new2=await editorialRank(fullArgs(b),deps),old2=await editorialRank({nonSensitive:true,excerpts:[b]},deps);
 assert.equal(calls,2);assert.equal(old1.cached,false);assert.equal(new1.cached,true);assert.equal(new2.cached,false);assert.equal(old2.cached,true);
 assert.equal(new1.samplePolicyVersion,fullPolicy);assert.equal(old1.samplePolicyVersion,undefined);assert.equal(old2.samplePolicyVersion,undefined);
 for(const cached of [new1,old2]){assert.equal(cached.inputTokens,0);assert.equal(cached.estimatedNeurons,0);}
 const unavailable=await editorialRank(fullArgs('Different complete body'),{...deps,configProvider:()=>null});assert.equal(unavailable.reason,'FREE_CONFIGURATION_REQUIRED');
 for(const status of [402,429]){
  const r=await editorialRank(fullArgs('Different complete body'),{...deps,fetcher:async()=>{calls++;return {ok:false,status};}});
  assert.equal(r.reason,'FREE_LIMIT_OR_RATE_LIMIT');assert.equal(r.samplePolicyVersion,undefined);assert.deepEqual(r.results,[]);
 }
 assert.equal(calls,4);
});

test('owner-approved published V1 failure migration is a narrow exception to ordinary no-retry guidance',()=>{
 const description=TOOLS.find(t=>t.name==='editorial_quality_check').description;
 const doc=fs.readFileSync(require.resolve('../docs/clef-editorial-full-article-contract-v3.md'),'utf8');
 for(const phrase of ['One owner-approved migration exception','currently published article','exact current bounded-excerpt-v1 failure','one full-article-if-fits-v3 assessment','distinct, previously unassessed sample','existing holds, refusals, ownership','a prior pass, a private draft, an already assessed V3 version, or an identical provider payload','Never resend an assessed excerpt or body','No automatic retries, publication, or paid fallback'])assert.ok(description.includes(phrase),phrase);
 for(const phrase of ['single owner-approved migration exception','exact current bounded-excerpt-v1 failure','prior V1 result is retained as history','no previous V3 assessment or identical assessed provider payload','Prior passes, unpublishable or private drafts','existing normal budget and formal record'])assert.ok(doc.includes(phrase),phrase);
});

test('explicit public receipt signs only a fresh native result with the dedicated key',async()=>{
 const {generateKeyPairSync,verify,createHash}=require('node:crypto');
 const {PRIVATE_KEY_ENV,canonicalJson}=require('../functions/editorialPublicReceipt');
 const {privateKey,publicKey}=generateKeyPairSync('ed25519');
 const secret=privateKey.export({format:'der',type:'pkcs8'}).toString('base64');
 const read=name=>name===PRIVATE_KEY_ENV?secret:'';
 const sha=x=>createHash('sha256').update(x).digest('hex');
 const excerpt='Public current article receipt fixture. This has specific useful material.';
 const context={siteId:'wiki-job-world',repository:'nomuonji/job-world',canonicalUrl:'https://job.antonbase.com/jobs/fixture',fullSha:sha(excerpt),bodyExtractorVersion:'job-world-profile-v1'};
 const args={nonSensitive:true,excerpts:[excerpt],samplePolicyVersion:'full-article-if-fits-v3',receiptContext:context};
 const provider=contractGood(1);
 let calls=0;
 const deps={read,configProvider:()=>({account:'fixture-signed-native',token:'fixture-token'}),now:()=>Date.parse('2026-12-30T11:20:00Z'),
  fetcher:async(url,opt)=>{calls++;assert.deepEqual(JSON.parse(opt.body),editorialPayload([excerpt]));assert.ok(!opt.body.includes('fixture-token'));assert.ok(!opt.body.includes(context.canonicalUrl));return response(provider);}};
 assert.equal((await editorialRank(args,{...deps,read:()=>''})).reason,'PUBLIC_RECEIPT_SIGNING_UNAVAILABLE');
 assert.equal(calls,0);
 for(const bad of [
  {...args,receiptContext:{...context,fullSha:'0'.repeat(64)}},
  {...args,receiptContext:{...context,canonicalUrl:'https://example.org/jobs/fixture'}},
  {...args,receiptContext:{...context,canonicalUrl:'https://job.antonbase.com/private/fixture'}},
  {...args,receiptContext:{...context,canonicalUrl:'https://job.antonbase.com/jobs/fixture?token=x'}},
  ...['https://job.antonbase.com/jobs/fixture?','https://job.antonbase.com/jobs/fixture#','https://job.antonbase.com/jobs/a%2fb','https://job.antonbase.com/jobs/a%5Cb','https://job.antonbase.com/jobs/a%25b','https://job.antonbase.com/jobs//fixture'].map(canonicalUrl=>({...args,receiptContext:{...context,canonicalUrl}})),
  {...args,receiptContext:{...context,canonicalUrl:'https://ja.chon-mage.com/fixture'}},
  {...args,receiptContext:{...context,canonicalUrl:'https://job.antonbase.com/medical/fixture'}},
  {...args,receiptContext:{...context,unexpected:'x'}},
  {...args,excerpts:[excerpt,excerpt]}
 ]){const got=await editorialRank(bad,deps);assert.equal(got.mode,'unavailable');assert.equal(got.publicReceipt,null);}
 assert.equal(calls,0);
 const result=await editorialRank(args,deps);assert.equal(result.mode,'advisory');assert.equal(result.cached,false);assert.equal(calls,1);
 const {publicReceipt:r,...base}=result;
 assert.ok(r);assert.equal(r.keyId,sha(publicKey.export({format:'der',type:'spki'})));
 assert.equal(verify(null,Buffer.from(canonicalJson(r.payload)),publicKey,Buffer.from(r.signature,'base64url')),true);
 const p=r.payload;
 assert.deepEqual(p.valueRisk,result.results[0].valueRisk);assert.equal(p.claimRisk,result.results[0].claimRisk);
 assert.equal(p.fullSha,sha(excerpt));assert.equal(p.excerptSha,sha(excerpt));assert.equal(p.canonicalUrl,context.canonicalUrl);assert.equal(p.cached,false);
 assert.equal(p.providerRequestSha,sha(JSON.stringify(editorialPayload([excerpt]))));
 assert.equal(p.providerResponseJsonSha,sha(JSON.stringify(provider)));assert.equal(p.standardResponseSha,sha(JSON.stringify(base)));
 const standard={nonSensitive:true,excerpts:[excerpt],samplePolicyVersion:'full-article-if-fits-v3'};
 assert.equal(p.standardRequestSha,sha(JSON.stringify(standard)));assert.equal(p.portalArgumentsSha,sha(JSON.stringify(args)));
 assert.equal(p.scoredAt,'2026-12-30T11:20:00.000Z');assert.equal(p.receiptId.length,64);
 for(const altered of [{...p,valueRisk:0},{...p,fullSha:'a'.repeat(64)},{...p,canonicalUrl:'https://job.antonbase.com/jobs/other'},{...p,samplePolicyVersion:'bounded-excerpt-v1'},{...p,inputTokens:p.inputTokens+1}])
  assert.equal(verify(null,Buffer.from(canonicalJson(altered)),publicKey,Buffer.from(r.signature,'base64url')),false);
 assert.ok(!JSON.stringify(r).includes(excerpt));assert.ok(!JSON.stringify(r).includes(secret));assert.ok(!JSON.stringify(r).includes('fixture-token'));
 const cached=await editorialRank(args,deps);assert.equal(cached.reason,'PUBLIC_RECEIPT_FRESH_NATIVE_REQUIRED');assert.equal(cached.publicReceipt,null);assert.equal(calls,1);
 // Legacy result remains the prior, un-signed shape (no retrospective mint).
 const old=await editorialRank(standard,deps);assert.equal(old.cached,true);assert.equal(Object.hasOwn(old,'publicReceipt'),false);
});
test('bounded excerpt context is bound but never certifies the caller full body; failure/cache do not mint',async()=>{
 const {generateKeyPairSync,verify,createHash}=require('node:crypto'),{PRIVATE_KEY_ENV,canonicalJson}=require('../functions/editorialPublicReceipt');
 const {privateKey,publicKey}=generateKeyPairSync('ed25519');
 const read=n=>n===PRIVATE_KEY_ENV?privateKey.export({type:'pkcs8',format:'der'}).toString('base64'):'';
 const excerpt='A selected bounded public excerpt with a specific reader task.';
 const sha=x=>createHash('sha256').update(x).digest('hex');
 const ctx={siteId:'test',repository:'nomuonji/test',canonicalUrl:'https://wiki.antonbase.com/guide',fullSha:sha('full public body and '+excerpt),bodyExtractorVersion:null};
 const args={nonSensitive:true,excerpts:[excerpt],receiptContext:ctx};
 let calls=0;
 const deps={read,configProvider:()=>({account:'fixture-signed-v1',token:'x'}),fetcher:async()=>{calls++;return response(contractGood(1));}};
 const legacy=await editorialRank({nonSensitive:true,excerpts:[excerpt]},deps);assert.equal(legacy.mode,'advisory');
 const cached=await editorialRank(args,deps);assert.equal(cached.publicReceipt,null);assert.equal(calls,1);
 const freshArgs={...args,excerpts:[excerpt+' Another sentence.']};
 const r=await editorialRank(freshArgs,deps);assert.equal(r.publicReceipt.payload.samplePolicyVersion,'bounded-excerpt-v1');
 assert.equal(r.publicReceipt.payload.fullSha,ctx.fullSha);assert.equal(r.publicReceipt.payload.excerptSha,sha(freshArgs.excerpts[0]));
 assert.equal(verify(null,Buffer.from(canonicalJson(r.publicReceipt.payload)),publicKey,Buffer.from(r.publicReceipt.signature,'base64url')),true);
 // A different caller URL does not make identical provider text newly scored.
 assert.equal((await editorialRank({...freshArgs,receiptContext:{...ctx,canonicalUrl:'https://wiki.antonbase.com/another'}},deps)).publicReceipt,null);
 const before=calls;
 assert.equal((await editorialRank({...args,excerpts:['Legacy lone surrogate '+String.fromCharCode(0xD800)]},deps)).publicReceipt,null);
 assert.equal(calls,before);
 for(const status of [402,429,403,401]){
  const out=await editorialRank({...args,excerpts:[excerpt+' status '+status]}, {...deps,fetcher:async()=>({ok:false,status})});
  assert.equal(out.mode,'unavailable');assert.equal(out.publicReceipt,null);
 }
 assert.equal((await editorialRank({...args,excerpts:[excerpt+' invalid']},{...deps,fetcher:async()=>response({success:false})})).publicReceipt,null);
});

test('coalesced receipt calls mint only the actual fresh reply',async()=>{
 const {generateKeyPairSync,createHash}=require('node:crypto'),{PRIVATE_KEY_ENV}=require('../functions/editorialPublicReceipt');
 const {privateKey}=generateKeyPairSync('ed25519');
 const read=n=>n===PRIVATE_KEY_ENV?privateKey.export({type:'pkcs8',format:'der'}).toString('base64'):'';
 const excerpt='Simultaneous singleton public receipt fixture with a clear reader task.';
 const sha=x=>createHash('sha256').update(x).digest('hex');
 const args={nonSensitive:true,excerpts:[excerpt],receiptContext:{siteId:'test',repository:'nomuonji/test',canonicalUrl:'https://wiki.antonbase.com/guide',fullSha:sha(excerpt),bodyExtractorVersion:null}};
 let calls=0;
 const deps={read,configProvider:()=>({account:'fixture-signed-concurrent',token:'fixture'}),fetcher:async()=>{calls++;await Promise.resolve();return response(contractGood(1));}};
 const results=await Promise.all([editorialRank(args,deps),editorialRank(args,deps)]);
 assert.equal(calls,1);
 assert.equal(results.filter(r=>r.publicReceipt&&r.cached===false).length,1);
 assert.equal(results.filter(r=>r.publicReceipt===null&&r.reason==='PUBLIC_RECEIPT_FRESH_NATIVE_REQUIRED').length,1);
});

test('public receipt signing health view exposes only configured and public key hash without native or DB',()=>{
 const {generateKeyPairSync,createHash}=require('node:crypto');
 const {publicReceiptSigningStatus}=require('../functions/cloudDecision');
 const {PRIVATE_KEY_ENV}=require('../functions/editorialPublicReceipt');
 const {privateKey,publicKey}=generateKeyPairSync('ed25519');
 const secret=privateKey.export({type:'pkcs8',format:'der'}).toString('base64');
 const keyId=createHash('sha256').update(publicKey.export({type:'spki',format:'der'})).digest('hex');
 assert.deepEqual(publicReceiptSigningStatus(()=>''),{configured:false,keyId:null});
 assert.deepEqual(publicReceiptSigningStatus(()=> 'invalid'),{configured:false,keyId:null});
 assert.deepEqual(publicReceiptSigningStatus(n=>n===PRIVATE_KEY_ENV?secret:''),{configured:true,keyId});
 const src=fs.readFileSync(require.resolve('../netlify/functions/mcp.mts'),'utf8');
 const block=src.slice(src.indexOf('if (path === "/health" || path === "/mcp/health")'));
 assert.match(block,/request\.method==="GET"&&new URL\(request\.url\)\.search==="\?view=public-receipt-signing"[\s\S]*?return json\(\{publicReceiptSigning:cloudDecision\.publicReceiptSigningStatus\(\)\},200,\{'Cache-Control':'no-store'\}\);[\s\S]*?const credentialsConfigured/);
 assert.equal(JSON.stringify(publicReceiptSigningStatus(n=>n===PRIVATE_KEY_ENV?secret:'')).includes(secret),false);
});


test('signed receipt context admits finalized authorized publication text without certifying publication',()=>{
 const description=TOOLS.find(t=>t.name==='editorial_quality_check').description;
 for(const phrase of ['finalized, publication-authorized non-sensitive revision','exact intended public canonical URL','authenticates only the scored sample, not publication or approval','including before publication','only after verifying the exact registered origin, current public canonical article and hashes','Never submit private or confidential draft material','never retry the same sample merely to obtain one'])assert.ok(description.includes(phrase),phrase);
 const doc=fs.readFileSync(require.resolve('../docs/clef-public-receipt-v1.md'),'utf8');
 for(const phrase of ['finalized, publication-authorized non-sensitive revisions','one normal native assessment before publication','Synchronize only after the exact canonical public URL actually serves the identical body/excerpt','Private or confidential draft material','not publication or permission to publish'])assert.ok(doc.includes(phrase),phrase);
});
