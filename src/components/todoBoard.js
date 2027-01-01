// Shared by the web page and the sandboxed Workspace iframe. Keep self-contained.
module.exports = function mountTodo(root, read, save, onBoard) {
  const el = (tag, cls, value) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (value != null) n.textContent = value;
    return n;
  };
  const button = (label, fn, cls) => {
    const b = el('button', cls, label);
    b.type = 'button';
    b.onclick = fn;
    return b;
  };
  const wrap = el('div','tasks');
  const style = el('style','',`
.tasks{--ink:#192e30;--dim:#56696b;--edge:#dae4e2;--sheet:#fff;--pale:#f2f7f6;--pine:#09675b;--mint:#d7f2e8;--amber:#884710;--sand:#fff0db;container-type:inline-size;color:var(--ink);max-width:980px;margin:auto;font:14px/1.65 system-ui,"Noto Sans JP",sans-serif;overflow-wrap:anywhere;text-align:left}
@media(prefers-color-scheme:dark){.tasks{--ink:#eff7f6;--dim:#b2c5c5;--edge:#384f52;--sheet:#19282d;--pale:#203538;--pine:#8ce1ce;--mint:#214943;--amber:#ffd597;--sand:#493623}}
.tasks *{box-sizing:border-box;min-width:0}
.tasks [hidden]{display:none!important}
.tasks button,.tasks input,.tasks textarea{appearance:none;color:inherit;font:inherit;background:var(--sheet);border:1px solid var(--edge);border-radius:10px;padding:8px 14px;margin:0;min-height:42px;letter-spacing:normal}
.tasks button{font-weight:650;cursor:pointer;transition:background .15s}
.tasks button:hover{background:var(--pale);border-color:var(--pine)}
.tasks button:disabled{opacity:.5;cursor:wait}
.tasks :focus-visible{outline:3px solid #479dd4;outline-offset:2px}
.tasks .taskBar,.tasks .line,.tasks .actions,.tasks .filters{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.tasks .taskBar{justify-content:space-between;margin-bottom:16px}
.tasks .filters{gap:4px;padding:4px;background:var(--pale);border-radius:14px}
.tasks .filters button{background:transparent;border:0;color:var(--dim);padding:8px 14px}
.tasks .filters button[aria-pressed=true]{color:var(--pine);background:var(--sheet);box-shadow:0 1px 5px #122e3021}
.tasks .filters span{font-size:12px;margin-left:7px;font-variant-numeric:tabular-nums}
.tasks input{width:200px;font-size:16px}
.tasks .taskRow{border:1px solid var(--edge);border-radius:16px;background:var(--sheet);margin-bottom:10px;overflow:hidden}
.tasks .taskRow.open{box-shadow:0 6px 22px #183e3910;border-color:var(--pine);margin-bottom:18px}
.tasks button.head{width:100%;text-align:left;display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:15px;border:0;padding:17px 22px;border-radius:0;font-size:16px;line-height:1.55}
.tasks .open button.head{grid-template-columns:1fr auto;gap:8px;padding:22px 26px 12px;font-size:clamp(19px,3cqi,25px);font-weight:750}
.tasks .open .line{grid-column:1/-1}
.tasks .tag{font-size:12px;letter-spacing:.03em;color:var(--pine);background:var(--mint);padding:4px 10px;border-radius:6px}
.tasks .warn{color:var(--amber);background:var(--sand)}
.tasks .hint,.tasks .arrow,.tasks .foot{color:var(--dim);font-size:13px;font-weight:500}
.tasks .arrow{font-size:18px}
.tasks .inside{padding:0 26px 23px}
.tasks .copy{white-space:pre-line;margin:0 0 14px;line-height:1.85}
.tasks .step{background:var(--pale);border-radius:12px;padding:14px 18px;margin:16px 0}
.tasks .step .copy{margin:3px 0 0}
.tasks strong,.tasks summary,.tasks a{color:var(--pine);font-size:13px;font-weight:700}
.tasks summary{cursor:pointer;padding:10px 0}
.tasks .actions{margin:4px 0 16px;border-bottom:1px solid var(--edge);padding-bottom:16px}
.tasks button.primary{background:var(--pine);color:var(--sheet);border-color:var(--pine);padding-inline:24px}
.tasks button.primary:hover{filter:brightness(1.12)}
.tasks .quiet{border-color:transparent;color:var(--dim)}
.tasks textarea{width:100%;resize:vertical;font-size:16px}
.tasks .msg:not(:empty),.tasks .emptyState{background:var(--pale);padding:16px;border-radius:12px;margin-bottom:14px}
.tasks .msg button{margin-left:10px}
.tasks .foot{margin-top:20px}
@container(max-width:640px){
.tasks .filters,.tasks input{width:100%}
.tasks .filters button{flex:1;padding:6px 1px;font-size:13px}
.tasks .filters span{margin-left:4px}
.tasks button.head,.tasks .open button.head{padding:16px;gap:8px;grid-template-columns:1fr auto}
.tasks .line{grid-column:1/-1;gap:6px}
.tasks .inside{padding:0 16px 16px}
.tasks .actions{gap:6px}
.tasks .actions button,.tasks button.primary{padding:8px 10px;flex:auto}
.tasks .step{padding:12px}
}
`);
  const groups = ['採用済み','候補','履歴'];
  const phases = {ready:'着手可',running:'作業中',expired:'期限切れ・成果確認',blocked:'保留',human:'本人の作業',new:'未判断',considering:'検討中',done:'完了',rejected:'見送り',resolved:'現況で解決'};
  const priorities = {now:'最優先',soon:'次に',explore:'探索'};
  const group = p => p.phase==='resolved' ? 2 : p.status === 'accepted' ? 0 : ['new','considering'].includes(p.status) ? 1 : 2;
  const bar = el('div','taskBar'), filters = el('div','filters'), search = el('input');
  search.type = 'search';
  search.placeholder = 'タスクを検索';
  search.setAttribute('aria-label',search.placeholder);
  const msg = el('div','msg'), list = el('div');
  msg.setAttribute('role','status');
  bar.append(filters,search);
  wrap.append(style,msg,bar,list,el('div','foot','採用すると Workspace と Dots の作業リストに入ります。公開や投稿は別の操作です。繰り返す仕事は Linear で管理します。'));
  root.replaceChildren(wrap);
  let expanded = false;
  let data, tab, opened, busy = false;
  const drafts = new Map();
  const tabs = groups.map((name,i) => {
    const b = button(name, () => {
      tab = i; opened = undefined; search.value = ''; render();
    });
    b.append(el('span')); filters.append(b); return b;
  });
  search.oninput = () => { opened = undefined; render(); };
  function render() {
    const buckets = groups.map((_,i) => data.items.filter(p => group(p) === i));
    if (tab == null) tab = data.nextId || !buckets[1].length ? 0 : 1;
    tabs.forEach((b,i) => {
      b.setAttribute('aria-pressed',String(tab === i));
      b.lastChild.textContent = buckets[i].length;
    });
    const q = search.value.trim().toLowerCase();
    const ids = data.recommendedIds;
    const ranked = tab === 1 && Array.isArray(ids);
    const picks = ranked ? ids.map(id=>buckets[1].find(p=>p.id===id)).filter(Boolean) : [];
    const other = ranked ? buckets[1].filter(p=>!ids.includes(p.id)) : [];
    const visible = ranked ? picks.concat(expanded || q ? other : []) : buckets[tab];
    const rows = visible.filter(p => !q || [p.title,p.summary,p.reason,p.nextStep,p.context,p.execution?.owner,p.id].join(' ').toLowerCase().includes(q));
    if (opened === undefined) opened = rows.find(p => p.id === data.nextId)?.id || rows[0]?.id;
    list.replaceChildren();
    if (tab === 2) list.append(el('div','hint','直近の完了・見送り・解決（最大10件）'));
    if (tab===1 && data.intake?.count) list.append(el('div','barHint','未整理の連絡 '+data.intake.count+'件。チゲが依頼を候補に整理するのを待っています。'));
    if (tab===1 && data.needsScopeReviewIds?.length) list.append(el('div','barHint','依頼と成果の粒度を確認する候補 '+data.needsScopeReviewIds.length+'件。確認後におすすめへ反映します。'));
    if (ranked && !q) {
      const strip = el('div','barHint');
      strip.style.cssText='display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin:0 0 12px';
      strip.append(el('strong','',picks.length ? 'いまのおすすめ · '+picks.length : 'いま推薦できる仕事はありません'));
      if (other.length) strip.append(button(expanded?'ほかの候補を閉じる':'ほかの候補も見る · '+other.length,()=>{
        expanded=!expanded; opened=undefined; render();
      }));
      list.append(strip);
    }
    if (!rows.length && !(ranked && !q && other.length)) {
      const empty = el('div','emptyState',q ? 'この一覧に一致するタスクはありません。' : ['採用済みの仕事はありません。','判断待ちの候補はありません。','完了・見送りの履歴はありません。'][tab]);
      if (q) empty.append(button('検索を解除',()=>tabs[tab].click()));
      else if (tab !== 1 && buckets[1].length) empty.append(button('候補を見る',()=>tabs[1].click()));
      else if (tab !== 0 && buckets[0].length) empty.append(button('採用済みを見る',()=>tabs[0].click()));
      list.append(empty);
    }
    rows.forEach(p => {
      const open = p.id === opened, ex = p.execution || {};
      const row = el('article','taskRow' + (open ? ' open' : ''));
      const head = button('',()=>{opened = open ? null : p.id; render(); list.querySelectorAll('.head')[rows.indexOf(p)].focus();},'head');
      head.setAttribute('aria-expanded',String(open));
      const line = el('span','line');
      const human = data.decisionIds?.includes(p.id) || p.category === 'todo-human' || (p.origin === '全体タスク候補の整理' && p.context?.includes('MY-48'));
      line.append(el('span','tag' + (['expired','blocked','human'].includes(p.phase) ? ' warn' : ''), p.id === data.nextId ? '次に着手' : p.phase === 'new' ? (ranked ? (ids.includes(p.id) ? (ids[0]===p.id ? 'おすすめ' : '次の候補') : '参考') : priorities[p.priority] || '候補') : phases[p.phase]));
      if (tab === 1) line.append(el('span','hint',human ? '本人の作業' : 'AIの作業'));
      if (p.focus) line.append(el('span','hint',p.focus));
      else if (open && p.context?.length) line.append(el('span','hint',p.context.slice(0,2).join(' · ')));
      if (['covered','out_of_scope','needs_context','unreviewed'].includes(p.scopeState)) line.append(el('span','hint',({covered:'他候補に含む',out_of_scope:'依頼範囲外',needs_context:'要確認',unreviewed:'粒度未確認'})[p.scopeState]));
      head.append(line,el('span','',p.title),el('span','arrow',open ? '−' : '＋'));
      row.append(head); list.append(row);
      if (!open) return;
      const body = el('div','inside');
      row.append(body);
      const field = (where,label,value) => {
        if (value) where.append(el('strong','',label),el('div','copy',value));
      };
      if (p.summary) body.append(el('div','copy',p.summary));
      const step = el('div','step');
      field(step,tab === 2 ? '作業内容' : '最初にやること',p.nextStep);
      field(step,'担当',ex.owner);
      field(step,'担当期限',ex.until && new Date(ex.until).toLocaleString('ja-JP'));
      field(step,'作業メモ',ex.note);
      if (step.childNodes.length) body.append(step);
      if (tab === 1) {
        field(body,'今やる理由',p.reason);
        if (ranked && ids.includes(p.id)) field(body,'現状の根拠',p.evidence?.find(e=>e.label==='現状')?.observation);
      }
      const more = el('details');
      more.append(el('summary','','根拠・注意点・メモ'));
      if (tab !== 1) field(more,'提案理由',p.reason);
      field(more,'未確認の点',p.uncertainty);
      for (const ev of p.evidence || []) {
        field(more,ev.label || '根拠',ev.observation);
        if (/^https?:\/\//i.test(ev.url)) {
          const a = el('a','',(ev.label || '出典') + ' ↗');
          a.href = ev.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; more.append(a);
        }
      }
      field(more,'関連項目',p.context?.join(' · '));
      if(p.scopeReview){field(more,'依頼の目的',p.scopeReview.goal);field(more,'成果の範囲',p.scopeReview.boundary);field(more,'比較した切り方',p.scopeReview.alternative);field(more,'粒度の判断理由',p.scopeReview.reason);if(p.scopeReview.parentId)field(more,'含まれる候補',p.scopeReview.parentId);for(const b of p.scopeReview.basis||[])field(more,'確認した根拠',b.observation+' · '+b.ref);}
      field(more,'タスクID',p.id);
      if(p.intakeResolution) field(more,'解決を確認した根拠',p.intakeResolution.evidence);
      const note = el('textarea');
      note.maxLength = 1800; note.placeholder = '判断理由や引き継ぎを記入'; note.setAttribute('aria-label','メモ');
      note.value = drafts.get(p.id) ?? p.feedback ?? '';
      note.oninput = () => drafts.set(p.id,note.value);
      const action = (name,status,cls) => button(name,async () => {
        if (busy) return;
        busy = true; wrap.inert = true; msg.textContent = '保存中…';
        try {
          await save({id:p.id,status,feedback:note.value,expectedRevision:p.revision});
          drafts.delete(p.id); opened = undefined;
          if (tab === 1 && status === 'accepted' && (data.items.filter(t=>group(t)===1).length === 1 || (data.recommendedIds?.length===1 && data.recommendedIds[0]===p.id))) tab = 0;
          await refresh(status === p.status ? 'メモを保存しました' : '「' + p.title + '」を' + ({accepted:'採用しました',new:'候補に戻しました',considering:'検討中にしました',rejected:'見送りました',done:'完了にしました'})[status]);
        } catch (e) { failure(e); }
        finally { busy = false; wrap.inert = false; msg.scrollIntoView({block:'nearest'}); }
      },cls);
      more.append(note,action('メモを保存',p.status));
      body.append(more);
      const actions = el('div','actions');
      if (tab === 1) {
        actions.append(action('採用する','accepted','primary'));
        if (p.status === 'new') actions.append(action('検討中にする','considering'));
        actions.append(action('見送る','rejected','quiet'));
      } else if (tab === 2) { if (p.phase!=='resolved') actions.append(action('候補に戻す','new')); }
      else if (p.phase !== 'running') actions.append(action('完了にする','done','primary'),action('候補に戻す','new'));
      if (actions.childNodes.length) body.prepend(actions);
    });
  }
  function failure(e) {
    msg.textContent = /conflict/i.test(e.message) ? '別の画面で変更されました。最新の状態を確認してください。' : e.message;
    msg.append(button('再読み込み',()=>refresh()));
  }
  async function refresh(message) {
    bar.hidden = true; list.hidden = true;
    msg.textContent = '読み込み中…';
    try {
      data = await read();
      if (onBoard) onBoard(data, (index,id) => { if(index===1 && !data.recommendedIds?.includes(id))expanded=true; tabs[index].click(); opened = id; render(); (list.querySelector('.open') || bar).scrollIntoView({block:'start'}); });
      msg.textContent = message || '';
      render(); bar.hidden = false; list.hidden = false;
      if (message && tab !== 0 && data.items.some(t=>group(t)===0)) msg.append(button('採用済みを見る',()=>{msg.replaceChildren();tabs[0].click();}));
    } catch (e) { failure(e); }
  }
  refresh();
};
