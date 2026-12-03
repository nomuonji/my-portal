// Read-only projection over Context and Exploration Base. No new store or progress writes.
const GROUPS = [
  {id:'purpose',layer:'human',title:'人生で何をなすべきか'},
  {id:'income',layer:'human',title:'どう生活し、稼ぐか'},
  {id:'life',layer:'human',title:'どう楽しく生き、面白い人になるか'},
  {id:'creative',layer:'agent',title:'創作知性'},
  {id:'market',layer:'agent',title:'市場・収益・探索知性'},
  {id:'meta',layer:'agent',title:'自己改善・研究・実行基盤'},
  {id:'other',layer:'other',title:'その他・分類未確定'},
];
const text = (v, n) => {
  const s = typeof v === 'string' ? v.trim().replace(/\s+/g,' ') : '';
  return s.length > n ? s.slice(0,n-1)+'…' : s;
};
const date = v => typeof v === 'string' ? v : null;
function classifyContext(c) {
  const id = c.id || '';
  const s = [id,c.title,...(c.domains||[]),...(c.projectIds||[])].join(' ').toLowerCase();
  if (/agent-agenda|agent自己研鑽|agent intelligence architecture|余剰ai枠|プロンプト管理|定期タスク|output library|研究能力|保有エッジ|my portal|実行基盤|harness/.test(s)) return 'meta';
  if (/バズ投稿作成スキル道場|creative intelligence|ユーモア理解|aiの発想|創作能力|文体|発想機構|動画制作基盤|キャラクター制作|アートディレクション|songwriting/.test(s)) return 'creative';
  if (/market discovery|消費者モデル|market shorts|treasure.keyword intelligence|未発見の勝ち筋|marketing & creative cognition|idea memory/.test(s)) return 'market';
  if (/curio|personal discovery|personal taste|趣味|英検|文化研究所|知識研究機関|english notes|english antonbase|kokeniwa/.test(s)) return 'life';
  if (/言語自作|共同辞典|annotated world|bible shorts|社会芸術/.test(s)) return 'purpose';
  if (/affiliate|free consult|錬金|収益|マネタイズ|ganbaru|site.operations|seo|tweets operator|司法書士|会社運営|kaisha|note 7|切り抜き|youtube|仕事図鑑|ビジネス/.test(s)) return 'income';
  return 'other';
}
const creativeDojo = /viral-post|humor|sns-account|character|short-video|youtube|site-originality|specialist-(?:baka|creative-thinking|human-web-voice|idea-resonance|text-native)|unaimed/;
const marketDojo = /discovery|monetization|treasure|catchy|seo-article/;
function classifyDojo(c) {
  return creativeDojo.test(c.id) ? 'creative' : marketDojo.test(c.id) ? 'market' : 'meta';
}
function field(s,k) {
  const m = s.match(new RegExp('^'+k+'\\s*[=:：]\\s*(.+)$','m'));
  return m ? m[1].trim() : '';
}
// A conservative display parser: no inferred activePath. The original card stays canonical.
function position(c) {
  const s = typeof c.currentState === 'string' ? c.currentState : '';
  const path = field(s,'activePath');
  const goal = field(s,'sectionGoal');
  const exit = field(s,'exitEvidence');
  const next = field(s,'next') || c.nextActions;
  const parts = path.split('>').map(x=>x.trim()).filter(Boolean);
  const labels = [];
  let parent = '';
  const index = new Map();
  for (const line of s.split(/\r?\n/)) {
    if (/^## 現在地カード/.test(line) || /^activePath\s*=/.test(line)) break;
    const numbered = line.match(/^\s*(\d+(?:\.\d+)*)(?:\.)?\s+(.+)$/);
    const letter = line.match(/^\s*(\([a-zA-Z0-9]+\))\s+(.+)$/);
    if (numbered) { parent=numbered[1];index.set(parent,numbered[2]); }
    else if (letter && parent) index.set(parent+'.'+letter[1],letter[2]);
  }
  let last = '';
  for(const part of parts) {
    const key=part.startsWith('(')?last+'.'+part:part;
    const label=index.get(key);
    if(label) labels.push(text(label.replace(/\s*\[[^\]]*\]\s*/g,' ').replace(/←\s*(?:いまここ|イマココ).*$/,''),130));
    last=key;
  }
  // Only use an active label when the leaf resolves, never a parent as a fabricated leaf.
  const resolved = Boolean(parts.length && index.has(last));
  return {activePath:text(path,140),pathLabels:resolved&&labels.length===parts.length?labels:[],current:text(resolved?index.get(last).replace(/\s*\[[^\]]*\]\s*/g,' ').replace(/←\s*(?:いまここ|イマココ).*$/,''):goal,180),goal:text(goal||c.purpose,220),exit:text(exit,260),next:text(next,240),explicit:Boolean(path)};
}
function contextRow(c) {
  return {kind:'context',id:c.id,title:c.title,group:classifyContext(c),status:c.status||'active',
    updatedAt:date(c.updatedAt),revision:c.revision??null,summary:text(c.summary,170),stateBrief:text(c.currentState,180),decisionBrief:text(c.decisions,180),...position(c)};
}
function dojoRow(c) {
  const loop=c.loop||{};
  return {kind:'dojo',id:c.id,title:c.title,group:classifyDojo(c),status:c.status||'active',
    updatedAt:date(c.updatedAt),revision:c.revision??null,version:c.target?.versionNumber??null,
    summary:text(c.summary,170),goal:text(c.outcome?.statement,220),next:text(c.lastRun?.nextStep,240),
    current:'',activePath:'',pathLabels:[],exit:'',explicit:false,
    // Numerators and denominators are observed evaluation results, not completion scores.
    metrics:{rated:loop.rated??null,pass:loop.pass??null,recentRated:loop.recentRated??null,
      recentPassRate:loop.recentPassRate??null,currentRated:loop.currentRated??null,currentPassRate:loop.currentPassRate??null,awaiting:loop.awaiting??null},
    openRunId:c.openRunId||null};
}
function projectOverview(contexts,dojos,{coverage={},warnings=[],generatedAt=new Date().toISOString()}={}) {
  const rows=[...contexts.filter(c=>c.status!=='archived').map(contextRow),...dojos.filter(c=>c.status!=='closed').map(dojoRow)];
  rows.sort((a,b)=>Number(b.explicit)-Number(a.explicit)||Number(a.status==='paused')-Number(b.status==='paused')||String(b.updatedAt||'').localeCompare(String(a.updatedAt||''))||a.id.localeCompare(b.id));
  return {schemaVersion:1,view:'overview',generatedAt,coverage,warnings,
    note:'正本からの短縮投影。分類は暫定。現在地未記録・古い記録は稼働を意味しない。…は省略。詳細・終了条件は正本で確認。',
    groups:GROUPS.map(g=>({...g,items:rows.filter(r=>r.group===g.id)})),
    counts:{contexts:rows.filter(r=>r.kind==='context').length,dojos:rows.filter(r=>r.kind==='dojo').length,explicit:rows.filter(r=>r.explicit).length}};
}
const {buildPurposeTree,treeText}=require('../src/components/purposeTree');
function projectTree(overview){
  const tree=buildPurposeTree(overview);
  return {tree,treeText:treeText(tree,overview.generatedAt,overview)};
}
async function getOverview({limitPerGroup=null,includeTree=false,includeTreeText=false}={}) {
  const [c,d]=await Promise.allSettled([require('./contextRegistry').list(),require('./explorationBaseStore').list({})]);
  const names=['contexts','dojos'];
  const results=[c,d];
  const overview = projectOverview(c.status==='fulfilled'?c.value.items||[]:[],d.status==='fulfilled'?d.value.items||[]:[],{
    coverage:Object.fromEntries(results.map((r,i)=>[names[i],r.status==='fulfilled'?'loaded':'unavailable'])),
    warnings:results.flatMap((r,i)=>r.status==='rejected'?[names[i]+' の正本を取得できませんでした']:[]),
  });
  const result=limitPerGroup ? compactOverview(overview,limitPerGroup) : overview;
  if(includeTree||includeTreeText){
    const projection=projectTree(overview); // always use all records, not the compact sample
    return {...result,treeText:projection.treeText,...(includeTree?{purposeTree:projection.tree}:{})};
  }
  return result;
}
function compactOverview(overview,limit=4) {
  return {...overview, note:overview.note+' 各領域は明示現在地と最新記録を優先。残りはContext/道場索引から取得。', groups:overview.groups.map(g=>({...g,total:g.items.length,items:g.items.filter((r,i)=>i<limit||r.explicit)}))};
}
async function getTree(){
  const full=await getOverview({includeTreeText:true});
  const {generatedAt,coverage,warnings,counts,treeText}=full;
  return {schemaVersion:1,view:'tree',generatedAt,coverage,warnings,counts,treeText};
}
module.exports={projectOverview,getOverview,getTree,projectTree,position,compactOverview};
