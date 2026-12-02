// Presentation only. No changes to the canonical projection or completion criteria.
const TITLES = {
  'alchemy-system':'半オート錬金',
  'agent-agenda':'長期課題・優先順位',
  'W1Ezf9gmcFe7nwYePmd0':'自己研鑽・改善方法',
  'ZDwVrySLVx0PjlqdyxDK':'バズ投稿',
  'viral-post-method-discovery':'バズ投稿の錬成',
  'free-consult-catchy-products':'商品発掘',
  'monetization-ideation':'マネタイズ発想',
  'humor-craft':'ユーモア',
  'short-video-direction':'動画制作',
  'youtube-scriptwriting':'長尺YouTube企画',
  'sns-account-concept-ideation':'SNSアカウント企画',
  'character-creation-studio':'キャラクター制作',
  'site-originality-studio':'サイトデザイン',
  'hypothesis-formation-analysis':'仮説形成・分析',
  'unknown-discovery-engine':'未知探索',
  'personal-discovery':'Discover',
  'privacy-first-job-discovery':'仕事探索',
  'treasure-keyword-note':'お宝キーワード',
  'seo-article-writing':'SEO品質検証',
  'shared-language-creation':'言語自作',
  'shared-language-dictionary':'共同辞典',
  'curio-editorial-workflow':'Curio',
  'curio-interest-research':'Curio・関心研究',
  'sYc4YfteomqM7QC1qGNq':'The Annotated World',
  'L1RNm9BMzjRocKF8YAHk':'Bible Shorts',
  'T90DNi0EPFTfk0PY3yXH':'Ganbaru / YouTube',
  'ugaUq3kFKfsfqchT5jZi':'司法書士',
  '3HF96V1gnhuEiIViidvo':'英検1級',
  'DwONQnyfc0R1mXrhg435':'Free Consult',
  'personal-edge-inventory':'保有エッジDB',
  'WrSHihC8S4Lq7cqHJTqU':'Agent基盤',
  'prompt-library':'プロンプト管理',
  'personal-taste-evidence-model-v2':'好みの理解',
};
const ANCHORS = {
  purpose:['shared-language-creation','sYc4YfteomqM7QC1qGNq','L1RNm9BMzjRocKF8YAHk'],
  income:['alchemy-system','DwONQnyfc0R1mXrhg435','T90DNi0EPFTfk0PY3yXH','ugaUq3kFKfsfqchT5jZi','q0ySa5XOqGvywnNtjpmU'],
  life:['curio-editorial-workflow','3HF96V1gnhuEiIViidvo','personal-taste-evidence-model-v2','tcEFEavWj6GMzniTp76k'],
  creative:['ZDwVrySLVx0PjlqdyxDK','humor-craft','short-video-direction','sns-account-concept-ideation','character-creation-studio','youtube-scriptwriting','site-originality-studio'],
  market:['free-consult-catchy-products','monetization-ideation','treasure-keyword-note','personal-discovery','unknown-discovery-engine','privacy-first-job-discovery'],
  meta:['W1Ezf9gmcFe7nwYePmd0','hypothesis-formation-analysis','agent-agenda','WrSHihC8S4Lq7cqHJTqU','personal-edge-inventory'],
};
function shortTitle(r) {
  return TITLES[r.id] || String(r.title||r.id).split(/｜| — | —| \| /)[0].trim();
}
function rankRows(group, items) {
  const anchors=ANCHORS[group.id]||[];
  return [...items].sort((a,b)=>{
    if(Boolean(a.explicit)!==Boolean(b.explicit))return Number(Boolean(b.explicit))-Number(Boolean(a.explicit));
    const i=anchors.indexOf(a.id),j=anchors.indexOf(b.id);
    return (i<0?999:i)-(j<0?999:j);
  });
}
function atlasGroups(data,{mode='all',query='',expanded={},limit=7}={}) {
  const q=query.trim().toLowerCase();
  return (data?.groups||[]).filter(g=>mode==='all'||g.layer===mode).map(g=>{
    const rows=rankRows(g,g.items.filter(r=>!q||JSON.stringify(r).toLowerCase().includes(q)||shortTitle(r).toLowerCase().includes(q)));
    const full=Boolean(expanded[g.id]||q);
    const items=full?rows:g.layer==='other'?rows.filter(r=>r.explicit):rows.filter((r,i)=>i<limit||r.explicit);
    return {...g,total:rows.length,items};
  });
}
module.exports={atlasGroups,shortTitle};
