'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const Module=require('node:module');
const path=require('node:path');

const documents=new Map();
const documentReads=[];
let scans=0;
let transactions=0;
const key=(collection,id)=>collection+'/'+id;
const ref=(collection,id)=>({
  key:key(collection,id),
  get:async()=>{
    documentReads.push(key(collection,id));
    const data=documents.get(key(collection,id));
    return data?{id,exists:true,data:()=>data}:{id,exists:false};
  },
});
const db={
  collection:collection=>({
    doc:id=>ref(collection,id),
    limit:()=>({get:async()=>{
      scans++;
      return {docs:[...documents.entries()].filter(([k])=>k.startsWith(collection+'/'))
        .map(([k,v])=>({id:k.slice(collection.length+1),data:()=>v}))};
    }}),
  }),
  runTransaction:async fn=>{transactions++;return fn({get:r=>r.get(),set:(r,v)=>documents.set(r.key,structuredClone(v))});},
};
let approved=1;
const skillReads=[];
const resourceReads=[];
let releaseChecks=0;
let skillRelease=1;
let releaseUnavailable=false;
let integrationResourcesResolved=false;
const original=Module._load;
Module._load=function(request,parent,isMain){
  const filename=parent?.filename||'';
  if(filename.endsWith(path.join('functions','skillPackRegistry.js'))){
    if(request==='./documentDb')return {getDocumentDb:()=>db};
    if(request==='./chatContextRegistry')return {
      getExecutableSkill:async ({id})=>{
        skillReads.push(id);
        return {id,title:id,revision:9,versionPolicy:'latest_dojo_release',body:'Approved Skill body'};
      },
      resolveExecutableSkillRelations:async (entry,input,loaded)=>{
        resourceReads.push({entry:entry.id,loaded:[...loaded.keys()]});
        assert.equal(loaded.get(entry.id),entry);
        if(integrationResourcesResolved)return {requiredResourcesNotYetUsed:[],resourceDependencies:[]};
        if(input.includeExecutionRelations&&entry.id==='creative-thinking')return {
          relatedSkills:[{id:'creative-dependency',revision:2,body:'Creative dependency'}],
          skillRelations:[{sourceSkillId:entry.id,skillId:'creative-dependency',requiredness:'required',loadState:'loaded'}],
          requiredResourcesNotYetUsed:[{id:'creative-required-tool'}],
        };
        return {requiredResourcesNotYetUsed:[{id:'example-required-tool'}]};
      },
    };
    if(request==='./intelligenceSkillBridge')return {
      owned:id=>['marketing-creative-cognition','monetization-intelligence'].includes(id),
      legacyList:async()=>[],
      resolvedVersionForPack:async()=>({versionNumber:4,dojos:[]}),
      legacyGet:async({id,versionNumber})=>({pack:{id,currentVersionNumber:5},definition:id==='monetization-intelligence'?{id,versionNumber,entrySkillId:'asset-first-monetization-ideation',stages:[{id:'revenue-execution'},{id:'market-transaction-discovery'}],skills:[{skillId:'asset-first-monetization-ideation',stage:'revenue-execution',required:true},{skillId:'market-research-orchestrator',stage:'market-transaction-discovery',required:true}]}:{id,versionNumber,entrySkillId:null,stages:[{id:'creative-lens'}],skills:[{skillId:'creative-thinking',stage:'creative-lens',required:true}]}}),
    };
    if(request==='./explorationBaseStore')return {
      trainersOf:async ({kind,id})=>kind==='skill_pack'&&id==='skill-pack-example'
        ?[{baseId:'dojo-example',releasedVersion:approved}]:[],
    };
  }
  if(filename.endsWith(path.join('functions','chatContextRegistry.js'))){
    if(request==='./documentDb')return {getDocumentDb:()=>db,FieldValue:{serverTimestamp:()=>new Date().toISOString()}};
    if(request==='./chatSkillSeeds')return [{id:'seeded-skill',title:'Seeded',body:'A seeded Skill containing enough text for normal registry validation.'}];
    if(request==='./explorationBaseStore')return {
      trainersOf:async ({id})=>{
        releaseChecks++;
        if(releaseUnavailable)throw Error('Release service unavailable');
        return id==='approved-skill'?[{baseId:'skill-dojo',releasedVersion:skillRelease}]:[];
      },
      skillCasebook:async()=>({items:[]}),
    };
    if(request==='./chatSkillRelationsStore')return {
      ensureMigrated:async ({id})=>({id,defaultIntent:'serious_creation',source:'test',revision:1,resources:id==='dependency-skill'?[{kind:'tool',id:'consumer_model_get',intents:['serious_creation'],requiredness:'required'}]:[]}),
      decorate:policy=>policy.id==='approved-skill'?[{skillId:'dependency-skill',requiredness:'required',active:true,autoLoad:true,intent:'serious_creation'}]:[],
    };
  }
  return original.call(this,request,parent,isMain);
};
const packs=require('../functions/skillPackRegistry');
const registry=require('../functions/chatContextRegistry');
test.after(()=>{Module._load=original;});

test('Skill Pack shares immutable version lifecycle but never bypasses Dojo release',async()=>{
  const manifest={
    id:'skill-pack-example',title:'Evidence-led Creative Pack',summary:'One evidence-led workflow',
    skillType:'intelligence',entrySkillId:null,dojoBaseId:'dojo-example',
    supportingPackIds:[],skills:[
      {skillId:'creative-thinking',stage:'creative-lens',required:true},
      {skillId:'market-research-orchestrator',stage:'market-evidence',required:false},
    ],
  };
  await assert.rejects(()=>packs.createVersion({pack:manifest,expectedCurrentVersion:0,
    changeSummary:'Initial reusable Intelligence Pack',confirm:false}),/confirm=true/);
  await assert.rejects(()=>packs.createVersion({pack:{...manifest,id:'marketing-creative-cognition'},
    expectedCurrentVersion:0,changeSummary:'Duplicate historical record',confirm:true}),/historical|History|historical/i);
  const first=await packs.createVersion({pack:manifest,expectedCurrentVersion:0,
    changeSummary:'Introduce reusable cognitive capability Pack',confirm:true});
  assert.equal(first.pack.currentVersionNumber,1);
  assert.equal(documents.has('skillPacks/viral-post-pack'),false,'unrelated Pack writes do not initialize Buzz');
  assert.equal(first.definition.skillType,'intelligence');
  assert.equal(first.definition.entrySkillId,null);
  const updated={...manifest,summary:'A revised method that must be released by its dojo'};
  const second=await packs.createVersion({pack:updated,expectedCurrentVersion:1,
    changeSummary:'Improve acquisition evidence before creative selection',confirm:true});
  assert.equal(second.pack.currentVersionNumber,2);
  assert.equal((await packs.get({id:manifest.id,versionNumber:1})).definition.summary,manifest.summary);
  assert.equal((await packs.get({id:manifest.id,versionNumber:2})).definition.summary,updated.summary);
  await assert.rejects(()=>packs.createVersion({pack:updated,expectedCurrentVersion:1,
    changeSummary:'Stale write may not replace the current version',confirm:true}),/version conflict/);
  const execution=await packs.get({id:manifest.id,resolve:true});
  assert.equal(execution.versionPolicy,'latest_dojo_release');
  assert.equal(execution.definition.versionNumber,1);
  assert.equal(execution.execution.entry,null);
  assert.equal(execution.execution.members.length,1);
  assert.equal(execution.execution.members[0].skillId,'creative-thinking');
  await assert.rejects(()=>packs.get({id:manifest.id,versionNumber:2,resolve:true}),/Unapproved/);
  approved=2;
  assert.equal((await packs.get({id:manifest.id,resolve:true})).definition.versionNumber,2);
  assert.equal(documents.has('skillPackVersions/skill-pack-example--v1'),true);
  assert.equal(documents.has('skillPackVersions/skill-pack-example--v2'),true);
  const newUnreleased={...manifest,id:'unreleased-pack',dojoBaseId:'fresh-dojo'};
  await packs.createVersion({pack:newUnreleased,expectedCurrentVersion:0,
    changeSummary:'A candidate Pack with no approval yet',confirm:true});
  await assert.rejects(()=>packs.get({id:newUnreleased.id,resolve:true}),/no released dojo version/);
  const initialBuzz=await packs.get({id:'viral-post-pack',resolve:true,manifestOnly:true});
  assert.equal(initialBuzz.definition.versionNumber,1,'missing legacy Pack is initialized on demand');
  const buzzV2={...packs.SEED,summary:'A candidate revision to the originally approved Buzz Pack'};
  await packs.createVersion({pack:buzzV2,expectedCurrentVersion:1,
    changeSummary:'Candidate Pack composition change requires dojo review',confirm:true});
  const beforeBuzz=skillReads.length;
  const buzzLive=await packs.get({id:'viral-post-pack',resolve:true});
  const buzzReads=skillReads.slice(beforeBuzz);
  assert.equal(buzzReads.length,7);
  assert.equal(new Set(buzzReads).size,7,'no repeated approved entry read');
  assert.deepEqual(resourceReads.at(-1).loaded,buzzReads);
  assert.deepEqual(buzzLive.execution.requiredResourcesNotYetUsed,[{id:'example-required-tool'}]);
  assert.equal(buzzLive.definition.versionNumber,1,'legacy Buzz Pack v2 must not auto-activate');
  assert.equal(buzzLive.versionPolicy,'legacy_entry_approved_pack_baseline');
  await assert.rejects(()=>packs.get({id:'viral-post-pack',versionNumber:2,resolve:true}),/Unapproved/);
  const readsBefore=skillReads.length;
  const txBefore=transactions,docsBeforePack=documentReads.length;
  const manifestOnly=await packs.get({id:'viral-post-pack',resolve:true,manifestOnly:true});
  assert.equal(transactions,txBefore,'existing Pack lookup opens no bootstrap transaction');
  assert.deepEqual(documentReads.slice(docsBeforePack),['skillPacks/viral-post-pack','skillPackVersions/viral-post-pack--v1']);
  assert.deepEqual(manifestOnly.definition,buzzLive.definition);
  assert.equal(manifestOnly.pack.currentVersionNumber,2);
  assert.equal(manifestOnly.selection.registryVersion,2);
  assert.equal(manifestOnly.selection.selectedVersion,1);
  assert.equal(manifestOnly.selection.differsFromRegistry,true);
  assert.equal(manifestOnly.selection.mode,'execution');
  assert.equal(manifestOnly.execution,undefined);
  assert.equal(skillReads.length,readsBefore,'manifest lookup must not load entry/member Skills');
  assert.ok(manifestOnly.definition.skills.some(s=>s.required&&s.skillId==='social-post-quality-gate'));
  await assert.rejects(()=>packs.get({id:'viral-post-pack',versionNumber:2,resolve:true,manifestOnly:true}),/Unapproved/);
  await assert.rejects(()=>packs.get({id:newUnreleased.id,resolve:true,manifestOnly:true}),/no released dojo version/);
  await assert.rejects(()=>packs.get({id:'viral-post-pack',manifestOnly:true}),/manifestOnly requires/);
  await assert.rejects(()=>packs.get({id:'viral-post-pack',resolve:true,manifestOnly:true,stages:['source']}),/manifestOnly requires/);
  const docsBeforeLegacy=documentReads.length;
  const legacy=await packs.get({id:'marketing-creative-cognition',resolve:true,manifestOnly:true});
  assert.equal(documentReads.length,docsBeforeLegacy,'legacy projection does not read the unrelated Buzz seed');
  assert.equal(legacy.definition.versionNumber,4);
  assert.equal(legacy.execution,undefined);
  assert.equal(skillReads.length,readsBefore,'legacy manifest must not load Skills either');
  await assert.rejects(()=>packs.get({id:'marketing-creative-cognition',resolve:true,versionNumber:5,manifestOnly:true}),/Unapproved/);
});

test('existing Skill reads skip full registry scans, preserve exact release and reuse same-request dependencies',async()=>{
  const approvedBody='Approved version with `dependency-skill` and enough text to distinguish it from the draft.';
  documents.set('chatSkills/approved-skill',{id:'approved-skill',title:'Approved',revision:2,body:'Unapproved draft',status:'available'});
  documents.set('chatSkillVersions/approved-skill__000001',{id:'approved-skill',title:'Approved',versionNumber:1,body:approvedBody});
  documents.set('chatSkillVersions/approved-skill__000002',{id:'approved-skill',title:'Approved',versionNumber:2,body:'Later released version'});
  documents.set('chatSkills/dependency-skill',{id:'dependency-skill',title:'Dependency',revision:1,body:'Dependency text'});
  const scansBefore=scans,checksBefore=releaseChecks;
  const a=await registry.getExecutableSkill({id:'approved-skill',includeRelations:false});
  assert.equal(a.body,approvedBody);
  assert.equal(a.revision,1);
  assert.equal(a.registryRevision,2);
  assert.equal(scans,scansBefore,'existing approved version reads must not scan the registry');
  assert.equal(releaseChecks-checksBefore,1,'resolve release exactly once');
  const dep=await registry.getExecutableSkill({id:'dependency-skill',includeRelations:false});
  const docsBefore=documentReads.length;
  const full=await registry.resolveExecutableSkillRelations(a,{intent:'serious_creation'},new Map([[dep.id,dep]]));
  assert.equal(documentReads.length,docsBefore,'reuse bodies already resolved during this request');
  assert.equal(full.relatedSkills[0].body,dep.body);
  assert.ok(full.requiredResourcesNotYetUsed.some(x=>x.id==='consumer_model_get'),'reuse does not omit required resource preflight');
  skillRelease=2;
  assert.equal((await registry.getExecutableSkill({id:'approved-skill',includeRelations:false})).body,'Later released version','next request must see changed release');
  skillRelease=3;
  await assert.rejects(()=>registry.getExecutableSkill({id:'approved-skill',includeRelations:false}),/version not found/);
  releaseUnavailable=true;
  await assert.rejects(()=>registry.getExecutableSkill({id:'approved-skill',includeRelations:false}),/Release service unavailable/);
  releaseUnavailable=false;
  const seed=await registry.getExecutableSkill({id:'seeded-skill',includeRelations:false});
  assert.equal(seed.revision,1);
  assert.equal((await registry.skillVersionGet({id:'seeded-skill',versionNumber:1})).body,seed.body);
  await assert.rejects(()=>registry.getExecutableSkill({id:'does-not-exist',includeRelations:false}),/Unknown chat Skill/);
});


test('legacy Pack resolves a stage-referenced entry once without losing stage references or preflight',async()=>{
  const before=skillReads.length;
  const result=await packs.get({id:'monetization-intelligence',resolve:true});
  assert.equal(result.definition.versionNumber,4);
  assert.equal(result.definition.skills[0].skillId,'asset-first-monetization-ideation');
  assert.equal(result.execution.entry.id,'asset-first-monetization-ideation');
  assert.deepEqual(result.execution.members.map(s=>s.skillId),['market-research-orchestrator']);
  assert.deepEqual(skillReads.slice(before),['asset-first-monetization-ideation','market-research-orchestrator']);
  assert.deepEqual(resourceReads.at(-1).loaded,['asset-first-monetization-ideation','market-research-orchestrator']);
  assert.deepEqual(result.execution.requiredResourcesNotYetUsed,[{id:'example-required-tool'}]);
});

test('frozen Pack closure includes selected member dependencies, including entryless supporting Packs, without changing normal reads',async()=>{
  const first=resourceReads.length;
  const live=await packs.get({id:'viral-post-pack',resolve:true,includeExecutionRelations:true});
  assert.ok(live.execution.relatedSkills.some(s=>s.id==='creative-dependency'));
  assert.ok(live.execution.skillRelations.some(r=>r.sourceSkillId==='creative-thinking'&&r.skillId==='creative-dependency'));
  assert.ok(live.execution.requiredResourcesNotYetUsed.some(r=>r.id==='creative-required-tool'));
  assert.ok(resourceReads.slice(first).some(r=>r.entry==='creative-thinking'));
  const regular=await packs.get({id:'viral-post-pack',resolve:true});
  assert.equal(regular.execution.relatedSkills,undefined);
  assert.deepEqual(regular.execution.requiredResourcesNotYetUsed,[{id:'example-required-tool'}]);
  const support=await packs.get({id:'marketing-creative-cognition',resolve:true,stages:[],includeExecutionRelations:true});
  assert.equal(support.execution.entry,null);
  assert.ok(support.execution.relatedSkills.some(s=>s.id==='creative-dependency'));
  assert.ok(support.execution.requiredResourcesNotYetUsed.some(r=>r.id==='creative-required-tool'));
});

test('native frozen registration consumes the actual canonical and legacy Pack registry response contracts',async()=>{
  const {createStore,COLLECTIONS}=require('../functions/submarineExecutionStore');
  documents.set('submarines/viral-post',{status:'active',loadout:[{train:false,dojoId:'viral-post-method-discovery'}]});
  integrationResourcesResolved=true;
  try{
    const store=createStore({getDb:()=>db,resolvePack:args=>packs.get(args)});
    const resolved=await packs.get({id:'viral-post-pack',resolve:true,stages:[],includeExecutionRelations:true});
    assert.equal(resolved.execution.versionNumber,resolved.definition.versionNumber);
    const registered=await store.register({submarineId:'viral-post',baseId:'viral-post-method-discovery',variantKey:'registry-integration',expectedRevision:0,
      packSnapshot:{id:'viral-post-pack',versionNumber:1,stages:[],examples:'exclude'},confirm:true});
    const frozen=await store.get({versionId:registered.id});
    assert.equal(frozen.snapshot.packs[0].versionNumber,1);
    assert.equal(frozen.snapshot.packs[1].versionNumber,4);
    assert.equal(frozen.snapshot.entry.skillId,resolved.execution.entry.id);
    assert.deepEqual(frozen.modules.map(m=>m.skillId),resolved.execution.members.map(m=>m.skillId));
    assert.equal(frozen.modules.filter(m=>m.skillId==='creative-thinking').length,1);
    assert.equal(documents.get('submarines/viral-post').loadout[0].train,false);
  }finally{integrationResourcesResolved=false;}
});

test('unreleased Pack topology and multiple exact Skill revisions are research-only, never public execution',async()=>{
  const {createStore}=require('../functions/submarineExecutionStore');
  integrationResourcesResolved=true;
  try{
    const candidateVersion=await packs.get({id:'viral-post-pack',versionNumber:2,resolve:false});
    assert.equal(candidateVersion.definition.versionNumber,2);
    // A caller-supplied property cannot enable the private resolver.
    await assert.rejects(()=>packs.get({id:'viral-post-pack',versionNumber:2,resolve:true,researchCandidate:true}),/Unapproved/);
    await assert.rejects(()=>packs.getResearchCandidate({id:'viral-post-pack',resolve:true}),/Exact research Pack version/);
    await assert.rejects(()=>packs.getResearchCandidate({id:'marketing-creative-cognition',versionNumber:5,resolve:true}),/canonical Pack/);
    const store=createStore({getDb:()=>db,resolvePack:args=>packs.get(args),
      resolveCandidatePack:args=>packs.getResearchCandidate(args),
      readSkillVersion:async({id,versionNumber})=>({id,versionNumber,body:'Exact candidate '+id+' v'+versionNumber})});
    const spec={submarineId:'viral-post',baseId:'viral-post-method-discovery',variantKey:'candidate-integration',expectedRevision:0,confirm:true,
      packSnapshot:{id:'viral-post-pack',versionNumber:2,stages:[],examples:'exclude',
        researchCandidate:{skillVersions:[{skillId:'buzz-content-ideation',versionNumber:98},{skillId:'human-web-voice',versionNumber:13}]}}};
    const registered=await store.register(spec);
    assert.equal(registered.scope,'pack_candidate_prototype');
    const frozen=await store.get({versionId:registered.id});
    assert.equal(frozen.snapshot.packs[0].versionNumber,2);
    assert.equal(frozen.snapshot.packs[0].versionPolicy,'experimental_candidate_topology');
    assert.equal(frozen.snapshot.packs[1].versionNumber,4,'supporting Pack remains released');
    assert.equal(frozen.snapshot.entry.revision,98);
    assert.equal(frozen.body,'Exact candidate buzz-content-ideation v98');
    assert.equal(frozen.modules.find(m=>m.skillId==='human-web-voice').revision,13);
    assert.deepEqual(frozen.snapshot.researchCandidate.replacements,[
      {skillId:'buzz-content-ideation',from:9,to:98},{skillId:'human-web-voice',from:9,to:13}]);
    const preview=await store.preview({submarineId:'viral-post',versionId:frozen.id,task:'Create unpublished prototype',sources:[{url:'https://example.org/public',excerpt:'source',retrievedAt:'2026-12-01'}],confirm:true});
    assert.equal(preview.executionManifest.scope,'pack_candidate_prototype');
    assert.equal(preview.executionManifest.researchCandidate.release,'none');
    assert.match(preview.executionInput.system,/Exact candidate human-web-voice v13/);
    assert.doesNotMatch(preview.executionInput.system,/experimental_candidate_topology|researchCandidate/);
    const stage=await store.preview({submarineId:'viral-post',versionId:frozen.id,task:'Write draft',sources:[{url:'https://example.org/public',excerpt:'source',retrievedAt:'2026-12-01'}],stageScope:{packId:'viral-post-pack',stage:'voice'},confirm:true});
    assert.equal(stage.executionManifest.scope,'pack_stage_prototype');
    assert.equal(stage.executionManifest.researchCandidate.packVersion,2);
    assert.match(stage.executionInput.system,/Exact candidate human-web-voice v13/);
    assert.doesNotMatch(stage.executionInput.system,/Exact candidate buzz-content-ideation/);
    const reject=skillVersions=>store.register({...spec,variantKey:'bad-candidate',packSnapshot:{...spec.packSnapshot,researchCandidate:{skillVersions}}});
    await assert.rejects(reject([{skillId:'humor-craft',versionNumber:13}]),/not selected/);
    await assert.rejects(reject([{skillId:'human-web-voice',versionNumber:13},{skillId:'human-web-voice',versionNumber:14}]),/Unique exact/);
    await assert.rejects(reject([{skillId:'human-web-voice',versionNumber:0}]),/Unique exact/);
    await assert.rejects(store.register({...spec,variantKey:'not-research',packSnapshot:{...spec.packSnapshot,researchCandidate:undefined}}),/Unapproved/);
    assert.equal((await packs.get({id:'viral-post-pack',resolve:true,manifestOnly:true})).definition.versionNumber,1);
    assert.equal(documents.get('submarines/viral-post').loadout[0].train,false);
    assert.equal(documents.get('skillPacks/viral-post-pack').currentVersionNumber,2);
  }finally{integrationResourcesResolved=false;}
});
