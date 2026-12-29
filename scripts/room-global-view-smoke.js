const {test}=require('node:test');
const assert=require('node:assert/strict');
const {project}=require('../functions/roomGlobalView');

test('projects all purpose roots with dated source positions and explicit pauses',()=>{
  const source={kind:'context',id:'one',status:'active',
    freshness:{state:'review',date:'2026-11-01',ageDays:58}};
  const branch={title:'仕事',children:[
    {title:'次の確認',current:true,basis:'次の課題',record:source,children:[]},
    {title:'停止中',note:'保留・最終記録',record:{...source,id:'two',status:'paused'},children:[]},
    {title:'記録なし',note:'要確認',children:[]},
    {title:'3',current:true,record:source,children:[]},
    {title:'4',current:true,record:source,children:[]},
  ]};
  const out=project({generatedAt:'2026-12-29T00:00:00Z',coverage:{contexts:'loaded'},
    warnings:['一部未取得'],hierarchy:{source:'context'},freshness:{review:1},
    purposeTree:{roots:[{id:'income',title:'収入',children:[branch]},{id:'life',title:'生活',children:[]}],supplementalCount:2}});
  assert.deepEqual(out.roots.map(r=>r.id),['income','life']);
  assert.equal(out.roots[0].branches[0].remaining,1);
  assert.equal(out.roots[0].branches[0].entries[0].freshness.state,'review');
  assert.equal(out.roots[0].branches[0].entries[1].basis,'保留・最終記録');
  assert.equal(out.roots[0].branches[0].entries[1].source.status,'paused');
  assert.deepEqual(out.warnings,['一部未取得']);
  assert.equal(out.supplementaryCount,2);
  assert.throws(()=>project({}),/取得できません/);
});

test('empty or missing positions do not become running work',()=>{
  const out=project({purposeTree:{roots:[{id:'purpose',title:'目的',children:[
    {title:'未記録',children:[{title:'現在地の記録なし',note:'要確認',children:[]}]}
  ]}]}});
  assert.deepEqual(out.roots[0].branches[0].entries,[]);
});

test('Workspace reads the global tree only when opened and ignores stale results',async()=>{
  const html=require('../functions/mcpWorkspaceApp').UI_HTML;
  const start=html.indexOf('  function loadGlobalIfOpen(){');
  const end=html.indexOf('  $("voice")',start);
  assert.ok(start>=0&&end>start);
  const elements={'global-view':{open:false},'global-roots':{},'global-time':{}};
  let calls=0,active=true,resolve,rendered=[];
  const call=(name,args)=>{
    calls++;
    assert.equal(name,'portal_workspace_contexts');
    assert.equal(args.projectId,'room:global');
    return new Promise(r=>{resolve=r});
  };
  const initialize=new Function('$','call','current','renderRoomGlobal',html.slice(start,end));
  initialize(id=>elements[id],call,()=>active,d=>rendered.push(d));
  assert.equal(calls,0);
  elements['global-view'].open=true;
  elements['global-view'].ontoggle();
  assert.equal(calls,1);
  active=false;
  resolve({roots:[]});
  await Promise.resolve();
  assert.deepEqual(rendered,[]);
  elements['global-view'].ontoggle();
  assert.equal(calls,1);
});
