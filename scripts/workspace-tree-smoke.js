'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { UI_HTML, TOOLS } = require('../functions/mcpWorkspaceApp');

test('MCP Workspace tree script compiles and reuses compatible read-only tools', () => {
  const match = UI_HTML.match(/<script>([\s\S]*?)<\/script>/i);
  assert.ok(match, 'one live Workspace app script must exist');
  assert.doesNotThrow(() => new vm.Script(match[1], { filename: 'my-portal-workspace-app.js' }));
  assert.match(UI_HTML, /Skill → 工程 → 仮説 → 評価物/);
  assert.match(UI_HTML, /function renderPacks/);
  assert.match(UI_HTML, /id="pack-tab"/);
  assert.match(UI_HTML, /MCCもIntelligence型のSkill Packです/);
  assert.match(UI_HTML, /このPackを会話で使う/);
  assert.match(UI_HTML, /dojo:__graph:/);
  assert.match(UI_HTML, /treeHypDetail/);
  assert.match(UI_HTML, /treeCaseDetail/);
  assert.match(UI_HTML, /本人の原文評価/);
  assert.ok(TOOLS.some(t => t.name === 'portal_workspace_contexts'));
  assert.ok(TOOLS.some(t => t.name === 'portal_workspace_open'));
});

test('Workspace tree defaults to a selected dojo and never invents user ratings', () => {
  assert.match(UI_HTML, /mode="dojo",selectedDojo="viral-post-method-discovery"/);
  assert.match(UI_HTML, /graphCache=new Map/);
  assert.match(UI_HTML, /eligibleForMerge/);
  assert.match(UI_HTML, /因果効果は未実証/);
  assert.match(UI_HTML, /工程別の取得方法・選別条件/);
  assert.match(UI_HTML, /source\.locator/);
  assert.doesNotMatch(UI_HTML, /innerHTML\s*=/);
});

test('workspace exposes one improvement concept and preserves review entry points',()=>{assert.doesNotMatch(UI_HTML,/道場|SKILL DOJO WORKBENCH|DOJO COMMAND CENTER/);assert.match(UI_HTML,/改善システム/);assert.match(UI_HTML,/id="command-tab"[^>]*>評価・改善</);assert.match(UI_HTML,/id="dojo-tab"[^>]*>改善課題</);assert.match(UI_HTML,/dojo:__queue/);assert.match(UI_HTML,/dojo:__dispatch/);});

test('Workspace uses the web task board and opens the room after initialization', () => {
  const mount = require('../src/components/todoBoard');
  assert.ok(UI_HTML.includes(mount.toString()), 'Refresh the embedded mountTodo in mcpWorkspaceApp.js');
  assert.match(UI_HTML, /notify\("ui\/notifications\/initialized",[\s\S]*?setMode\("todo"\)/);
  assert.match(UI_HTML, /id="room"/);
});

test('room opens with the existing app tool and recovers on hosts without todo_board',async()=>{
  const src=UI_HTML.slice(UI_HTML.indexOf('function asBoard('),UI_HTML.indexOf('function showMail('));
  const run=(startup,call)=>require('node:vm').runInNewContext(src+'; readBoard()', {startup,call});
  const board={items:[{id:'t',phase:'ready',isTodo:true}],nextId:'t'};
  const initial=await run(Promise.resolve({board}),()=>assert.fail('redundant request'));
  assert.equal(initial.nextId,'t');
  const fallback=await run(null,async (name,args)=>{
    assert.equal(name,'portal_workspace_contexts');assert.equal(args.projectId,'room:todos');return board;
  });
  assert.equal(fallback.items.length,1);
  const legacy=await run(null,async name=>{
    if(name!=='meta_proposal_list')throw Error('unknown tool');
    return {items:[{id:'unrelated'},...board.items]};
  });
  assert.equal(legacy.partial,true);assert.equal(legacy.items.length,1);assert.equal(legacy.nextId,'t');
  await assert.rejects(run(null,async()=>({})),/一覧/);
});
