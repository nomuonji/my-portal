'use strict';
// One eligibility contract for lexical discovery, semantic hydration, and Turso reads.
// Keep immutable experiment plans and provider receipts available to exact-ID and audit reads.
const receiptPrefix='SIWC provider receipt ';
const planPrefix='SIWC local text experiment: ';
const frozenPrefix='実行前固定JSON=';
const MEMORY_POLICY='exclude-operational-receipts-frozen-plans-and-guide-backups-v3';
// Strict shape of the historical preflight-only hypothesis records. Mixed
// observations and genuine hypotheses (including malformed data) stay visible.
function isFrozenExperimentPlan(x){
 if(x?.kind!=='hypothesis'||!Array.isArray(x.domains)||
    !x.domains.includes('viral-post')||!x.domains.includes('human-web-voice')||
    !(x.domains.includes('execution')||x.domains.includes('selection')))return false;
 const obs=x.observation;
 if(typeof obs!=='string'||!obs.startsWith(frozenPrefix))return false;
 try{
  const p=JSON.parse(obs.slice(frozenPrefix.length));
  return !!p&&Object.keys(p).length===6&&typeof p.planKey==='string'&&typeof p.model==='string'&&
    Number.isFinite(p.maxOutputTokens)&&p.tasks!==null&&typeof p.tasks==='object'&&!Array.isArray(p.tasks)&&
    p.sources!==null&&typeof p.sources==='object'&&!Array.isArray(p.sources)&&Array.isArray(p.arms);
 }catch{return false;}
}
function isKnowledgeMemory(x){
 if(!x||['archived','rejected'].includes(x.status))return false;
 const operational=x.kind==='experience'&&Array.isArray(x.domains)&&x.domains.includes('submarine-execution')&&x.domains.includes('viral-content');
 const title=typeof x.title==='string'?x.title:'';
 // Restore-only v88 originals are not current instructions, even during archive cutover.
 if(x.kind==='experience'&&Array.isArray(x.domains)&&x.domains.includes('guide-rollback')&&
   ['Agent Guide v88 原文バックアップ 1/2（再構成前）','Agent Guide v88 原文バックアップ 2/2（再構成前）'].includes(title))return false;
 if(isFrozenExperimentPlan(x))return false;
 return !(operational&&(/^SIWC provider receipt [a-f0-9]{12}$/i.test(title)||/^SIWC local text experiment: [^\r\n]+$/.test(title)));
}
// Only a fixed, internal predicate; no user text interpolated into SQL.
const title="COALESCE(json_extract(data_json,'$.title'),'')";
const observation="COALESCE(json_extract(data_json,'$.observation'),'')";
const payload=`substr(${observation},${frozenPrefix.length+1})`;
// CASE is deliberately lazy: invalid JSON must not break an entire search.
const frozenSql=`COALESCE(json_extract(data_json,'$.kind'),'')='hypothesis'
 AND COALESCE(json_type(data_json,'$.domains'),'')='array'
 AND EXISTS (SELECT 1 FROM json_each(data_json,'$.domains') WHERE value='viral-post')
 AND EXISTS (SELECT 1 FROM json_each(data_json,'$.domains') WHERE value='human-web-voice')
 AND EXISTS (SELECT 1 FROM json_each(data_json,'$.domains') WHERE value IN ('execution','selection'))
 AND substr(${observation},1,${frozenPrefix.length})='${frozenPrefix}'
 AND CASE WHEN json_valid(${payload}) THEN (
  (SELECT count(*) FROM json_each(${payload}))=6
  AND COALESCE(json_type(${payload},'$.planKey'),'')='text'
  AND COALESCE(json_type(${payload},'$.model'),'')='text'
  AND COALESCE(json_type(${payload},'$.maxOutputTokens'),'') IN ('integer','real')
  AND COALESCE(json_type(${payload},'$.tasks'),'')='object'
  AND COALESCE(json_type(${payload},'$.sources'),'')='object'
  AND COALESCE(json_type(${payload},'$.arms'),'')='array'
 ) ELSE 0 END`;
const knowledgeMemorySql=`COALESCE(json_extract(data_json,'$.status'),'') NOT IN ('archived','rejected') AND NOT (
 COALESCE(json_extract(data_json,'$.kind'),'')='experience'
 AND COALESCE(json_type(data_json,'$.domains'),'')='array'
 AND EXISTS (SELECT 1 FROM json_each(data_json,'$.domains') WHERE value='submarine-execution')
 AND EXISTS (SELECT 1 FROM json_each(data_json,'$.domains') WHERE value='viral-content')
 AND ((length(${title})=${receiptPrefix.length+12} AND lower(substr(${title},1,${receiptPrefix.length}))='${receiptPrefix.toLowerCase()}' AND lower(substr(${title},${receiptPrefix.length+1})) NOT GLOB '*[^0-9a-f]*')
 OR (substr(${title},1,${planPrefix.length})='${planPrefix}' AND length(${title})>${planPrefix.length} AND instr(${title},char(10))=0 AND instr(${title},char(13))=0))
) AND NOT (${frozenSql}) AND NOT (
 COALESCE(json_extract(data_json,'$.kind'),'')='experience'
 AND COALESCE(json_type(data_json,'$.domains'),'')='array'
 AND EXISTS (SELECT 1 FROM json_each(data_json,'$.domains') WHERE value='guide-rollback')
 AND ${title} IN ('Agent Guide v88 原文バックアップ 1/2（再構成前）','Agent Guide v88 原文バックアップ 2/2（再構成前）')
)`;
module.exports={isKnowledgeMemory,isFrozenExperimentPlan,knowledgeMemorySql,MEMORY_POLICY};
