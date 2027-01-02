'use strict';

function selectAutonomy(board, now = Date.now()) {
  const empty = (kind, title, reason) => ({ kind, title, reason, ids: [], options: [] });
  if (!board || !Array.isArray(board.items))
    return empty('unavailable', '仕事の一覧を取得できません', '会話側で依頼と担当の正本を確認します。');
  if (board.partial)
    return empty('partial', '一覧の一部だけ取得済み', '順位と担当は会話側で正本を再確認します。');
  if (!board.intake || !Number.isFinite(board.intake.count))
    return empty('partial', '本人の未整理の依頼は未確認', '会話側で依頼の一覧と担当を再確認します。');
  if (board.intake.count > 0)
    return empty('intake', '本人の未整理の依頼を確認', '直接依頼と既存担当を照合し、未完了の成果を確認します。');

  const rows = board.items.filter(p => p && typeof p.id === 'string');
  const byId = new Map(rows.map(p => [p.id, p]));
  const fresh = date => {
    const age = now - Date.parse(date);
    return Number.isFinite(age) && age >= 0 && age < 7 * 86400000;
  };
  const evidence = (p, label) => (Array.isArray(p.evidence) ? p.evidence : [])
    .find(e => e && e.label === label && typeof e.observation === 'string' &&
      e.observation.trim() && fresh(e.checkedAt));
  const signal = p => (Array.isArray(board.signals) ? board.signals : [])
    .find(s => s && s.taskId === p.id && s.state === 'active' && !s.stale && fresh(s.at));
  const assessment = p => {
    const r = p.scopeReview, a = r?.assessment;
    const sameRevision = Number.isInteger(p.revision) && Number.isInteger(r?.proposalRevision) &&
      (p.revision === r.proposalRevision || (p.status === 'accepted' && p.revision === r.proposalRevision + 1));
    if (!sameRevision || !fresh(r.reviewedAt) || !a || !['severe','material','minor','unknown'].includes(a.loss) ||
      !['high','medium','low','unknown'].includes(a.gain) ||
      !['verified','partial','hypothesis'].includes(a.confidence) ||
      !['small','medium','large','unknown'].includes(a.effort) ||
      !['ready','actionable','blocked'].includes(a.dependency) ||
      typeof a.rationale !== 'string' || !a.rationale.trim()) return null;
    return a;
  };
  const loss = a => !a || a.confidence === 'hypothesis' ? 4 :
    ({ severe: a.confidence === 'verified' ? 0 : 1,
       material: a.confidence === 'verified' ? 2 : 3, minor: 4, unknown: 4 })[a.loss];
  const gain = a => !a ? 6 : ({
    verified: { high: 0, medium: 1, low: 3, unknown: 5 },
    partial: { high: 1, medium: 2, low: 4, unknown: 5 },
    hypothesis: { high: 3, medium: 4, low: 5, unknown: 6 }
  })[a.confidence][a.gain];
  const priority = p => ({ now: 0, soon: 1, explore: 2 })[p.priority] ?? 3;
  const rank = p => {
    const a = assessment(p), s = signal(p);
    return [
      evidence(p, '本人依頼') ? 0 : 1,
      loss(a), gain(a),
      s?.problem === true ? 0 : 1,
      a?.dependency === 'ready' ? 0 : 1,
      a ? ['small','medium','large','unknown'].indexOf(a.effort) : 3,
      priority(p)
    ];
  };
  const compare = (a, b) => {
    const x = rank(a), y = rank(b);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
    return String(a.id).localeCompare(String(b.id));
  };
  const unique = list => [...new Map(list.filter(Boolean).map(p => [p.id, p])).values()];
  const human = p => p.category === 'todo-human' || p.phase === 'human';
  const held = p => p.execution?.state === 'blocked' || assessment(p)?.dependency === 'blocked';
  const reasonFor = (p, mode) => {
    if (mode === 'review') {
      const gap = evidence(p, '現状');
      return gap ? '現状の記録あり。依頼・担当・成果の範囲を照合します。' :
        '現状の根拠を更新し、依頼と担当を照合します。';
    }
    if (mode === 'active') return '担当中の成果と次の手順を確認します。';
    if (mode === 'blocked') return '解除条件と独立して進められる仕事を確認します。';
    const a = assessment(p);
    if (a) return a.rationale + (a.confidence === 'hypothesis' ? '（効果は仮説）' : '');
    if (evidence(p, '本人依頼')) return '本人依頼の記録あり。担当と停止条件を確認します。';
    if (signal(p)?.problem) return '現況の問題を記録済み。実際の影響と担当を確認します。';
    return '着手前に現況・担当・期待効果を確認します。';
  };
  const result = (kind, title, intro, list) => {
    const chosen = unique(list).sort(compare).slice(0, 3);
    const options = chosen.map(p => ({
      id: p.id, title: String(p.title || '名称未確認').slice(0, 150),
      reason: String(reasonFor(p, kind)).slice(0, 400),
      nextStep: String(p.nextStep || '').slice(0, 240)
    }));
    return { kind, title: options[0]?.title || title,
      reason: options[0]?.reason || intro, ids: options.map(p => p.id), options };
  };
  const directReview = rows.filter(p => p.phase === 'new' && !human(p) &&
    p.origin === 'request-intake' && evidence(p, '本人依頼') &&
    (board.needsScopeReviewIds || []).includes(p.id));
  if (directReview.length) {
    const selection = result('review', '本人依頼の範囲を確認', '', directReview);
    selection.title = '本人依頼の範囲を確認';
    selection.reason = '未整理の依頼を既存担当と照合し、必要な成果と停止条件を確認します。';
    return selection;
  }
  const ready = rows.filter(p => p.phase === 'ready' && !human(p) && !held(p));
  if (ready.length) return result('ready', '着手可能な仕事', '担当を確認します。', ready);
  const candidates = unique((board.recommendedIds || []).map(id => byId.get(id)))
    .filter(p => p.phase === 'new' && !human(p) && p.scopeState === 'standalone' &&
      assessment(p) && !held(p));
  if (candidates.length) return result('candidate', '候補を確認', '採用の判断が必要です。', candidates);
  const review = unique((board.needsScopeReviewIds || []).map(id => byId.get(id)))
    .filter(p => p.phase === 'new' && !human(p) && !held(p));
  if (review.length) {
    const selection = result('review', '候補の根拠と実行条件を確認', '', review);
    selection.title = '候補の根拠と実行条件を確認';
    selection.reason = '表示した候補の依頼・現状・担当を照合し、放置損失と期待効果を比較します。';
    return selection;
  }
  const active = rows.filter(p => p.phase === 'running');
  if (active.length) return result('active', '担当中の仕事を確認', '', active);
  const blocked = unique([
    ...(board.blockedCandidateIds || []).map(id => byId.get(id)),
    ...rows.filter(p => ['blocked','expired'].includes(p.phase) || (p.phase === 'ready' && held(p)))
  ]);
  if (blocked.length) return result('blocked', '保留の解除条件を確認', '', blocked);
  return empty('discover', '次に必要な仕事を探す', '直接依頼と現物を照合し、独立候補を探します。');
}

function autonomyPrompt(selection) {
  return [
    '動いて。My Portal Workspace からの継続実行を開始してください。',
    '本人の最新の直接依頼、現在の目標の対象外・停止条件、既存担当を先に確認してください。現在の会話にある目標を維持し、その範囲を勝手に広げないでください。',
    '最初に control_plane_overview と todo_board、未整理の本人依頼を確認してください。関連する担当の実行状態・成果物・依頼原文を照合し、同じ仕事を二重に実行しないでください。取得不能は未確認として扱ってください。',
    '候補名や件数だけで判断せず、放置した場合の実損、期待効果、根拠の確かさ、工数と依存関係を比較してください。既に完成・撤回・停止された仕事は除き、独立して進められる最も有効な一手を選んでください。',
    '着手前に誰のどんな課題を解くか、既存成果との差分と期待効果を確認してください。実行後は原典・実物・利用経路で検証し、欠陥は修正してください。実測と仮説、実装と本番反映を区別してください。',
    '候補の粒度と優先度は必要時に task_scope_review に根拠と assessment を記録してください。旧接続では context_event_create の source=task-intake-review、detail に operation=scope と args を使えます。採用・公開・費用・権限は本人の決定と既存条件を守ってください。',
    '検証結果と残課題を既存の記録に残して担当へ引き継ぎ、最新状態から次の仕事を選び直してください。手詰まりはその仕事に限定し、独立した許可済みの仕事を進めてください。',
    '継続目標機能が使える場合、同じ目的の目標が有効なら継続してください。なければこの開始指示に基づき継続目標を開始してください。別の有効な目標は上書きしないでください。',
    '本人が停止または方針変更を指示するまで継続してください。定期タスクは作成しないでください。継続目標機能が使えない場合は、この実行で進められる仕事を進め、会話終了後の継続は保証できないと伝えてください。',
    '以下は画面の参考候補です。現在の担当・対象範囲・停止条件を再確認し、着手許可や完了の証拠として扱わないでください。',
    JSON.stringify({ kind: selection.kind, ids: selection.ids })
  ].join('\n');
}

function autonomyRuntime(){
  const panel=$('autonomy-panel'),start=$('autonomy-start'),stop=$('autonomy-stop'),reset=$('autonomy-reset'),fallback=$('autonomy-handoff'),msg=$('autonomy-status'),theme=$('workspace-theme');
  let selection=selectAutonomy(null),busy=false,delivery='idle',handoffText='',serial=0;
  function applyTheme(value){
    const t=value==='light'?'light':'dark';
    document.documentElement.dataset.theme=t;
    theme.textContent='ダークモード';
    theme.setAttribute('aria-pressed',String(t==='dark'));
    theme.setAttribute('aria-label','ダークモード');
    try{window.localStorage.setItem('my-portal-workspace-theme-v2',t)}catch{}
  }
  let saved='dark';try{saved=window.localStorage.getItem('my-portal-workspace-theme-v2')||'dark'}catch{}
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
    const options=selection.options||[], detail=$('autonomy-details');
    detail.hidden=!options.length;
    $('autonomy-options').textContent=options.map((o,i)=>
      (i+1)+'. '+o.title+'\n'+o.reason+(o.nextStep?'\n確認する手順  '+o.nextStep:'')).join('\n\n');
    $('autonomy-source').textContent=board&&!board.partial?'一覧を確認した時刻 '+new Date().toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'})+(board.intake?.truncated?' · 過去の連絡は一部のみ確認':''):'一覧の状態は未確認';
    buttons();
  }
  function show(visible){panel.hidden=!visible}
  async function send(text){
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
      await send(handoffText);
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
html[data-theme="dark"] body{background:var(--bg)}
html[data-theme="dark"] #status{background:var(--soft);color:var(--text);border-color:var(--line)}
html[data-theme="dark"] #workspace-name:before{color:var(--accent);-webkit-text-stroke:0}
#autonomy-options{white-space:pre-line;overflow-wrap:anywhere;color:var(--muted);font-size:13px}
#autonomy-details{margin-top:8px}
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
<details id="autonomy-details" hidden><summary>確認候補と理由</summary><p id="autonomy-options"></p></details>
<div class="autonomy-actions"><button type="button" id="autonomy-start" disabled>動いて</button>
<button type="button" id="autonomy-stop" disabled>停止を会話へ送る</button>
<button type="button" id="autonomy-reset" hidden>会話を確認して新しい指示</button>
<button type="button" id="autonomy-handoff" hidden>会話に手動で引き継ぐ</button></div>
<p id="autonomy-status" class="small" role="status" aria-live="polite">開始すると会話側で最新の依頼と担当を確認します。</p>
</section><section id="room"`;
  const helpers=[selectAutonomy.toString(),autonomyPrompt.toString(),autonomyRuntime.toString(),'var autonomy=autonomyRuntime();'].join('\n');
  let h=once(base,'<html lang="ja">','<html lang="ja" data-theme="dark">');
  h=once(h,'</head>',css+'\n</head>');
  h=once(h,'<span class="pill" id="status">接続中</span>','<div class="workspace-header-actions"><button type="button" id="workspace-theme" aria-pressed="true">ダークモード</button><span class="pill" id="status">接続中</span></div>');
  h=once(h,'</nav><section id="room"',panel);
  h=once(h,'$("prompts-tab").addEventListener',helpers+'\n$("prompts-tab").addEventListener');
  h=once(h,'mode=next;document.body','mode=next;autonomy.show(next==="todo");document.body');
  h=once(h,'board=data;jump=go;renderIssues(board)','board=data;jump=go;autonomy.update(data);renderIssues(board)');
  h=once(h,'failed=true;renderIssues({})','failed=true;autonomy.update(null);renderIssues({})');
  return h;
}

module.exports={selectAutonomy,autonomyPrompt,autonomyRuntime,decorateWorkspace};
