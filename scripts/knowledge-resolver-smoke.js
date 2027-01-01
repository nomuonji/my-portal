'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createResolver,project,rank,searchTerms}=require('../functions/knowledgeResolver');
const {TOOLS}=require('../functions/worldMapToolSchemas');
const skill=(id,title,summary='',status='available')=>({id,title,summary,status,revision:3});
const ctx=(id,title,summary='',more={})=>({id,title,summary,status:'active',revision:7,...more});
const fixture={
 skills:[skill('seo-quality','Google AI slop排除基準','低独自性・付加価値の不足'),skill('primary-source','一次資料と非自明発想','凡庸な案の排除'),skill('sns-copy','SNS文章化','SNSの作成'),skill('old-seo','slopの旧手法','','archived')],
 contexts:[ctx('failures','AIとの作業','代理指標と実成果の混同',{decisions:'失敗の再発'}),ctx('life-direction-model','slop secret','代理指標'),ctx('private-agent-context','slop private','代理指標'),ctx('active','投稿制作','',{currentState:'slop historical',improvement:{mode:'active',problems:[{id:'p1',title:'文体干渉',goal:'Packの干渉を除く',status:'open'},{id:'done',title:'slop完了済み',status:'resolved'}]}})],
 packs:[{id:'posting-pack',title:'投稿Pack',summary:'SNS',status:'active',currentVersionNumber:9}],
 research:[{id:'seo-research',title:'SEO slop研究',summary:'低独自性',status:'active',target:{id:'seo-quality'}}],
 memory:[{id:'candidate',title:'低独自性の仮説',status:'candidate',preview:{observation:'未検証'}}]
};
function sources(overrides={}) {return {...Object.fromEntries(['skills','packs','contexts','research'].map(k=>[k,async()=>({items:fixture[k]})])),memory:async()=>({items:fixture.memory,nextCursor:null}),...overrides};}
test('cross-domain mechanisms retrieve live skill, research, failure context and distinguish unapproved memory',async()=>{
 const resolve=createResolver(sources());
 const r=await resolve({query:'SNSのスロップ',terms:['slop','低独自性','一次資料','代理指標']});
 for(const id of ['seo-quality','primary-source','failures','seo-research','candidate']) assert.ok(r.results.some(x=>x.id===id),id);
 assert.ok(r.results.find(x=>x.id==='seo-quality').score>r.results.find(x=>x.id==='sns-copy').score);
 assert.deepEqual(r.results.find(x=>x.id==='seo-quality').read,{tool:'chat_skill_get',args:{id:'seo-quality'}});
 assert.match(r.results.find(x=>x.id==='candidate').authority,/candidate only/);
 assert.ok(r.results.every(x=>!('searchText' in x)));
 assert.ok(r.results.every(x=>!['old-seo','life-direction-model','private-agent-context','active:done'].includes(x.id)));
});
test('active problem is discoverable, historical active-context prose is not ranked',async()=>{
 const resolve=createResolver(sources());
 const r=await resolve({query:'文体干渉',kinds:['problem','pack']});
 assert.equal(r.results[0].id,'active:p1');
 assert.deepEqual(r.results[0].read,{tool:'improvement_get',args:{contextId:'active'}});
 const stale=await resolve({query:'historical',kinds:['context']});
 assert.deepEqual(stale.results,[]);
});
test('an unavailable registry is reported, not misrepresented as empty',async()=>{
 const resolve=createResolver(sources({skills:async()=>{throw Error('private failure')}}));
 const r=await resolve({query:'slop',kinds:['skill','research']});
 assert.equal(r.coverage.skills.status,'unavailable');
 assert.equal(r.coverage.research.status,'loaded');
 assert.ok(r.results.some(x=>x.id==='seo-research'));
 assert.ok(!JSON.stringify(r).includes('private failure'));
});
test('memory pagination is bounded, candidates deduplicate, skipped kinds are not loaded',async()=>{
 let calls=0;
 const resolve=createResolver(sources({skills:async()=>{throw Error('must not read')},memory:async({before})=>{calls++;assert.equal(before,calls===1?undefined:'cursor-1');return {items:fixture.memory,nextCursor:'cursor-'+calls};}}));
 const r=await resolve({query:'低独自性',kinds:['memory'],memoryPages:2,limit:1});
 assert.equal(calls,2);assert.equal(r.results.length,1);
 assert.equal(r.coverage.memory.status,'bounded_recent_window');assert.equal(r.coverage.memory.nextCursor,'cursor-2');assert.ok(!('skills' in r.coverage));
 const skipped=await resolve({query:'slop',kinds:['memory'],memoryPages:0});assert.equal(calls,2);assert.equal(skipped.coverage.memory.status,'not_requested');
});
test('empty results, invalid input and normalized search',async()=>{
 const resolve=createResolver(sources());
 assert.deepEqual((await resolve({query:'unrelatedzzzyyy'})).results,[]);
 await assert.rejects(resolve({query:' '}),/query/);
 await assert.rejects(resolve({query:'slop',limit:31}),/invalid/);
 await assert.rejects(resolve({query:'slop',terms:['']}),/terms/);
 assert.ok((await resolve({query:'ＳＬＯＰ',kinds:['skill']})).results.some(x=>x.id==='seo-quality'));
});
test('MCP discovery is explicitly read-only and uses a canonical read pointer',()=>{
 const t=TOOLS.find(x=>x.name==='knowledge_resolve');
 assert.equal(t.annotations.readOnlyHint,true);
 assert.deepEqual(t.inputSchema.required,['query']);
 assert.equal(t.inputSchema.additionalProperties,false);
 const p=project(fixture).find(x=>x.kind==='pack');
 assert.deepEqual(p.read,{tool:'skill_pack_get',args:{id:'posting-pack',resolve:true,manifestOnly:true}});
});

test('matching Pack candidates identify actual older authorization and unresolved topology, without reading nonmatches',async()=>{
 const packs=[
  {id:'posting-pack',title:'独立投稿Pack',summary:'SNS',status:'active',currentVersionNumber:7,entrySkillId:'new-creator'},
  {id:'topic-pack',title:'ネタ探しPack',summary:'SNS',status:'active',currentVersionNumber:1,entrySkillId:'topic-discovery'},
  {id:'unrelated',title:'other',status:'active',currentVersionNumber:1}
 ];
 const calls=[];
 const resolve=createResolver(sources({packs:async()=>({items:packs}),packManifest:async args=>{
   calls.push(args);
   assert.equal(args.resolve,true);assert.equal(args.manifestOnly,true);
   if(args.id==='topic-pack')throw Error('Skill Pack has no released dojo version: topic-pack');
   if(args.id==='posting-pack')return {definition:{versionNumber:1,entrySkillId:'old-combined',title:'旧統合Pack'},versionPolicy:'legacy_entry_approved_pack_baseline'};
   throw Error('unrelated pack must not be read');
 }}));
 const r=await resolve({query:'SNS',kinds:['pack'],memoryPages:0});
 assert.equal(calls.length,2);
 const p=r.results.find(x=>x.id==='posting-pack');
 assert.equal(p.registryVersion,7);assert.equal(p.registryEntrySkillId,'new-creator');
 assert.equal(p.executionSelection.status,'older_authorized_topology');
 assert.equal(p.executionSelection.entrySkillId,'old-combined');
 assert.equal(p.executionSelection.versionNumber,1);
 assert.match(p.authority,/do not execute it as the candidate/);
 assert.equal(r.results.find(x=>x.id==='topic-pack').executionSelection.status,'unreleased');
});

test('explicit mechanism miss searches older memory once and excludes generic-only recent results',async()=>{
 const calls=[];
 const resolve=createResolver(sources({memory:async(args,options)=>{
  calls.push({args,options});
  if(!options.scanTerms)return {items:[{id:'generic',title:'検証',status:'candidate'}],nextCursor:'recent-end',readCount:50};
  assert.deepEqual(options.scanTerms,['代理指標']);assert.equal(args.before,'recent-end');assert.equal(options.scanBudget,200);
  return {items:[{id:'old-evidence',title:'過去の研究',status:'candidate',matchedTerms:['代理指標']}],nextCursor:'older-end',readCount:120};
 }}));
 const r=await resolve({query:'代理指標の検証',terms:['代理指標'],kinds:['memory']});
 assert.equal(calls.length,2);
 assert.deepEqual(r.results.map(x=>x.id),['old-evidence']);
 assert.ok(r.results[0].matchedTerms.includes('代理指標'));
 assert.equal(r.coverage.memory.readCount,170);
 assert.equal(r.coverage.memory.fallback.status,'bounded');
 assert.equal(r.coverage.memory.fallback.nextCursor,'older-end');
});
test('full-text hit in the recent window avoids deeper reads',async()=>{
 let calls=0;
 const resolve=createResolver(sources({memory:async()=>{calls++;return {items:[{id:'evidence',title:'研究',status:'candidate',matchedTerms:['代理指標']}],nextCursor:'recent-end',readCount:50};}}));
 const r=await resolve({query:'代理指標の検証',terms:['代理指標'],kinds:['memory']});
 assert.equal(calls,1);assert.equal(r.results[0].id,'evidence');assert.equal(r.coverage.memory.fallback,undefined);
});
test('failed deeper search reports unavailable, not a complete absence',async()=>{
 const resolve=createResolver(sources({memory:async (args,options)=>{if(options.scanTerms)throw Error('temporary');return {items:[{id:'generic',title:'検証',status:'candidate'}],nextCursor:'recent-end',readCount:50};}}));
 const r=await resolve({query:'代理指標の検証',terms:['代理指標'],kinds:['memory']});
 assert.deepEqual(r.results,[]);assert.equal(r.coverage.memory.fallback.status,'unavailable');assert.equal(r.coverage.memory.status,'bounded_recent_window');
});

test('generic or rejected recent matches cannot suppress another explicit mechanism',async()=>{
 const calls=[];
 const resolve=createResolver(sources({memory:async(args,options)=>{
  calls.push(options);
  if(!options.scanTerms)return {items:[
   {id:'generic',title:'定期検証',status:'candidate',matchedTerms:['検証']},
   {id:'rejected',title:'HCB',status:'rejected',matchedTerms:['hcb']}
  ],nextCursor:'recent-end',readCount:50};
  assert.deepEqual(options.scanTerms,['missing','hcb']);
  assert.equal(options.scanBudget,200);
  return {items:[{id:'old',title:'HCB広告画像評価',status:'candidate',matchedTerms:['hcb']}],nextCursor:'older-end',readCount:200};
 }}));
 const r=await resolve({query:'HCB検証',terms:['missing','HCB','検証'],kinds:['memory']});
 assert.equal(calls.length,2);
 assert.equal(r.results[0].id,'old');
 assert.ok(!r.results.some(x=>x.id==='rejected'));
 assert.deepEqual(r.coverage.memory.unmatchedTerms,['missing']);
 assert.equal(r.coverage.memory.readCount,250);
});

test('incoming contribution reaches target descendants without becoming a prerequisite',()=>{
 const cross=require('../functions/improvementCrossGraph');
 const root={id:'root',parentId:null,title:'Root',status:'open'};
 const docs=new Map([
  ['source',{status:'active',revision:7,improvement:{mode:'active',problems:[root,{id:'skill',parentId:'root',title:'Writing skill',status:'open'}]}}],
  ['target',{status:'active',revision:2,improvement:{mode:'active',problems:[root,{id:'content',parentId:'root',title:'Content',status:'open'},{id:'leaf',parentId:'content',title:'Copy',status:'open'},{id:'sales',parentId:'root',title:'Sales',status:'open'}]}}]
 ]);
 const snapshot={docs,data:{revision:1,edges:[{id:'edge',sourceContextId:'source',sourceProblemId:'skill',targetContextId:'target',targetProblemId:'content',relation:'contributes_to',reason:'reuse evidence only'}]}};
 const refs=cross.contributionsFor(snapshot,'target','leaf');
 assert.equal(refs.length,1);assert.equal(refs[0].problemId,'skill');
 assert.deepEqual(refs[0].read,{tool:'improvement_get',args:{contextId:'source'}});
 assert.deepEqual(cross.contributionsFor(snapshot,'target','sales'),[]);
 assert.deepEqual(cross.missing(snapshot,'target','leaf'),[]);
 assert.deepEqual(cross.contributionsFor(snapshot,'source','skill'),[]);
});

const {withExecutionAdvice}=require('../functions/knowledgeResolver');
const rejected={id:'taste-resort-cashflow-slop-20261205',revision:1,status:'active',evidenceKind:'explicit_user',direction:'dislike',title:'リゾートバイト初給料資金計算コンテンツを不採用',detail:'本人評価 slopだな',target:{kind:'item',key:'20261205-resort-cashflow-utility',label:'リゾートバイト資金計算コンテンツと回答'},appliesTo:['ideas'],caveat:'計算機一般の否定ではない'};
test('taste discovery is explicit opt-in and never promotes inference or archived verdicts',async()=>{
 let calls=0;
 const resolve=createResolver(sources({taste:async()=>{calls++;return {items:[rejected,{...rejected,id:'inferred',evidenceKind:'expression_inference'},{...rejected,id:'old',status:'archived'}]}}}));
 await resolve({query:'リゾートバイト'});assert.equal(calls,0);
 const r=await resolve({query:'リゾートバイト資金計算',terms:['リゾートバイト','資金計算'],kinds:['taste']});
 assert.equal(calls,1);assert.deepEqual(r.results.map(x=>x.id),[rejected.id]);
 assert.equal(r.results[0].direction,'dislike');
 assert.equal(r.results[0].read.tool,'taste_evidence_get');
});
test('actual failed resumption: planning surfaces explicit rejection and skill refs, not a new blocking prerequisite',async()=>{
 const result={brief:{section:{title:'売れる商材と集客コンテンツの発見・実証'},recentAttempts:[{id:rejected.target.key,operationKey:'初回給与前資金の判定'}]},candidates:[{id:'parent',blockedBy:[]}]};
 const r=await withExecutionAdvice(result,async keys=>{assert.deepEqual(keys,[rejected.target.key]);return {items:[rejected,{...rejected,id:'unrelated',target:{...rejected.target,key:'another-attempt'}},{...rejected,id:'superseded',status:'superseded'}],coverage:'exact_keys',readCount:3}});
 assert.deepEqual(r.executionKnowledge.negative.map(x=>x.evidenceId),[rejected.id]);
 assert.ok(r.executionKnowledge.skillRefs.some(x=>x.args.id==='human-md-creative-intelligence'));
 assert.deepEqual(r.candidates,result.candidates);
 assert.match(r.executionKnowledge.note,/do not generalize/i);
});
test('linked Work Item retains scope of negative verdict, unrelated routine task reads nothing',async()=>{
 const w={workItem:{id:'work',title:'錬金：集客コンテンツ',metadata:{relatedAttemptIds:[rejected.target.key]}}};
 const r=await withExecutionAdvice(w,async keys=>{assert.ok(keys.includes(rejected.target.key));return {items:[rejected],coverage:'exact_keys'}});
 assert.equal(r.executionKnowledge.negative[0].target.key,rejected.target.key);
 const technical={workItem:{id:'technical',title:'エントロピー抑制：実行入口の技術修正',objective:'企画の評価参照を修復'}};
 assert.equal(await withExecutionAdvice(technical,async()=>{throw Error('must not read')}),technical);
});
test('missing taste store is explicit and cannot become approval',async()=>{
 const r=await withExecutionAdvice({workItem:{id:'work',title:'創作企画'}},async()=>{throw Error('private failure')});
 assert.equal(r.executionKnowledge.coverage.status,'unavailable');assert.deepEqual(r.executionKnowledge.negative,[]);
 assert.match(r.executionKnowledge.note,/do not infer approval/);assert.ok(!JSON.stringify(r).includes('private failure'));
});
test('MCP integrates the execution advice at both existing entry points',()=>{
 const src=require('node:fs').readFileSync(require('node:path').join(__dirname,'../netlify/functions/mcp.mts'),'utf8');
 assert.match(src,/name === "improvement_plan"\) return structured\(await knowledgeResolver\.withExecutionAdvice/);
 assert.match(src,/case "work_item_get_execution_context": return structured\(await knowledgeResolver\.withExecutionAdvice/);
 const schema=TOOLS.find(x=>x.name==='knowledge_resolve').inputSchema.properties.kinds;
 assert.ok(schema.items.enum.includes('taste'));assert.equal(schema.maxItems,7);
});

const {decisionReads,withClaimAdvice}=require('../functions/knowledgeResolver');
const readIds=reads=>reads.filter(x=>x.read.tool==='chat_skill_get').map(x=>x.read.args.id);
test('a new creative market plan routes to creative, source and consumer skills before production',()=>{
 const r=decisionReads('バズ投稿の企画、集客コンテンツを選定','ideation');
 for(const id of ['human-md-creative-intelligence','primary-source-writing-gate','consumer-model-context'])assert.ok(readIds(r).includes(id),id);
 assert.ok(r.some(x=>x.read.args.id==='personal-edge-inventory'));
 assert.ok(r.every(x=>x.when==='ideation'));
 assert.ok(!readIds(r).includes('public-content-publishing'));
});
test('publication and production do not replay ideation, technical and ordinary tasks stay light',()=>{
 const t='記事制作、公開記事';
 const prod=readIds(decisionReads(t,'production')),pub=readIds(decisionReads(t,'publication'));
 assert.ok(prod.includes('primary-source-writing-gate'));assert.ok(!prod.includes('human-md-creative-intelligence'));
 assert.ok(pub.includes('public-content-publishing'));assert.ok(!pub.includes('human-md-creative-intelligence'));
 assert.deepEqual(decisionReads('技術修正：動画制作ツールのCI/CD','production'),[]);
 assert.deepEqual(decisionReads('2+2は？'),[]);
 assert.ok(readIds(decisionReads('X投稿を取得して分析')).includes('x-post-retrieval'));
});
test('legacy knowledge query also exposes next reads without loading extra registries',async()=>{
 const r=await createResolver(sources())({query:'バズ投稿の企画と集客',kinds:['skill'],memoryPages:0});
 assert.ok(readIds(r.decisionReads).includes('human-md-creative-intelligence'));
 assert.deepEqual(Object.keys(r.coverage),['skills']);
});
test('direct claim keeps flat response and presents existing rejection before actual execution',async()=>{
 const item={id:'work',status:'running',revision:7,title:'集客コンテンツの企画',metadata:{relatedAttemptIds:[rejected.target.key]}};
 const r=await withClaimAdvice(item,async keys=>({items:[rejected],coverage:'exact_keys',readCount:1}));
 assert.equal(r.id,item.id);assert.equal(r.status,'running');assert.equal(r.revision,7);
 assert.equal(r.executionKnowledge.negative[0].evidenceId,rejected.id);
 assert.ok(readIds(r.executionKnowledge.decisionReads).includes('human-md-creative-intelligence'));
});
test('new attempt routing uses actual action, not the broad parent; retry sees previous rejected target',async()=>{
 const a={id:'fresh',action:'集客コンテンツ企画の再試作',operationKey:'別案の企画',previousAttemptId:rejected.target.key};
 const result={attempt:a,revision:8};
 const r=await withExecutionAdvice(result,async keys=>{assert.ok(keys.includes(rejected.target.key));return {items:[rejected],coverage:'exact_keys'}});
 assert.equal(r.attempt,a);
 assert.equal(r.executionKnowledge.negative[0].evidenceId,rejected.id);
 assert.ok(readIds(r.executionKnowledge.decisionReads).includes('human-md-creative-intelligence'));
});
test('bootstrap task routing uses canonical route keywords and no registry reads',()=>{
 const {taskRouting}=require('../functions/worldMap');
 const routes=[{id:'sns',title:'SNS',keywords:['バズ投稿','SNS'],tools:['Tweets Operator']},{id:'unrelated',title:'Unrelated',keywords:['司法書士'],tools:[]}];
 const r=taskRouting(routes,'バズ投稿の企画','ideation');
 assert.deepEqual(r.taskRouting.routeCandidates.map(x=>x.id),['sns']);
 assert.ok(readIds(r.taskRouting.decisionReads).includes('human-md-creative-intelligence'));
 assert.deepEqual(taskRouting(routes),{});
});
test('MCP wiring covers direct start and claim in addition to plan and context',()=>{
 const src=require('node:fs').readFileSync(require('node:path').join(__dirname,'../netlify/functions/mcp.mts'),'utf8');
 assert.match(src,/name === "improvement_attempt_start"\) return structured\(await knowledgeResolver\.withExecutionAdvice/);
 assert.match(src,/case "work_item_claim": return structured\(await knowledgeResolver\.withClaimAdvice/);
 assert.match(src,/worldMap\.getBootstrap\(args\)/);
});

test('regression: implicit slop symptoms in SNS planning route to prior failure knowledge before ideation',async()=>{
 const r=await createResolver(sources())({query:'SNS向けの企画がどれも既視感があり薄い。一次情報に基づいた独自の切り口にしたい',terms:['既視感','一次情報','独自性','スロップ'],memoryPages:0});
 assert.ok(r.decisionReads.some(x=>x.read.args.id==='primary-source-writing-gate'));
 assert.ok(r.decisionReads.some(x=>x.read.args.id==='XqUO9k5sELcRiiVTnsZr'));
 assert.ok(r.decisionReads.every(x=>x.when==='revision'));
 assert.deepEqual(decisionReads('CSSの背景色が薄い'),[]);
});
test('regression: unrelated body-only JavaScript mention and generic method match do not swamp a simple question',async()=>{
 const contexts=[ctx('other','別の制作プロジェクト','動画制作',{currentState:'JavaScriptによる方法'})];
 const r=await createResolver(sources({contexts:async()=>({items:contexts})}))({query:'JavaScriptの配列を逆順にする方法',terms:['配列','逆順'],kinds:['context'],memoryPages:0});
 assert.deepEqual(r.results,[]);
 assert.equal(r.decisionReads,undefined);
});
test('regression: actual cross-domain retirement decision beats incidental learning-project matches',async()=>{
 const contexts=[
  ctx('school','会社運営学習の体系化','学習教材',{currentState:'My Portal'}),
  ctx('bible','英語学習ショート制作','英語教材',{currentState:'My Portal'}),
  ctx('self','Agent自己研鑽','学習原典と候補の正本はAgent Memory',{decisions:'本人決定：Agent学習受け渡し（learning handoff）は廃止。PR #275で書込機構を撤去。本人の明示なしに新設・再稼働しない。'})
 ];
 const r=await createResolver(sources({contexts:async()=>({items:contexts})}))({query:'学習OSで作った教材をMy Portal経由で受け渡す仕組みを新たに整備したい',terms:['学習','受け渡し','廃止'],kinds:['context'],memoryPages:0});
 assert.equal(r.results[0].id,'self');
 assert.deepEqual(r.results[0].read,{tool:'context_get',args:{id:'self',includeHistory:false}});
 const natural=await createResolver(sources({contexts:async()=>({items:contexts})}))({query:'学習OSで作った教材をMy Portal経由で受け渡す仕組みを新たに整備したい',kinds:['context'],memoryPages:0});
 assert.ok(natural.terms.includes('受け渡'));
 assert.ok(natural.results.some(x=>x.id==='self'&&x.matchedDecisionTerms?.includes('受け渡')));
 assert.ok(!natural.results.some(x=>'decisionText' in x));

});
test('regression: reworded operation with identical detailed conditions surfaces prior failure without declaring semantic identity',()=>{
 const {conditionOverlapCandidates}=require('../functions/improvementStore');
 const conditions='ss-05 codespace、gpt-6-luna、voice40固定。第2回の同一2題・同一参照資料・既存原稿あり出力を対照とし、弱い原稿の表層を含まない事実カード入力を試す。既存承認版・pack・公開権限は変更しない。';
 const a={id:'20261204-voice-surface-anchor-factcards',problemId:'1.3.5',operationHash:'original',conditions,targetCriterionIds:['creator-quality-intervention'],outcome:'ineffective'};
 const input={problemId:'1.3.5',conditions,targetCriterionIds:['creator-quality-intervention'],operationHash:'rewritten-japanese'};
 const rows=[{...a,id:'other-problem',problemId:'1.4'},{...a,id:'other-criterion',targetCriterionIds:['other']},{...a,id:'other-conditions',conditions:conditions+' 追加条件'},a];
 assert.deepEqual(conditionOverlapCandidates(rows,input),[a]);
 assert.deepEqual(conditionOverlapCandidates(rows,{...input,operationHash:'original'}),[]);
 assert.deepEqual(conditionOverlapCandidates([{...a,conditions:'same'}],{...input,conditions:'same'}),[]);
});


test('regression: real short SNS improvement requests resolve existing approved execution and research before changing code',()=>{
 for(const q of ['ついオペの投稿レベル上げたい','Tweets Operatorの投稿品質を改善したい','ツイオペの文体改善']){
  const r=decisionReads(q);
  assert.ok(r.some(x=>x.read.tool==='skill_pack_get'&&x.read.args.id==='viral-post-pack'&&x.read.args.resolve===true),q);
  assert.ok(r.some(x=>x.read.tool==='improvement_plan'&&x.read.args.contextId==='ZDwVrySLVx0PjlqdyxDK'),q);
  assert.ok(r.some(x=>x.read.args.id==='q0ySa5XOqGvywnNtjpmU'),q);
  assert.ok(readIds(r).includes('consumer-model-context'),q);
  assert.ok(readIds(r).includes('social-post-quality-gate'),q);
 }
 const production=decisionReads('SNSの投稿下書きを補充して');
 assert.ok(production.some(x=>x.read.args.id==='viral-post-pack'));
 assert.ok(readIds(production).includes('social-post-quality-gate'));
 assert.ok(!production.some(x=>x.read.tool==='improvement_plan'));
 for(const q of ['ツイオペのAPI接続エラーを改善','Threadsの投稿スケジュールを改善','SNSの投稿を削除して','今日の天気'])assert.ok(!decisionReads(q).some(x=>x.read.args.id==='viral-post-pack'),q);
});


test('real short outcome requests route to existing domain capability without guessing a new workflow',()=>{
 const cases=[
  ['金ない。競合とかも考えて勝てるやつやってよ','monetization-intelligence','market-research-orchestrator'],
  ['CURIOを面白くしたい','curio-editorial-workflow','human-md-creative-intelligence'],
  ['サイトの集客を増やしたい','traffic-distribution-discovery','editorial-quality'],
  ['YouTubeの再生数を伸ばしたい','youtube-view-growth-intelligence','consumer-model-context'],
  ['英語教材のレベルを上げたい','comprehension-design'],
  ['司法書士の教材を作って','comprehension-design'],
  ['投稿のネタを補充して','viral-post-pack']
 ];
 for(const [q,...ids] of cases){const reads=decisionReads(q);for(const id of ids)assert.ok(reads.some(x=>x.read.args.id===id),q+': '+id);assert.ok(reads.length<=8);}
 for(const q of ['お金がない','YouTubeの再生数は？','サイトのデプロイエラーを改善','CURIOの現在地','教材の削除','今日の天気'])assert.ok(!decisionReads(q).some(x=>['monetization-intelligence','curio-editorial-workflow','traffic-distribution-discovery','youtube-view-growth-intelligence','comprehension-design'].includes(x.read.args.id)),q);
});

test('portfolio outcome requests recover priorities and actual work before proposing changes',async()=>{
 for(const q of ['システムの全体最適を改善して','システム全体の横断活用がうまくいっていない','my portalの全体最適うまくいってる？','全体最適を改善して。定期ジョブは対象外']){
  const r=decisionReads(q);
  assert.equal(r[0].read.args.id,'agent-agenda',q);
  assert.equal(r[1].read.tool,'control_plane_overview',q);
  assert.ok(r.some(x=>x.read.args.id==='W1Ezf9gmcFe7nwYePmd0'),q);
  assert.ok(!r.some(x=>['routine_job_runs','routine_job_list'].includes(x.read.tool)),q);
  assert.ok(r[0].why.includes('対象外'),q);
  assert.ok(r[1].why.includes('対象外'),q);
  assert.ok(r.length<=5,q);
 }
 const audit=decisionReads('全体最適うまくいってる？');
 assert.ok(audit.some(x=>x.read.tool==='control_plane_overview'));
 assert.ok(!audit.some(x=>['routine_job_runs','routine_job_list'].includes(x.read.tool)));
 assert.ok(!readIds(audit).includes('autonomous-capability-development'));
 const item={id:'portfolio',title:'全体最適を改善して',status:'running',revision:1};
 const r=await withClaimAdvice(item,async()=>{throw Error('portfolio alone does not require taste reads')});
 assert.equal(r.status,'running');assert.equal(r.revision,1);
 assert.ok(r.executionKnowledge.decisionReads.some(x=>x.read.tool==='control_plane_overview'));
 assert.ok(!r.executionKnowledge.decisionReads.some(x=>['routine_job_runs','routine_job_list'].includes(x.read.tool)));
 assert.equal(r.executionKnowledge.coverage,undefined);
 for(const q of ['配列の最適化','システム全体のAPI接続エラーを改善','今日の天気']){
  assert.ok(!decisionReads(q).some(x=>['control_plane_overview','routine_job_runs'].includes(x.read.tool)),q);
 }
});
test('commercial outcome and explicit edge alchemy recover the existing execution path, not just research',()=>{
 for(const q of ['金ない。競合とかも考えて勝てるやつやってよ','システムフル活用して、エッジ錬金考えて','半オート錬金の実行','収益を増やしたい']){
  const r=decisionReads(q),ids=r.map(x=>x.read.args.id);
  assert.equal(ids[0],'alchemy-system',q);
  assert.equal(ids[1],'alchemy-execution',q);
  assert.ok(ids.includes('monetization-intelligence'),q);
  assert.ok(ids.includes('market-research-orchestrator'),q);
  assert.ok(ids.includes('consumer-model-context'),q);
  assert.ok(ids.includes('personal-edge-inventory'),q);
  assert.ok(r.length<=8,q);
  assert.ok(!r.some(x=>x.read.tool==='control_plane_overview'),q);
 }
 for(const q of ['錬金の現在地','アフィリエイトAPI接続エラーを改善','お金がない','化学の錬金術について教えて']){
  assert.ok(!decisionReads(q).some(x=>x.read.args.id==='alchemy-execution'),q);
 }
});


const {projectConditions,checkConditions}=require('../functions/contextConditions');
const ownerConditions={id:'alchemy-system',title:'錬金システム',status:'active',revision:50,decisions:'旧決定: 一般的な事業\n## 条件一覧｜エッジ錬金\n- AL-01｜必須｜固有エッジ\n- AL-02｜必須｜複利的成長\n- AL-03｜必須｜初期実行の容易さ\n- AL-04｜禁止（探索手順）｜市場固定\n- AL-05｜チェック（既存必須ゲートへの参照）｜商流\n- AL-06｜希望｜低コスト\n## 履歴\n- OLD-01｜必須｜撤回済み'};
test('only explicit current condition list is projected; duplicate and malformed rows are invalid',()=>{
 const set=projectConditions(ownerConditions);assert.equal(set.status,'ready');assert.equal(set.items.length,6);assert.equal(set.items[3].kind,'prohibited');assert.equal(set.items[4].kind,'check');assert.equal(set.items[5].kind,'preferred');
 assert.equal(projectConditions({...ownerConditions,decisions:'旧条件だけ'}),null);
 assert.equal(projectConditions({...ownerConditions,decisions:'## 条件一覧\n- AL-01｜必須｜A\n- AL-01｜希望｜B'}).status,'invalid');
 assert.equal(projectConditions({...ownerConditions,decisions:'## 条件一覧\n- 壊れた項目'}).status,'invalid');
});
test('condition check rejects absent, failed, stale and unevidenced hard checks without forcing preferences',()=>{
 const set=projectConditions(ownerConditions),all=set.items.filter(x=>x.kind!=='preferred').map(x=>({id:x.id,result:'pass',evidence:'artifact observation'}));
 assert.equal(checkConditions(set,{expectedRevision:50,judgments:all}).status,'pass');
 assert.equal(checkConditions(set,{expectedRevision:49,judgments:all}).status,'stale');
 assert.equal(checkConditions(set,{expectedRevision:50,judgments:all.slice(1)}).status,'incomplete');
 for(const result of ['pass','not_applicable'])assert.equal(checkConditions(set,{expectedRevision:50,judgments:[{...all[0],result,evidence:result==='pass'?'':'wrong scope'},...all.slice(1)]}).status,'incomplete');
 assert.equal(checkConditions(set,{expectedRevision:50,judgments:[{...all[0],result:'fail'},...all.slice(1)]}).status,'fail');
 assert.throws(()=>checkConditions(set,{expectedRevision:50,judgments:[...all,all[0]]}),/duplicate/);
});
test('exact revenue route returns current owner conditions even when ranking limit would hide them; unrelated conditions stay scoped',async()=>{
 const unrelated={...ownerConditions,id:'unrelated',title:'別案件',decisions:'## 条件一覧\n- UN-01｜必須｜別案件条件'};
 const resolve=createResolver(sources({contexts:async()=>({items:[ownerConditions,unrelated]})}));
 const r=await resolve({query:'システムフル活用してエッジ錬金考えて',kinds:['context'],limit:1,memoryPages:0});
 assert.deepEqual(r.conditionResolution.sets.map(s=>s.contextId),['alchemy-system']);assert.equal(r.conditionResolution.sets[0].items.length,6);
 const technical=await resolve({query:'API認証エラーの修正',kinds:['context'],memoryPages:0});assert.ok(!technical.conditionResolution?.sets?.length);
 const skipped=await resolve({query:'エッジ錬金考えて',kinds:['skill'],memoryPages:0});assert.equal(skipped.conditionResolution.coverage,'not_requested');assert.deepEqual(skipped.conditionResolution.sets,[]);
});

test('owner reflection and world-model routes are selective, bounded and respect private use',async()=>{
 const has=(q,tool,id)=>decisionReads(q).some(x=>x.read.tool===tool&&(!id||x.read.args.id===id));
 for(const q of ['俺に合う新しい活動を考えて','自分に向いている活動を探したい','俺の人生の方向性を考えて']){
  assert.ok(has(q,'self_model_context'),q);assert.ok(has(q,'chat_skill_get','consumer-model-context'),q);
  assert.ok(has(q,'context_get','personal-edge-inventory'),q);
 }
 for(const q of ['SF作家として現代において新しいものを考えるとしたら？','社会風刺のアイデアを考えて','界隈形成の仕組みを考えて','人間関係の相互作用を描きたい','社会制度の変化を分析して']){
  assert.ok(has(q,'chat_skill_get','consumer-model-context'),q);assert.ok(!has(q,'self_model_context'),q);
 }
 assert.ok(has('俺の思想を整理して','self_model_context'));
 for(const q of ['自己理解とは何か','私に合う服を探して','俺の思想を公開記事にして','俺に合う活動をSNS投稿で宣伝して','配列の最適化','世界モデルのAPI接続エラーを改善','今日の天気']){
  assert.ok(!has(q,'self_model_context'),q);
 }
 for(const q of ['配列の最適化','世界モデルのAPI接続エラーを改善','今日の天気','私に合う服を探して'])assert.ok(!has(q,'chat_skill_get','consumer-model-context'),q);
 assert.ok(!decisionReads('俺の思想を整理して','publication').some(x=>x.read.tool==='self_model_context'));
 const item={id:'private-boundary',title:'俺に合う新しい活動を考えて',status:'running',revision:1};
 const result=await withClaimAdvice(item,async()=>({items:[]}));
 assert.ok(!result.executionKnowledge?.decisionReads?.some(x=>x.read.tool==='self_model_context'));
 const r=await createResolver(sources())({query:'俺に合う新しい活動を考えて',memoryPages:0});
 assert.ok(r.decisionReads.some(x=>x.read.tool==='self_model_context'));
 assert.ok(!JSON.stringify(r).includes('slop secret'));
});

 test('private model queries use bounded fixed mechanism text, not raw task',()=>{
 const q='俺の思想を整理して。識別文字 PRIVATE_EXAMPLE_123';
 const p=decisionReads(q).find(x=>x.read.tool==='self_model_context');
 assert.ok(p);assert.equal(p.read.args.purpose,'thinking');assert.equal(p.read.args.budgetChars,3600);assert.ok(!p.read.args.query.includes('PRIVATE_EXAMPLE_123'));
 for(const t of ['俺の思想を第三者向けに公開して','俺の思想で顧客を説得して','俺の価値観をプロフィールにして'])assert.ok(!decisionReads(t).some(x=>x.read.tool==='self_model_context'),t);
 });

test('information pool routes to its own owner conditions, not generic revenue gates',async()=>{
 const pool=ctx('information-pool','情報プール','収集・ベクトル探索',{decisions:'## 条件一覧｜情報プール\n- IP-01｜必須｜収益性 OR 本人の好み\n- IP-03｜禁止｜件数のみで採用'});
 const resolve=createResolver(sources({contexts:async()=>({items:[ownerConditions,pool]})}));
 for(const query of ['情報プール続き','information-pool の収益性を重視して収集','ベクトルエッジ探索再開']){
  const r=await resolve({query,kinds:['context'],limit:1,memoryPages:0});
  assert.equal(r.decisionReads[0].read.args.id,'information-pool',query);
  assert.deepEqual(r.conditionResolution.sets.map(s=>s.contextId),['information-pool'],query);
  assert.equal(r.conditionResolution.sets[0].items[0].id,'IP-01');
  assert.ok(!r.decisionReads.some(x=>x.read.args.id==='alchemy-system'));
 }
 for(const query of ['エッジ錬金考えて','ベクトルで世界モデルを改善','配列の最適化']){
  assert.ok(!decisionReads(query).some(x=>x.read.args.id==='information-pool'),query);
 }
 const set=projectConditions(pool);
 for(const evidence of ['模擬：収益性のみ','模擬：本人の好みのみ','模擬：両方']){
  assert.equal(checkConditions(set,{expectedRevision:7,judgments:[{id:'IP-01',result:'pass',evidence},{id:'IP-03',result:'pass',evidence:'模擬：件数ではなく根拠'}]}).status,'pass');
 }
 assert.equal(checkConditions(set,{expectedRevision:7,judgments:[{id:'IP-03',result:'pass',evidence:'模擬'}]}).status,'incomplete');
});

test('new named Context conditions resolve without domain-specific code and survive ranking limits',async()=>{
 const novel=ctx('novel-market-lab','新市場工房｜研究','新分野',{decisions:'## 条件一覧｜新市場工房\n- NM-01｜必須｜初回条件'});
 const other=ctx('novel-market-lab-extra','別市場工房｜研究','新分野',{decisions:'## 条件一覧\n- NX-01｜必須｜別条件'});
 const resolve=createResolver(sources({contexts:async()=>({items:[ownerConditions,novel,other]})}));
 for(const query of ['新市場工房続き','novel-market-lab の収益化を考えて']){
  const r=await resolve({query,kinds:['context'],limit:1,memoryPages:0});
  assert.equal(r.decisionReads[0].read.args.id,novel.id);
  assert.deepEqual(r.conditionResolution.sets.map(s=>s.contextId),[novel.id]);
  assert.equal(r.conditionResolution.scopeSource,'explicit_context_identity');
 }
 const otherOnly=await resolve({query:'novel-market-lab-extra 再開',kinds:['context'],memoryPages:0});
 assert.deepEqual(otherOnly.conditionResolution.sets.map(s=>s.contextId),[other.id]);
 const ambiguous=await resolve({query:'新市場工房と別市場工房を比較',kinds:['context'],memoryPages:0});
 assert.deepEqual(ambiguous.conditionResolution.sets,[]);
 assert.equal(ambiguous.conditionResolution.scopeAmbiguous.length,2);
 const incidental=await resolve({query:'初回条件を調べたい',kinds:['context'],memoryPages:0});
 assert.ok(!incidental.conditionResolution?.sets?.length);
 const generic=await resolve({query:'エッジ錬金を考えて',kinds:['context'],memoryPages:0});
 assert.deepEqual(generic.conditionResolution.sets.map(s=>s.contextId),['alchemy-system']);
 const updated=createResolver(sources({contexts:async()=>({items:[{...novel,revision:8,decisions:'## 条件一覧\n- NM-01｜必須｜更新された条件'}]})}));
 const next=await updated({query:'新市場工房続き',kinds:['context'],memoryPages:0});
 assert.equal(next.conditionResolution.sets[0].revision,8);
 assert.equal(next.conditionResolution.sets[0].items[0].text,'更新された条件');
});

test('task-aware fresh bootstrap restores new Context conditions without scanning on ordinary startup',async()=>{
 const {bootstrapTaskRouting}=require('../functions/worldMap');
 const novel=ctx('unseen-atelier','未登録ルート工房｜選別','収集',{decisions:'## 条件一覧\n- UA-01｜必須｜本人の好み'});
 const resolve=createResolver(sources({contexts:async()=>({items:[novel]})}));
 let calls=0;const lookup=async input=>{calls++;assert.deepEqual(input.kinds,['context']);assert.equal(input.memoryPages,0);return resolve(input);};
 const empty=await bootstrapTaskRouting([],undefined,undefined,lookup);assert.deepEqual(empty,{});assert.equal(calls,0);
 await bootstrapTaskRouting([],'今日の天気',undefined,lookup);assert.equal(calls,0);
 const result=await bootstrapTaskRouting([],'未登録ルート工房続き',undefined,lookup);
 assert.equal(calls,1);assert.equal(result.taskRouting.decisionReads[0].read.args.id,novel.id);
 assert.equal(result.taskRouting.conditionResolution.sets[0].items[0].id,'UA-01');
 const unavailable=await bootstrapTaskRouting([],'未登録ルート工房続き',undefined,async()=>{throw Error('offline')});
 assert.equal(unavailable.taskRouting.contextLookup,'unavailable');
});

test('named legacy Context and structured improvement are recovered without converting prose to hard conditions',async()=>{
 const legacy=ctx('archive-workshop','旧方針工房｜制作','制作契約',{decisions:'明示公開承認がない場合は公開しない。',nextActions:'未完成の試作品を改善する。'});
 const active=ctx('active-workshop','実験工房｜改善','制作改善',{improvement:{mode:'active',problems:[]}});
 const secret=ctx('private-agent-context','秘密工房｜記録','private',{decisions:'PRIVATE_FIXTURE'});
 const inactive={...legacy,id:'inactive-workshop',title:'停止工房',status:'archived'};
 const resolve=createResolver(sources({contexts:async()=>({items:[legacy,active,secret,inactive,ownerConditions]})}));
 const {bootstrapTaskRouting}=require('../functions/worldMap');
 const a=await bootstrapTaskRouting([],'旧方針工房続き',undefined,resolve);
 assert.equal(a.taskRouting.contextResolution.status,'explicit_target');
 assert.equal(a.taskRouting.contextResolution.targets[0].conditionStatus,'legacy_decisions');
 assert.equal(a.taskRouting.decisionReads[0].read.args.id,legacy.id);
 assert.deepEqual(a.taskRouting.conditionResolution.sets,[]);
 const b=await bootstrapTaskRouting([],'実験工房再開',undefined,resolve);
 assert.deepEqual(b.taskRouting.contextResolution.targets[0].continuation,{tool:'improvement_plan',args:{contextId:active.id}});
 const c=await resolve({query:'旧方針工房と実験工房を比較',kinds:['context'],memoryPages:0,limit:1});
 assert.equal(c.contextResolution.status,'ambiguous');
 assert.equal(c.contextResolution.targets.length,2);
 for(const query of ['秘密工房続き','停止工房続き','公開承認がない場合']){
  const r=await resolve({query,kinds:['context'],memoryPages:0});
  assert.ok(!r.contextResolution,query);
  assert.ok(!JSON.stringify(r).includes('PRIVATE_FIXTURE'));
 }
 const commerce=await resolve({query:'旧方針工房の収益化を考えて',kinds:['context'],memoryPages:0});
 assert.equal(commerce.contextResolution.targets[0].contextId,legacy.id);
 assert.ok(commerce.conditionResolution.sets.some(s=>s.contextId==='alchemy-system'));
});

test('canonical titles with explanatory parenthetical suffixes resolve natural continuation names',async()=>{
 const world=ctx('world-model-development','世界モデル開発（市場→社会→多声的創作）','世界モデル',{decisions:'## 条件一覧\n- WM-01｜禁止｜追加エンジン'});
 const resolve=createResolver(sources({contexts:async()=>({items:[world]})}));
 const r=await resolve({query:'世界モデル開発再開',kinds:['context'],memoryPages:0});
 assert.equal(r.contextResolution.targets[0].contextId,world.id);
 assert.equal(r.conditionResolution.sets[0].items[0].id,'WM-01');
 assert.equal(r.decisionReads[0].read.args.id,world.id);
 assert.ok(r.decisionReads.some(x=>x.read.args.id==='consumer-model-context'));
});

test('condition checks distinguish unrelated canonical sections without permitting global pass or hard bypass',()=>{
 const c=ctx('multi-scope','世界モデル','複数工程',{decisions:'## 条件一覧｜開発\n- WM-01｜禁止｜エンジン追加\n## 条件一覧｜画像創作\n- WV-01｜必須｜画像実物のレビュー'});
 const set=projectConditions(c);
 const checked=checkConditions(set,{expectedRevision:7,judgments:[{id:'WM-01',result:'pass',evidence:'開発差分にエンジン追加なし'}]});
 assert.equal(checked.status,'incomplete');
 assert.deepEqual(checked.scopeChecks.map(s=>[s.scope,s.status,s.blockingIds]),[['条件一覧｜開発','pass',[]],['条件一覧｜画像創作','incomplete',['WV-01']]]);
 const bypass=checkConditions(set,{expectedRevision:7,judgments:[{id:'WM-01',result:'pass',evidence:'開発差分'},{id:'WV-01',result:'not_applicable',evidence:'未確認'}]});
 assert.equal(bypass.status,'incomplete');
 const failed=checkConditions(set,{expectedRevision:7,judgments:[{id:'WM-01',result:'fail',evidence:'追加エンジンあり'},{id:'WV-01',result:'pass',evidence:'画像実物レビュー済み'}]});
 assert.equal(failed.status,'fail');
 assert.deepEqual(failed.scopeChecks.map(s=>s.status),['fail','pass']);
});

test('short shared project name exposes bounded existing Context candidates without inventing a target',async()=>{
 const {bootstrapTaskRouting}=require('../functions/worldMap');
 const a=ctx('curio-editorial-workflow','Curio 制作工程','候補受渡し',{decisions:'現行制作判断'});
 const b=ctx('curio-interest-research','Curio 関心データ研究','研究',{decisions:'原典観測'});
 const resolve=createResolver(sources({contexts:async()=>({items:[a,b]})}));
 const r=await bootstrapTaskRouting([],'CURIO続き',undefined,resolve);
 assert.ok(!r.taskRouting.contextResolution);
 assert.deepEqual(new Set(r.taskRouting.contextCandidates.map(x=>x.contextId)),new Set([a.id,b.id]));
 const vague=await bootstrapTaskRouting([],'続行',undefined,resolve);
 assert.ok(!vague.taskRouting.contextCandidates);
});

test('Dreaming: SIWC receipts and preregistration cannot crowd out learned evidence or suppress deeper retrieval',async()=>{
 const receipt={id:'receipt',kind:'experience',title:'SIWC provider receipt 0123456789ab',domains:['viral-content','submarine-execution'],status:'candidate',matchedTerms:['反証']};
 const plan={...receipt,id:'plan',title:'SIWC local text experiment: gpt-6-luna'};
 const actual={...receipt,id:'actual',title:'文体改善の反証と比較結果',preview:{observation:'反証から判明した工程干渉'}};
 const similar={...receipt,id:'similar',kind:'research',title:'SIWC provider receipt 0123456789ab'};
 let calls=0;
 const resolve=createResolver(sources({memory:async(args,options)=>{
   calls++;
   if(!options.scanTerms)return {items:[receipt,plan],nextCursor:'recent',readCount:2};
   assert.ok(options.scanTerms.includes('反証'));
   return {items:[actual,similar],nextCursor:null,readCount:2};
 }}));
 const r=await resolve({query:'文体改善の反証',terms:['反証'],kinds:['memory']});
 assert.equal(calls,2);
 assert.deepEqual(new Set(r.results.map(x=>x.id)),new Set(['actual','similar']));
 assert.equal(r.coverage.memory.readCount,4);
});

test('Dreaming: standalone authoring selects the author without loading market or judging stages',()=>{
 const {decisionReads}=require('../functions/knowledgeResolver');
 const standalone='この題材で面白いX投稿を独立創作して';
 assert.deepEqual(decisionReads(standalone).map(x=>[x.when,x.read.tool,x.read.args.id]),[['production','chat_skill_get','social-post-creation']]);
 assert.deepEqual(decisionReads(standalone,'production').map(x=>x.read.args.id),['social-post-creation']);
 assert.ok(decisionReads('この題材でX投稿を作って。投稿作成Packを使う').some(x=>x.read.args.id==='viral-post-pack'));
 assert.ok(decisionReads('この題材でX投稿を独立創作して公開前に審査して').some(x=>x.read.args.id==='social-post-quality-gate'));
 assert.ok(decisionReads(standalone,'evaluation').some(x=>x.read.args.id==='social-post-quality-gate'));
 assert.ok(decisionReads('ツイオペの投稿レベルを上げて').some(x=>x.read.args.id==='viral-post-pack'));
});

test('Dreaming: limited video editing and new 3D comedy have distinct scoped reads',()=>{
 const {decisionReads}=require('../functions/knowledgeResolver');
 const edit='既存の英語教材ショートの字幕と音声タイミングだけを修正する';
 const v=decisionReads(edit,'revision');
 assert.deepEqual(v.map(x=>x.read.args.id),['short-form-video-direction']);
 assert.deepEqual(v[0].read.args.referencePaths,['references/media-integrity-evidence.md']);
 const newSkit=decisionReads('新規3D寸劇のコントを発想し台本と動画制作へ進む','production');
 assert.deepEqual(newSkit.map(x=>x.read.args.id),['video-production-intelligence','short-form-video-direction','creative-thinking']);
 assert.deepEqual(newSkit[1].read.args.referencePaths,['references/three-dimensional-skits.md']);
 for(const q of ['3Dコントの公開前審査','3D寸劇のレンダリングエラー','ショートの字幕の意味を教えて','動画を作って字幕も調整して','動画の字幕だけを修正して公開して'])assert.ok(!decisionReads(q).some(x=>x.read.args.referencePaths),q);
 assert.deepEqual(decisionReads('この題材でX投稿を独立創作して').map(x=>x.read.args.id),['social-post-creation']);
});

test('Dreaming cold start: exact manual requests select current skill, agenda, and parent position without broad fallback',async()=>{
 const {decisionReads,selfDevelopmentTask}=require('../functions/knowledgeResolver');
 const {bootstrapTaskRouting}=require('../functions/worldMap');
 const ids=['autonomous-capability-development','agent-agenda','W1Ezf9gmcFe7nwYePmd0'];
 const positive=['dreaming 続き','ＤＲＥＡＭＩＮＧ　続き','自己研鑽して','自己改善を再開','Dreamingを最後まで丁寧に進めて','My PortalのDreamingを続行して','My Portalで自己研鑽して。','Dreaming','自己研鑽'];
 for(const task of positive){
  assert.equal(selfDevelopmentTask(task),true,task);
  assert.deepEqual(decisionReads(task).map(x=>x.read.args.id),ids,task);
  const result=await bootstrapTaskRouting([],task,undefined,async()=>{throw Error('must not scan unrelated registry')});
  assert.deepEqual(result.taskRouting.decisionReads.map(x=>x.read.args.id),ids,task);
  assert.equal(result.taskRouting.contextLookup,undefined,task);
  assert.deepEqual(result.taskRouting.decisionReads[2].read,{tool:'context_get',args:{id:ids[2],includeHistory:false}});
 }
 for(const task of ['今どこ？','Dreamingとは？','Dreamingの進捗を教えて','自己研鑽の状況','Dreamingの終了条件を変更して','自己研鑽のためのバズ投稿企画','続き','Dreamingを中断','動画制作の自己改善','Dreamingの教材だけを精査']){
  assert.equal(selfDevelopmentTask(task),false,task);
  assert.ok(!decisionReads(task).some(x=>ids.includes(x.read.args.id)),task);
 }
 const unrelated=ctx('other','無関係な作業','続き 続き Dreaming');
 const resolve=createResolver(sources({contexts:async()=>({items:[unrelated,ctx(ids[1],'Agent Agenda'),ctx(ids[2],'Agent自己研鑽')]}),skills:async()=>({items:[skill(ids[0],'自律自己研鑽'),skill('unrelated','別のDreaming 続き')]})}));
 for(const query of positive){
  const r=await resolve({query,kinds:['context','skill'],memoryPages:0,limit:6});
  assert.deepEqual(r.decisionReads.map(x=>x.read.args.id),ids,query);
  assert.deepEqual(new Set(r.results.map(x=>x.id)),new Set(ids),query);
 }
});

test('portfolio recognition: new strategy recalls a cross-project Context beyond ranking limit, never sets its conditions',async()=>{
 const map=ctx('portfolio-english','英語事業横断資産','共通の事業構造',{domains:['portfolio-routing','recall:英語','recall:筆記体','recall:cursive'],decisions:'## 条件一覧\n- MAP-01｜必須｜これは当該Contextのみの条件'});
 const direct=ctx('cursive-task','筆記体英語戦略','筆記体英語の新規企画',{domains:['筆記体','英語'],decisions:'## 条件一覧\n- CT-01｜必須｜対象者を確認'});
 const archived={...map,id:'old-map',status:'archived'};
 const privateMap={...map,id:'private-agent-context'};
 const ordinary={...map,id:'ordinary',domains:['recall:英語']};
 const resolve=createResolver(sources({contexts:async()=>({items:[direct,map,archived,privateMap,ordinary]})}));
 const r=await resolve({query:'筆記体英語戦略の新規企画',phase:'ideation',kinds:['context'],memoryPages:0,limit:1});
 assert.equal(r.results.length,1);
 assert.deepEqual(r.portfolioResolution.targets.map(x=>x.contextId),[map.id]);
 assert.deepEqual(r.portfolioResolution.targets[0].read,{tool:'context_get',args:{id:map.id,includeHistory:false}});
 assert.deepEqual(r.conditionResolution.sets.map(x=>x.contextId),[direct.id]);
 assert.ok(!r.decisionReads.some(x=>x.read.args.id===map.id));
 const unrelated=await resolve({query:'recursive strategy',kinds:['context'],memoryPages:0});
 assert.deepEqual(unrelated.portfolioResolution.targets,[]);
 const alternative=await resolve({query:'cursive lesson launch plan',kinds:['context'],memoryPages:0});
 assert.deepEqual(alternative.portfolioResolution.targets.map(x=>x.contextId),[map.id]);
});
test('portfolio bootstrap: selective indexed lookup, dynamic new domains, no ordinary startup or technical edits, explicit failure',async()=>{
 const {bootstrapTaskRouting}=require('../functions/worldMap');
 const {resolvePortfolioRecall}=require('../functions/knowledgeResolver');
 const fresh=ctx('new-domain-map','新領域の横断認識','別分野',{domains:['portfolio-routing','recall:陶芸']});
 const en=ctx('english-map','英語の横断認識','学習資産',{domains:['portfolio-routing','recall:筆記体','recall:英語']});
 const paused={...en,id:'paused-map',status:'paused'};
 let calls=0,fullReads=0;
 const full=async()=>{fullReads++;throw Error('must not scan all Contexts');};
 const lookup=(task,phase)=>resolvePortfolioRecall(task,phase,async input=>{
  calls++;assert.deepEqual(input,{domain:'portfolio-routing',currentOnly:true});return {items:[fresh,en,paused]};
 });
 for(const q of [undefined,'今日の天気','英語の文法を教えて','英語教材ショートの字幕だけを修正','英語動画のAPIエラーを改善','Dreaming続き']){
  const r=await bootstrapTaskRouting([],q,undefined,full,lookup);
  assert.ok(!r.taskRouting?.portfolioResolution,q);
 }
 assert.equal(calls,0);
 const a=await bootstrapTaskRouting([],'筆記体で英語を書く教材を販売する新規企画','ideation',full,lookup);
 assert.deepEqual(a.taskRouting.portfolioResolution.targets.map(x=>x.contextId),[en.id]);
 assert.ok(!a.taskRouting.conditionResolution);
 const b=await bootstrapTaskRouting([],'陶芸の集客戦略を考えて','ideation',full,lookup);
 assert.deepEqual(b.taskRouting.portfolioResolution.targets.map(x=>x.contextId),[fresh.id]);
 assert.equal(calls,2);assert.equal(fullReads,0);
 const c=await bootstrapTaskRouting([],'陶芸の企画','ideation',full,async()=>{throw Error('offline')});
 assert.equal(c.taskRouting.portfolioResolution.status,'unavailable');
 assert.deepEqual(c.taskRouting.portfolioResolution.targets,[]);
 const d=await bootstrapTaskRouting([],'陶芸の企画','ideation',full,(q,p)=>resolvePortfolioRecall(q,p,async()=>{throw Error('offline')}));
 assert.equal(d.taskRouting.portfolioResolution.status,'unavailable');
 const e=await bootstrapTaskRouting([],'陶芸の企画','ideation',full,(q,p)=>resolvePortfolioRecall(q,p,async()=>({items:Array.from({length:250},(_,i)=>({...fresh,id:'map-'+i}))})));
 assert.equal(e.taskRouting.portfolioResolution.status,'possibly_truncated');
 assert.equal(e.taskRouting.portfolioResolution.targets.length,3);
 assert.equal(e.taskRouting.portfolioResolution.truncated,true);
});

const structural=require('../functions/structuralMemory');
function structuralFixture(){
 const a={id:'brand:fictional',type:'brand',label:'架空語学ブランド',aliases:['筆記体'],refs:['context:fictional-source@1']};
 const b={id:'audience:fictional',type:'audience',label:'架空学習者',aliases:['学習者'],refs:['context:fictional-source@1']};
 const c={id:'asset:fictional',type:'asset',label:'練習帳',aliases:['練習帳'],refs:['context:fictional-material@2']};
 const shard=ctx('structural-memory-shard-fixture','構造区画','',{domains:['structural-memory','structural-memory-shard'],currentState:JSON.stringify({kind:'structural-memory-v1',observedOn:'2026-12-11',nodes:[a,b,c],edges:[{from:a.id,rel:'serves',to:b.id,ref:'context:fictional-source@1',state:'documented'},{from:b.id,rel:'may_reuse',to:c.id,ref:'context:fictional-material@2',state:'hypothesis'}],legacyScopes:[{legacyProjectId:'old-id',entityIds:[a.id,c.id],ref:'project:old-id',legacyTitle:'Old workspace',legacyStatus:'active'}]})});
 const manifest=ctx('structural-memory-pool','構造記憶','',{domains:['structural-memory','structural-memory-manifest'],currentState:JSON.stringify({kind:'structural-memory-manifest-v1',observedOn:'2026-12-11',shards:[shard.id],shardRevisions:{[shard.id]:shard.revision},nodeCount:3,edgeCount:2,legacyScopeCount:1,legacyDirectoryCount:1})});
 return {manifest,shard};
}
test('structural memory recalls typed two-hop paths, provenance and hypothesis without condition authority',async()=>{
 const {manifest,shard}=structuralFixture();
 const r=structural.recall([manifest,shard],'筆記体の新規企画');
 assert.equal(r.status,'loaded');
 assert.deepEqual(r.seeds.map(s=>s.id),['brand:fictional']);
 assert.deepEqual(r.paths.find(p=>p.id==='asset:fictional'),{id:'asset:fictional',path:['brand:fictional','audience:fictional','asset:fictional'],state:'hypothesis'});
 assert.ok(r.sourceReads.some(x=>x.args.id==='fictional-material'));
 assert.equal(structural.recall([manifest,shard],'今日の天気').entities.length,0);
 const lookup=createResolver(sources({contexts:async()=>({items:[manifest,shard]})}));
 const x=await lookup({query:'筆記体の新規企画',kinds:['context'],memoryPages:0});
 assert.equal(x.structuralMemory.status,'loaded');assert.equal(x.results.length,0);assert.ok(!x.contextResolution);
 const {bootstrapTaskRouting}=require('../functions/worldMap');
 const y=await bootstrapTaskRouting([],'筆記体の新規企画','ideation',lookup,async()=>({status:'loaded',targets:[],structuralMemory:r}));
 assert.equal(y.taskRouting.structuralMemory.status,'loaded');assert.ok(!y.taskRouting.conditionResolution);
});
test('structural memory rejects missing/revised shards, dangling endpoints, duplicate IDs and incorrect manifest counts',()=>{
 const {manifest,shard}=structuralFixture();
 assert.equal(structural.safeGraph([manifest]).status,'invalid');
 assert.equal(structural.safeGraph([manifest,{...shard,revision:8}]).status,'invalid');
 for(const change of [x=>x.edges[0].to='asset:absent',x=>x.nodes[1].id=x.nodes[0].id,x=>x.nodes.push({...x.nodes[0],id:'asset:extra'}),x=>x.legacyScopes[0].entityIds=['asset:absent']]){
  const value=JSON.parse(shard.currentState);change(value);
  assert.equal(structural.safeGraph([manifest,{...shard,currentState:JSON.stringify(value)}]).status,'invalid');
 }
 assert.equal(structural.safeGraph([]).status,'not_configured');
});
test('structural memory manifest write verifies all pinned data before publish; current shard is immutable',async()=>{
 const {manifest,shard}=structuralFixture();const rows=new Map([[manifest.id,manifest],[shard.id,shard]]);
 const db={collection:()=>({doc:id=>id})};const tx={get:async id=>({exists:rows.has(id),data:()=>rows.get(id)})};
 const clean=x=>({...x,projectIds:[]});
 await structural.guardSave(tx,db,manifest.id,manifest,clean(manifest),manifest);
 await assert.rejects(()=>structural.guardSave(tx,db,shard.id,shard,clean(shard),shard),/immutable/);
 const wrong={...manifest,currentState:manifest.currentState.replace('"nodeCount":3','"nodeCount":4')};
 await assert.rejects(()=>structural.guardSave(tx,db,manifest.id,manifest,clean(wrong),wrong),/count mismatch/);
 rows.delete(shard.id);
 await assert.rejects(()=>structural.guardSave(tx,db,manifest.id,manifest,clean(manifest),manifest),/missing/);
});

test('structural recall: shared evidence store and generic channel cannot invent a cross-business affinity',()=>{
 const {manifest,shard}=structuralFixture();const x=JSON.parse(shard.currentState);
 x.nodes.push(
  {id:'channel:kindle',type:'channel',label:'Kindle',aliases:['KDP'],refs:['context:publishing-source']},
  {id:'system:evidence',type:'system',label:'Market records',aliases:[],refs:['context:market-data']},
  {id:'brand:unrelated',type:'brand',label:'Unrelated product',aliases:[],refs:['context:other-business']});
 x.edges.push(
  {from:'brand:fictional',to:'channel:kindle',rel:'may_monetize_via',state:'hypothesis',ref:'context:publishing-source'},
  {from:'system:evidence',to:'channel:kindle',rel:'observes',state:'documented',ref:'context:market-data'},
  {from:'system:evidence',to:'brand:unrelated',rel:'observes',state:'documented',ref:'context:market-data'},
  {from:'brand:unrelated',to:'channel:kindle',rel:'publishes_via',state:'documented',ref:'context:other-business'});
 const m=JSON.parse(manifest.currentState);m.nodeCount=x.nodes.length;m.edgeCount=x.edges.length;
 const rows=[{...manifest,currentState:JSON.stringify(m)},{...shard,currentState:JSON.stringify(x)}];
 const both=structural.recall(rows,'筆記体のKindle新規企画');
 assert.ok(both.entities.some(n=>n.id==='brand:fictional'));
 assert.ok(both.entities.some(n=>n.id==='channel:kindle'));
 assert.ok(!both.entities.some(n=>n.id==='brand:unrelated'));
 // Isolate the actual production failure: Kindle -> shared measurements ->
 // unrelated business. Evidence provenance remains accessible, not transitive.
 x.edges.pop();m.edgeCount=x.edges.length;
 const q=structural.recall([{...manifest,currentState:JSON.stringify(m)},{...shard,currentState:JSON.stringify(x)}],'Kindle販売戦略');
 assert.ok(q.entities.some(n=>n.id==='system:evidence'));
 assert.ok(q.entities.some(n=>n.id==='brand:fictional'));
 assert.ok(!q.entities.some(n=>n.id==='brand:unrelated'));
 assert.ok(q.entities.every(n=>n.observedOn==='2026-12-11'&&n.sourceShard===shard.id));
});

const scopes=require('../functions/executionScopes');
function scopeFixture(){
 const {manifest,shard}=structuralFixture();
 const x=JSON.parse(shard.currentState),p=JSON.parse(manifest.currentState);
 x.nodes.push({id:'repo:owner/target',type:'repository',label:'owner/target',aliases:[],refs:['project:old-id']});
 x.edges.push({from:'brand:fictional',rel:'references_repository',to:'repo:owner/target',state:'documented',ref:'project:old-id'});
 x.legacyScopes.push({legacyProjectId:'single',entityIds:['asset:fictional'],ref:'project:single',legacyTitle:'Single',legacyStatus:'active'});
 p.nodeCount=x.nodes.length;p.edgeCount=x.edges.length;p.legacyScopeCount=x.legacyScopes.length;p.legacyDirectoryCount=x.legacyScopes.length;
 const rows=[{...manifest,currentState:JSON.stringify(p)},{...shard,currentState:JSON.stringify(x)}];
 return {rows,g:structural.collectGraph(rows)};
}
test('execution scope migration distinguishes single, documented repository and ambiguous legacy attribution',()=>{
 const {g}=scopeFixture();
 const a=scopes.projectBinding({projectId:'single'},g);
 assert.deepEqual(a.scopeRefs,['asset:fictional']);assert.equal(a.scopeBinding.status,'legacy_single');
 const b=scopes.projectBinding({projectId:'old-id',title:'架空語学ブランド'},g);
 assert.deepEqual(b.scopeRefs,[]);assert.equal(b.scopeBinding.status,'legacy_ambiguous');assert.equal(b.scopeBinding.candidates.length,2);
 const c=scopes.projectBinding({projectId:'old-id',sourceId:'owner/target#12'},g);
 assert.deepEqual(c.scopeRefs,['brand:fictional','repo:owner/target']);assert.equal(c.scopeBinding.status,'legacy_repository');
 assert.equal(scopes.projectBinding({projectId:'unknown'},g).scopeBinding.status,'unmapped');
 assert.equal(scopes.projectBinding({projectId:'old-id'},{status:'unavailable'}).scopeBinding.status,'unavailable');
 assert.throws(()=>scopes.explicit(['asset:absent'],g),/unknown/);
 assert.throws(()=>scopes.explicit(['asset:fictional','asset:fictional'],g),/unique/);
 assert.throws(()=>scopes.explicit(['asset:fictional'],null),/unavailable/);
});
test('typed scopes do not widen old queues, and scope-only Managers cannot delegate outside their pinned scope',()=>{
 const {g}=scopeFixture(),explicit=scopes.explicit(['asset:fictional'],g);
 const old={id:'old-manager',projectId:'old-id',...scopes.projectBinding({projectId:'old-id'},g)};
 assert.equal(scopes.queueMatches(old,{projectId:'single',...explicit}),false);
 assert.equal(scopes.queueMatches(old,{projectId:'old-id'}),true);
 const job={id:'new-manager',projectId:null,...explicit};
 assert.equal(scopes.queueMatches(job,{projectId:'single',...scopes.projectBinding({projectId:'single'},g)}),false);
 assert.equal(scopes.queueMatches(job,{...explicit}),true);
 assert.equal(scopes.queueMatches(job,{...scopes.explicit(['asset:fictional','brand:fictional'],g)}),false);
 assert.deepEqual(scopes.generationScope(job,{},job),{scopeRefs:['asset:fictional']});
 assert.throws(()=>scopes.generationScope(job,{scopeRefs:['brand:fictional']},job),/within/);
 assert.throws(()=>scopes.generationScope(job,{scopeRefs:[]},job),/within/);
 assert.throws(()=>scopes.generationScope(job,{projectId:'single'},job),/legacy/);
 assert.throws(()=>scopes.generationScope(job,{}, {...job,scopeRefs:['brand:fictional']}),/changed/);
});
test('bounded scope backfill is idempotent, preserves owner/status/revision, skips active and detects concurrent changes',async()=>{
 const {rows}=scopeFixture();
 const records=new Map(rows.map(r=>['contexts/'+r.id,{...r}]));
 const base='memos/agent-control/workItems/';
 const original={projectId:'single',status:'blocked',revision:8,claimedBy:null,workerMethodId:'method-1',executionReceipt:{deliveryStatus:'committed'}};
 records.set(base+'one',{...original});records.set(base+'busy',{...original,status:'running',claimedBy:'worker'});
 records.set(base+'ambiguous',{...original,projectId:'old-id'});records.set(base+'unknown',{...original,projectId:'other'});
 const snap=(key)=>({id:key.split('/').pop(),exists:records.has(key),data:()=>records.get(key)});
 const db={collection:path=>({doc:id=>({key:path+'/'+id,get:async()=>snap(path+'/'+id)}),limit:()=>({get:async()=>({docs:[...records.keys()].filter(key=>key.startsWith(path+'/')).map(snap)})})}),runTransaction:async fn=>fn({get:async ref=>snap(ref.key),update:(ref,patch)=>records.set(ref.key,{...records.get(ref.key),...patch})})};
 const p=await scopes.migrate({kinds:['workItems']},db);assert.equal(p.written,0);assert.equal(p.kinds.workItems.pending,4);
 const m=await scopes.migrate({kinds:['workItems'],apply:true,confirm:true,limit:10},db);
 assert.equal(m.written,2);assert.equal(m.kinds.workItems.activeSkipped,1);assert.equal(m.kinds.workItems.unmapped,1);
 const result=records.get(base+'one');for(const k of Object.keys(original))assert.deepEqual(result[k],original[k]);
 assert.equal(records.get(base+'busy').scopeRefs,undefined);assert.deepEqual(records.get(base+'ambiguous').scopeRefs,[]);
 assert.equal((await scopes.migrate({kinds:['workItems'],apply:true,confirm:true},db)).written,0);
 await assert.rejects(()=>scopes.migrate({kinds:['workItems'],apply:true},db),/confirm/);
});

test('scope conflicts and empty explicit scopes cannot silently widen a Manager queue',async()=>{
 const {g}=scopeFixture();
 assert.throws(()=>scopes.explicit([],g),/nonempty/);
 const job={id:'m',projectId:null,...scopes.explicit(['asset:fictional'],g)};
 assert.throws(()=>scopes.generationScope(job,{}, {id:'old-run',projectId:null,scopeBinding:{status:'unscoped'},scopeRefs:[]}),/changed/);
 assert.equal(scopes.queueMatches({...job,scopeRefs:[]},{...job}),false);
 const row={...scopes.explicit(['asset:fictional'],g,'old-id'),projectId:'single'};
 const actual=(await scopes.projectRows([row],{}))[0];
 assert.equal(actual.scopeBinding.status,'legacy_conflict');
 assert.deepEqual(actual.scopeRefs,[]);
 assert.equal(scopes.queueMatches({...actual,projectId:null},{projectId:'single'}),false);
 assert.throws(()=>scopes.generationScope(row,{},row),/conflict/);
});

test('plural Context scopes bind only exact provenance and do not promote ambiguous workspace candidates',async()=>{
 const {g}=scopeFixture();
 const x=scopes.manyBinding({id:'fictional-source',projectIds:['old-id','single']},g,'contexts');
 assert.equal(x.scopeBinding.status,'legacy_context_reference');
 assert.deepEqual(new Set(x.scopeRefs),new Set(['brand:fictional','audience:fictional','asset:fictional']));
 const ambiguous=scopes.manyBinding({id:'unrelated',projectIds:['old-id','single']},g,'contexts');
 assert.deepEqual(ambiguous.scopeRefs,['asset:fictional']);
 assert.equal(ambiguous.scopeBinding.status,'legacy_ambiguous');
 assert.deepEqual(ambiguous.scopeBinding.legacyProjectIds,['old-id','single']);
 const unrelated=scopes.manyBinding({id:'fictional-source',projectIds:['old-id']},g,'explorationBases');
 assert.equal(unrelated.scopeBinding.status,'legacy_ambiguous');
 assert.deepEqual(unrelated.scopeRefs,[]);
 const explicit={scopeRefs:['asset:fictional'],scopeBinding:{status:'explicit',legacyProjectIds:[]}};
 const kept=await scopes.manyForSave(explicit,{id:'modern',projectIds:[],domains:['test']},'contexts',{});
 assert.deepEqual(kept,explicit);
 await assert.rejects(()=>scopes.manyForSave(explicit,{id:'modern',projectIds:['single']},'contexts',{}),/explicit/);
 const internal={id:'structural-memory-pool',domains:['structural-memory'],projectIds:[]};
 assert.deepEqual(await scopes.manyForSave({},internal,'contexts',{}),{});
});
test('known routes point to typed entities without a Project directory or graph scan',()=>{
 const {routeEntityView,ROUTE_ENTITY_REFS}=require('../functions/worldMap');
 assert.deepEqual(routeEntityView({id:'affiliate'}).scopeRefs,['operator:affiliate']);
 assert.deepEqual(routeEntityView({id:'alchemy'}).scopeRefs,['activity:alchemy']);
 assert.deepEqual(routeEntityView({id:'custom',projectId:'video'}).scopeRefs,[]);
 assert.equal(routeEntityView({id:'custom',scopeRefs:['brand:fictional']}).scopeSource,'explicit');
 assert.ok(Object.keys(ROUTE_ENTITY_REFS).length>=18);
});

test('stable structural IDs survive retirement and cannot be removed or silently rebound',()=>{
 const {g}=scopeFixture();const next={...g,nodes:g.nodes.map(n=>n.id==='asset:fictional'?{...n,lifecycle:'retired'}:n)};
 structural.validateIdentityContinuity(g,next);
 assert.throws(()=>structural.validateIdentityContinuity(g,{...g,nodes:g.nodes.filter(n=>n.id!=='asset:fictional')}),/stable entity IDs/);
 assert.throws(()=>structural.validateIdentityContinuity(g,{...g,legacyScopes:[]}),/historical legacy aliases/);
 assert.throws(()=>scopes.explicit(['asset:fictional'],next),/retired/);
});
test('exact loop-task and research-base provenance refines only the matching native adapter',()=>{
 const {g}=scopeFixture();const graph={...g,nodes:g.nodes.map(n=>n.id==='asset:fictional'?{...n,refs:[...n.refs,'loop-task:legacy:test-loop','exploration-base:test-research']}:n)};
 const legacy={id:'test-loop',projectIds:['old-id']};
 assert.deepEqual(scopes.manyBinding(legacy,graph,'submarines').scopeRefs,['asset:fictional']);
 assert.equal(scopes.manyBinding(legacy,graph,'submarines').scopeBinding.status,'legacy_source_reference');
 assert.equal(scopes.manyBinding(legacy,graph,'explorationBases').scopeBinding.status,'legacy_ambiguous');
 assert.deepEqual(scopes.manyBinding({...legacy,id:'test-research'},graph,'explorationBases').scopeRefs,['asset:fictional']);
});

const managerQueue=require('../functions/managerQueue');
test('Manager cutover compares exact visible queue IDs and never infers ownership from business recognition',()=>{
 const job={id:'manager-a',projectId:'old-a',status:'active'};
 const items=[{id:'a',projectId:'old-a',status:'ready',metadata:{queueManagerIds:['manager-a']}},{id:'b',projectId:'old-b',status:'in_progress',scopeRefs:['system:same']},{id:'archived',projectId:'old-a',status:'archived'},{id:'incident',projectId:'old-a',status:'ready',sourceType:'system_incident'}];
 assert.deepEqual(managerQueue.parity(job,items),{ok:true,legacyCount:1,assignedCount:1,missing:[],extra:[]});
 assert.equal(managerQueue.parity(job,items.map(x=>x.id==='b'?{...x,metadata:{queueManagerIds:['manager-a']}}:x)).ok,false);
 const active={...job,metadata:{queueRouting:{version:1,mode:'assigned',legacyAlias:'old-a'}}};
 assert.equal(scopes.queueMatches(active,items[0]),true);
 assert.equal(scopes.queueMatches(active,{...items[0],projectId:null}),true);
 assert.equal(scopes.queueMatches(active,{...items[1],projectId:'old-a'}),false);
 assert.equal(scopes.queueMatches(active,{...items[0],metadata:{queueManagerIds:['bad','bad']}}),false);
 assert.throws(()=>managerQueue.assertRunContract(active,{queueRouting:null}),/changed/);
 assert.deepEqual(managerQueue.legacyAssignments('old-a',[active,{...job,id:'other',status:'archived'}]),['manager-a']);
});
test('Manager queue activation refuses open runs and incomplete parity, and preserves contract on later metadata replacement',async()=>{
 const manager={id:'manager-a',status:'active',projectId:'old-a',metadata:{}};
 const routing={version:1,mode:'assigned',legacyAlias:'old-a'};
 const patch={_expectedRevision:1,metadataPatch:{queueRouting:routing}};
 const update={metadata:{queueRouting:routing}};
 const collections={'memos/agent-control/managerRuns':[],'memos/agent-control/workItems':[{id:'work',status:'ready',projectId:'old-a',metadata:{queueManagerIds:['manager-a']}}]};
 const db={collection:path=>({limit:n=>({path,n})})};
 const tx={get:async q=>({docs:(collections[q.path]||[]).map(r=>({id:r.id,data:()=>r}))})};
 await managerQueue.validateManagerUpdate(manager,update,patch,manager.id,db,tx);
 assert.deepEqual(update.metadata.queueRouting,routing);
 collections['memos/agent-control/workItems'][0].metadata={};
 await assert.rejects(()=>managerQueue.validateManagerUpdate(manager,update,patch,manager.id,db,tx),/parity failed/);
 collections['memos/agent-control/managerRuns'].push({id:'run',managerJobId:manager.id,status:'running'});
 await assert.rejects(()=>managerQueue.validateManagerUpdate(manager,update,patch,manager.id,db,tx),/close existing/);
 const change={metadata:{other:true}};await managerQueue.validateManagerUpdate({...manager,metadata:{queueRouting:routing}},change,{metadata:{other:true}},manager.id,db,tx);
 assert.deepEqual(change.metadata.queueRouting,routing);
});
test('native assignment is persisted on new work and cannot be retargeted during a claim',async()=>{
 const jobs=[{id:'manager-a',status:'active',projectId:'old-a',metadata:{queueRouting:{version:1,mode:'assigned',legacyAlias:'old-a'}}},{id:'manager-b',status:'active',projectId:'old-b'}];
 const db={collection:path=>({limit:n=>({path,n})})},tx={get:async()=>({docs:jobs.map(r=>({id:r.id,data:()=>r}))})};
 assert.deepEqual((await managerQueue.createMetadata({projectId:'old-a',metadata:{}},db,tx)).queueManagerIds,['manager-a']);
 assert.deepEqual((await managerQueue.createMetadata({projectId:null,metadata:{}},db,tx,{job:jobs[0],legacyOverride:false})).queueManagerIds,['manager-a']);
 await assert.rejects(()=>managerQueue.createMetadata({metadata:{queueManagerIds:['manager-b']}},db,tx,{job:jobs[0],legacyOverride:false}),/outside/);
 await assert.rejects(()=>managerQueue.patchMetadata({status:'running',projectId:'old-a',metadata:{queueManagerIds:['manager-a']}},{metadata:{queueManagerIds:['manager-b']}},{metadataPatch:{queueManagerIds:['manager-b']}},db,tx),/running/);
 const u={metadata:{note:'updated'}};await managerQueue.patchMetadata({status:'ready',metadata:{queueManagerIds:['manager-a']}},u,{metadata:{note:'updated'}},db,tx);assert.deepEqual(u.metadata.queueManagerIds,['manager-a']);
});

test('structural directory is validated and historical Projects cannot be mutated',async()=>{
 const {manifest,shard}=structuralFixture();
 const d=await structural.directory(async()=>({items:[manifest,shard]}));
 assert.equal(d.status,'loaded');assert.equal(d.entities.length,3);assert.equal(d.relations.length,2);assert.equal(d.legacyScopes[0].legacyProjectId,'old-id');
 const invalid=await structural.directory(async()=>({items:[manifest]}));assert.equal(invalid.status,'invalid');assert.equal(invalid.entities,undefined);
 const store=require('../functions/portalStore');
 for(const op of ['create','update'])await assert.rejects(()=>store[op]({collection:'projects',id:'fixture',confirm:true,data:{},patch:{}}),/read-only|read only/);
 // Removal now has separate, receipt-gated regression tests below.
});
test('native assigned Manager does not need a legacy Project alias',()=>{
 const job={id:'native-manager',metadata:{queueRouting:{version:1,mode:'assigned',legacyAlias:null}}};
 assert.equal(managerQueue.matches(job,{metadata:{queueManagerIds:[job.id]}}),true);
 assert.equal(managerQueue.matches(job,{projectId:'old-id'}),false);
 assert.deepEqual(managerQueue.legacyAssignments('old-id',[{...job,status:'active'}]),[]);
});


test('explicit creation is visible both before and after verified Manager cutover',async()=>{
 const legacy={id:'manager-a',status:'active',projectId:'old-a',metadata:{}};
 const native={...legacy,metadata:{queueRouting:{version:1,mode:'assigned',legacyAlias:'old-a'}}};
 let jobs=[legacy];
 const db={collection:path=>({limit:n=>({path,n})})};
 const tx={get:async()=>({docs:jobs.map(j=>({id:j.id,data:()=>j}))})};
 const metadata={queueManagerIds:['manager-a']};
 await assert.rejects(()=>managerQueue.createMetadata({projectId:null,metadata},db,tx),/matching project partition/);
 await assert.rejects(()=>managerQueue.createMetadata({projectId:'old-b',metadata},db,tx),/matching project partition/);
 const pre={projectId:'old-a',metadata:await managerQueue.createMetadata({projectId:'old-a',metadata},db,tx)};
 assert.equal(scopes.queueMatches(legacy,pre),true);
 jobs=[native];
 const post={projectId:null,metadata:await managerQueue.createMetadata({projectId:null,metadata},db,tx)};
 assert.equal(scopes.queueMatches(native,post),true);
 assert.equal(scopes.queueMatches({...native,id:'manager-b'},post),false);
});


test('identity continuity permits factual evolution but rejects ID reuse and historical alias rebinding',()=>{
 const {g}=scopeFixture();
 const original=g.nodes.find(n=>n.id==='asset:fictional');
 const changed={...g,nodes:g.nodes.map(n=>n.id===original.id?{...n,label:'改訂版の練習帳',aliases:['改訂教材'],refs:['context:fictional-material@3','context:new-source'],lifecycle:'retired'}:n),edges:g.edges.slice(0,1)};
 structural.validateIdentityContinuity(g,changed);
 assert.throws(()=>structural.validateIdentityContinuity(g,{...changed,nodes:changed.nodes.map(n=>n.id===original.id?{...n,refs:['context:unrelated-business']}:n)}),/lost its provenance/);
 const alias=g.legacyScopes.find(s=>s.legacyProjectId==='old-id');
 assert.throws(()=>structural.validateIdentityContinuity(g,{...g,legacyScopes:g.legacyScopes.map(s=>s===alias?{...s,entityIds:['audience:fictional']}:s)}),/cannot be rebound/);
 structural.validateIdentityContinuity(g,{...g,legacyScopes:g.legacyScopes.map(s=>s===alias?{...s,entityIds:[...s.entityIds].reverse(),legacyStatus:'retired'}:s)});
});
test('market selectors remain bounded source pointers and preserve hypothesis status',()=>{
 const {manifest,shard}=structuralFixture();
 const x=JSON.parse(shard.currentState);
 x.nodes.find(n=>n.id==='asset:fictional').refs.push('market-reality:business:KDP');
 x.nodes.find(n=>n.id==='brand:fictional').refs.push('market-reality:business:教材販売');
 const rows=[manifest,{...shard,currentState:JSON.stringify(x)}];
 const result=structural.recall(rows,'筆記体の新規企画');
 const own=result.marketEvidenceReads.find(r=>r.args.business==='教材販売');
 const indirect=result.marketEvidenceReads.find(r=>r.args.business==='KDP');
 assert.equal(own.pathState,'seed');
 assert.equal(indirect.pathState,'hypothesis');
 assert.equal(indirect.entityId,'asset:fictional');
 assert.deepEqual(indirect.args,{business:'KDP',limit:10});
 assert.equal(indirect.tool,'market_reality_list');
 assert.match(indirect.attribution,/not proof/);
 assert.deepEqual(structural.recall(rows,'今日の天気').marketEvidenceReads,[]);
 assert.equal(structural.recall(rows,'asset:fictional').marketEvidenceReads.find(r=>r.args.business==='KDP').pathState,'seed');
 for(const bad of ['market-reality:business:','market-reality:business:'+'a'.repeat(121)]){
  x.nodes[0].refs.push(bad);
  assert.equal(structural.safeGraph([manifest,{...shard,currentState:JSON.stringify(x)}]).status,'invalid');
  x.nodes[0].refs.pop();
 }
});


test('migrated Manager creates native work without changing legacy explicit override semantics',async()=>{
 const job={id:'manager-a',status:'active',projectId:'old-a',scopeRefs:['asset:fictional'],scopeBinding:{status:'legacy_single',legacyProjectId:'old-a',candidates:[]},metadata:{queueRouting:{version:1,mode:'assigned',legacyAlias:'old-a'}}};
 const oldRun={projectId:'old-a',scopeRefs:job.scopeRefs};
 const newRun={projectId:null,scopeRefs:job.scopeRefs,scopeBinding:{status:'explicit',legacyProjectId:null}};
 for(const run of [oldRun,newRun]){
  assert.deepEqual(scopes.generationPlan(job,{},run),{projectId:null,legacyOverride:false,scopeRefs:job.scopeRefs});
  assert.deepEqual(scopes.generationPlan(job,{projectId:'old-a'},run),{projectId:null,legacyOverride:false,scopeRefs:job.scopeRefs});
  assert.deepEqual(scopes.generationPlan(job,{projectId:'old-b'},run),{projectId:'old-b',legacyOverride:true});
  assert.deepEqual(scopes.generationPlan(job,{projectId:null},run),{projectId:null,legacyOverride:true});
  assert.deepEqual(scopes.generationPlan(job,{scopeRefs:['brand:fictional']},run),{projectId:null,legacyOverride:false,scopeRefs:['brand:fictional']});
 }
 const cleared={...job,projectId:null,scopeBinding:{status:'explicit',legacyProjectId:null}};
 assert.deepEqual(scopes.generationPlan(cleared,{},newRun),scopes.generationPlan(job,{},newRun));
 assert.deepEqual(scopes.generationPlan(cleared,{projectId:null},newRun),{projectId:null,legacyOverride:true});
 assert.throws(()=>scopes.generationPlan({...job,scopeRefs:['brand:fictional']},{},newRun),/scope changed/);
 assert.throws(()=>scopes.generationPlan({...job,scopeRefs:[]},{},newRun),/resolved scopeRefs/);
 assert.throws(()=>scopes.generationPlan({...job,projectId:'wrong'},{},newRun),/alias conflict/);
 const native={...cleared,metadata:{queueRouting:{version:1,mode:'assigned',legacyAlias:null}}};
 assert.throws(()=>scopes.generationPlan(native,{scopeRefs:['brand:fictional']},newRun),/within/);
 assert.throws(()=>scopes.generationPlan(native,{projectId:'old-a'},newRun),/cannot assign/);
 const jobs=[job,{id:'manager-b',status:'active',projectId:'old-b'}];
 const db={collection:path=>({limit:n=>({path,n})})},tx={get:async()=>({docs:jobs.map(j=>({id:j.id,data:()=>j}))})};
 const plan=scopes.generationPlan(job,{},newRun);
 const metadata=await managerQueue.createMetadata({projectId:plan.projectId,metadata:{}},db,tx,{job,legacyOverride:plan.legacyOverride});
 assert.deepEqual(metadata.queueManagerIds,['manager-a']);
 assert.equal(scopes.queueMatches(job,{projectId:null,metadata}),true);
 const other=scopes.generationPlan(job,{projectId:'old-b'},newRun);
 assert.deepEqual((await managerQueue.createMetadata({projectId:other.projectId,metadata:{}},db,tx,{job,legacyOverride:other.legacyOverride})).queueManagerIds,['manager-b']);
});
test('assigned Manager legacy field can be cleared only under revision and unchanged scope with no open run',async()=>{
 const current={id:'manager-a',status:'active',projectId:'old-a',scopeRefs:['asset:fictional'],metadata:{queueRouting:{version:1,mode:'assigned',legacyAlias:'old-a'}}};
 const update={projectId:null,scopeRefs:current.scopeRefs,scopeBinding:{status:'explicit',legacyProjectId:null}};
 const db={collection:path=>({limit:n=>({path,n})})};let active=[];
 const tx={get:async()=>({docs:active.map(r=>({id:r.id,data:()=>r}))})};
 await managerQueue.validateManagerUpdate(current,update,{_expectedRevision:1},current.id,db,tx);
 await assert.rejects(()=>managerQueue.validateManagerUpdate(current,update,{},current.id,db,tx),/revision-checked/);
 await assert.rejects(()=>managerQueue.validateManagerUpdate(current,{...update,scopeRefs:['brand:fictional']},{_expectedRevision:1},current.id,db,tx),/exact resolved scope/);
 await assert.rejects(()=>managerQueue.validateManagerUpdate(current,{...update,projectId:'other'},{_expectedRevision:1},current.id,db,tx),/may only be cleared/);
 active=[{id:'run',managerJobId:current.id,status:'running'}];
 await assert.rejects(()=>managerQueue.validateManagerUpdate(current,update,{_expectedRevision:1},current.id,db,tx),/close existing/);
});


test('assigned Manager with a missing stored binding recovers only exact legacy evidence',async()=>{
 const {rows}=scopeFixture(),records=new Map(rows.map(x=>[x.id,x]));
 const db={collection:()=>({doc:id=>id})};
 const tx={get:async id=>({exists:records.has(id),id,data:()=>records.get(id)})};
 const job={id:'manager-a',projectId:'single',metadata:{queueRouting:{version:1,mode:'assigned',legacyAlias:'single'}}};
 const recovered=await scopes.resolveGenerationJob(job,db,tx);
 assert.deepEqual(recovered.scopeRefs,['asset:fictional']);
 const run=await scopes.runBinding(job,db,tx);
 assert.equal(run.projectId,null);
 assert.equal(run.scopeBinding.status,'explicit');
 assert.deepEqual(run.scopeRefs,['asset:fictional']);
 assert.deepEqual(scopes.generationPlan(recovered,{},run),{projectId:null,legacyOverride:false,scopeRefs:['asset:fictional']});
 const ambiguous={...job,projectId:'old-id',metadata:{queueRouting:{version:1,mode:'assigned',legacyAlias:'old-id'}}};
 await assert.rejects(()=>scopes.runBinding(ambiguous,db,tx),/resolved scopeRefs/);
});

test('duplicate portfolio reads defer to exact structural pointer without dropping uncovered fallback',()=>{
 const {dedupePortfolio}=require('../functions/knowledgeResolver');
 const targets=['english','commerce'].map(contextId=>({contextId,title:contextId,revision:2,matchedAliases:['term'],read:{tool:'context_get',args:{id:contextId,includeHistory:false}}}));
 const p={status:'loaded',targets,note:'Recognition only'};
 assert.equal(dedupePortfolio(p,{status:'invalid'}),p);
 const graph={status:'loaded',sourceReads:[{tool:'context_get',args:{id:'english',includeHistory:false}},{tool:'context_get',args:{id:'commerce',includeHistory:true}}]};
 const r=dedupePortfolio(p,graph);
 assert.deepEqual(r.targets.map(t=>t.contextId),['commerce']);
 assert.deepEqual(r.coveredByStructural.map(t=>t.contextId),['english']);
 assert.equal(p.targets.length,2);
 assert.equal(dedupePortfolio(p,{status:'loaded',sourceReads:[]}),p);
});

test('native retirement keeps former IDs as exact historical filters, never as execution scope',()=>{
 const {g}=scopeFixture();
 const w={id:'w',projectId:'single',status:'ready',metadata:{queueManagerIds:['manager']},...scopes.projectBinding({projectId:'single'},g)};
 const m={id:'manager',status:'active',projectId:null,metadata:{queueRouting:{version:1,mode:'assigned',legacyAlias:'single'}}};
 const p=scopes.nativeFields(w,g,false),next={...w,...p};
 assert.equal(next.projectId,null);assert.deepEqual(next.historicalProjectIds,['single']);
 assert.deepEqual(next.scopeRefs,w.scopeRefs);assert.equal(next.scopeBinding.status,'explicit');
 assert.equal(scopes.queueMatches(m,next),scopes.queueMatches(m,w));
 assert.ok(scopes.legacyReadMatches(next,'single'));assert.ok(!scopes.legacyReadMatches(next,'old-id'));
 assert.deepEqual(scopes.nativeFields(next,g,false),{});
 assert.throws(()=>scopes.nativeFields({projectId:'old-id',...scopes.projectBinding({projectId:'old-id'},g)},g,false),/resolved persisted/);
 const multi={id:'fictional-source',projectIds:['single'],...scopes.manyBinding({id:'fictional-source',projectIds:['single']},g,'contexts')};
 const q=scopes.nativeFields(multi,g,true);assert.deepEqual(q.projectIds,[]);
 assert.deepEqual(q.scopeBinding.legacyProjectIds,[]);assert.deepEqual(q.scopeRefs,multi.scopeRefs);
 assert.deepEqual(q.historicalProjectIds,['single']);
});
test('live reference retirement is bounded, revision safe, preserves data and skips active claims and historical records',async()=>{
 const {rows,g}=scopeFixture();
 const col='memos/agent-control/workItems',managers='memos/agent-control/managerJobs';
 const records=new Map(rows.map(r=>['contexts/'+r.id,r]));
 const legacy=(id,status)=>({id,status,revision:3,projectId:'single',...scopes.projectBinding({projectId:'single'},g),metadata:{queueManagerIds:['m']},resultSummary:'unchanged',instructions:'unchanged'});
 for(const w of [legacy('ready','ready'),legacy('running','running'),legacy('archived','archived')])records.set(col+'/'+w.id,w);
 records.set(managers+'/m',{id:'m',status:'active',projectId:null,scopeRefs:['asset:fictional'],metadata:{queueRouting:{version:1,mode:'assigned',legacyAlias:'single'}}});
 const snap=(key)=>({id:key.split('/').at(-1),exists:records.has(key),data:()=>structuredClone(records.get(key))});
 const get=async q=>q.key?snap(q.key):{docs:[...records.keys()].filter(k=>k.startsWith(q.path+'/')).map(snap)};
 const db={collection:path=>({doc:id=>({key:path+'/'+id,get:()=>get({key:path+'/'+id})}),limit:()=>({path,get:()=>get({path})})}),runTransaction:async fn=>fn({get,update:(r,p)=>records.set(r.key,{...records.get(r.key),...p})})};
 const before=structuredClone(records.get(col+'/ready'));
 const preview=await scopes.retireReferences({kinds:['workItems'],limit:10},db);
 assert.equal(preview.kinds.workItems.pending,2);assert.equal(preview.kinds.workItems.busy,1);assert.equal(records.get(col+'/ready').projectId,'single');
 await assert.rejects(()=>scopes.retireReferences({kinds:['workItems'],apply:true},db),/confirm=true/);
 const applied=await scopes.retireReferences({kinds:['workItems'],limit:10,apply:true,confirm:true},db);
 assert.equal(applied.written,1);assert.equal(applied.kinds.workItems.pending,1);
 const after=records.get(col+'/ready');assert.equal(after.revision,4);
 assert.equal(after.projectId,null);assert.deepEqual(after.scopeRefs,before.scopeRefs);
 assert.deepEqual(after.metadata,before.metadata);assert.equal(after.resultSummary,before.resultSummary);
 assert.equal(records.get(col+'/running').projectId,'single');assert.equal(records.get(col+'/archived').projectId,'single');
 const retry=await scopes.retireReferences({kinds:['workItems'],limit:10,apply:true,confirm:true},db);assert.equal(retry.written,0);
});

test('native writer refuses to hide new Work Items from an unmigrated Manager',async()=>{
 const {rows,g}=scopeFixture(),records=new Map(rows.map(x=>[x.id,x]));
 const old={id:'m',status:'active',projectId:'single'};
 let jobs=[old];
 const db={collection:()=>({doc:id=>({id}),limit:()=>({query:true})})};
 const tx={get:async r=>r.query?{docs:jobs.map(j=>({id:j.id,data:()=>j}))}:{exists:records.has(r.id),id:r.id,data:()=>records.get(r.id)}};
 const w={projectId:'single',...scopes.projectBinding({projectId:'single'},g),metadata:{queueManagerIds:['m']}};
 await assert.rejects(()=>scopes.nativeWrite(w,'workItems',db,tx),/retire legacy Manager queue/);
 jobs=[{...old,projectId:null,metadata:{queueRouting:{version:1,mode:'assigned',legacyAlias:'single'}}}];
 assert.equal((await scopes.nativeWrite(w,'workItems',db,tx)).projectId,null);
});

test('original retirement requires complete matching archive proof and verified cutover',()=>{
 const r=require('../functions/legacyProjectRetirement');
 const source={id:'p0',updatedAt:'2026-12-12T01:00:00.000Z',title:'original'};
 const a={verified:true,verifiedCount:11,database:'my-portal-retired-vault',table:'retired_records',sourceCollection:'projects',verifiedRecords:Array.from({length:11},(_,i)=>({id:'p'+i,revision:'final-pre-cutover/'+source.updatedAt,match:true,sha256:r.digest({...source,id:'p'+i})}))};
 const m={archiveLocation:a,referenceRetirementVerified:true,originalRetirementApproved:true,directWriteRulePR:{status:'live_verified'}};
 assert.equal(r.verifyOriginal(m,'p0',source).id,'p0');
 assert.throws(()=>r.verifyOriginal(m,'p0',{...source,title:'changed'}),/no longer equals/);
 assert.throws(()=>r.verifyOriginal({...m,referenceRetirementVerified:false},'p0',source),/freeze proof/);
 assert.throws(()=>r.verifyOriginal({...m,archiveLocation:{...a,verifiedCount:10}},'p0',source),/complete archive proof/);
});
test('original retirement rejects live dependencies but allows historical-only records',async()=>{
 const r=require('../functions/legacyProjectRetirement');
 let rows=[{projectId:'p0',status:'archived'},{historicalProjectIds:['p0'],status:'active'}];
 const db={collection:path=>({where:(field,op,id)=>({limit:()=>({path,field,op,id})})})};
 const tx={get:async q=>({docs:q.path==='contexts'?rows.filter(x=>q.op==='=='?x[q.field]===q.id:x[q.field]?.includes(q.id)).map(x=>({data:()=>x})):[]})};
 await r.assertNoDependencies('p0',db,tx);
 rows.push({projectId:'p0',status:'active'});
 await assert.rejects(()=>r.assertNoDependencies('p0',db,tx),/live dependency in contexts/);
});

test('narrow live Project rule freeze preserves unrelated rules and rejects overlap',()=>{
 const {reconcileFlatLive}=require('./freeze-legacy-project-rules');
 const old="rules_version = '2';\nservice cloud.firestore {\n match /databases/{database}/documents {\n match /memos/{document=**} { allow read, write: if request.auth != null; }\n match /projects/{document=**} { allow read, write: if request.auth != null; }\n match /keywords/{keywordId} { allow read, write: if request.auth != null; }\n }\n}\n";
 const expected=old.replace('match /projects/{document=**} { allow read, write: if request.auth != null; }','match /projects/{document=**} { allow read: if request.auth != null;\n      allow write: if false; }');
 assert.equal(reconcileFlatLive(old),expected);
 assert.equal(reconcileFlatLive(expected),expected);
 assert.throws(()=>reconcileFlatLive(old.replace('/memos/','/{any}/')),/OVERLAP_OR_UNRECOGNIZED/);
 const hidden=old.replace('match /memos/{document=**}', '// /*\n match /{any=**}').replace('match /projects/{document=**}', '// */\n match /projects/{document=**}');
 assert.throws(()=>reconcileFlatLive(hidden),/COMMENT_UNRECOGNIZED/);
 assert.throws(()=>reconcileFlatLive(old.replace('/memos/','/projects/')),/OVERLAP_OR_UNRECOGNIZED/);
 assert.throws(()=>reconcileFlatLive(old.replace('match /projects/','match /elsewhere/')),/NOT_FOUND/);
});

test('a uniquely named Context remains visible even when keyword matches favor another record',async()=>{
 const contexts=[
   ctx('target-context','対象の正本',''),
   ctx('noise-context','関連語の多い別記録','needleA needleB needleC needleD')
 ];
 const query='target-context needleA needleB needleC needleD';
 const terms=['needleA','needleB','needleC','needleD'];
 const naive=rank(project({contexts}),searchTerms({query,terms}),2,terms);
 assert.equal(naive[0].id,'noise-context','fixture must exercise ranking competition');
 const resolve=createResolver(sources({contexts:async()=>({items:contexts})}));
 const r=await resolve({query,terms,kinds:['context'],limit:1});
 assert.equal(r.results[0].id,'target-context');
 assert.equal(r.results[0].matchReason,'explicit_context_identity');
 assert.equal(r.contextResolution.status,'explicit_target');
 const ambiguous=await resolve({query:'target-context noise-context needleA',terms,kinds:['context']});
 assert.equal(ambiguous.contextResolution.status,'ambiguous');
 assert.ok(ambiguous.results.every(x=>!x.matchReason));
});

test('an explicitly supplied opaque Context ID is resolved at token boundaries',async()=>{
 const id='aBcDeF123456789012345678';
 const resolve=createResolver(sources({contexts:async()=>({items:[ctx(id,'記録',''),ctx('other','別記録','needle')]})}));
 const r=await resolve({query:'Context '+id+' needle',kinds:['context'],limit:1});
 assert.equal(r.results[0].id,id);
 assert.equal(r.contextResolution.status,'explicit_target');
 const partial=await resolve({query:'prefix'+id+'suffix',kinds:['context']});
 assert.equal(partial.contextResolution,undefined);
});
