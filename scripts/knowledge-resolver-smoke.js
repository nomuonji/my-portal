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
