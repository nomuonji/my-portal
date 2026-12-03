// Migration/availability fallback only. The live hierarchy is read from the dedicated Context.
// Current-position text comes exclusively from the corresponding source records.
const ROOTS=[
  {id:'purpose',layer:'human',title:'Ⅰ. 人生で何をなすべきか',branches:[
    {title:'社会芸術・思想の実践',children:[{title:'具体的な活動への転換',note:'探索テーマ・現在地未記録'}]},
    {title:'言語自作・界隈形成',goal:'命名センス・認識語彙の獲得',ids:['shared-language-creation','shared-language-dictionary']},
    {title:'The Annotated World',goal:'高品質な英語・思想教材の継続制作',ids:['sYc4YfteomqM7QC1qGNq']},
    {title:'聖書・英語学習',ids:['L1RNm9BMzjRocKF8YAHk']},
  ]},
  {id:'income',layer:'human',title:'Ⅱ. どう生活し、稼ぐか',branches:[
    {title:'半オート錬金',ids:['alchemy-system'],dynamicPath:true,children:[{title:'その他の利確経路',ids:['j1avs3oRotfqOehIEmVl','privacy-first-job-discovery']}]},
    {title:'SNS・YouTube事業',goal:'市場で通用する企画・作品の獲得',ids:['T90DNi0EPFTfk0PY3yXH','q0ySa5XOqGvywnNtjpmU']},
    {title:'既存サイト事業・SEO',children:[{title:'Free Consult',ids:['DwONQnyfc0R1mXrhg435','O5EZCpgamGBwFSCWGJ9f']},{title:'SEO品質・検索流入',ids:['seo-article-writing','seo-source-ownership','seo-competitive-case-corpus']}]},
    {title:'司法書士資格の取得',ids:['ugaUq3kFKfsfqchT5jZi']},
  ]},
  {id:'life',layer:'human',title:'Ⅲ. どう楽しく生き、面白い人になるか',branches:[
    {title:'未知の文化・思想・趣味との出会い',children:[
      {title:'Curio',goal:'本人の関心に刺さるコンテンツの発掘',ids:['curio-editorial-workflow','curio-interest-research']},
      {title:'未知探索',ids:['unknown-discovery-engine','personal-discovery']},
    ]},
    {title:'ユーモア・表現・創作',children:[{title:'独自のセンスの獲得',note:'能力錬成は横断支援へ'}]},
    {title:'英語・知識・経験の拡張',ids:['3HF96V1gnhuEiIViidvo','personal-taste-evidence-model-v2']},
  ]},
  {id:'agent',layer:'agent',title:'横断支援基盤：エージェントの能力獲得',branches:[
    {title:'創作能力',children:[
      {title:'バズ投稿の品質向上',ids:['ZDwVrySLVx0PjlqdyxDK','viral-post-method-discovery'],dynamicPath:true},
      {title:'ユーモア',ids:['humor-craft']},
      {title:'SNS企画',ids:['sns-account-concept-ideation']},
      {title:'キャラクター制作',ids:['character-creation-studio']},
      {title:'動画制作',ids:['short-video-direction']},
      {title:'長尺YouTube企画',ids:['youtube-scriptwriting']},
      {title:'サイトデザイン',ids:['site-originality-studio']},
      {title:'個別Skill・発想能力',children:[{title:'文体',ids:['specialist-human-web-voice']},{title:'発想',ids:['specialist-creative-thinking']},{title:'大衆文化',ids:['specialist-baka-culture-content-engine']},{title:'共感・反応の識別',ids:['specialist-idea-resonance-lab']},{title:'SNS文章化',ids:['specialist-text-native-social-copywriting']},{title:'狙わない発想',ids:['unaimed-ideation']}]},
    ]},
    {title:'市場理解・収益能力',children:[
      {title:'商品発掘',goal:'バズる × 売れる商材の発見',ids:['free-consult-catchy-products']},
      {title:'マネタイズ発想',ids:['monetization-ideation']},
      {title:'お宝キーワード',ids:['treasure-keyword-note']},
      {title:'市場探索Skill',ids:['specialist-creative-market-discovery']},
    ]},
    {title:'自律実行・自己改善能力',children:[
      {title:'自己研鑽',goal:'改善効果の実証・自律実行の改善',ids:['W1Ezf9gmcFe7nwYePmd0']},
      {title:'仮説形成・分析',ids:['hypothesis-formation-analysis']},
    ]},
    {title:'My Portal・各種実行基盤',ids:['agent-agenda','personal-edge-inventory']},
  ]},
];
const clean=(v,n=60)=>{const s=String(v||'').replace(/\s+/g,' ').trim();return s.length>n?s.slice(0,n-1)+'…':s;};
const ref=r=>r.kind+':'+r.id;
function currentChain(r,fullPath){
  const labels=r.pathLabels||[];
  // Only a configured mount may omit the two ancestor nodes already represented
  // by the atlas. Otherwise keep the entire source path, including new branches.
  const unresolved=Boolean(r.activePath&&!labels.length);
  const path=labels.length?(fullPath&&labels.length>2?labels.slice(2):labels):[unresolved?r.activePath:r.current||r.activePath||'現在地のラベルなし'];
  let nodes=[];
  for(let i=path.length-1;i>=0;i--){
    nodes=[{title:clean(path[i],90),current:i===path.length-1,record:r,note:unresolved?'経路ラベル未解決':undefined,children:nodes}];
  }
  return nodes;
}
// A next-step record is not a formal activePath. Label its basis, never promote it
// to a verified running state. Keep the whole canonical text in the detail view.
function taskTitle(value) {
  const s=String(value||'').trim().replace(/^(?:【[^】]+】\s*|(?:\d+[.)、]|[（(][a-zA-Z0-9]+[）)])\s*)/,'');
  const parts=s.split(/[\r\n。]/).map(v=>v.trim()).filter(Boolean);
  const first=parts.find(v=>! /^(?:チャット指示時のみ|定期実行なし|追加定期化なし|構造コード実装済み・候補CI合格|新研究\s|【復元アンカー】)/.test(v))||parts[0]||s;
  return clean(first,55);
}
function recordedPosition(r) {
  if(!r)return {title:'現在地の記録なし',note:'要確認',children:[]};
  if(r.status==='paused')return {title:taskTitle(r.next)||'保留中',record:r,note:'保留・最終記録',children:[]};
  if(r.explicit)return currentChain(r,false)[0];
  if(r.next)return {title:taskTitle(r.next),record:r,current:true,basis:'次の課題',children:[]};
  if(r.kind==='dojo')return {title:taskTitle(r.goal)||'研究課題の記録なし',record:r,note:'実証課題・進捗未記録',children:[]};
  if(r.stateBrief&&!r.stateBrief.startsWith('{')&&!r.stateBrief.startsWith('['))return {title:taskTitle(r.stateBrief),record:r,note:'最終記録・現在地要確認',children:[]};
  return {title:'現在地の記録なし',record:r,note:'要確認',children:[]};
}
function shortRecordTitle(r){
  return clean(String(r.title||r.id).split(/｜| — /)[0],36);
}
function buildPurposeTree(data){
  const all=(data?.groups||[]).flatMap(g=>g.items||[]);
  const byId=new Map(all.map(r=>[r.id,r]));
  const used=new Set();
  const shown=new Set();
  function node(spec){
    const records=(spec.ids||[]).map(id=>byId.get(id)).filter(Boolean);
    records.forEach(r=>used.add(ref(r)));
    const children=(spec.children||[]).map(node);
    const explicit=records.filter(r=>r.explicit&&r.status!=='paused');
    const main=records[0];
    // Prefer the actual current path over a less recent run of the same activity.
    if(explicit.length) {
      const paths=explicit.flatMap(r=>{shown.add(ref(r));return currentChain(r,spec.dynamicPath);});
      children.unshift(...paths);
    } else if(main) {
      const p=recordedPosition(main);shown.add(ref(main));
      children.push(...(spec.goal?[{title:spec.goal,record:main,children:[p]}]:[p]));
    } else if(spec.goal) {
      children.push({title:spec.goal,children:[recordedPosition(null)]});
    } else if(!children.length&&!spec.note) {
      children.push(recordedPosition(null));
    }
    // Keep each distinct dojo's current/next question visible even when grouped
    // with a Context. A context-only duplicate stays accessible as a related record.
    for(const r of records.slice(1).filter(r=>!r.explicit&&r.kind==='dojo')){
      const sameActivity=r.primaryMounts?.some(m=>explicit.some(c=>c.id===m.contextId));
      // Keep the canonical evaluation record accessible, but do not assert a second current position for the same activity.
      children.push(sameActivity?{title:'実験・評価・承認版',record:r,children:[]}:{title:shortRecordTitle(r),record:r,children:[recordedPosition(r)]});shown.add(ref(r));
    }
    return {title:spec.title,record:main,related:records.slice(1),note:spec.note,children};
  }
  const roots=(data?.hierarchy?.roots||ROOTS).map(r=>({...r,children:r.branches.map(node)}));
  for(const r of all.filter(r=>!used.has(ref(r))&&(r.explicit||r.kind==='dojo'))){
    const root=roots.find(x=>x.id===r.group)||roots.find(x=>x.id==='agent');
    root.children.push({title:shortRecordTitle(r),record:r,children:[recordedPosition(r)]});
    used.add(ref(r));shown.add(ref(r));
  }
  const other=all.filter(r=>!used.has(ref(r)));
  // Supplementary Contexts include stale and reference-only records. Preserve all
  // their next steps without crowding the primary activity tree.
  const supplemental=all.filter(r=>!shown.has(ref(r)));
  const additional=(data?.groups||[]).map(g=>({id:g.id,title:g.title,layer:g.layer,children:supplemental.filter(r=>r.group===g.id).map(r=>({title:clean(r.title,70),record:r,children:[recordedPosition(r)]}))})).filter(g=>g.children.length);
  return {roots,other,additional,covered:shown.size,supplementalCount:supplemental.length};
}
function dojoCaption(r){
  if(r?.kind!=='dojo')return '';
  const m=r.metrics||{};
  return 'v'+(r.version??'不明')+' / 本人合格 '+(m.rated>0&&m.pass!=null?m.pass+'/'+m.rated:'未評価')+' / 直近 '+(m.recentRated>0&&m.recentPassRate!=null?Math.round(m.recentPassRate*100)+'%（'+m.recentRated+'件）':'未評価');
}
function recordFreshnessCaption(r){
  const f=r?.freshness;
  if(!f)return '';
  if(f.state==='unknown')return '記録日不明・要照合';
  if(f.state==='future')return '記録日が取得時点より未来・要照合';
  return '記録 '+f.date+(f.state==='review'?'・'+f.ageDays+'日経過・要照合':'');
}
function treeText(tree,generatedAt,meta={}){
  const lines=['# 全体イマココ',String(generatedAt||''),...(meta.counts?['Context '+meta.counts.contexts+'件・研究 '+meta.counts.dojos+'件／明示現在地 '+meta.counts.explicit+'件']:[]),'矢印マーカーは記録上の現在地。次の課題・保留・未記録は実行中を意味しない。',...(meta.hierarchy?['目的階層: '+(meta.hierarchy.source==='context'?'正本 rev.'+meta.hierarchy.revision:'予備定義（正本要確認）')]:[]),...(meta.freshness?['記録鮮度: '+meta.freshness.reviewAgeDays+'日以上 '+meta.freshness.review+'件／日付不明・異常 '+meta.freshness.unknown+'件（更新日は実行・検証日時ではない）','実行中・停止・完了の確認は担当正本／control_plane_overview。']:[]),...(meta.warnings||[]).map(w=>'警告: '+w)];
  const seenDojos=new Set();
  function walk(children,prefix){
    children.forEach((n,i)=>{
      const last=i===children.length-1;
      const dojo=n.record?.kind==='dojo'&&!seenDojos.has(n.record.id)?dojoCaption(n.record):'';
      if(dojo)seenDojos.add(n.record.id);
      const freshness=!(n.children||[]).length?recordFreshnessCaption(n.record):'';
      lines.push(prefix+(last?'└─ ':'├─ ')+n.title+(n.current?' ← イマココ'+(n.basis?'（'+n.basis+'）':''):'')+(n.note?' — '+n.note:'')+(dojo?' ['+dojo+']':'')+(freshness?' ['+freshness+']':''));
      walk(n.children||[],prefix+(last?'   ':'│  '));
    });
  }
  [...tree.roots,...(tree.additional||[])].forEach(r=>{lines.push('',r.title);walk(r.children,'');});
  return lines.join('\n');
}
export {ROOTS,buildPurposeTree,treeText,recordedPosition,dojoCaption,recordFreshnessCaption};
