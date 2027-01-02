'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createHash,generateKeyPairSync,verify}=require('node:crypto');
const {spawnSync}=require('node:child_process');
const {mkdtempSync,mkdirSync,writeFileSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');const {join,resolve}=require('node:path');
const {editorialPayload,editorialRank,rank}=require('../functions/cloudDecision');
const {longInputTokens,SHORT_BYTES,LONG_BYTES,LONG_TOKENS}=require('../functions/clefLongInput');
const {handle}=require('../functions/editorialWorkflowAuth');
const {PRIVATE_KEY_ENV,canonicalJson}=require('../functions/editorialPublicReceipt');
const policy='full-article-if-fits-v3';
const body='日本語の実用例。'.repeat(1500); // public synthetic text only
const hash=s=>createHash('sha256').update(s).digest('hex');
const args=(s=body)=>({nonSensitive:true,excerpts:[s],samplePolicyVersion:policy});
const signed=s=>({...args(s),receiptContext:{siteId:'wiki-fixture',repository:'nomuonji/fixture',canonicalUrl:'https://books.antonbase.com/library/fixture/',fullSha:hash(s),bodyExtractorVersion:'library-editorial-v1'}});
const good=(n,extra={})=>({success:true,result:{model:'clef-flash',answers:{c0:{type:'noul',noul:.9},c1:{type:'noul',noul:.2}},usage:{input_tokens:n,output_tokens:0,...extra}}});
const config=account=>()=>({account,token:'fixture-token'});
const mock=x=>({ok:true,json:async()=>x});
const {privateKey,publicKey}=generateKeyPairSync('ed25519');
const signer=privateKey.export({format:'der',type:'pkcs8'}).toString('base64');
const read=name=>name===PRIVATE_KEY_ENV?signer:'';
// These counts are independently computed by the pinned official Python Rust
// tokenizer with the published untruncated encode_record segments (no inference).
test('official token fixtures, 16k/48k UTF-8 and 12k token ceiling',()=>{
 assert.deepEqual([SHORT_BYTES,LONG_BYTES,LONG_TOKENS],[16000,48000,12000]);
 assert.equal(Buffer.byteLength(JSON.stringify(editorialPayload([body]))),37271);
 assert.equal(longInputTokens(editorialPayload([body])),6422);
 for(const [s,n] of [['引用"quote" \\ backslash /slash 「例」& <x> € 😀',440],['A\u0308 ä 日本語\u3099 が emoji👨‍👩‍👧‍👦',448],["日本語 中文 한국어 العربية Русский हिन्दी I'LL isn't ß K Ａ２ 123",448],['a\tB\nC\r\nD\u00a0E\u2028F\u2029G <|im_start|> <|im_end|>',442]])assert.equal(longInputTokens(editorialPayload([s])),n);
 const edge='𠀀'.repeat(3859);
 assert.equal(longInputTokens(editorialPayload([edge])),11999);
 assert.equal(longInputTokens(editorialPayload([edge+'a'])),12000);
 assert.equal(longInputTokens(editorialPayload(['𠀀'.repeat(3860)])),null);
 const tooLarge='😀'.repeat(11682)+'ab';
 assert.equal(Buffer.byteLength(JSON.stringify(editorialPayload([tooLarge]))),48001);
 assert.equal(longInputTokens(editorialPayload([tooLarge])),null);
 assert.equal(longInputTokens({...editorialPayload([body]),model:'other'}),null);
 assert.equal(longInputTokens(editorialPayload([body,body])),null);
});
test('long signed native mock requires exact full body and actual local token parity before receipt/cache',async()=>{
 let calls=0;const original=signed(body);
 const deps={read,configProvider:config('long-success'),fetcher:async(_url,opt)=>{calls++;assert.equal(opt.body,JSON.stringify(editorialPayload([body])));return mock(good(6422));}};
 const r=await editorialRank(original,deps);assert.equal(calls,1);assert.equal(r.mode,'advisory');assert.equal(r.inputTokens,6422);assert.equal(r.estimatedNeurons,6422*3455/1e6);assert.equal(r.samplePolicyVersion,policy);assert.equal(r.publicReceipt.payload.fullSha,hash(body));
 assert.equal(r.publicReceipt.payload.providerRequestSha,hash(JSON.stringify(editorialPayload([body]))));
 assert.equal(verify(null,Buffer.from(canonicalJson(r.publicReceipt.payload)),publicKey,Buffer.from(r.publicReceipt.signature,'base64url')),true);
 const cached=await editorialRank(original,deps);assert.equal(calls,1);assert.equal(cached.publicReceipt,null);assert.equal(cached.reason,'PUBLIC_RECEIPT_FRESH_NATIVE_REQUIRED');
});
test('long inconsistent/unknown metering, cardinality and output never score, cache or sign; no automatic retry',async()=>{
 const errors=[good(6421),good(6423),good(undefined),good(6422,{output_tokens:1}),{...good(6422),result:{...good(6422).result,answers:{c0:{type:'noul',noul:.9}}}}];
 for(const [i,error] of errors.entries()){
  let calls=0;const deps={read,configProvider:config('long-mismatch-'+i),fetcher:async()=>{calls++;return mock(error);}};
  const [first,second]=await Promise.all([editorialRank(signed(body),deps),editorialRank(args(body),deps)]);
  assert.equal(calls,1);for(const r of [first,second]){assert.equal(r.mode,'unavailable');assert.equal(r.reason,'INVALID_PROVIDER_RESPONSE');assert.deepEqual(r.results,[]);assert.equal(r.publicReceipt??null,null);}
  // Explicit second mock invocation detects accidental cache insertion, not a runtime retry.
  const again=await editorialRank(signed(body),deps);assert.equal(calls,2);assert.equal(again.publicReceipt,null);assert.equal(again.reason,'INVALID_PROVIDER_RESPONSE');
 }
});
test('long guards stop before provider, 402/429 stay hard stops, short and V1 not widened',async()=>{
 let calls=0;const deps={read,configProvider:config('long-reject'),fetcher:async()=>{calls++;return mock(good(6422));}};
 for(const x of [args('𠀀'.repeat(3860)),args('😀'.repeat(11682)+'ab'),args(body+' メール somebody@example.com'),args(body+' 電話番号：1234'),args(body+' 1234567890123456'),{...args(body),excerpts:[body,body]},{...args(body),samplePolicyVersion:'unknown'},{nonSensitive:true,excerpts:[body]},{...args(body),nonSensitive:false},args(' '+body),args(body+'\uD800'),signed(body+'x')]){
  // The final valid-context-but-different body is tested separately; no masking or sender fallback.
  if(x.receiptContext&&x.receiptContext.fullSha===hash(body+'x'))x.receiptContext.fullSha=hash(body);
  const r=await editorialRank(x,deps);assert.equal(r.mode,'unavailable');assert.deepEqual(r.results,[]);
 }
 assert.equal(calls,0);
 const generic=await rank({nonSensitive:true,task:'A'.repeat(501),criterion:'criterion',candidates:[{id:'a',description:'A'}]},deps);assert.equal(generic.mode,'unavailable');assert.equal(calls,0);
 for(const status of [402,429]){const r=await editorialRank(signed(body),{...deps,configProvider:config('long-hard-'+status),fetcher:async()=>{calls++;return {ok:false,status};}});assert.equal(r.reason,'FREE_LIMIT_OR_RATE_LIMIT');assert.equal(r.publicReceipt,null);}
 assert.equal(calls,2);
});
test('missing or corrupt pinned assets fail closed only for long body (no network)',()=>{
 const dir=mkdtempSync(join(tmpdir(),'clef-long-asset-test-'));const modulePath=resolve('functions/cloudDecision.js');
 try{for(const corrupt of [false,true]){if(corrupt){const asset=join(dir,'functions','clef-tokenizer-assets');mkdirSync(asset,{recursive:true});writeFileSync(join(asset,'tokenizer.json'),'not a valid pin');}
  const code=`const {editorialRank}=require(${JSON.stringify(modulePath)});let calls=0;const deps={configProvider:()=>({account:'test',token:'fixture'}),fetcher:async()=>{calls++;return {ok:true,json:async()=>({success:true,result:{model:'clef-flash',answers:{c0:{type:'noul',noul:.9},c1:{type:'noul',noul:.2}},usage:{input_tokens:300,output_tokens:0}}})}}};(async()=>{const a=await editorialRank({nonSensitive:true,excerpts:['short body'],samplePolicyVersion:'full-article-if-fits-v3'},deps);const b=await editorialRank({nonSensitive:true,excerpts:['日本語の実用例。'.repeat(1500)],samplePolicyVersion:'full-article-if-fits-v3'},deps);if(a.mode!=='advisory'||b.reason!=='INPUT_LIMIT'||calls!==1)process.exit(1)})()`;
  const r=spawnSync(process.execPath,['-e',code],{cwd:dir,encoding:'utf8'});assert.equal(r.status,0,r.stderr);
 }}finally{rmSync(dir,{recursive:true,force:true});}
});
test('authenticated workflow only widens exact V3 raw/serialized bytes, 500000 and 80 guards stay',async()=>{
 const request=(b)=>new Request('https://portal.example/internal/editorial-triage',{method:'POST',headers:{authorization:'Bearer fixture','content-type':'application/json'},body:b});
 let calls=0;const rank=async()=>{calls++;return {mode:'advisory',samplePolicyVersion:policy,results:[]};};const opts={auth:async()=>({run_id:'long-budget-fixture',run_attempt:'1'}),rank};
 assert.equal((await handle(request(JSON.stringify({nonSensitive:true,excerpts:['short']})+' '.repeat(16000)),opts)).status,400);
 const falseLength=new Request('https://portal.example/internal/editorial-triage',{method:'POST',headers:{authorization:'Bearer fixture','content-type':'application/json','content-length':'16001'},body:JSON.stringify({nonSensitive:true,excerpts:['short']})});
 assert.equal((await handle(falseLength,opts)).status,400);
 const badUtf8=Buffer.concat([Buffer.from('{\"nonSensitive\":true,\"excerpts\":[\"'+body),Buffer.from([0xc0,0xaf]),Buffer.from('\"],\"samplePolicyVersion\":\"full-article-if-fits-v3\"}')]);
 const malformed=new Request('https://portal.example/internal/editorial-triage',{method:'POST',headers:{authorization:'Bearer fixture','content-type':'application/json'},body:badUtf8});
 assert.equal((await handle(malformed,opts)).status,400);
 assert.equal((await handle(request(JSON.stringify({...args(body),samplePolicyVersion:'unknown'})),opts)).status,400);
 assert.equal((await handle(request(JSON.stringify(args(body))+' '.repeat(48000)),opts)).status,400);
 const serialized=JSON.stringify(args(body));const n=Math.floor(500000/Buffer.byteLength(serialized));
 for(let i=0;i<n;i++)assert.equal((await handle(request(serialized),opts)).status,200);
 assert.equal((await handle(request(serialized),opts)).status,429);assert.equal(calls,n);
});
