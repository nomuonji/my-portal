'use strict';
// The canonical guide remains a single stored document. Sections are projected
// only when the owner explicitly opts in with the marker in that document.
const MARKER='<!-- my-portal:bootstrap-sections:v1 -->';
const SECTIONS=Object.freeze([
  {id:'personal-edges',heading:'## 保有エッジの活用',when:'事業・収益化・SNS・動画・サイトの企画で保有資産を使う'},
  {id:'consumer-models',heading:'## 消費者モデルの横断利用（全Skill/Pack共通の入力解決）',when:'社会や文化の分析、創作、市場・読者・収益の判断で主体の行動理解が成果を左右する'},
  {id:'personal-taste',heading:'## 好み・センスと個人向け推薦',when:'本人の好みを使う文化・活動探索、創作、作品推薦、本人の嗜好の訂正'},
  {id:'self-model',heading:'## 自己モデルの活用（本人の自己理解・人生設計）',when:'本人の自己理解・人生設計・活動探索・思想整理、何をなすべきかの判断'},
  {id:'improvement-system',heading:'## 改善システム（単一の管理概念）',when:'改善課題・自己研鑽・専門研究・仮説実験・改善の採否や課題構造の変更'}
]);
function splitGuide(instructions) {
  if(typeof instructions!=='string')return null;
  const parts=instructions.split(/(?=^## )/m);
  const found=new Map();
  for(const section of SECTIONS){
    const matches=parts.filter(p=>p.split('\n',1)[0]===section.heading);
    // A changed or ambiguous heading must not silently hide instructions.
    if(matches.length!==1)return null;
    found.set(section.id,matches[0]);
  }
  return {parts,found};
}
function projectGuide(guide){
  if(!guide||typeof guide.instructions!=='string'||!guide.instructions.includes(MARKER))
    return {guide,mode:'full'};
  const split=splitGuide(guide.instructions);
  if(!split)return {guide,mode:'full',reason:'section-headings-changed'};
  const byHeading=new Map(SECTIONS.map(s=>[s.heading,s]));
  let instructions=split.parts.map(part=>{
    const section=byHeading.get(part.split('\n',1)[0]);
    if(!section)return part;
    return section.heading+'\n適用条件 '+section.when+'。該当する場合は作業前に world_map_get({detail:"guide",sectionId:"'+section.id+'"}) で節全文を読み、現行版を適用する。取得不能なら未適用と明記する。\n\n';
  }).join('');
  instructions=instructions.replace(MARKER+'\n','');
  instructions=instructions.replace('Guide/Profileの全文を適用','Guideの共通部と該当する条件別節、Profileの全文を適用');
  const notice='\n起動時のGuideは共通部と条件別の案内。該当する節は実行前に必ず取得して適用する。全体の原文は world_map_get({detail:"guide"}) で取得できる。\n';
  instructions=instructions.replace(/^([^\n]*\n)/,'$1'+notice);
  return {guide:{...guide,instructions},mode:'sections'};
}
function readGuide(guide,sectionId){
  if(!guide||typeof guide.instructions!=='string')throw Error('Agent Guide unavailable');
  if(sectionId===undefined)return {agentGuide:guide};
  if(typeof sectionId!=='string'||!SECTIONS.some(s=>s.id===sectionId))throw Error('Unknown Agent Guide section');
  const split=splitGuide(guide.instructions);
  if(!split||!split.found.has(sectionId))throw Error('Agent Guide sections unavailable; read the full guide');
  const section=SECTIONS.find(s=>s.id===sectionId);
  return {guideVersion:guide.version??null,section:{id:section.id,title:section.heading,when:section.when,instructions:split.found.get(sectionId)}};
}
module.exports={MARKER,SECTIONS,splitGuide,projectGuide,readGuide};
