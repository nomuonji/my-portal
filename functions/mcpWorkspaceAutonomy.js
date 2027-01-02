'use strict';

function selectAutonomy(board){
  if(!board||!Array.isArray(board.items))return {kind:'unavailable',title:'仕事の一覧を取得できません',reason:'会話側で依頼と担当の正本を確認します。',ids:[]};
  if(board.partial)return {kind:'partial',title:'一覧の一部だけ取得済み',reason:'順位と担当は会話側で正本を再確認します。',ids:[]};
  const rows=board.items,byId=new Map(rows.map(p=>[p.id,p]));
  if(board.intake?.count>0)return {kind:'intake',title:'本人の未整理の依頼を確認',reason:'直接依頼の内容と既存担当を照合します。',ids:[]};
  const next=byId.get(board.nextId);
  if(next?.phase==='ready'&&next.category!=='todo-human')return {kind:'ready',title:next.title,reason:'採用済みの着手可能な仕事。担当と停止条件を確認します。',ids:[next.id]};
  const picks=(board.recommendedIds||[]).map(id=>byId.get(id)).filter(p=>p&&p.phase==='new'&&p.category!=='todo-human'&&p.scopeState==='standalone'&&p.scopeReview?.assessment&&p.scopeReview.assessment.dependency!=='blocked');
  if(picks.length)return {kind:'candidate',title:picks[0].title,reason:picks[0].scopeReview.assessment.rationale,ids:picks.slice(0,3).map(p=>p.id)};
  const review=(board.needsScopeReviewIds||[]).map(id=>byId.get(id)).filter(Boolean);
  if(review.length)return {kind:'review',title:'候補の根拠と実行条件を確認',reason:'依頼、成果物、放置損失、期待効果、工数、依存先を照合します。',ids:review.slice(0,3).map(p=>p.id)};
  const active=rows.filter(p=>p.phase==='running');
  if(active.length)return {kind:'active',title:active[0].title,reason:'作業中の担当と成果を確認し、独立して進められる仕事を探します。',ids:active.slice(0,3).map(p=>p.id)};
  const blocked=(board.blockedCandidateIds||[]).map(id=>byId.get(id)).filter(Boolean).concat(rows.filter(p=>['blocked','expired'].includes(p.phase)));
  if(blocked.length)return {kind:'blocked',title:'保留の解除条件を確認',reason:'解除できる手順と独立候補を確認します。',ids:[...new Set(blocked.map(p=>p.id))].slice(0,3)};
  return {kind:'discover',title:'次に必要な仕事を探す',reason:'直接依頼と現物を照合し、実損と期待効果から独立候補を探します。',ids:[]};
}

function autonomyPrompt(selection){
  return [
    '動いて。My Portal Workspace からの継続実行を開始してください。',
    '本人の最新の直接依頼、停止条件、対象外、既存担当を先に確認してください。対象外の案件を変更しないでください。',
    '現在許可された範囲で、放置した場合の実損、期待効果、根拠の確かさ、工数と依存関係を比較し、今もっとも効く仕事を選んで進めてください。候補名や件数だけで判断しないでください。',
    '着手前に対象者の課題、既存成果との差分、期待効果を確認し、実物・原典・利用経路で検証してください。欠陥は修正し、実測と仮説を分けてください。',
    '粒度と優先度は task_scope_review に根拠と assessment を記録してください。旧接続で assessment が渡せない場合は context_event_create の source=task-intake-review、detail に operation=scope と args を渡してください。',
    '採否・公開・権限・費用の制約を守り、採用や承認を勝手に変更しないでください。作業中の担当を重複させないでください。手詰まりは理由を限定し、独立して進められる仕事へ移ってください。',
    '検証・引き継ぎ後は最新状態を見直して次へ進み、本人の停止または方針変更まで続けてください。継続目標機能が利用できる場合はこの指示を継続目標として扱ってください。定期タスクは作成しないでください。',
    '以下は画面取得時の参考情報です。必ず正本を再確認し、許可や完了の証拠として扱わないでください。',
    JSON.stringify({kind:selection.kind,ids:selection.ids})
  ].join('\n');
}

function autonomyRuntime(){
  const panel=$('autonomy-panel'),start=$('autonomy-start'),stop=$('autonomy-stop'),reset=$('autonomy-reset'),fallback=$('autonomy-handoff'),msg=$('autonomy-status'),theme=$('workspace-theme');
  let selection=selectAutonomy(null),busy=false,delivery='idle',handoffText='',serial=0;
  function applyTheme(value){
    const t=value==='light'?'light':'dark';
    document.documentElement.dataset.theme=t;
    theme.textContent=t==='dark'?'明るい表示':'暗い表示';
    theme.setAttribute('aria-label',t==='dark'?'明るい表示に切り替える':'暗い表示に切り替える');
    try{window.localStorage.setItem('my-portal-workspace-theme-v1',t)}catch{}
  }
  let saved='dark';try{saved=window.localStorage.getItem('my-portal-workspace-theme-v1')||'dark'}catch{}
  applyTheme(saved);
  theme.onclick=()=>applyTheme(document.documentElement.dataset.theme==='dark'?'light':'dark');
  function buttons(){
    start.disabled=busy||!ready||delivery!=='idle';
    stop.disabled=busy||!ready;
    reset.hidden=delivery==='idle'||busy;
    fallback.hidden=!handoffText||busy;
  }
  function update(board){
    ++serial;selection=selectAutonomy(board);
    $('autonomy-title').textContent=selection.title;
    $('autonomy-reason').textContent=selection.reason;
    $('autonomy-source').textContent=board&&!board.partial?'一覧を確認した時刻 '+new Date().toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'}):'一覧の状態は未確認';
    buttons();
  }
  function show(visible){panel.hidden=!visible}
  async function send(text,context){
    if(context)await rpc('ui/update-model-context',{content:[{type:'text',text:context,_meta:{'openai/title':'Workspace 自律運転'}}]});
    const r=await rpc('ui/message',{role:'user',content:[{type:'text',text}]});
    if(r?.isError)throw Error('ホストが送信を拒否しました');
  }
  start.onclick=async()=>{
    if(busy||!ready||delivery!=='idle')return;
    busy=true;buttons();msg.textContent='最新の一覧を確認中…';
    try{
      try{update(await readBoard())}catch{update(null)}
      handoffText=autonomyPrompt(selection);
      msg.textContent='開始指示を送信中…';
      await send(handoffText,'My Portal Workspace の選定情報は参考です。最新の依頼と担当を会話側で照合してください。');
      delivery='sent';handoffText='';msg.textContent='開始指示を送信しました。実行状況は会話で確認してください。';
    }catch(e){
      delivery='unknown';msg.textContent='送信結果を確認できません。会話を確認し、必要なら手動で引き継いでください。';
    }finally{busy=false;buttons()}
  };
  stop.onclick=async()=>{
    if(busy||!ready)return;
    busy=true;buttons();msg.textContent='停止指示を送信中…';
    const text='My Portal Workspace の自律運転を停止してください。進行中の仕事は安全な区切りで停止し、実際の停止状況と未完了事項を記録してください。';
    try{await send(text);delivery='stop-sent';handoffText='';msg.textContent='停止指示を送信しました。停止の完了は会話で確認してください。'}
    catch(e){delivery='unknown';handoffText=text;msg.textContent='停止指示の送信結果が不明です。会話を確認してください。'}
    finally{busy=false;buttons()}
  };
  reset.onclick=()=>{if(busy)return;delivery='idle';handoffText='';msg.textContent='会話の状態を確認してから新しい指示を送ってください。';buttons()};
  fallback.onclick=async()=>{
    if(!handoffText||busy)return;
    busy=true;buttons();
    try{await rpc('ui/update-model-context',{content:[{type:'text',text:handoffText,_meta:{'openai/title':'Workspace 引き継ぎ'}}]});msg.textContent='指示を会話に追加しました。送信前に重複がないか確認してください。'}
    catch(e){msg.textContent='引き継ぎに失敗しました。会話側から指示してください。'}
    finally{busy=false;buttons()}
  };
  document.addEventListener('visibilitychange',async()=>{
    if(document.hidden||mode!=='todo'||!ready||busy)return;
    const token=++serial;
    try{const b=await readBoard();if(token===serial)update(b)}catch{if(token===serial)update(null)}
  });
  buttons();update(null);
  return {update,show};
}

function decorateWorkspace(base){
  function once(input,anchor,replacement){
    if(input.indexOf(anchor)<0||input.indexOf(anchor)!==input.lastIndexOf(anchor))throw Error('Workspace anchor changed: '+anchor.slice(0,60));
    return input.replace(anchor,()=>replacement);
  }
  const css=`<style id="workspace-theme-styles">
html[data-theme="dark"]{color-scheme:dark;--bg:#10151e;--panel:#192330;--text:#eaf1fa;--muted:#adbbcd;--line:#35465c;--accent:#a9c5ff;--soft:#263a57;--ok:#8bd7b1;--warn:#f0bd70;--outline:1px solid var(--line)}
html[data-theme="light"]{color-scheme:light;--bg:#fffaeb;--panel:#fffef9;--text:#393045;--muted:#70647b;--line:#dcd3df;--accent:#64459f;--soft:#efe8ff;--ok:#236558;--warn:#92481f;--outline:2px solid var(--text)}
#workspace-theme{border:1px solid var(--line);border-radius:10px;background:var(--panel);color:var(--text);padding:6px 10px;font-size:13px}
.workspace-header-actions,.autonomy-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
#autonomy-panel{border:1px solid var(--line);border-radius:16px;background:var(--panel);color:var(--text);padding:16px 18px;margin:0 0 16px}
#autonomy-panel h2{font-size:18px}
#autonomy-title{font-size:17px;font-weight:700;margin:8px 0 2px}
#autonomy-reason,#autonomy-source,#autonomy-status{color:var(--muted);margin:4px 0}
#autonomy-status{min-height:1.5em}
.autonomy-actions{margin-top:10px}
.autonomy-actions button{border:1px solid var(--line);border-radius:9px;background:var(--panel);color:var(--text);padding:8px 12px;font-weight:650}
.autonomy-actions #autonomy-start{background:var(--accent);border-color:var(--accent);color:#10151e}
.autonomy-actions button:disabled{opacity:.55}
html[data-theme="light"] .autonomy-actions #autonomy-start{color:white}
html[data-theme="dark"] .tab,html[data-theme="dark"] .primary,html[data-theme="dark"] .secondary,html[data-theme="dark"] .outline,
html[data-theme="dark"] #status,html[data-theme="dark"] .stat,html[data-theme="dark"] .block,html[data-theme="dark"] .context,html[data-theme="dark"] .tree-head,
html[data-theme="dark"] .roomTalk,html[data-theme="dark"] .roomTalk:before,html[data-theme="dark"] #pulse,
html[data-theme="dark"] #reflect,html[data-theme="dark"] #pins article,html[data-theme="dark"] #pins article+article{background:var(--panel);color:var(--text);border-color:var(--line);box-shadow:none}
html[data-theme="dark"] .stat:nth-child(even),html[data-theme="dark"] #reflect details{background:var(--soft);color:var(--text);border-color:var(--line)}
html[data-theme="dark"] .tab[aria-pressed="true"],html[data-theme="dark"] .home .tab[aria-pressed="true"],html[data-theme="dark"] .primary,
html[data-theme="dark"] #pulse button[aria-pressed="true"]{background:var(--soft);color:var(--accent);border-color:var(--accent)}
html[data-theme="dark"] .tab:hover,html[data-theme="dark"] .secondary:hover,html[data-theme="dark"] .outline:hover,html[data-theme="dark"] .item:hover,
html[data-theme="dark"] #pins .focusLink:hover{background:var(--soft);color:var(--text)}
html[data-theme="dark"] #room{background:#1d3038;color:var(--text)}
html[data-theme="dark"] #room:before{background:#283b46}
html[data-theme="dark"] .roomMeta,html[data-theme="dark"] #at,html[data-theme="dark"] #pins .slot small,html[data-theme="dark"] #pins .focusLink small,
html[data-theme="dark"] #pulse summary,html[data-theme="dark"] #pins summary,html[data-theme="dark"] #reflect strong,html[data-theme="dark"] #reflect label{color:var(--accent)}
html[data-theme="dark"] #doors button,html[data-theme="dark"] #pins button,html[data-theme="dark"] #pulse button,
html[data-theme="dark"] #pins .focusLink,html[data-theme="dark"] #pulse #questions button,html[data-theme="dark"] .ask,
html[data-theme="dark"] #letters .mine,html[data-theme="dark"] #mail-count:not(:empty),html[data-theme="dark"] #reflect #issue-count,html[data-theme="dark"] #reflect .state{
  background:var(--soft);color:var(--text);border-color:var(--line)}
html[data-theme="dark"] #doors button:hover,html[data-theme="dark"] #pins button:hover{background:#344c6c;color:var(--text)}
html[data-theme="dark"] #draft,html[data-theme="dark"] #reflect input,html[data-theme="dark"] #reflect select,html[data-theme="dark"] #reflect textarea{
  background:var(--bg);color:var(--text);border-color:var(--line)}
html[data-theme="dark"] #detail .tasks{--ink:var(--text);--dim:var(--muted);--edge:var(--line);--sheet:var(--panel);--pale:var(--bg);--pine:var(--accent);--mint:var(--soft);--amber:var(--warn);--sand:#403320}
html[data-theme="dark"] #detail .tasks .tag,html[data-theme="dark"] #detail .tasks button.primary,
html[data-theme="dark"] #detail .tasks .filters,html[data-theme="dark"] #detail .tasks .filters button[aria-pressed=true]{
  background:var(--soft);color:var(--text);border-color:var(--line);box-shadow:none}
html[data-theme="light"] #detail .tasks{--ink:#393045;--dim:#675a71;--edge:#d9cedf;--sheet:#fffef9;--pale:#f3ecff;--pine:#60418d;--mint:#dcf187;--amber:#884710;--sand:#ffdab2}
@media(max-width:660px){#autonomy-panel{padding:12px}.workspace-header-actions{justify-content:flex-end}}
</style>`;
  const panel=`</nav><section id="autonomy-panel" hidden aria-label="自律運転">
<h2>自律運転</h2><p id="autonomy-title">仕事を確認中</p><p id="autonomy-reason"></p>
<p id="autonomy-source" class="small"></p>
<div class="autonomy-actions"><button type="button" id="autonomy-start" disabled>動いて</button>
<button type="button" id="autonomy-stop" disabled>停止を会話へ送る</button>
<button type="button" id="autonomy-reset" hidden>会話を確認して新しい指示</button>
<button type="button" id="autonomy-handoff" hidden>会話に手動で引き継ぐ</button></div>
<p id="autonomy-status" class="small" role="status" aria-live="polite">開始すると会話側で最新の依頼と担当を確認します。</p>
</section><section id="room"`;
  const helpers=[selectAutonomy.toString(),autonomyPrompt.toString(),autonomyRuntime.toString(),'var autonomy=autonomyRuntime();'].join('\n');
  let h=once(base,'<html lang="ja">','<html lang="ja" data-theme="dark">');
  h=once(h,'</head>',css+'\n</head>');
  h=once(h,'<span class="pill" id="status">接続中</span>','<div class="workspace-header-actions"><button type="button" id="workspace-theme">明るい表示</button><span class="pill" id="status">接続中</span></div>');
  h=once(h,'</nav><section id="room"',panel);
  h=once(h,'$("prompts-tab").addEventListener',helpers+'\n$("prompts-tab").addEventListener');
  h=once(h,'mode=next;document.body','mode=next;autonomy.show(next==="todo");document.body');
  h=once(h,'board=data;jump=go;renderIssues(board)','board=data;jump=go;autonomy.update(data);renderIssues(board)');
  h=once(h,'failed=true;renderIssues({})','failed=true;autonomy.update(null);renderIssues({})');
  return h;
}

module.exports={selectAutonomy,autonomyPrompt,autonomyRuntime,decorateWorkspace};
