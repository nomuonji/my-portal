'use strict';
// One eligibility contract for lexical discovery, semantic hydration, and Turso reads.
// Keep immutable experiment plans and provider receipts available to exact-ID and audit reads.
const receiptPrefix='SIWC provider receipt ';
const planPrefix='SIWC local text experiment: ';
function isKnowledgeMemory(x){
 if(!x||['archived','rejected'].includes(x.status))return false;
 const operational=x.kind==='experience'&&Array.isArray(x.domains)&&x.domains.includes('submarine-execution')&&x.domains.includes('viral-content');
 const title=typeof x.title==='string'?x.title:'';
 return !(operational&&(/^SIWC provider receipt [a-f0-9]{12}$/i.test(title)||/^SIWC local text experiment: [^\r\n]+$/.test(title)));
}
// Only a fixed, internal predicate; no user text interpolated into SQL.
const title="COALESCE(json_extract(data_json,'$.title'),'')";
const knowledgeMemorySql=`COALESCE(json_extract(data_json,'$.status'),'') NOT IN ('archived','rejected') AND NOT (
 COALESCE(json_extract(data_json,'$.kind'),'')='experience'
 AND COALESCE(json_type(data_json,'$.domains'),'')='array'
 AND EXISTS (SELECT 1 FROM json_each(data_json,'$.domains') WHERE value='submarine-execution')
 AND EXISTS (SELECT 1 FROM json_each(data_json,'$.domains') WHERE value='viral-content')
 AND ((length(${title})=${receiptPrefix.length+12} AND lower(substr(${title},1,${receiptPrefix.length}))='${receiptPrefix.toLowerCase()}' AND lower(substr(${title},${receiptPrefix.length+1})) NOT GLOB '*[^0-9a-f]*')
 OR (substr(${title},1,${planPrefix.length})='${planPrefix}' AND length(${title})>${planPrefix.length} AND instr(${title},char(10))=0 AND instr(${title},char(13))=0))
)`;
module.exports={isKnowledgeMemory,knowledgeMemorySql};
