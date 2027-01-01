const {test}=require('node:test');
const assert=require('node:assert/strict');
const {projectOverview,position,compactOverview,projectTree,validateHierarchy,resolveHierarchy,recordFreshness}=require('../functions/globalOverview');
const fs=require('node:fs');
const path=require('node:path');
const context=(id,patch={})=>({id,title:id,summary:'summary',status:'active',updatedAt:'2026-12-02T12:00:00Z',revision:4,...patch});
const rows=v=>v.groups.flatMap(g=>g.items);
test('resolves the actual active leaf in numbered and lettered paths, not the parent',()=>{
  const c=context('alchemy-system',{currentState:'## 最新の目的階層\n0. 根本目的\n1. 半オート錬金\n1.1 アフィリエイト\n1.1.1 実売研究\n(a) 売れる商材 ← いまここ\n(b) 集客\n\nactivePath = 0 > 1 > 1.1 > 1.1.1 > (a)\nsectionGoal：実証\nexitEvidence：入金の確認\nnext：試作'});
  const result=position(c);
  assert.equal(result.current,'売れる商材');
  assert.deepEqual(result.pathLabels,['根本目的','半オート錬金','アフィリエイト','実売研究','売れる商材']);
  assert.equal(result.exit,'入金の確認');
  assert.equal(result.next,'試作');
});
test('does not mark an unrecorded or unresolved path as a solved leaf',()=>{
  assert.equal(position(context('legacy',{nextActions:'次にやること'})).explicit,false);
  const v=position(context('x',{currentState:'0. root\n1. old leaf\nactivePath = 0 > 1 > 1.3\nsectionGoal：別の目標'}));
  assert.deepEqual(v.pathLabels,[]);
  assert.equal(v.current,'別の目標');
});
test('preserves unique source identity, archived exclusion, actual zero metrics and missing coverage',()=>{
  const ctx=[context('alchemy-system',{title:'錬金'}),context('shared-language-creation',{title:'言語自作'}),context('unknown'),context('closed',{status:'archived'})];
  const dojo=[{id:'viral-post-method-discovery',title:'バズ',status:'active',target:{versionNumber:85},loop:{rated:10,pass:0,recentRated:10,recentPassRate:0}},
    {id:'hypothesis-formation-analysis',title:'仮説',status:'active',loop:{rated:0,pass:0,currentPassRate:null}},{id:'retired',status:'closed'}];
  const result=projectOverview(ctx,dojo,{coverage:{contexts:'loaded',dojos:'unavailable'},warnings:['partial']});
  assert.equal(rows(result).length,5);
  assert.equal(new Set(rows(result).map(r=>r.kind+':'+r.id)).size,5);
  assert.equal(result.groups.find(g=>g.id==='income').items[0].id,'alchemy-system');
  assert.equal(result.groups.find(g=>g.id==='purpose').items[0].id,'shared-language-creation');
  assert.equal(result.groups.find(g=>g.id==='other').items[0].id,'unknown');
  assert.equal(rows(result).find(r=>r.id==='viral-post-method-discovery').metrics.recentPassRate,0);
  assert.equal(rows(result).find(r=>r.id==='hypothesis-formation-analysis').metrics.currentPassRate,null);
  assert.equal(result.coverage.dojos,'unavailable');
  assert.deepEqual(result.warnings,['partial']);
});
test('brief is bounded but never drops explicitly recorded current positions',()=>{
  const ctx=Array.from({length:12},(_,i)=>context('context-'+i,{currentState:i<5?'0. root\nactivePath = 0\nsectionGoal：goal': 'x'.repeat(8000)}));
  const full=projectOverview(ctx,[]);
  const short=compactOverview(full,4);
  const group=short.groups.find(g=>g.id==='other');
  assert.equal(group.total,12);
  assert.equal(group.items.length,5);
  assert.ok(group.items.every(r=>r.explicit));
  assert.ok(rows(full).every(r=>r.stateBrief.length<=180));
  assert.equal(rows(full).length,12);
});
test('Web and MCP share the existing authenticated read route and retain navigation',()=>{
  const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
  assert.match(read('netlify/functions/mcp.mts'),/args\?\.detail === "overview"\) return structured\(await worldMap\.getOverview\(\{limitPerGroup:4,includeTreeText:true\}\)\)/);
  assert.match(read('netlify/functions/agent-ideas-api.mts'),/detail === "overview" \? await worldMap.getOverview\(\{includeTree:true\}\)/);
  assert.match(read('functions/worldMapToolSchemas.js'),/'bootstrap', 'compact', 'full', 'overview', 'tree'/);
  assert.match(read('src/App.js'),/Route path="\/imakoko" element=\{<GlobalOverview \/>\}/);
  assert.match(read('src/components/WorldHome.js'),/to: '\/imakoko'/);
  assert.match(read('src/components/GlobalOverview.js'),/get\('\?resource=world_map&detail=overview'\)/);
});


const {buildPurposeTree,treeText}=require('../src/components/purposeTree');
test('purpose tree keeps the actual current chain and nests it beneath the income goal',()=>{
  const data={groups:[{id:'income',items:[{kind:'context',id:'alchemy-system',title:'錬金',group:'income',explicit:true,pathLabels:['経済的自由','半オート錬金','アフィリエイト','商材実証','実売調査'],current:'実売調査'}]}]};
  const tree=buildPurposeTree(data), branch=tree.roots[1].children[0];
  assert.equal(branch.title,'半オート錬金');
  assert.equal(branch.children[0].title,'アフィリエイト');
  assert.equal(branch.children[0].children[0].title,'商材実証');
  assert.equal(branch.children[0].children[0].children[0].current,true);
  assert.match(treeText(tree,'2026-12-02'),/実売調査 ← イマココ/);
  assert.equal((treeText(tree).match(/← イマココ/g)||[]).length,1);
});
test('new explicit positions cannot be hidden, missing positions are not invented, and all records remain reachable',()=>{
  const a={kind:'context',id:'new',group:'creative',title:'新規研究',explicit:true,current:'未解決の問い'};
  const b={kind:'context',id:'shared-language-creation',group:'purpose',title:'言語',explicit:false,next:'次の作業'};
  const c={kind:'context',id:'unmapped',group:'other',title:'その他'};
  const d={kind:'context',id:'shared-language-dictionary',group:'purpose',title:'辞典'};
  const tree=buildPurposeTree({groups:[{id:'purpose',layer:'human',items:[b,d]},{id:'creative',layer:'agent',items:[a]},{id:'other',layer:'other',items:[c]}]});
  const text=treeText(tree);
  assert.match(text,/未解決の問い ← イマココ/);
  assert.doesNotMatch(text,/命名センス・認識語彙の獲得 ← イマココ/);
  assert.deepEqual(tree.other,[c]);
  assert.equal(tree.roots[0].children[1].related[0].id,d.id);
});


test('all dojo records and secondary context next tasks survive the primary tree or supplementary tree',()=>{
  const row=(id,kind,extra={})=>({id,kind,group:'creative',title:id,...extra});
  const input=[
    row('humor-craft','dojo',{next:'比較の実証。詳細は次回'}),
    row('specialist-human-web-voice','dojo',{goal:'自然な語り口を比較検証'}),
    row('new-dojo','dojo',{next:'未知の研究'}),
    row('shared-language-creation','context',{next:'新語の具体例を確認'}),
    row('shared-language-dictionary','context',{next:'辞典に反例を記録'}),
    row('unmapped-context','context',{next:'次の操作'}),
    row('paused-context','context',{status:'paused',next:'再開候補'}),
    row('empty-context','context',{}),
  ];
  const t=buildPurposeTree({groups:[{id:'creative',layer:'agent',title:'創作',items:input}]});
  const out=treeText(t);
  assert.match(out,/比較の実証 ← イマココ（次の課題）/);
  assert.match(out,/未知の研究 ← イマココ（次の課題）/);
  assert.match(out,/自然な語り口を比較検証 — 実証課題・進捗未記録/);
  assert.match(out,/辞典に反例を記録 ← イマココ（次の課題）/);
  assert.match(out,/次の操作 ← イマココ（次の課題）/);
  assert.match(out,/再開候補 — 保留・最終記録/);
  assert.doesNotMatch(out,/再開候補 ← イマココ/);
  assert.match(out,/現在地の記録なし — 要確認/);
  assert.equal(t.covered+t.supplementalCount,input.length);
});
test('the default UI shows supplementary positions, not only explicit cards',()=>{
  const ui=fs.readFileSync(path.join(__dirname,'..','src/components/GlobalOverview.js'),'utf8');
  assert.match(ui,/\[showRecords,setShowRecords\]=useState\(true\)/);
  assert.match(ui,/TreeLines nodes=\{g.children\}/);
  assert.match(ui,/n.current&&n.basis/);
});

test('server tree contains records outside the overview sample, warnings, and real evaluation zeros',()=>{
  const ctx=Array.from({length:12},(_,i)=>context('extra-'+i,{title:'追加記録'+i,nextActions:'課題'+i}));
  const dojo=[{id:'viral-post-method-discovery',title:'バズ',status:'active',target:{versionNumber:85},loop:{rated:10,pass:0,recentRated:10,recentPassRate:0},lastRun:{nextStep:'独立試作'}}];
  const full=projectOverview(ctx,dojo,{generatedAt:'2026-12-03T10:00:00Z',warnings:['一部未取得']});
  const {tree,treeText:out}=projectTree(full);
  for(let i=0;i<12;i++)assert.ok(out.includes('追加記録'+i));
  assert.match(out,/本人合格 0\/10/);
  assert.match(out,/警告: 一部未取得/);
  assert.equal(tree.covered+tree.supplementalCount,13);
  assert.match(out,/Context 12件・研究 1件/);
});
test('paused activePath never appears as a live marker, unresolved path is not replaced with a goal',()=>{
  const input=[context('paused',{status:'paused',currentState:'0. 停止対象\nactivePath = 0',nextActions:'保留課題'}),context('unresolved',{currentState:'0. 根\nactivePath = 0 > 1.2\nsectionGoal：未解決目標'})];
  const {treeText:out}=projectTree(projectOverview(input,[]));
  assert.match(out,/保留課題 — 保留・最終記録/);
  assert.doesNotMatch(out,/保留課題 ← イマココ/);
  assert.match(out,/0 > 1.2 ← イマココ — 経路ラベル未解決/);
  assert.doesNotMatch(out,/未解決目標 ← イマココ/);
});
test('MCP and web routes share the server-built projection; UI does not rebuild the tree',()=>{
  const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
  assert.match(read('netlify/functions/mcp.mts'),/args\?\.detail === "tree"\) \{\s*const tree = await worldMap.getTree\(\);\s*return \{ content: \[\{ type: "text", text: tree.treeText \}\], structuredContent: tree \}/);
  assert.match(read('netlify/functions/agent-ideas-api.mts'),/detail === "tree" \? await worldMap.getTree\(\)/);
  const ui=read('src/components/GlobalOverview.js');
  assert.doesNotMatch(ui,/buildPurposeTree\(/);
  assert.match(ui,/data\?\.purposeTree/);
  assert.match(ui,/mode==='all'\?data\.treeText/);
});

const configRoots=()=>[
  {id:'purpose',layer:'human',title:'人生の目的',branches:[]},
  {id:'income',layer:'human',title:'収益の目的',branches:[{title:'変更後の配置',ids:['dynamic-context']}]},
  {id:'life',layer:'human',title:'生活の目的',branches:[]},
  {id:'agent',layer:'agent',title:'能力の目的',branches:[]}
];
const hierarchyContext=(patch={})=>context('global-purpose-hierarchy',{revision:8,currentState:JSON.stringify({schemaVersion:1,reviewAgeDays:14,roots:configRoots()}),...patch});
test('live hierarchy changes placement without changing source progress, and retains the whole unmapped path',()=>{
  const src=context('dynamic-context',{currentState:'0. 根本\n1. 子目的\n1.1 先端\nactivePath = 0 > 1 > 1.1'});
  const options={coverage:{contexts:'loaded',dojos:'loaded'},requireCanonical:true,generatedAt:'2026-12-03T10:00:00Z'};
  const p=projectOverview([hierarchyContext(),src],[],options);
  assert.equal(p.coverage.hierarchy,'loaded');
  assert.equal(p.hierarchy.revision,8);
  assert.equal(p.counts.contexts,1);
  const out=projectTree(p).treeText;
  assert.match(out,/変更後の配置/);
  assert.match(out,/根本\n[^\n]*子目的\n[^\n]*先端 ← イマココ/);
  const roots=configRoots();roots[1].branches[0].title='再配置';
  const q=projectOverview([hierarchyContext({revision:9,currentState:JSON.stringify({schemaVersion:1,reviewAgeDays:14,roots})}),src],[],options);
  assert.match(projectTree(q).treeText,/再配置/);
  assert.equal(rows(q)[0].activePath,rows(p)[0].activePath);
});
test('private Dot/agent context and hierarchy configuration never leak into projected groups or full text',()=>{
  const p=projectOverview([hierarchyContext(),context('dot-chige-secretary',{title:'秘密の秘書記憶',currentState:'0. 私的目標\nactivePath = 0'}),context('private-other',{title:'私的な指示',domains:['private-agent-context']}),context('dynamic-context',{title:'公開された活動'})],[]);
  assert.equal(p.counts.contexts,1);
  assert.equal(p.counts.explicit,0);
  assert.deepEqual(rows(p).map(r=>r.id),['dynamic-context']);
  assert.doesNotMatch(projectTree(p).treeText,/秘密の秘書記憶|私的な指示|私的目標|global-purpose-hierarchy/);
});
test('invalid or missing hierarchy visibly falls back; no silent empty map or duplicate mount',()=>{
  const roots=configRoots();roots[2].branches=[{title:'重複',ids:['dynamic-context']}];
  assert.throws(()=>validateHierarchy({schemaVersion:1,reviewAgeDays:14,roots}),/duplicate/);
  const p=projectOverview([hierarchyContext({currentState:'malformed'}),context('dynamic-context',{nextActions:'実作業'})],[],{requireCanonical:true,coverage:{contexts:'loaded',dojos:'loaded'}});
  assert.equal(p.hierarchy.source,'fallback');
  assert.equal(p.coverage.hierarchy,'fallback');
  assert.match(projectTree(p).treeText,/警告: 目的階層の正本を使用できない/);
  assert.match(projectTree(p).treeText,/実作業/);
  assert.equal(resolveHierarchy([]).source,'fallback');
});
test('record age uses source timestamp, not retrieval time; old records are review hints not execution status',()=>{
  const now='2026-12-03T12:00:00Z';
  const p=projectOverview([hierarchyContext(),context('dynamic-context',{updatedAt:'2026-11-01T12:00:00Z',nextActions:'未達の作業'}),context('unknown-date',{updatedAt:null,nextActions:'未確認の作業'})],[],{generatedAt:now});
  assert.equal(p.freshness.review,1);
  assert.equal(p.freshness.unknown,1);
  const out=projectTree(p).treeText;
  assert.match(out,/未達の作業 ← イマココ（次の課題） \[記録 2026-11-01・32日経過・要照合\]/);
  assert.match(out,/記録日不明・要照合/);
  assert.equal(recordFreshness('2026-12-04T00:00:00Z',now,14).state,'future');
  assert.equal(recordFreshness('2026-12-03T00:00:00Z',now,14).state,'recorded');
});

test('primary research mount does not show a second current position for same activity',()=>{
 const c={id:'ZDwVrySLVx0PjlqdyxDK',kind:'context',title:'バズ投稿',group:'creative',explicit:true,pathLabels:['最終目的','品質向上','文体干渉'],status:'active'};
 const d={id:'viral-post-method-discovery',kind:'dojo',title:'バズ研究',group:'creative',next:'旧runの次操作',primaryMounts:[{contextId:c.id,problemId:'0'}]};
 const t=buildPurposeTree({groups:[{id:'creative',items:[c,d]}]});const out=treeText(t);
 assert.match(out,/文体干渉 ← イマココ/);assert.match(out,/実験・評価・承認版/);assert.doesNotMatch(out,/旧runの次操作/);
});

test('hierarchy writes preserve large configurations and reject invalid replacements',()=>{
  const {clean}=require('../functions/contextRegistry');
  const roots=configRoots();
  roots[0].branches=Array.from({length:32},(_,i)=>({title:'目標'+i,note:'あ'.repeat(240),ids:['topic-'+i]}));
  const currentState=JSON.stringify({schemaVersion:1,reviewAgeDays:14,roots});
  const input={title:'目的階層',domains:['agent-navigation'],currentState};
  const id='global-purpose-hierarchy';
  const saved=clean(input,id);
  assert.equal(saved.currentState,currentState);
  assert.deepEqual(resolveHierarchy([{id,...saved}]).roots,roots);
  assert.throws(()=>clean({...input,currentState:currentState.slice(0,6500)},id),SyntaxError);
  assert.throws(()=>clean({...input,currentState:'{}'},id),/schemaVersion/);
  assert.throws(()=>clean({...input,currentState:'x'.repeat(65537)},id),/65536/);
  assert.equal(clean(input,'ordinary').currentState.length,6500);
});
