/* Portal-wide information directory: independent of Spaces and Agent HQ.
 * A single mutable routing record plus live, read-only indexes of existing
 * Projects, Spaces and Methods. No scheduled Manager/Worker is changed.
 */
const { getDocumentDb, FieldValue } = require('./documentDb');
const chatContext = require('./chatContextRegistry');
const skillPacks = require('./skillPackRegistry');
const contexts = require('./contextRegistry');
const { applyTextEdits } = require('./textEdits');
const { DEFAULT_GUIDE, validateGuide } = require('./worldHomeGuide');

const DB_ID = process.env.AGENT_IDEAS_DATABASE_ID || '(default)';
const COLLECTION = 'portalContextAtlas';
const DOC_ID = 'home';
const ROUTES = Object.freeze([
  { id:'self-model', title:'自己モデル', description:'本人の方向性・価値観の変遷・多次元軸・葛藤・ロールモデル・未知を根拠付きで管理し、具体的活動の探索に活かす。', keywords:['自己モデル','人生','方向性','ロールモデル','葛藤','活動探索'], projectId:'my-portal', primary:'My Portal Self Model', tools:['self_model_get','self_model_observe','self_model_revise','self_model_exploration_plan'], spaceIds:[], url:'/self-model', boundary:'本人向けの関連する依頼でのみ既存のMy Portal認証済みMCPから参照。未観測を推定で確定せず、機微情報を外部検索・公開・第三者への働きかけに用いない。既存Contextは索引、Tasteは嗜好評価の正本。' },
  { id: 'prompt-library', title: 'プロンプト管理', description: '改善・制作・調査など再利用する指示文の正本。現行版と履歴を管理。', keywords: ['プロンプト','改善プロンプト','prompt','テンプレート'], projectId: 'my-portal', primary: 'My Portal prompts / prompt_versions', tools: ['prompt_list','prompt_get','prompt_create','prompt_update','prompt_version_create'], spaceIds: [], url: '/prompts', boundary: 'アウトプットDB・Skill・Method・定期ジョブとは独立。本人の具体的な依頼時のみ登録・改訂。保存は実行を意味しない。' },
  {
    id: 'meta-strategy', title: '興味・暮らし・全活動の提案ストック',
    description: '仕事の進捗だけではなく、趣味・文化・新しい興味・余暇や暮らしのヒント、遠い分野への発見を含む提案を蓄積・評価する。',
    keywords: ['次に何をする','メタ戦略','全チャット','提案ストック','全活動','興味','趣味','暮らし','好奇心','Chief of Staff'],
    projectId: 'my-portal', primary: 'My Portal Meta Strategy Ledger',
    tools: ['My Portal meta_proposal_list/create/feedback', 'My Portal Contexts'],
    spaceIds: [], url: '/meta',
    boundary: 'Agent HQのManager/Worker実行キュー、Keywordsの市場アイデア、人間のThinking Spacesとは独立。全チャットを直接読めると仮定せず、利用可能な履歴・記憶・Contexts・正本の範囲を明記。提案保存は実行権限や公開承認ではない。',
  },
  {
    id: 'site-seo', title: 'サイトSEO・インデックス', keywords: ['SEO', 'インデックス', 'GSC', 'GA4', '検索流入', 'サイト改善'],
    description: '運用中サイトの計測、SEO施策、ポートフォリオ方針、公開確認。',
    projectId: 'site-operations', primary: 'Sites Operator',
    tools: ['Sites Operator', 'GitHub'], spaceIds: ['ccRZUrFLFtXPj2CoxJBF'],
    boundary: 'サイトの実測と自動SEO運用はSites Operatorが正本。My PortalにSEO Managerを復活させない。',
  },
  {
    id: 'keywords', title: '検索需要・市場調査', keywords: ['キーワード', 'SERP', '市場探索', 'ショート動画', '検索需要'],
    description: 'キーワード需要、SERP、動画の市場観測、情報源ウォッチ。',
    projectId: 'site-operations', primary: 'Keywords Operator',
    tools: ['Keywords Operator'], spaceIds: ['dCl9tY6FgwkmMsamDUah'],
    boundary: 'SEO情報源のウォッチは研究知見の採用判断とは別。',
  },
  {
    id: 'seo-research', title: 'SEO研究・過去の判断', keywords: ['SEO知見', '検索アルゴリズム', 'SEO研究', '過去のSEO判断'],
    description: 'チャットで議論したSEOの研究・採否理由・合意した境界。',
    projectId: 'site-operations', primary: 'Keywords Operator',
    tools: ['Keywords Operator','My Portal'], spaceIds: [],
    boundary: '外部SEO知見の正本はKeywords Operator。サイト実測と運用はSites Operator。My Portalの旧資料は現行正本にせず、定期運用へ自動注入しない。',
  },
  {
    id: 'website-editorial', title: 'サイト編集・デザイン', keywords: ['UI', 'UX', 'ブランド', 'サイトデザイン', '文章', '記事執筆'],
    description: '個別サイトの世界観、記事、UI・UX。実装と公開状態は各GitHubリポジトリ。',
    projectId: 'site-operations', primary: '対象GitHubリポジトリ',
    tools: ['GitHub', 'Sites Operator', 'My Portal'], spaceIds: ['QUZEAo2LJ7c4XhaMGBj2'],
    boundary: '編集判断と実装先を混同しない。対象サイト固有の規約を優先。',
  },
  {
    id: 'creative', title: 'Creative Intelligence', keywords: ['大喜利', 'ラジ父', '村上RADIO', '創作', '発想', 'キャラクター'],
    description: '発想レンズはMy Portalのチャット用Skill DB、キャラクター設定は専用DB。画像の実体はImageKitの接続先を確認。',
    projectId: 'my-portal', primary: 'My Portal',
    tools: ['My Portal'], spaceIds: ['dCl9tY6FgwkmMsamDUah'],
    boundary: 'ラジ父と大喜利は同じレンズ。チャット用Skill本文はMy PortalのchatSkillsが正本。',
  },
  {
    id: 'skills', title: 'チャット用Skillの所在地', keywords: ['Skill', 'スキル', 'Method', 'SKILL.md', 'ChatGPTスキル'],
    description: 'チャット用Skill本文と更新履歴はMy Portal DBに保存。Manager/Worker MethodはAgent HQ内で扱う。',
    projectId: 'my-portal', primary: 'My Portal chatSkills DB',
    tools: ['My Portal'], spaceIds: [],
    boundary: 'チャット用Skillの正本はMy Portal DB（chatSkills）。GitHubは任意のエクスポート先。Manager/Worker MethodをSkillとして使わない。',
  },
  {
    id: 'sns', title: 'SNS投稿・運用', keywords: ['Threads', 'X投稿', '下書き', 'SNS', '自動投稿'],
    description: 'SNS投稿、人格、在庫、配信実績。',
    projectId: 'tweets', primary: 'Tweets Operator',
    tools: ['Tweets Operator'], spaceIds: [],
    boundary: 'A8の提携/承認状況はAffiliate Operatorが正本。Free Consultは表示フロント。Tweets側に承認の正本を複製しない。',
  },
  {
    id: 'affiliate', title: 'Affiliate Operator｜商品カタログ・販売ページ・A8案件', keywords: ['A8', '承認', 'アフィリエイト', 'Free Consult', '案件','Affiliate Operator'],
    description: '案件・研究証拠・承認カタログ・商品・販売ページの正本はAffiliate Operator。Free Consultは表示フロント。',
    projectId: 'affiliate-approval-hub', primary: 'Affiliate Operator',
    tools: ['Affiliate Operator','GitHub'], spaceIds: [],
    boundary: '研究候補と提携・掲載承認は別。Free ConsultをSEO成長サイトと混同しない。SNS配信はTweets Operator。',
  },
  {
    id: 'learning', title: '司法書士・学習ノート', keywords: ['司法書士', 'Learning OS', '法律', 'Living Note', '学習'],
    description: '学習アプリとノートはLearning OS、法令知識研究はKnowledge Institute。',
    projectId: 'learning-os', primary: 'Learning OS',
    tools: ['Learning OS', 'My Portal', 'GitHub'], spaceIds: ['YDdXPTFVRe1lSmb9GwgF'],
    boundary: '学習者のデータと公開知識研究を分離する。',
  },
  {
    id: 'culture', title: 'Culture Institute', keywords: ['Culture', 'ネット文化', 'Xトレンド', 'Groq', '文化研究'],
    description: 'trend-blogとMy Portalの文化研究。独立した公開系統が共存。',
    projectId: 'culture-institute', primary: 'trend-blog / My Portal',
    tools: ['GitHub', 'My Portal'], spaceIds: ['A0GZ73VhZjmw58m5vlWM'],
    boundary: 'Groq速報 /articles/、研究 /research/、My Portal CMS /features/は別。',
  },
  {
    id: 'publishing', title: 'Public CMS・公開記事', keywords: ['Public CMS', 'CMS', '公開', 'feature', 'Living Page'],
    description: 'My Portalの公開CMSと、各サイトの表示用フロントエンド。',
    projectId: 'my-portal', primary: 'My Portal Public CMS',
    tools: ['My Portal', 'GitHub'], spaceIds: ['9uNcHjZYDLIWGt4JOrcs'],
    boundary: 'CMS保存とGitHub本番反映は別の証拠で検証する。',
  },
  {
    id: 'video', title: 'YouTube・動画制作', keywords: ['YouTube', '動画', '切り抜き', 'Animation Factory'],
    description: '動画の各制作系統。対象選定・在庫・配信をパイプラインごとに確認。',
    projectId: 'video', primary: '各GitHubリポジトリ',
    tools: ['GitHub'], spaceIds: ['youtube-content-methodology'],
    boundary: '動画ワークストリーム間の公開・著作権・稼働状況を混同しない。',
  },
  {
    id: 'agent-hq', title: 'Agent HQ・組織管理', keywords: ['Agent HQ', 'Manager', 'Worker', 'Work Item', '自動化'],
    description: 'My Portal育成組織のManager/Workerと実行キュー。',
    projectId: 'my-portal', primary: 'My Portal Agent HQ',
    tools: ['My Portal'], spaceIds: [],
    boundary: '独立したSite SEO運用はHQの制御対象ではない。',
  },
  {
    id: 'english-notes', title: 'English Notesの収益化', keywords: ['English Notes', 'english.antonbase.com', '英語サイト収益'],
    description: 'English Notesの公開英語学習サイト・独自の編集方針・商品と購入導線。',
    projectId: 'english-notes', primary: 'nomuonji/learning-os（公開英語部門）',
    tools: ['GitHub','My Portal'], spaceIds: [], url: 'https://english.antonbase.com/',
    boundary: '公開英語部門に限る。実装はLearning OSの既存ホスト・repoを使用し、private/司法書士側に変更を波及させない。別運用のThreads/A8/Tweets収益事業へ転換しない。',
  },
]);

const safeText = (value, max = 2000) => String(value ?? '').trim().slice(0, max);
const safeArray = (items, max = 30) => Array.isArray(items) ? items.slice(0, max).map(x => safeText(x, 200)).filter(Boolean) : [];
const db = () => getDocumentDb(DB_ID);
// Route identities locate canonical systems, not human Project folders.
// Built-in/preserved known routes have explicit entity pointers; unknown custom routes require an explicit mapping.
const ROUTE_ENTITY_REFS=Object.freeze({"self-model":["system:my-portal"],"prompt-library":["system:my-portal"],"meta-strategy":["system:my-portal"],"site-seo":["operator:sites"],"keywords":["operator:keywords"],"seo-research":["operator:keywords"],"website-editorial":["operator:sites"],"creative":["tool:my-portal-creative-intelligence"],"skills":["system:my-portal"],"sns":["operator:tweets"],"affiliate":["operator:affiliate"],"learning":["system:learning-os"],"culture":["organization:culture-institute"],"publishing":["system:my-portal"],"video":["channel:youtube","capability:animation-factory","system:animated-english","brand:annotated-world","system:kirinuki-generator"],"agent-hq":["system:my-portal"],"english-notes":["brand:english-notes"],"alchemy":["activity:alchemy"]});
function routeEntityView(route){const scopeRefs=route.scopeRefs||ROUTE_ENTITY_REFS[route.id]||[];const {projectId,...rest}=route;return {...rest,...(projectId?{historicalProjectIds:[projectId]}:{}),scopeRefs,scopeSource:route.scopeRefs?'explicit':ROUTE_ENTITY_REFS[route.id]?'known_route':'unmapped'};}
function cleanRoute(route) {
  if (!route || typeof route !== 'object' || Array.isArray(route)) throw new Error('route must be an object');
  const id = safeText(route.id, 100);
  if (!/^[a-z][a-z0-9-]*$/.test(id)) throw new Error('route.id must be kebab-case');
  const title = safeText(route.title, 140);
  if (!title) throw new Error('route.title required');
  return {
    id, title, description: safeText(route.description, 750),
    keywords: safeArray(route.keywords, 25),
    primary: safeText(route.primary, 150),
    projectId: safeText(route.projectId, 160) || null,
    ...(route.scopeRefs!==undefined?{scopeRefs:safeArray(route.scopeRefs,30)}:{}),
    tools: safeArray(route.tools, 20),
    spaceIds: safeArray(route.spaceIds, 20),
    boundary: safeText(route.boundary, 1000),
    url: safeText(route.url, 500) || null,
  };
}
function summarizeProject(p) {
  return {
    id: p.id, name: safeText(p.name || p.title, 230), status: safeText(p.status, 40) || 'unknown',
    description: safeText(p.description, 1300),
    tags: safeArray(p.tags, 25), siteUrl: safeText(p.siteUrl, 500) || null,
    repositories: (p.repositories || []).slice(0, 45).map(r => ({ fullName: safeText(r.fullName, 180), url: safeText(r.url, 500), role: safeText(r.role, 250) })),
    mcpTools: (p.mcpTools || []).slice(0, 30).map(t => ({ name: safeText(t.name, 100), purpose: safeText(t.purpose, 250) })),
    spaceIds: safeArray(p.spaceIds, 30),
  };
}
function summarizeSpace(p) {
  return {
    id: p.id, title: safeText(p.title, 220), status: safeText(p.status, 40),
    summary: safeText(p.summary, 600), tags: safeArray(p.tags, 20),
    themeOwner: safeText(p.themeOwner, 30),
  };
}
function summarizeMethod(p) {
  return {
    id: p.id, title: safeText(p.title, 220), status: safeText(p.status, 40),
    summary: safeText(p.summary, 600), spaceId: safeText(p.spaceId, 160) || null,
    currentVersionNumber: Number(p.currentVersionNumber) || null,
    tags: safeArray(p.tags, 22),
  };
}
function summarizeExplorationBase(p) {
  // The loop summary is cached on the base when a trial is rated or a run ends; until then, derive it from
  // the haul evaluations already on the base so World Home never shows an empty pass rate.
  let loop = p.loop;
  if (!loop) {
    try { const { loopView, loopSummary } = require('./explorationLoop'); loop = loopSummary(loopView({ trials: [], feedbackLog: p.feedbackLog, base: p })); } catch { loop = null; }
  }
  return {
    id: p.id, title: safeText(p.title, 220), status: safeText(p.status, 40),
    summary: safeText(p.summary, 400), projectIds: safeArray(p.projectIds, 20),
    methodVersion: safeText(p.method?.version, 60) || null,
    trains: ['chat_skill', 'skill_pack', 'intelligence_pack'].includes(p.method?.bodyRef?.kind) && p.method.bodyRef.versionNumber
      ? { kind: p.method.bodyRef.kind, id: safeText(p.method.bodyRef.location, 90), releasedVersion: Number(p.method.bodyRef.versionNumber) } : null,
    // A 道場 is measured by the pass rate of what its released version produces; there is no count target.
    passRate: loop?.passRate ?? null, rated: Number(loop?.rated) || 0,
    currentVersionPassRate: loop?.currentPassRate ?? null, currentVersionRated: Number(loop?.currentRated) || 0,
    awaitingRating: Number(loop?.awaiting) || 0,
    stalledRuns: Number(p.stalledRuns) || 0,
  };
}
function summarizeSubmarine(p) {
  return {
    id: p.id, hull: safeText(p.hull, 20) || undefined, name: safeText(p.name, 120), status: safeText(p.status, 40),
    mission: safeText(p.mission?.statement, 300), projectIds: safeArray(p.projectIds, 20),
    gear: (Array.isArray(p.loadout) ? p.loadout : []).slice(0, 8).map((g) => safeText(g.kind, 30) + ':' + safeText(g.id, 90) + (g.dojoId ? '@' + safeText(g.dojoId, 80) : '')),
    routineJobIds: safeArray(p.routineJobIds, 10),
    targetMin: Number(p.mission?.target?.min) || null,
    confirmedCount: Number(p.progress?.confirmedCount) || 0,
    stalledSorties: Number(p.stalledSorties) || 0,
  };
}
async function listCollection(name) {
  const snapshot = await db().collection(name).limit(250).get();
  return snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
}
function dateValue(value) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  if (typeof value === 'string') return value;
  return null;
}
async function ensureAgentGuide() {
  const ref=db().collection(COLLECTION).doc(DOC_ID);
  const before=await ref.get();
  if(before.exists && before.data()?.agentGuide?.instructions)return before;
  // One-time seed: idempotent and never overwrites subsequent UI edits.
  await db().runTransaction(async tx=>{
    const snap=await tx.get(ref);
    if(snap.exists && snap.data()?.agentGuide?.instructions)return;
    const previous=snap.exists?snap.data():{};
    tx.set(ref,{...previous,agentGuide:{...DEFAULT_GUIDE},
      agentGuideUpdatedAt:FieldValue.serverTimestamp(),
      revision:Number(previous.revision)||0});
  });
  return ref.get();
}
// Project the canonical directory independently from every registry.
// Both the full index and bootstrap share exactly the same Guide and routes.
function directoryView(result) {
  const settings = result.status === 'fulfilled' && result.value.exists ? result.value.data() : {};
  const edited = Array.isArray(settings.routes) ? settings.routes : [];
  const merged = new Map(ROUTES.map(r => [r.id, { ...r }]));
  edited.forEach(r => {
    try { const c = cleanRoute(r); merged.set(c.id, c); } catch (_) { /* ignore corrupted route */ }
  });
  const deleted = new Set(safeArray(settings.hiddenRouteIds, 100));
  return {
    schemaVersion: 3,
    title: 'My Portal · World Home',
    description: 'Project・Domainと紐づく独立Contexts、Chat Skills、運用Operatorの所在地を案内するホーム。',
    generatedAt: new Date().toISOString(),
    metadataRevision: Number(settings.revision) || 0,
    metadataUpdatedAt: dateValue(settings.updatedAt),
    agentGuide:settings.agentGuide?.instructions ? settings.agentGuide : {...DEFAULT_GUIDE},
    agentGuideUpdatedAt:dateValue(settings.agentGuideUpdatedAt),
    agentGuideStorage:result.status==='fulfilled'&&Boolean(settings.agentGuide?.instructions)?'persisted':'fallback-unavailable',
    routes: [...merged.values()].filter(r => !deleted.has(r.id)).map(routeEntityView),
    boundaries: safeArray(settings.boundaries, 40),
  };
}
// Workspace landing only consumes projects and packs. Dojos are loaded separately by the caller.
async function getWorkspaceIndex() {
  const [projects,packs]=await Promise.allSettled([Promise.resolve([]),skillPacks.list()]);
  return {
    projects: projects.status==='fulfilled'?projects.value.map(summarizeProject).sort((a,b)=>a.name.localeCompare(b.name)):[],
    skillPacks: packs.status==='fulfilled'?(packs.value.items||[]):[],
    warnings:[...(projects.status==='rejected'?['projects: unavailable']:[]),...(packs.status==='rejected'?['skillPacks: unavailable']:[])],
  };
}
async function get(options={}) {
  const results = await Promise.allSettled([
    ensureAgentGuide(),
    options.includeLegacy!==true?Promise.resolve([]):listCollection('projects'), listCollection('spaces'), listCollection('methods'),
    chatContext.listSkills(), contexts.list(),
    listCollection('explorationBases'),
    options.includeLegacy!==true?Promise.resolve([]):listCollection('submarines'),
    skillPacks.list(),
  ]);
  const names = ['directory', 'projects', 'spaces', 'methods', 'chatSkills', 'contexts', 'explorationBases', 'submarines', 'skillPacks'];
  const warnings = results.flatMap((r, i) => r.status === 'rejected' ? [`${names[i]}: unavailable (${safeText(r.reason?.message || r.reason, 160)})`] : []);
  const items = n => (results[n].status === 'fulfilled' ? results[n].value : []);
  const contextRows = results[5].status === 'fulfilled' ? results[5].value.items.filter(c=>!require('./structuralMemory').tagged(c)) : [];
  return {
    ...directoryView(results[0]),
    projects: items(1).map(summarizeProject).sort((a,b) => a.name.localeCompare(b.name)),
    spaces: items(2).filter(s=>s.themeOwner!=='assistant').map(summarizeSpace).sort((a,b) => a.title.localeCompare(b.title)),
    contexts: contextRows,
    chatSkills: results[4].status === 'fulfilled' ? results[4].value.items : [],
    skillPacks: results[8].status === 'fulfilled' ? (results[8].value.items || []) : [],
    methods: items(3).map(summarizeMethod).sort((a,b) => a.title.localeCompare(b.title)),
    explorationBases: items(6).map(summarizeExplorationBase).sort((a,b) => a.title.localeCompare(b.title)),
    submarines: items(7).filter((s) => s.status !== 'decommissioned').map(summarizeSubmarine).sort((a,b) => String(a.hull || a.name).localeCompare(String(b.hull || b.name))),
    coverage: Object.fromEntries(names.slice(1).map((n, i) => [n, options.includeLegacy!==true&&['projects','submarines'].includes(n)?'not_loaded':results[i+1].status === 'fulfilled' ? 'loaded' : 'unavailable'])),
    registrySemantics: {skills:'My Portal DB / chatSkills',methods:'Agent HQ Manager/Worker execution',contexts:'Independent project/domain context records and decision history',spaces:'Human Thinking Workspace only',explorationBases:'Improvement research records: each tests a DB skill or pack (trains.id) and releases the version execution uses (trains.releasedVersion); it holds the goal, hypotheses, sources, constraints and runs. Read with exploration_base_get before running that skill',persistentTasks:'Loop task index (ループタスク); use persistent_task_list/get, then the referenced native contract. Turn completion is not goal completion. Not a new scheduler or execution ledger.',submarines:'Compatibility registry for existing exploration task contracts and SS-05 production. Use exploration_center_list and exploration_center_task_*; existing source data, approved gear and feedback remain canonical.'}, 
    warnings,
    help: '最初にWorld Homeで担当と実体/Domain別のContextsを確認する。ContextsはSpaceとは別DB。MethodはManager/Worker専用、Skillはチャット用。',
  };
}

// Placement rule for the agent-side registries. One question per layer; nothing is written in two layers.
const LAYERS = [
  { layer:'Self Model', question:'本人がどのように生きたいか、何が未解明か', holds:'多次元軸・明示観測・変遷・葛藤・ロールモデル・探索。認可済みの本人向け用途のみ', tools:'self_model_get / self_model_observe / self_model_revise / self_model_exploration_plan' },
  { layer: 'World Home', question: 'どこの仕事で、正本はどこか', holds: 'routes・Agent Guide・旧Project互換索引', tools: 'world_map_get' },
  { layer: '構造記憶プール', question: '現実の活動・事業・資産はどう繋がるか', holds: '型付き実体・根拠付き関係・旧ID移行対応。実行権限や実績正本ではない', tools: 'world_map_get(detail=structure) / knowledge_resolve' },
  { layer: 'Operator / Repo', question: '数値・実データは何か', holds: '測定値・在庫・公開状態などの正本', tools: '各Operator' },
  { layer: 'Context', question: 'このプロジェクトで何が決まっていて、今どこか', holds: '目的・決定・訂正・現在地・次の行動', tools: 'context_list / context_get' },
  { layer: 'ループタスク', question: '何を反復し、どの実成果と改善へ接続するか', holds: '探索・制作・研究・改善・監視・収集の横断索引。定期起動とは別概念。専門の成果・評価・実行は正本に保持する。探索は既存候補・評価DBと実行アダプターを使用し、SS-05は制作として区別。', tools: 'persistent_task_list / persistent_task_get / exploration_center_list / exploration_center_task_get / exploration_center_task_start / exploration_center_task_finish' },
  { layer: '改善システム', question: 'どの課題を、何を根拠に解決するか', holds: '課題階層・終了条件・仮説・施策・実験・評価・承認版。専門研究の既存正本は参照し、同じ課題や実験を二重登録しない。', tools: 'improvement_catalog / improvement_resume / improvement_plan / improvement_research_inventory' },
  { layer: 'Agent Profile', question: 'エージェント全体に共通する判断姿勢は何か', holds: '知的主体・価値観・行動原則・権限境界', tools: 'agent_profile_get' },
  { layer: 'Skill Pack', question: '何を達成するため、どのSkillを組み合わせるか', holds: '複数Skillを統括する独立した概念。工程型とIntelligence型の両方がある。承認版・専門Skill本文は参照する', tools: 'skill_pack_list / skill_pack_get' },
  { layer: 'Skill', question: '個別の思考・判断・調査・制作・実行をどう行うか', holds: '再利用する単体能力。Intelligence Skillも通常Skillの一種で、同じ版管理と錬成を使う', tools: 'chat_skill_list / chat_skill_get' },
  { layer: 'HQ Method', question: '定期・委譲の仕事の運用契約は何か', holds: 'Manager/Worker専用。チャットの手順には使わない', tools: 'method_get_context' },
  { layer: 'Thinking Space', question: '本人の長期テーマは何か', holds: '人間側の思考。会話記録やAIの作業状態は置かない', tools: 'space_get_context' },
];
const cut = (value, max) => { const t = safeText(value, 4000); return t.length > max ? t.slice(0, max - 1) + '…' : t; };
function compactRoutes(routes) {
  return routes.map(r => ({
    id: r.id, title: r.title, description: r.description, primary: r.primary, projectId: r.projectId || undefined, scopeRefs:r.scopeRefs||[], scopeSource:r.scopeSource||'unmapped',
    tools: (r.tools || []).join(', '), boundary: r.boundary || undefined, url: r.url || undefined,
  }));
}
// The startup path reads only the directory; no Skill/Context/project listing,
// migration of unrelated registries, or truncation of canonical instructions.
// Task hints reuse existing route keywords, never enumerate registries at startup.
function taskRouting(routes,task,phase){
 const q=String(task||"").normalize("NFKC").toLowerCase().trim();
 if(!q)return {};
 if(q.length>500)throw Error("task must be at most 500 characters");
 const norm=s=>String(s||"").normalize("NFKC").toLowerCase();
 const matched=routes.map(r=>({route:r,score:(r.keywords||[]).filter(k=>norm(k).length>=2&&q.includes(norm(k))).reduce((n,k)=>n+norm(k).length,0)})).filter(r=>r.score>0).sort((a,b)=>b.score-a.score).slice(0,3);
 const hints=require('./knowledgeResolver').decisionProjection(q,phase);
 return {taskRouting:{routeCandidates:compactRoutes(matched.map(x=>x.route)),...hints,note:"Candidates for the current decision only. Follow canonical Guide and applicable tool pointers; skip sources already read. No action or approval implied."}};
}
// Only task-aware continuation/condition decisions or substantive portfolio
// planning need the existing Context lookup. Ordinary startup stays lightweight.
async function bootstrapTaskRouting(routes,task,phase,resolveTask=require('./knowledgeResolver').resolve,resolveRecall=require('./knowledgeResolver').resolveRecognition){
 const base=taskRouting(routes,task,phase);
 const q=String(task||'').trim();
 // Canonical self-development aliases already have direct authority pointers.
 // Avoid a redundant registry scan and incidental continuation candidates.
 if(require('./knowledgeResolver').selfDevelopmentTask(q))return base;
 const continuation=/続き|続行|再開|引[き]?継[ぎぐ]|採用基準|収録基準|収集条件|採用条件|本人条件|条件を|条件の/i.test(q);
 const recall=require('./knowledgeResolver').portfolioRecallTask(q,phase);
 if(!q||(!continuation&&!recall))return base;
 if(!continuation){
  try{
   const result=await resolveRecall(q,phase);
   const {structuralMemory,...portfolio}=result||{};
   return {taskRouting:{...base.taskRouting,...(result?{portfolioResolution:portfolio}:{}),...(structuralMemory?{structuralMemory}:{})}};
  }catch{
   return {taskRouting:{...base.taskRouting,portfolioResolution:{status:'unavailable',targets:[],note:'Related Context lookup unavailable; do not infer absence.'}}};
  }
 }
 try{
  const r=await resolveTask({query:q,...(phase?{phase}:{}),kinds:['context'],memoryPages:0,limit:8});
  const c=r.conditionResolution;
  const portfolio={...(r.portfolioResolution?{portfolioResolution:r.portfolioResolution}:{}),...(r.structuralMemory?{structuralMemory:r.structuralMemory}:{})};
  if(r.contextResolution||c?.scopeSource==='explicit_context_identity'||c?.scopeAmbiguous?.length){
   return {taskRouting:{...base.taskRouting,...portfolio,decisionReads:r.decisionReads||base.taskRouting.decisionReads||[],...(c?{conditionResolution:c}:{}),...(r.contextResolution?{contextResolution:r.contextResolution}:{}),contextLookup:r.coverage?.contexts?.status||'unknown'}};
  }
  // A project shorthand may refer to several Contexts. Expose existing
  // ranked title/ID hits as candidates, never silently select or authorize one.
  const subject=q.normalize("NFKC").toLowerCase().replace(/続き|続行|再開|引[き]?継[ぎぐ]|採用基準|収録基準|収集条件|採用条件|本人条件|条件を|条件の/g,"").trim();
  const contextCandidates=subject.length>=3?(r.results||[]).filter(x=>x.kind==='context'&&(x.matchedTerms||[]).some(t=>t.length>=3&&subject.includes(t)&&[x.title,x.id].some(v=>String(v||'').normalize("NFKC").toLowerCase().includes(t)))).slice(0,3).map(x=>({contextId:x.id,title:x.title,revision:x.revision,read:x.read})):[];
  return {taskRouting:{...base.taskRouting,...portfolio,...(c?{conditionResolution:c}:{}),...(contextCandidates.length?{contextCandidates,contextCandidateNote:'Possible existing targets, not selected. Restore only the relevant Context before acting.'}:{}),contextLookup:r.coverage?.contexts?.status||'unknown'}};
 }catch{
  return {taskRouting:{...base.taskRouting,...(continuation?{contextLookup:'unavailable'}:{}),...(recall?{portfolioResolution:{status:'unavailable',targets:[],note:'Related Context lookup unavailable; do not infer absence.'}}:{})}};
 }
}
async function getGuide(input={}) {
  const snap=await ensureAgentGuide();
  const data=snap.data();
  return {schemaVersion:3,view:'guide',metadataRevision:Number(data.revision)||0,
    ...require('./bootstrapGuide').readGuide(data.agentGuide,input.sectionId)};
}
async function getBootstrap(input={}) {
  const [result]=await Promise.allSettled([ensureAgentGuide()]);
  const directory=directoryView(result);
  const delivery=require('./bootstrapGuide').projectGuide(directory.agentGuide);
  const deferred=['projects','spaces','methods','chatSkills','contexts','explorationBases','submarines','skillPacks'];
  return {
    schemaVersion:directory.schemaVersion,view:'bootstrap',title:directory.title,
    generatedAt:directory.generatedAt,metadataRevision:directory.metadataRevision,
    agentGuide:delivery.guide,agentGuideStorage:directory.agentGuideStorage,
    workspaceStartProtocol:require('./workspaceAutonomyLaunch').START_PROTOCOL,
    ...(delivery.mode==='sections'?{guideDelivery:{mode:'sections',fullRead:{tool:'world_map_get',args:{detail:'guide'}}}}:{}),
    ...(delivery.reason?{guideDelivery:{mode:'full',reason:delivery.reason}}:{}),
    layers:LAYERS,routes:compactRoutes(directory.routes),boundaries:directory.boundaries,
    ...await bootstrapTaskRouting(directory.routes,input.task,input.phase),
    coverage:Object.fromEntries(deferred.map(name=>[name,'not_loaded'])),
    warnings:result.status==='rejected'
      ?[`directory: unavailable (${safeText(result.reason?.message || result.reason,160)})`]
      :directory.agentGuideStorage!=='persisted'?['directory: current Agent Guide unavailable']:[],
    help:'起動用。最新版Agent Guideを全文適用し、Agent Profileを別途取得。専門索引は未取得であり不存在ではない。必要なときだけ layers の各ツール、または world_map_get({detail:"compact"}) を呼ぶ。従来の詳細索引・権限・承認条件は維持。',
  };
}
// Index-only view for agents. Full records are read on demand with the per-layer tools.
function compact(full) {
  const activeMethods = full.methods.filter(m => m.status !== 'archived');
  return {
    schemaVersion: full.schemaVersion, view: 'compact', title: full.title, generatedAt: full.generatedAt,
    metadataRevision: full.metadataRevision,
    agentGuide: full.agentGuide, agentGuideStorage: full.agentGuideStorage,
    layers: LAYERS,
    routes: compactRoutes(full.routes),
    boundaries: full.boundaries,
    projects: full.projects.map(p => ({
      id: p.id, name: p.name, status: p.status, description: cut(p.description, 160),
      repositories: (p.repositories || []).map(r => r.fullName).filter(Boolean).join(', '),
    })),
    explorationBases: full.explorationBases,
    submarines: full.submarines,
    contexts: full.contexts.filter(c => c.status !== 'archived').map(c => ({
      id: c.id, title: c.title, summary: cut(c.summary, 140), scopeRefs:c.scopeRefs||[], scopeBinding:c.scopeBinding||null, projectIds: (c.projectIds || []).join(', '), domains: (c.domains || []).slice(0, 4).join(', '),
      updatedAt: String(c.updatedAt || '').slice(0, 10),
    })),
    skillPacks: (full.skillPacks || []).map(p => ({ id:p.id,title:p.title,entrySkillId:p.entrySkillId,dojoBaseId:p.dojoBaseId,intelligenceIds:p.intelligenceIds,memberCount:p.memberCount })),
    chatSkills: full.chatSkills.filter(s => s.status !== 'archived').map(s => ({
      id: s.id, title: s.title, summary: cut(s.summary, 120), triggers: (s.triggers || []).slice(0, 5).join(' / '),
    })),
    methods: activeMethods.map(m => ({ id: m.id, title: m.title, summary: cut(m.summary, 100) })),
    spaces: full.spaces.map(s => ({ id: s.id, title: s.title, status: s.status })),
    coverage: full.coverage, warnings: full.warnings,
    help: 'これは索引。詳細は layers の各ツールで必要なものだけ読む。全項目が必要なときだけ world_map_get({detail:"full"})。',
  };
}
async function getCompact() { return compact(await get()); }
async function update(input = {}) {
  if (input.confirm !== true) throw new Error('world_map_update requires confirm=true');
  const expectedRevision = Number(input.expectedRevision);
  if (!Number.isInteger(expectedRevision) || expectedRevision < 0) throw new Error('expectedRevision must be a nonnegative integer');
  const routes = Array.isArray(input.routes) ? input.routes.map(cleanRoute) : null;
  const hiddenRouteIds = input.hiddenRouteIds === undefined ? null : safeArray(input.hiddenRouteIds, 100);
  const boundaries = input.boundaries === undefined ? null : safeArray(input.boundaries, 40);
  if (input.agentGuideEdits !== undefined && input.agentGuide !== undefined) throw new Error('Pass either agentGuide or agentGuideEdits, not both');
  let guide = input.agentGuide === undefined ? null : validateGuide(input.agentGuide);
  const guideEdits = input.agentGuideEdits === undefined ? null : input.agentGuideEdits;
  if (routes === null && hiddenRouteIds === null && boundaries === null && guide === null && guideEdits === null) throw new Error('No world map changes');
  if (routes && routes.length > 80) throw new Error('Too many route overrides');
  const ref = db().collection(COLLECTION).doc(DOC_ID);
  await db().runTransaction(async tx => {
    const current = await tx.get(ref);
    const data = current.exists ? current.data() : {};
    if ((Number(data.revision) || 0) !== expectedRevision) throw new Error('World map revision conflict');
    if (guideEdits !== null) {
      const stored = data.agentGuide || {};
      if (!stored.instructions) throw new Error('agentGuideEdits needs a stored Agent Guide');
      guide = validateGuide({ title: stored.title, minimalCustomInstruction: stored.minimalCustomInstruction,
        instructions: applyTextEdits(stored.instructions, guideEdits, 'agentGuideEdits') });
    }
    if(routes?.some(r=>r.scopeRefs!==undefined)){const scopes=require('./executionScopes');const graph=await scopes.loadGraph(db(),tx);for(const r of routes)if(r.scopeRefs!==undefined)scopes.explicit(r.scopeRefs,graph,r.projectId);}
    tx.set(ref, {
      ...(data || {}),
      ...(routes !== null ? { routes } : {}),
      ...(hiddenRouteIds !== null ? { hiddenRouteIds } : {}),
      ...(boundaries !== null ? { boundaries } : {}),
      ...(guide !== null ? {agentGuide:{...guide,version:(Number(data.agentGuide?.version)||0)+1},agentGuideUpdatedAt:FieldValue.serverTimestamp()} : {}),
      revision: expectedRevision + 1,
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
  return get();
}
module.exports = { getTree: (...args) => require('./globalOverview').getTree(...args), getOverview: (...args) => require('./globalOverview').getOverview(...args), get, getWorkspaceIndex, getBootstrap, getGuide, getStructure: input=>input?.includeEntities===true?require('./structuralMemory').directory():require('./structuralMemory').resolve(input?.task), taskRouting, bootstrapTaskRouting, getCompact, compact, LAYERS, update, ROUTES, ROUTE_ENTITY_REFS, routeEntityView, cleanRoute, summarizeProject, summarizeMethod, summarizeSpace, ensureAgentGuide };
