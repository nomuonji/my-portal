// Curated purpose hierarchy. The labels describe durable goals, not live progress.
// Current-position text comes exclusively from the canonical projection.
const ROOTS=[
  {id:'purpose',layer:'human',title:'Ⅰ. 人生で何をなすべきか',branches:[
    {title:'社会芸術・思想の実践',children:[{title:'具体的な活動への転換',note:'探索テーマ・現在地未記録'}]},
    {title:'言語自作・界隈形成',goal:'命名センス・認識語彙の獲得',ids:['shared-language-creation','shared-language-dictionary']},
    {title:'The Annotated World',goal:'高品質な英語・思想教材の継続制作',ids:['sYc4YfteomqM7QC1qGNq']},
  ]},
  {id:'income',layer:'human',title:'Ⅱ. どう生活し、稼ぐか',branches:[
    {title:'半オート錬金',ids:['alchemy-system'],dynamicPath:true},
    {title:'SNS・YouTube事業',goal:'市場で通用する企画・作品の獲得',ids:['T90DNi0EPFTfk0PY3yXH','q0ySa5XOqGvywnNtjpmU']},
    {title:'既存サイト事業・SEO',ids:['DwONQnyfc0R1mXrhg435','seo-source-ownership']},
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
      {title:'SNS企画・キャラクター',ids:['sns-account-concept-ideation','character-creation-studio']},
      {title:'動画制作・企画',ids:['short-video-direction','youtube-scriptwriting']},
      {title:'サイトデザイン',ids:['site-originality-studio']},
    ]},
    {title:'市場理解・収益能力',children:[
      {title:'商品発掘',goal:'バズる × 売れる商材の発見',ids:['free-consult-catchy-products']},
      {title:'マネタイズ発想',ids:['monetization-ideation']},
      {title:'お宝キーワード',ids:['treasure-keyword-note']},
    ]},
    {title:'自律実行・自己改善能力',children:[
      {title:'自己研鑽',goal:'改善効果の実証・自律実行の改善',ids:['W1Ezf9gmcFe7nwYePmd0']},
      {title:'仮説形成・分析',ids:['hypothesis-formation-analysis']},
    ]},
    {title:'My Portal・各種実行基盤',ids:['WrSHihC8S4Lq7cqHJTqU','agent-agenda','personal-edge-inventory']},
  ]},
];
const clean=(v,n=60)=>{const s=String(v||'').replace(/\s+/g,' ').trim();return s.length>n?s.slice(0,n-1)+'…':s;};
const ref=r=>r.kind+':'+r.id;
function currentChain(r,fullPath){
  const labels=r.pathLabels||[];
  // The first two nodes are represented by the atlas root and primary branch.
  // Show the real descendants, not a separately maintained progress summary.
  const path=fullPath&&labels.length>2?labels.slice(2):[r.current||r.activePath];
  let nodes=[];
  for(let i=path.length-1;i>=0;i--){
    nodes=[{title:clean(path[i],90),current:i===path.length-1,record:r,children:nodes}];
  }
  return nodes;
}
function buildPurposeTree(data){
  const all=(data?.groups||[]).flatMap(g=>g.items||[]);
  const byId=new Map(all.map(r=>[r.id,r]));
  const used=new Set();
  function node(spec){
    const records=(spec.ids||[]).map(id=>byId.get(id)).filter(Boolean);
    records.forEach(r=>used.add(ref(r)));
    const children=(spec.children||[]).map(node);
    for(const r of records){
      if(r.explicit)children.push(...currentChain(r,spec.dynamicPath));
    }
    // Secondary records stay reachable in the record details, but are not a second activity branch.
    const main=records[0];
    if(spec.goal&&!records.some(r=>r.explicit))children.push({title:spec.goal,record:main,note:'目標',children:[]});
    return {title:spec.title,record:main,related:records.slice(1),note:spec.note||(!main&&!children.length?'記録未取得':undefined),children};
  }
  const roots=ROOTS.map(r=>({...r,children:r.branches.map(node)}));
  // Any new explicitly recorded position must appear even if not in the curated taxonomy.
  for(const r of all.filter(r=>r.explicit&&!used.has(ref(r)))){
    const root=roots.find(x=>x.id===r.group)||roots[3];
    root.children.push({title:clean(r.title,70),record:r,children:currentChain(r,false)});
    used.add(ref(r));
  }
  const other=all.filter(r=>!used.has(ref(r)));
  return {roots,other};
}
function treeText(tree,generatedAt){
  const lines=['# 全体イマココ',String(generatedAt||'')];
  function walk(children,prefix){
    children.forEach((n,i)=>{
      const last=i===children.length-1;
      lines.push(prefix+(last?'└ ':'├ ')+n.title+(n.current?' ← イマココ':n.note?' — '+n.note:''));
      walk(n.children||[],prefix+(last?'　 ':'│ '));
    });
  }
  tree.roots.forEach(r=>{lines.push('',r.title);walk(r.children,'');});
  return lines.join('\n');
}
module.exports={buildPurposeTree,treeText};
