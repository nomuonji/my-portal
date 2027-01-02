'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {UI_HTML,TOOLS}=require('../functions/mcpWorkspaceApp');
const {selectAutonomy,autonomyPrompt,autonomyRuntime}=require('../functions/mcpWorkspaceAutonomy');

const now=Date.now(), at=new Date(now).toISOString();
const assessment={loss:'material',gain:'high',confidence:'verified',effort:'small',
  dependency:'ready',rationale:'実際の欠損を確認済み'};
const candidate={id:'candidate',title:'計測を確認',phase:'new',scopeState:'standalone',revision:1,
  scopeReview:{proposalRevision:1,reviewedAt:at,assessment}};
const board={items:[candidate],intake:{count:0},recommendedIds:['candidate'],needsScopeReviewIds:[]};
function mount({initialTheme,failMessage=false,failContext=false,oldOpen=false,clock}={}){
  const elements=new Map(),events={},calls=[],storage=new Map(),timers=[];
  if(initialTheme)storage.set('my-portal-workspace-theme-v2',initialTheme);
  const el=id=>{
    if(!elements.has(id))elements.set(id,{textContent:'',hidden:false,disabled:false,attributes:{},
      setAttribute(k,v){this.attributes[k]=v}});
    return elements.get(id);
  };
  const document={documentElement:{dataset:{}},hidden:false,getElementById:el,
    addEventListener:(name,fn)=>{events[name]=fn}};
  const window={localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)}};
  if(clock)window.openai={sendFollowUpMessage:async p=>{calls.push({method:'sendFollowUpMessage',params:p})}};
  let reads=0, launch={state:'requested'};
  const call=async(name,params)=>{
    calls.push({method:'tools/call',params:{name,...params}});
    if(oldOpen&&name==='portal_workspace_open')return {board:{}};
    const args=params.launch||params;
    if(args.operation==='cancel')launch={state:'cancelled'};
    return {...launch,launchId:args.launchId};
  };
  const rpc=async(method,params)=>{calls.push({method,params});if(failMessage&&method==='ui/message')throw Error('timeout');if(failContext&&method==='ui/update-model-context')throw Error('unsupported');return {}};
  class ClockDate extends Date {static now(){return clock.now}}
  const ctx={document,window,$:el,ready:true,mode:'todo',selectAutonomy,autonomyPrompt,rpc,
    Date:clock?ClockDate:Date,call,setTimeout:(fn,ms)=>{if(clock)timers.push({fn,ms});return 0},readBoard:async()=>{reads++;return board}};
  const app=vm.runInNewContext('('+autonomyRuntime.toString()+')()',ctx);
  return {app,el,events,calls,storage,document,timers,setLaunch:v=>{launch=v},reads:()=>reads};
}
test('selects direct requests, ready work and verified candidates without treating blocked work as ready',()=>{
  assert.equal(selectAutonomy(null).kind,'unavailable');
  assert.equal(selectAutonomy({...board,partial:true}).kind,'partial');
  assert.equal(selectAutonomy({...board,intake:null}).kind,'partial');
  assert.equal(selectAutonomy({...board,intake:{count:1}}).kind,'intake');
  assert.equal(selectAutonomy({...board,items:[...board.items,{id:'ready',title:'着手',phase:'ready'}],nextId:'ready'}).kind,'ready');
  assert.equal(selectAutonomy(board).kind,'candidate');
  const blocked={...candidate,scopeReview:{assessment:{dependency:'blocked'}}};
  assert.equal(selectAutonomy({...board,items:[blocked],blockedCandidateIds:['candidate']}).kind,'blocked');
  assert.equal(selectAutonomy({...board,items:[{...candidate,category:'todo-human'}]}).kind,'discover');
  assert.equal(selectAutonomy({...board,items:[{...candidate,scopeState:'unreviewed'}],needsScopeReviewIds:['candidate']}).kind,'review');
  assert.equal(selectAutonomy({items:[],intake:{count:0}}).kind,'discover');
});
test('dark is default and the explicit theme choice is retained',()=>{
  const a=mount();assert.equal(a.document.documentElement.dataset.theme,'dark');
  a.el('workspace-theme').onclick();
  assert.equal(a.document.documentElement.dataset.theme,'light');
  assert.equal(a.storage.get('my-portal-workspace-theme-v2'),'light');
  assert.equal(a.el('workspace-theme').attributes['aria-pressed'],'false');
  assert.equal(mount().el('workspace-theme').attributes['aria-pressed'],'true');
  assert.equal(mount({initialTheme:'light'}).document.documentElement.dataset.theme,'light');
});
test('start records the request and distinguishes delivery from a real claim',async()=>{
  const a=mount();a.app.show(true);a.app.update(board);
  await a.events.visibilitychange();assert.equal(a.calls.length,0);
  await a.el('autonomy-start').onclick();
  assert.deepEqual(a.calls.map(c=>c.method),['tools/call','ui/message']);
  assert.equal(a.calls[0].params.launch.operation,'request');
  assert.match(a.calls[1].params.content[0].text,/同じ応答の中|同じ応答/);
  assert.match(a.calls[1].params.content[0].text,/目標の有効化.*だけで応答を終えない/);
  assert.match(a.el('autonomy-status').textContent,/受領を確認中/);
  await a.el('autonomy-check').onclick();
  assert.match(a.el('autonomy-status').textContent,/受領は未確認/);
  assert.equal(a.el('autonomy-retry').hidden,false);
  await a.el('autonomy-stop').onclick();
  assert.equal(a.calls.at(-2).params.launch.operation,'cancel');
  assert.match(a.calls.at(-1).params.content[0].text,/停止/);
  a.el('autonomy-reset').onclick();assert.equal(a.el('autonomy-start').disabled,false);
});
test('an uncertain send is not retried automatically and retry reuses the launch ID',async()=>{
  const a=mount({failMessage:true});a.app.update(board);
  await a.el('autonomy-start').onclick();
  assert.equal(a.el('autonomy-handoff').hidden,false);
  assert.equal(a.calls.filter(c=>c.method==='ui/message').length,1);
  await a.el('autonomy-check').onclick();
  await a.el('autonomy-retry').onclick();
  assert.equal(a.calls.filter(c=>c.method==='ui/message').length,2);
  assert.equal(a.calls[0].params.launch.launchId,a.calls.at(-2).params.launch.launchId);
  await a.el('autonomy-handoff').onclick();
  assert.equal(a.calls.at(-1).method,'ui/update-model-context');
});
test('an older open tool falls back to the launch tool using the same id',async()=>{
  const a=mount({oldOpen:true});a.app.update(board);
  await a.el('autonomy-start').onclick();
  assert.equal(a.calls[0].params.name,'portal_workspace_open');
  assert.equal(a.calls[1].params.name,'workspace_autonomy_launch');
  assert.equal(a.calls[0].params.launch.launchId,a.calls[1].params.launchId);
  assert.equal(a.calls[2].method,'ui/message');
});
test('the existing workspace tool accepts the same launch schema as the new tool',()=>{
  const open=TOOLS.find(t=>t.name==='portal_workspace_open');
  const launch=TOOLS.find(t=>t.name==='workspace_autonomy_launch');
  assert.deepEqual(open.inputSchema.properties.launch,launch.inputSchema);
  assert.equal(open.annotations.readOnlyHint,false);
});
test('deployed workspace has a compilable integrated script and theme controls',()=>{
  const scripts=[...UI_HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length,1);assert.doesNotThrow(()=>new vm.Script(scripts[0][1]));
  assert.match(UI_HTML,/<html lang="ja" data-theme="dark">/);
  assert.match(UI_HTML,/id="autonomy-panel"/);
  assert.match(UI_HTML,/autonomy\.update\(data\)/);
  assert.match(UI_HTML,/html\[data-theme="dark"\] #detail \.tasks/);
});

test('starting and stopping use the host message without optional model context',async()=>{
  const a=mount({failContext:true});a.app.update(board);
  await a.el('autonomy-start').onclick();
  await a.el('autonomy-stop').onclick();
  assert.equal(a.calls.filter(c=>c.method==='ui/message').length,2);
  assert.equal(a.calls.filter(c=>c.method==='ui/update-model-context').length,0);
});
test('ranks actual ready work by fresh direct requests and evidence, independent of list order',()=>{
  const ready=(id,extra={})=>({id,title:id,phase:'ready',status:'accepted',revision:2,
    scopeReview:{proposalRevision:1,reviewedAt:at,assessment},...extra});
  const old=new Date(now-8*86400000).toISOString();
  const rows=[ready('old',{evidence:[{label:'本人依頼',observation:'以前の依頼',checkedAt:old}]}),
    ready('direct',{evidence:[{label:'本人依頼',observation:'今の依頼',checkedAt:at}]}),
    ready('blocked',{execution:{state:'blocked'}}),ready('human',{category:'todo-human'})];
  const pick=selectAutonomy({...board,items:rows,nextId:'old'},now);
  assert.equal(pick.kind,'ready');
  assert.deepEqual(pick.ids,['direct','old']);
  assert.equal(pick.options[0].title,'direct');
  assert.deepEqual(selectAutonomy({...board,items:[...rows].reverse()},now).ids,pick.ids);
});
test('stale or changed assessments cannot turn a proposal into a recommendation',()=>{
  const stale={...candidate,scopeReview:{...candidate.scopeReview,
    reviewedAt:new Date(now-8*86400000).toISOString()}};
  const changed={...candidate,revision:2};
  for(const p of [stale,changed]) {
    assert.equal(selectAutonomy({...board,items:[p],needsScopeReviewIds:[p.id]},now).kind,'review');
  }
});
test('a direct intake is reviewed before ordinary work and is never adopted by selection',()=>{
  const direct={id:'request',title:'本人の依頼',phase:'new',origin:'request-intake',
    evidence:[{label:'本人依頼',observation:'依頼原文',checkedAt:at}]};
  const ready={id:'ready',title:'既存作業',phase:'ready'};
  const pick=selectAutonomy({...board,items:[ready,direct],needsScopeReviewIds:['request']},now);
  assert.equal(pick.kind,'review');assert.deepEqual(pick.ids,['request']);
  assert.equal(direct.phase,'new');
});
test('blocked work and human actions are never selected for execution',()=>{
  const blocked={...candidate,scopeReview:{...candidate.scopeReview,
    assessment:{...assessment,dependency:'blocked'}}};
  const human={id:'human',title:'本人の作業',phase:'human',category:'todo-human'};
  const pick=selectAutonomy({...board,items:[blocked,human],blockedCandidateIds:['candidate']},now);
  assert.equal(pick.kind,'blocked');assert.deepEqual(pick.ids,['candidate']);
});
test('the handoff requires live owner checks and a continuing quality loop',()=>{
  const prompt=autonomyPrompt({kind:'review',ids:['candidate']});
  assert.match(prompt,/control_plane_overview/);
  assert.match(prompt,/原典・実物・利用経路/);
  assert.match(prompt,/定期タスクは作成しない/);
  assert.match(prompt,/別の有効な目標は上書きしない/);
  assert.equal(JSON.parse(prompt.split('\n').at(-1)).kind,'review');
});

test('workspace displays provisional reasons and uses dark as the initial theme after migration',()=>{
  const a=mount();a.app.update(board);
  assert.equal(a.el('autonomy-details').hidden,false);
  assert.match(a.el('autonomy-options').textContent,/計測を確認/);
  assert.match(UI_HTML,/id="autonomy-details"/);
  assert.match(UI_HTML,/html\[data-theme="dark"\] body\{background:var\(--bg\)\}/);
});

test('an unreceived handoff retries once with the same launch id',async()=>{
  const clock={now:1000},a=mount({clock});a.app.update(board);
  await a.el('autonomy-start').onclick();
  assert.equal(a.calls.filter(c=>c.method==='ui/message').length,1);
  clock.now+=75001;await a.timers.shift().fn();
  const retry=a.calls.find(c=>c.method==='sendFollowUpMessage');
  assert.ok(retry);assert.match(retry.params.prompt,new RegExp(a.calls[0].params.launch.launchId));
  clock.now+=75001;await a.timers.shift().fn();
  assert.equal(a.calls.filter(c=>c.method==='sendFollowUpMessage').length,1);
  assert.match(a.el('autonomy-status').textContent,/開始を確認できません/);
  assert.equal(a.el('autonomy-retry').hidden,false);
});

test('an accepted launch is not resent before its lease expires',async()=>{
  const clock={now:1000},a=mount({clock});a.app.update(board);
  await a.el('autonomy-start').onclick();
  a.setLaunch({state:'accepted',acceptUntilMs:clock.now+300000});
  clock.now+=80000;await a.timers.shift().fn();
  assert.equal(a.calls.filter(c=>c.method==='sendFollowUpMessage').length,0);
  assert.match(a.el('autonomy-status').textContent,/実行担当が受領/);
});
