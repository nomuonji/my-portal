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
const {ROOTS,buildPurposeTree,treeText}=require('../src/components/purposeTree');
const HIERARCHY_ID='global-purpose-hierarchy';
function excludedContext(c){
  if(require('./structuralMemory').tagged(c))return true;
  return c.id===HIERARCHY_ID||c.id==='dot-chige-secretary'||(c.domains||[]).some(d=>d==='private-agent-context'||d==='chige-secretary');
}
// Hierarchy configuration owns placement only, never progress, status or evaluation.
function validateHierarchy(value){
  if(!value||value.schemaVersion!==1||!Array.isArray(value.roots)||value.roots.length!==4)throw Error('schemaVersion/roots');
  if(!Number.isInteger(value.reviewAgeDays)||value.reviewAgeDays<1||value.reviewAgeDays>365)throw Error('reviewAgeDays');
  const required=new Map([['purpose','human'],['income','human'],['life','human'],['agent','agent']]);
  const seenIds=new Set();let nodes=0;
  const str=(s,max)=>typeof s==='string'&&s.trim().length>0&&s.length<=max&&!/[\r\n]/.test(s);
  function branch(n,depth){
    if(!n||typeof n!=='object'||depth>8||++nodes>160||!str(n.title,140)||Object.keys(n).some(k=>!['title','goal','note','ids','children','dynamicPath'].includes(k)))throw Error('branch');
    for(const k of ['goal','note'])if(n[k]!==undefined&&!str(n[k],300))throw Error(k);
    if(n.dynamicPath!==undefined&&typeof n.dynamicPath!=='boolean')throw Error('dynamicPath');
    if(n.ids!==undefined){
      if(!Array.isArray(n.ids)||n.ids.length>30)throw Error('ids');
      for(const id of n.ids){if(!str(id,160)||seenIds.has(id)||id===HIERARCHY_ID||id==='dot-chige-secretary')throw Error('invalid/duplicate source id');seenIds.add(id);}
    }
    if(n.children!==undefined){if(!Array.isArray(n.children))throw Error('children');n.children.forEach(x=>branch(x,depth+1));}
  }
  for(const r of value.roots){
    if(!r||!required.has(r.id)||r.layer!==required.get(r.id)||!str(r.title,140)||!Array.isArray(r.branches)||Object.keys(r).some(k=>!['id','layer','title','branches'].includes(k)))throw Error('root');
    required.delete(r.id);r.branches.forEach(n=>branch(n,1));
  }
  return value;
}
function resolveHierarchy(contexts){
  const config=contexts.find(c=>c.id===HIERARCHY_ID&&c.status!=='archived');
  try{
    if(!config)throw Error('正本なし');
    const v=validateHierarchy(JSON.parse(config.currentState));
    return {source:'context',id:HIERARCHY_ID,revision:config.revision??null,updatedAt:date(config.updatedAt),reviewAgeDays:v.reviewAgeDays,roots:v.roots};
  }catch(e){return {source:'fallback',id:HIERARCHY_ID,revision:null,reviewAgeDays:14,roots:ROOTS,warning:'目的階層の正本を使用できないため予備定義を表示（'+String(e.message).slice(0,100)+'）'};}
}
function recordFreshness(updatedAt,generatedAt,threshold){
  const a=Date.parse(updatedAt||''),b=Date.parse(generatedAt||'');
  if(!Number.isFinite(a)||!Number.isFinite(b))return {state:'unknown',date:null,ageDays:null};
  const ageDays=Math.floor((b-a)/86400000);
  const day=new Date(a+9*3600000).toISOString().slice(0,10);
  return {state:ageDays<0?'future':ageDays>=threshold?'review':'recorded',date:day,ageDays};
}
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
  const structured=require('./improvementStore').position(c.improvement);
  if(structured)return structured;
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
    updatedAt:date(c.updatedAt),revision:c.revision??null,summary:text(c.summary,170),stateBrief:c.improvement?.mode==='active'?'':text(c.currentState,180),decisionBrief:text(c.decisions,180),...position(c)};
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
function projectOverview(contexts,dojos,{coverage={},warnings=[],generatedAt=new Date().toISOString(),requireCanonical=false}={}) {
  const hierarchy=resolveHierarchy(contexts);
  const mounts=new Map();
  for(const c of contexts.filter(c=>c.status!=='archived'&&c.improvement?.mode==='active'))for(const p of c.improvement.problems||[])for(const l of p.links||[])if(l.kind==='dojo'&&!p.parentId){if(!mounts.has(l.id))mounts.set(l.id,[]);mounts.get(l.id).push({contextId:c.id,problemId:p.id,title:p.title});}
  const rows=[...contexts.filter(c=>c.status!=='archived'&&!excludedContext(c)).map(contextRow),...dojos.filter(c=>c.status!=='closed').map(d=>({...dojoRow(d),primaryMounts:mounts.get(d.id)||[]}))].map(r=>({...r,freshness:recordFreshness(r.updatedAt,generatedAt,hierarchy.reviewAgeDays)}));
  const freshness={reviewAgeDays:hierarchy.reviewAgeDays,review:rows.filter(r=>r.freshness.state==='review').length,unknown:rows.filter(r=>['unknown','future'].includes(r.freshness.state)).length};
  // Keep missing mounts visible as a diagnostic rather than silently discarding the source.
  if(requireCanonical){
    const bindings=hierarchy.roots.flatMap(r=>r.branches.flatMap(function walk(n){return [...(n.ids||[]),...(n.children||[]).flatMap(walk)];}));
    const available=new Set(rows.map(r=>r.id));
    const missing=bindings.filter(id=>!available.has(id));
    if(hierarchy.warning)warnings=[...warnings,hierarchy.warning];
    if(missing.length&&coverage.contexts==='loaded'&&coverage.dojos==='loaded')warnings=[...warnings,'目的階層の参照先 '+missing.length+'件が未取得・対象外: '+missing.join(', ')];
    coverage={...coverage,hierarchy:hierarchy.source==='context'?'loaded':'fallback'};
  }
  rows.sort((a,b)=>Number(b.explicit)-Number(a.explicit)||Number(a.status==='paused')-Number(b.status==='paused')||String(b.updatedAt||'').localeCompare(String(a.updatedAt||''))||a.id.localeCompare(b.id));
  return {schemaVersion:1,view:'overview',generatedAt,coverage,warnings,hierarchy,freshness,
    note:'正本からの短縮投影。分類は暫定。現在地未記録・古い記録は稼働を意味しない。…は省略。詳細・終了条件は正本で確認。',
    groups:GROUPS.map(g=>({...g,items:rows.filter(r=>r.group===g.id)})),
    counts:{contexts:rows.filter(r=>r.kind==='context').length,dojos:rows.filter(r=>r.kind==='dojo').length,explicit:rows.filter(r=>r.explicit).length}};
}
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
    warnings:results.flatMap((r,i)=>r.status==='rejected'?[names[i]+' の正本を取得できませんでした']:[]),requireCanonical:true,
  });
  const result=limitPerGroup ? compactOverview(overview,limitPerGroup) : overview;
  const {roots:internalRoots,...publicHierarchy}=overview.hierarchy;
  const publicResult={...result,hierarchy:publicHierarchy};
  if(includeTree||includeTreeText){
    const projection=projectTree(overview); // always use all records, not the compact sample
    return {...publicResult,treeText:projection.treeText,...(includeTree?{purposeTree:projection.tree}:{})};
  }
  return publicResult;
}
function compactOverview(overview,limit=4) {
  return {...overview, note:overview.note+' 各領域は明示現在地と最新記録を優先。残りはContext/改善課題索引から取得。', groups:overview.groups.map(g=>({...g,total:g.items.length,items:g.items.filter((r,i)=>i<limit||r.explicit)}))};
}
async function getTree(){
  const full=await getOverview({includeTreeText:true});
  const {generatedAt,coverage,warnings,counts,hierarchy,freshness,treeText}=full;
  return {schemaVersion:1,view:'tree',generatedAt,coverage,warnings,counts,hierarchy,freshness,treeText};
}
module.exports={projectOverview,getOverview,getTree,projectTree,position,compactOverview,validateHierarchy,resolveHierarchy,recordFreshness,excludedContext};
