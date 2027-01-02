'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {UI_HTML}=require('../functions/mcpWorkspaceApp');
const {selectAutonomy,autonomyPrompt,autonomyRuntime}=require('../functions/mcpWorkspaceAutonomy');

const candidate={id:'candidate',title:'計測を確認',phase:'new',scopeState:'standalone',
  scopeReview:{assessment:{dependency:'ready',rationale:'実際の欠損を確認済み'}}};
const board={items:[candidate],recommendedIds:['candidate'],needsScopeReviewIds:[]};
function mount({initialTheme,failMessage=false,failContext=false}={}){
  const elements=new Map(),events={},calls=[],storage=new Map();
  if(initialTheme)storage.set('my-portal-workspace-theme-v1',initialTheme);
  const el=id=>{
    if(!elements.has(id))elements.set(id,{textContent:'',hidden:false,disabled:false,attributes:{},
      setAttribute(k,v){this.attributes[k]=v}});
    return elements.get(id);
  };
  const document={documentElement:{dataset:{}},hidden:false,getElementById:el,
    addEventListener:(name,fn)=>{events[name]=fn}};
  const window={localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)}};
  let reads=0;
  const rpc=async(method,params)=>{calls.push({method,params});if(failMessage&&method==='ui/message')throw Error('timeout');if(failContext&&method==='ui/update-model-context')throw Error('unsupported');return {}};
  const ctx={document,window,$:el,ready:true,mode:'todo',selectAutonomy,autonomyPrompt,rpc,
    readBoard:async()=>{reads++;return board}};
  const app=vm.runInNewContext('('+autonomyRuntime.toString()+')()',ctx);
  return {app,el,events,calls,storage,document,reads:()=>reads};
}
test('selects direct requests, ready work and verified candidates without treating blocked work as ready',()=>{
  assert.equal(selectAutonomy(null).kind,'unavailable');
  assert.equal(selectAutonomy({...board,partial:true}).kind,'partial');
  assert.equal(selectAutonomy({...board,intake:{count:1}}).kind,'intake');
  assert.equal(selectAutonomy({...board,items:[...board.items,{id:'ready',title:'着手',phase:'ready'}],nextId:'ready'}).kind,'ready');
  assert.equal(selectAutonomy(board).kind,'candidate');
  const blocked={...candidate,scopeReview:{assessment:{dependency:'blocked'}}};
  assert.equal(selectAutonomy({...board,items:[blocked],blockedCandidateIds:['candidate']}).kind,'blocked');
  assert.equal(selectAutonomy({...board,items:[{...candidate,category:'todo-human'}]}).kind,'discover');
  assert.equal(selectAutonomy({...board,items:[{...candidate,scopeState:'unreviewed'}],needsScopeReviewIds:['candidate']}).kind,'review');
  assert.equal(selectAutonomy({items:[]}).kind,'discover');
});
test('dark is default and the explicit theme choice is retained',()=>{
  const a=mount();assert.equal(a.document.documentElement.dataset.theme,'dark');
  a.el('workspace-theme').onclick();
  assert.equal(a.document.documentElement.dataset.theme,'light');
  assert.equal(a.storage.get('my-portal-workspace-theme-v1'),'light');
  assert.equal(mount({initialTheme:'light'}).document.documentElement.dataset.theme,'light');
});
test('opening and refreshing are read-only; starting and stopping require explicit actions',async()=>{
  const a=mount();a.app.show(true);a.app.update(board);
  await a.events.visibilitychange();assert.equal(a.calls.length,0);assert.equal(a.reads(),1);
  await a.el('autonomy-start').onclick();
  assert.equal(a.reads(),2);
  assert.deepEqual(a.calls.map(c=>c.method),['ui/message']);
  assert.match(a.calls[0].params.content[0].text,/定期タスクは作成しない/);
  assert.match(a.calls[0].params.content[0].text,/継続目標を開始/);
  assert.match(a.calls[0].params.content[0].text,/別の有効な目標は上書きしない/);
  assert.equal(a.el('autonomy-start').disabled,true);
  await a.el('autonomy-stop').onclick();
  assert.match(a.calls[1].params.content[0].text,/停止/);
  assert.equal(a.el('autonomy-start').disabled,true);
  a.el('autonomy-reset').onclick();assert.equal(a.el('autonomy-start').disabled,false);
});
test('an uncertain send is never retried automatically',async()=>{
  const a=mount({failMessage:true});a.app.update(board);
  await a.el('autonomy-start').onclick();
  assert.equal(a.el('autonomy-start').disabled,true);
  assert.equal(a.el('autonomy-handoff').hidden,false);
  await a.el('autonomy-start').onclick();assert.equal(a.calls.length,1);
  await a.el('autonomy-handoff').onclick();
  assert.equal(a.calls.filter(c=>c.method==='ui/message').length,1);
  assert.equal(a.calls.at(-1).method,'ui/update-model-context');
});
test('deployed workspace has a compilable integrated script and theme controls',()=>{
  const scripts=[...UI_HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length,1);assert.doesNotThrow(()=>new vm.Script(scripts[0][1]));
  assert.match(UI_HTML,/<html lang="ja" data-theme="dark">/);
  assert.match(UI_HTML,/id="autonomy-panel"/);
  assert.match(UI_HTML,/autonomy\.update\(data\)/);
  assert.match(UI_HTML,/html\[data-theme="dark"\] #detail \.tasks/);
});

test('starting and stopping do not depend on optional model-context support',async()=>{
  const a=mount({failContext:true});a.app.update(board);
  await a.el('autonomy-start').onclick();
  assert.equal(a.el('autonomy-start').disabled,true);
  assert.match(a.el('autonomy-status').textContent,/送信しました/);
  await a.el('autonomy-stop').onclick();
  assert.deepEqual(a.calls.map(c=>c.method),['ui/message','ui/message']);
  assert.match(a.calls[1].params.content[0].text,/停止/);
});
