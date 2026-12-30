const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const fs = require('node:fs');

const originalLoad = Module._load;
const documentMap = new Map();
const documentReads=[];
const collectionReads=[];
let directoryUnavailable=false;
const data = {
  projects: [{ id: 'site-operations', name: 'Site Operations', status: 'active', repositories: [{ fullName: 'nomuonji/keywords' }], mcpTools: [{ name: 'Sites Operator' }] }],
  spaces: [{ id: 'seo-space', title: 'SEO研究', status: 'active', themeOwner:'user', tags: ['seo'] },
           { id: 'ai-space', title:'AI側の記録', status:'active', themeOwner:'assistant', currentBrief:'手戻りを防ぐ' }],
  methods: [{ id: 'method-1', title: 'Manager Method', status: 'active', currentVersionNumber: 2 }],
  decisions: [{id:'legacy-decision-1',spaceId:'ai-space',decision:'adopt',reason:'Do not conflate human Spaces and Contexts',status:'active'}],
};
let counter=0;
function documentRef(collection,id) {
  const key=collection+'/'+(id||'auto-'+(++counter));
  return {
    id:key.split('/').pop(),
    get: async () => {
      documentReads.push(key);
      if(directoryUnavailable&&key==='portalContextAtlas/home')throw Error('Directory unavailable');
      const value=documentMap.get(key) || (data[collection]||[]).find(x=>x.id===id);
      return value ? {id:key.split('/').pop(),exists:true,data:()=>value} : {exists:false};
    },
    set: obj => { documentMap.set(key,obj); },
  };
}
function database() {
  return {
    collection: name => ({
      doc: id => documentRef(name,id),
      limit: () => ({ get: async () => {
        collectionReads.push(name);
        return {docs: [...(data[name]||[]).map(value => ({id:value.id,data:()=>value})),
          ...[...documentMap.entries()].filter(([key])=>key.startsWith(name+'/')).map(([key,value])=>({id:key.split('/').pop(),data:()=>value}))]};
      } }),
      where: (field, op, expected) => ({ limit: () => ({ get: async () => {
        collectionReads.push(name);
        return {docs: [...(data[name]||[]).map(value => ({id:value.id,data:()=>value})),
          ...[...documentMap.entries()].filter(([key])=>key.startsWith(name+'/')).map(([key,value])=>({id:key.split('/').pop(),data:()=>value}))]
          .filter(doc => op==='array-contains' ? (doc.data()[field]||[]).includes(expected) : doc.data()[field] === expected)};
      } }) }),
    }),
    runTransaction: async action => action({
      get: ref => ref.get(),
      set: (ref, value) => ref.set(value),
    }),
  };
}
try {
  Module._load = function(request, parent, isMain) {
    if (request === './agentIntelligenceRegistry' && parent?.filename?.endsWith(path.join('functions','intelligenceSkillBridge.js')))
      return {listPacks:async()=>({items:[]}),getPack:async()=>{throw Error('No legacy fixtures in world-map smoke')}};
    if (request === './documentDb' && ['worldMap.js','chatContextRegistry.js','contextRegistry.js','skillPackRegistry.js','agentIntelligenceRegistry.js'].some(name=>parent?.filename?.endsWith(path.join('functions',name)))) {
      return { getDocumentDb: database, FieldValue: { serverTimestamp: () => new Date('2026-10-10T02:00:00Z') } };
    }
    return originalLoad.call(this, request, parent, isMain);
  };
  const world = require('../functions/worldMap');
  // Keep the registry mocks active until the asynchronous world index has finished loading.
  (async () => {
    assert.equal(world.ROUTES.some(r => r.id === 'site-seo' && r.primary === 'Sites Operator'), true);
    assert.equal(world.ROUTES.some(r => r.id === 'seo-research' && r.primary === 'Keywords Operator'), true);
    assert.equal(world.ROUTES.some(r => r.id === 'affiliate' && r.primary === 'Affiliate Operator'), true);
    assert.equal(world.ROUTES.some(r => r.id === 'sns' && r.boundary.includes('Affiliate Operatorが正本')), true);
    assert.equal(world.ROUTES.some(r => r.id === 'english-notes' && r.primary.includes('nomuonji/learning-os')), true);
    assert.equal(world.ROUTES.some(r => r.id === 'english-notes'), true);
    assert.throws(() => world.cleanRoute({ id: '__proto__', title:'invalid' }), /kebab-case/);
    assert.throws(() => world.cleanRoute({ id:'ok' }), /title required/);

    const coldBoot=await world.getBootstrap();
    assert.equal(coldBoot.view,'bootstrap');
    assert.equal(coldBoot.agentGuideStorage,'persisted');
    assert.deepEqual([...documentMap.keys()],['portalContextAtlas/home'],'cold bootstrap seeds only the Guide');
    assert.equal(collectionReads.length,0);
    assert.ok(documentReads.every(x=>x==='portalContextAtlas/home'));
    assert.ok(Object.values(coldBoot.coverage).every(x=>x==='not_loaded'));
    assert.equal(coldBoot.chatSkills,undefined);
    assert.equal(coldBoot.contexts,undefined);
    const before = await world.get();
    assert.equal(before.metadataRevision, 0);
    assert.equal(before.agentGuideStorage,'persisted');
    assert.ok(before.agentGuide.instructions.includes('context_get'));
    assert.ok(before.agentGuide.instructions.includes('chat_skill_get'));
    assert.ok(before.agentGuide.minimalCustomInstruction.includes('world_map_get'));
    assert.ok(before.agentGuide.minimalCustomInstruction.length<150);
    assert.equal(before.coverage.projects, 'not_loaded');
    assert.deepEqual(before.projects, []);
    assert.ok(!collectionReads.includes('projects'),'ordinary world directory must not read retired Projects');
    const legacyDirectory=await world.get({includeLegacy:true});
    assert.equal(legacyDirectory.coverage.projects,'loaded');
    assert.equal(legacyDirectory.projects[0].id,'site-operations');
    assert.ok(before.spaces.some(space=>space.id==='seo-space'));
    assert.ok(!before.spaces.some(space=>space.id==='ai-space'));

    assert.equal(before.methods[0].currentVersionNumber, 2);
    assert.equal(before.contexts.length,1);
    assert.equal(before.contexts[0].id,'legacy-ai-space');
    assert.equal(before.contexts[0].legacySpaceId,'ai-space');
    assert.deepEqual(before.contexts[0].domains,['general']);
    assert.equal(before.skillPacks.length,1);
    assert.equal(before.skillPacks[0].id,'viral-post-pack');
    assert.equal(before.skillPacks[0].entrySkillId,'buzz-content-ideation');
    assert.deepEqual(before.skillPacks[0].intelligenceIds,['marketing-creative-cognition']);
    assert.equal(before.chatSkills.length,11);
    assert.equal(before.chatSkills[0].sourceOfTruth,'My Portal DB');
    assert.ok(before.chatSkills.every(s=>!('body' in s)));
    assert.ok(!before.contexts.some(c=>c.id==='seo-space'));
    const compactView = await world.getCompact();
    assert.equal(compactView.view,'compact');
    assert.equal(compactView.agentGuide.instructions,before.agentGuide.instructions);
    assert.equal(compactView.contexts.length,before.contexts.length);
    assert.ok(compactView.contexts.every(c=>!('decisions' in c)&&!('currentState' in c)));
    assert.equal(compactView.layers.filter(l=>l.layer==='改善システム').length,1);
    assert.ok(!compactView.layers.some(l=>/道場|Exploration Base/.test(l.layer)));
    assert.equal(compactView.routes.length,before.routes.length);
    documentReads.length=0;collectionReads.length=0;
    const warmBoot=await world.getBootstrap();
    assert.deepEqual(warmBoot.agentGuide,compactView.agentGuide,'retain every canonical instruction');
    assert.deepEqual(warmBoot.routes,compactView.routes,'retain route boundaries and overrides');
    assert.deepEqual(warmBoot.layers,compactView.layers);
    assert.deepEqual(warmBoot.boundaries,compactView.boundaries);
    assert.deepEqual(documentReads,['portalContextAtlas/home']);
    assert.equal(collectionReads.length,0);
    documentReads.length=0;collectionReads.length=0;
    const workspace=await world.getWorkspaceIndex();
    assert.deepEqual(workspace.projects,before.projects);
    assert.deepEqual(workspace.skillPacks,before.skillPacks);
    assert.ok(!collectionReads.some(name=>['projects','spaces','contexts','methods','chatSkills','explorationBases','submarines'].includes(name)),'landing must not load unrelated registries');
    assert.ok(!documentReads.includes('portalContextAtlas/home'),'landing must not read the Guide');
    directoryUnavailable=true;
    const unavailable=await world.getBootstrap();
    assert.equal(unavailable.agentGuideStorage,'fallback-unavailable');
    assert.ok(unavailable.warnings.some(x=>x.includes('Directory unavailable')));
    directoryUnavailable=false;
    const contexts=require('../functions/contextRegistry');
    const chatContext=require('../functions/chatContextRegistry');
    documentReads.length=0;collectionReads.length=0;
    const warmSkills=await chatContext.listSkills();
    assert.equal(warmSkills.items.length,before.chatSkills.length);
    assert.deepEqual(collectionReads,['chatSkills'],'warm Skill list reads registry exactly once');
    assert.deepEqual(documentReads,[],'warm Skill list must not reopen the old migration transaction');
    assert.equal(chatContext.cleanSkill({id:'custom',title:'My Skill',body:'A'.repeat(70)}).id,'custom');
    const skill=await chatContext.getSkill({id:'human-web-voice'});
    assert.ok(skill.body.length>1000);
    assert.equal(skill.sourceOfTruth,'My Portal DB');
    const updated=await chatContext.upsertSkill({
      skill:{id:skill.id,title:skill.title,summary:skill.summary,triggers:skill.triggers,body:skill.body+'\nRevision proof.'},
      expectedRevision:1,changeReason:'Revision test',confirm:true
    });
    assert.equal(updated.revision,2);
    assert.match(updated.body,/Revision proof/);
    const versions=await chatContext.skillVersions({id:skill.id});
    assert.equal(versions.items.length,2);
    assert.equal(versions.items[0].versionNumber,2);
    await assert.rejects(()=>chatContext.upsertSkill({
      skill:{id:skill.id,title:skill.title,body:skill.body},expectedRevision:1,confirm:true,
    }),/revision conflict/);
    // Partial edit: only the passage changes; title, summary and triggers are kept without being resent.
    const editedSkill=await chatContext.upsertSkill({skill:{id:skill.id},bodyEdits:[{find:'Revision proof.',replace:'Edited in place.'}],expectedRevision:2,changeReason:'Partial edit',confirm:true});
    assert.equal(editedSkill.revision,3);
    assert.equal(editedSkill.title,skill.title);
    assert.deepEqual(editedSkill.triggers,skill.triggers);
    assert.equal(editedSkill.body,skill.body+'\nEdited in place.');
    await assert.rejects(()=>chatContext.upsertSkill({skill:{id:skill.id},bodyEdits:[{find:'no such passage',replace:'x'}],expectedRevision:3,confirm:true}),/text not found/);
    await assert.rejects(()=>chatContext.upsertSkill({skill:{id:skill.id,body:'x'.repeat(80)},bodyEdits:[{find:'a',replace:'b'}],expectedRevision:3,confirm:true}),/not both/);
    await assert.rejects(()=>chatContext.createNote({spaceId:'seo-space',summary:'incorrect',confirm:true}),/AI-side/);
    await chatContext.createNote({spaceId:'ai-space',kind:'correction',summary:'Skill and Method must stay separate',confirm:true,idempotencyKey:'test-conversation-1'});
    const legacy=await contexts.get({id:'legacy-ai-space'});
    assert.equal(legacy.history.length,2);
    assert.ok(legacy.history.some(x=>x.provenance==='legacy-space-decision'));
    assert.equal(legacy.history[0].kind,'correction');
    assert.equal(legacy.context.title,'AI側の記録');
    const revision=legacy.context.revision;
    const updatedContext=await contexts.save({id:legacy.context.id,expectedRevision:revision,confirm:true,context:{title:'Team Continuity',purpose:'Remember project decisions',projectIds:['site-operations'],domains:['seo'],summary:'Stable decisions',decisions:'SEO knowledge for chat only',currentState:'Moved out of Space',nextActions:'Preserve boundaries'}});
    assert.equal(updatedContext.context.revision,revision+1);
    assert.equal(updatedContext.context.projectIds[0],'site-operations');
    assert.equal((await contexts.list({projectId:'site-operations'})).count,1);
    await assert.rejects(()=>contexts.save({id:legacy.context.id,expectedRevision:revision,confirm:true,context:{title:'Invalid stale update',domains:['seo']}}),/revision conflict/);
    await contexts.addEvent({contextId:legacy.context.id,kind:'decision',summary:'Respect project boundaries',confirm:true,idempotencyKey:'confirmed-decision-1'});
    await contexts.addEvent({contextId:legacy.context.id,kind:'decision',summary:'Respect project boundaries',confirm:true,idempotencyKey:'confirmed-decision-1'});
    documentReads.length=0;collectionReads.length=0;
    const continuity=await contexts.get({id:legacy.context.id});
    assert.ok(!collectionReads.includes('spaces'),'existing Context must not rerun legacy migration');
    assert.ok(!collectionReads.includes('projects'),'linked projects fetched by ID, not full scan');
    assert.deepEqual(continuity.linkedProjects,[{id:'site-operations',name:'site-operations',historical:true}]);
    assert.equal(continuity.history.length,3);
    assert.ok(continuity.history.some(x=>x.kind==='decision'));
    assert.ok(continuity.history.some(x=>x.kind==='correction'));
    documentReads.length=0;collectionReads.length=0;
    assert.equal((await contexts.list({domain:'seo'})).count,1);
    assert.deepEqual(documentReads,['portalContextAtlas/contextLegacyImport-v1'],'only the durable migration marker is checked');
    assert.deepEqual(collectionReads,['contexts'],'warm list must not scan legacy Spaces');
    // Deliberately create unrelated and archived contexts: scoped lookups must
    // preserve both filters and visibility, not just match one filter.
    await contexts.save({id:'other-domain',expectedRevision:0,confirm:true,context:{title:'Other domain',projectIds:['site-operations'],domains:['other']}});
    await contexts.save({id:'other-project',expectedRevision:0,confirm:true,context:{title:'Other project',projectIds:['other'],domains:['seo']}});
    await contexts.save({id:'archived-fixture',expectedRevision:0,confirm:true,context:{title:'Archived',projectIds:['site-operations'],domains:['seo'],status:'archived'}});
    assert.deepEqual((await contexts.list({projectId:'site-operations',domain:'seo'})).items.map(x=>x.id),['legacy-ai-space']);
    assert.equal((await contexts.list({projectId:'site-operations',domain:'seo',includeArchived:true})).count,2);
    const conditionFixture={title:'Condition audit',domains:['condition-test'],decisions:'## 条件一覧｜錬金\n- AL-01｜必須｜独自性\n- AL-02｜希望｜低コスト'};
    const conditionSaved=await contexts.save({id:'condition-fixture',expectedRevision:0,confirm:true,context:conditionFixture});
    assert.equal(conditionSaved.context.conditionSet.items.length,2);
    assert.equal(conditionSaved.history.find(e=>e.source==='context-save').conditionChanges.length,2);
    await assert.rejects(()=>contexts.save({id:'condition-fixture',expectedRevision:1,confirm:true,context:{...conditionFixture,decisions:'lost'}}),/conditionChangeReason/);
    const conditionFresh=await contexts.get({id:'condition-fixture',includeHistory:false});
    assert.equal(conditionFresh.context.conditionSet.items.length,2);
    assert.equal(conditionFresh.context.revision,1);
    const revised=await contexts.save({id:'condition-fixture',expectedRevision:1,confirm:true,conditionChangeReason:'本人による撤回',context:{...conditionFixture,decisions:'## 条件一覧｜錬金\n- AL-01｜必須｜独自性'}});
    assert.equal(revised.context.conditionSet.items.length,1);
    assert.ok(revised.history.some(e=>e.conditionChanges?.some(c=>c.id==='AL-02'&&c.operation==='removed'&&c.before.text==='低コスト')));
    assert.equal((await contexts.checkCurrentConditions({id:'condition-fixture',expectedRevision:1,judgments:[]})).status,'stale');
    assert.equal((await contexts.checkCurrentConditions({id:'condition-fixture',expectedRevision:2,judgments:[]})).status,'incomplete');
    const modern=await contexts.save({id:'modern-fixture',expectedRevision:0,confirm:true,context:{title:'Modern Context',domains:['test'],projectIds:['site-operations']}});
    await contexts.addEvent({contextId:modern.context.id,kind:'finding',summary:'modern evidence',confirm:true,idempotencyKey:'modern-test'});
    documentReads.length=0;collectionReads.length=0;
    const modernDetail=await contexts.get({id:modern.context.id});
    assert.equal(modernDetail.history.length,1);
    assert.deepEqual(collectionReads,['contextEvents'],'nonlegacy detail never reads legacy collections, spaces or unrelated projects');
    assert.deepEqual(documentReads,['contexts/modern-fixture']);
    assert.equal(modernDetail.historyIncluded,true);
    documentReads.length=0;collectionReads.length=0;
    const brief=await contexts.get({id:modern.context.id,includeHistory:false});
    assert.deepEqual(brief.context,modernDetail.context);
    assert.deepEqual(brief.linkedProjects,modernDetail.linkedProjects);
    assert.equal(brief.historyIncluded,false);
    assert.deepEqual(brief.history,[]);
    assert.deepEqual(collectionReads,[],'brief must not read event collections');
    // A saved event link must work even after newer events push it out of the recent window.
    const oldEvent=modernDetail.history[0];
    documentMap.set('contextEvents/'+oldEvent.id,{...documentMap.get('contextEvents/'+oldEvent.id),createdAt:'2025-01-01T00:00:00Z'});
    for(let i=0;i<80;i++)documentMap.set('contextEvents/newer-'+i,{contextId:modern.context.id,kind:'finding',summary:'newer '+i,createdAt:'2026-11-01T00:00:00Z'});
    assert.ok(!(await contexts.listEvents({contextId:modern.context.id})).items.some(x=>x.id===oldEvent.id));
    documentReads.length=0;collectionReads.length=0;
    const exact=await contexts.listEvents({contextId:modern.context.id,eventId:oldEvent.id});
    assert.equal(exact.items[0].summary,'modern evidence');
    assert.equal(exact.count,1);
    assert.deepEqual(collectionReads,[]);
    assert.deepEqual(documentReads,['contextEvents/'+oldEvent.id]);
    await assert.rejects(()=>contexts.listEvents({contextId:'other-project',eventId:oldEvent.id}),/Context event not found/);
    await assert.rejects(()=>contexts.listEvents({contextId:modern.context.id,eventId:'missing-event'}),/Context event not found/);
    await assert.rejects(()=>contexts.listEvents({contextId:modern.context.id,eventId:'invalid/path'}),/Invalid event ID/);
    const oldDecision=legacy.history.find(x=>x.provenance==='legacy-space-decision');
    assert.deepEqual((await contexts.listEvents({contextId:legacy.context.id,eventId:oldDecision.id})).items,[oldDecision]);
    const oldNote=legacy.history.find(x=>x.provenance==='legacy-ai-context-note');
    assert.deepEqual((await contexts.listEvents({contextId:legacy.context.id,eventId:oldNote.id})).items,[oldNote]);
    await assert.rejects(()=>contexts.listEvents({contextId:'legacy-seo-space',eventId:oldDecision.id}),/Context event not found/);
    // A real canonical position must not be contradicted by its frozen legacy prose.
    documentMap.set('contexts/structured-fixture',{title:'Structured',domains:['test'],status:'active',revision:1,
      decisions:'Current binding decision',currentState:'OLD activePath: 1.2',nextActions:'OLD model prohibition',
      improvement:{mode:'active',activeProblemId:'1',sectionProblemId:'1',
        problems:[{id:'1',parentId:null,title:'Current task',goal:'Current goal',origin:'Owner',status:'investigating',criteria:[{id:'c',text:'Real result'}],nextAction:'Current action'}]}});
    const fresh=await contexts.get({id:'structured-fixture',includeHistory:false});
    assert.equal(fresh.context.currentState,undefined);
    assert.equal(fresh.context.nextActions,undefined);
    assert.equal(fresh.context.decisions,'Current binding decision');
    assert.equal(fresh.canonicalPosition.next,'Current action');
    const listing=(await contexts.list({currentOnly:true})).items.find(x=>x.id==='structured-fixture');
    assert.equal(listing.nextActions,undefined);assert.equal(listing.canonicalPosition.next,'Current action');
    const historical=await contexts.get({id:'structured-fixture',includeHistory:true});
    assert.equal(historical.context.nextActions,'OLD model prohibition');
    const audited=(await contexts.list({currentOnly:true,includeArchived:true})).items.find(x=>x.id==='structured-fixture');
    assert.equal(audited.nextActions,'OLD model prohibition');
    await assert.rejects(()=>contexts.save({id:'structured-fixture',expectedRevision:1,confirm:true,context:{title:'Structured',domains:['test'],decisions:'Current binding decision',nextActions:'overwrite legacy'}}),/Structured improvement is canonical/);
    const readsBeforeSave=collectionReads.length;
    const compactSave=await contexts.save({id:'structured-fixture',expectedRevision:1,confirm:true,context:{title:'Structured updated',domains:['test'],decisions:'Current binding decision'}},{includeHistory:false});
    assert.equal(compactSave.historyIncluded,false);
    assert.equal(compactSave.context.nextActions,undefined);
    assert.ok(!collectionReads.slice(readsBeforeSave).includes('contextEvents'),'compact save does not read history');
    assert.equal(documentMap.get('contexts/structured-fixture').nextActions,'OLD model prohibition');
    assert.equal(documentMap.get('contexts/structured-fixture').improvement.problems[0].nextAction,'Current action');
    assert.equal((await contexts.get({id:'structured-fixture',includeHistory:false})).context.nextActions,undefined);
    const schemas=require('../functions/contextRegistryToolSchemas').TOOLS;
    assert.equal(schemas.find(x=>x.name==='context_get').inputSchema.properties.includeHistory.type,'boolean');
    assert.equal(schemas.find(x=>x.name==='context_history').inputSchema.properties.eventId.type,'string');
    assert.equal(before.routes.some(r => r.id === 'site-seo'), true);

    await assert.rejects(() => world.update({ expectedRevision:0, routes:[] }), /confirm/);
    await world.update({
      confirm: true, expectedRevision:0,
      routes: [{
        id: 'site-seo', title: 'Site SEO', primary: 'Sites Operator',
        boundary: '自動SEO ManagerへMy Portal知見を注入しない。',
      }],
    });
    const after = await world.get();
    assert.equal(after.metadataRevision, 1);
    assert.equal(after.routes.find(r => r.id === 'site-seo').title, 'Site SEO');
    assert.equal(after.routes.some(r => r.id === 'keywords'), true);
    const afterBoot=await world.getBootstrap();
    assert.equal(afterBoot.routes.find(r=>r.id==='site-seo').title,'Site SEO');
    assert.equal(afterBoot.metadataRevision,after.metadataRevision);
    const originalGuide=after.agentGuide.instructions;
    const edited=await world.update({confirm:true,expectedRevision:1,agentGuide:{title:'Chat Entry Guide',instructions:originalGuide+'\nFinal: always preserve context.',minimalCustomInstruction:'最初にMy Portalの world_map_get を読んでください。'}});
    assert.equal(edited.metadataRevision,2);
    assert.equal(edited.agentGuide.title,'Chat Entry Guide');
    assert.equal(edited.agentGuide.version,2);
    assert.match(edited.agentGuide.instructions,/preserve context/);
    const stable=await world.get();
    assert.equal(stable.agentGuide.instructions,edited.agentGuide.instructions);
    assert.equal(stable.agentGuide.version,2);
    assert.deepEqual((await world.getBootstrap()).agentGuide,stable.agentGuide,'new Guide version visible without loading indexes');
    await assert.rejects(()=>world.update({confirm:true,expectedRevision:2,agentGuide:{title:'Bad',instructions:'short',minimalCustomInstruction:'world_map_get'}}),/250-20000/);
    await assert.rejects(() => world.update({ confirm:true, expectedRevision:0, boundaries:['test'] }), /revision conflict/);

    const app = fs.readFileSync(path.join(__dirname, '../src/App.js'), 'utf8');
    assert.match(app, /Route path="\/" element=.+<WorldHome\s*\/>/);
    assert.match(app, /\/boards\$\{location\.search\}/);
    assert.match(app, /Route path="\/boards" element=\{<PortalBoards\s*\/>\}/);
    const mcp = fs.readFileSync(path.join(__dirname, '../netlify/functions/mcp.mts'), 'utf8');
    assert.match(mcp, /world_map_get/);
    assert.match(mcp, /world_map_update/);
    assert.match(mcp,/chat_skill_list/);
    assert.doesNotMatch(mcp,/ai_context_note_create/);
    const home=fs.readFileSync(path.join(__dirname, '../src/components/WorldHome.js'),'utf8');
    assert.match(home,/AgentGuidePanel/);
    assert.match(home,/show\('guide'\)/);
    assert.match(mcp,/world_map_get/);
    const server=fs.readFileSync(path.join(__dirname,'../netlify/functions/agent-ideas-api.mts'),'utf8');
    assert.match(server,/agentGuide: body.agentGuide/);
    assert.match(server,/learning-inbox"\) \{\s*if\(request.method!=="POST"\)[^\n]*\n\s*ensureFirebaseAdmin\(\);\s*return json\(await learningInbox\.submitRequest\(request\)\);/);
    assert.doesNotMatch(server,/learningInbox\.(enqueue|receive|setKey)\(/);
    assert.match(server,/const user = await requireFirebaseUser\(request\);\s*if \(url.pathname === "\/api\/agent-ideas\/learning-source-key"\) \{[^}]*\{error:"Method not allowed"\},405\);\s*await selfModel\.webOwner\(/);
    assert.doesNotMatch(mcp,/learning_inbox_receive/);
    const memoryPanel=fs.readFileSync(path.join(__dirname,'../src/components/AgentMemoryPanel.js'),'utf8');
    assert.doesNotMatch(memoryPanel,/learning_inbox_(receive|set_key)/);
    assert.match(memoryPanel,/useState\('memories'\)/);
    assert.match(home, /show\('skills'\)/);
    assert.match(home, /show\('contexts'\)/);
    const contextPanel=fs.readFileSync(path.join(__dirname,'../src/components/ContextPanel.js'),'utf8');
    assert.match(contextPanel,/projectFilter/);
    assert.match(contextPanel,/domainFilter/);
    const thought=fs.readFileSync(path.join(__dirname,'../src/components/ThinkingWorkspace.js'),'utf8');
    assert.doesNotMatch(thought,/AI側の課題/);
    assert.match(mcp,/context_event_create/);
    assert.doesNotMatch(home, /Methods \/ スキル/);
    {
      // Partial Agent Guide edit: only the passage changes; nothing is resent.
      const current=await world.get();
      const guideEdited=await world.update({confirm:true,expectedRevision:current.metadataRevision,agentGuideEdits:[{find:'Final: always preserve context.',replace:'Final: preserve context.'}]});
      assert.equal(guideEdited.metadataRevision,current.metadataRevision+1);
      assert.equal(guideEdited.agentGuide.title,current.agentGuide.title);
      assert.equal(guideEdited.agentGuide.instructions,current.agentGuide.instructions.replace('Final: always preserve context.','Final: preserve context.'));
      await assert.rejects(()=>world.update({confirm:true,expectedRevision:guideEdited.metadataRevision,agentGuideEdits:[{find:'not in the guide',replace:'x'}]}),/text not found/);
    }
    {
      // The opt-in projection must use the same persisted Guide and remain reversible.
      const {MARKER,SECTIONS}=require('../functions/bootstrapGuide');
      const current=await world.get();
      const instructions='# Guide\n'+MARKER+'\nGuide/Profileの全文を適用\n'+
        '共通の権限と条件を保持する。'.repeat(24)+'\n'+
        SECTIONS.map(s=>s.heading+'\n'+s.id+' の本文と例外。\n').join('')+'## 共通末尾\n保存規則。';
      const changed=await world.update({confirm:true,expectedRevision:current.metadataRevision,
        agentGuide:{title:'Sectioned Guide',instructions,minimalCustomInstruction:'world_map_get'}});
      const boot=await world.getBootstrap();
      assert.equal(boot.guideDelivery.mode,'sections');
      assert.ok(boot.agentGuide.instructions.includes('共通の権限と条件'));
      assert.ok(!boot.agentGuide.instructions.includes('personal-edges の本文'));
      const full=await world.getGuide();
      assert.equal(full.agentGuide.instructions,changed.agentGuide.instructions);
      const section=await world.getGuide({sectionId:'personal-edges'});
      assert.ok(section.section.instructions.includes('personal-edges の本文'));
      await assert.rejects(()=>world.getGuide({sectionId:'unknown'}),/Unknown/);
      await world.update({confirm:true,expectedRevision:changed.metadataRevision,
        agentGuideEdits:[{find:MARKER,replace:''}]});
      assert.equal((await world.getBootstrap()).guideDelivery,undefined,'removing marker restores full delivery');
    }
    console.log('world-map-smoke: ok — meta directory, live registries, writes and routes');
  })().catch(error => { console.error(error); process.exitCode = 1; })
    .finally(() => { Module._load = originalLoad; });
} catch(error) {
  Module._load = originalLoad;
  throw error;
}
