const str=(maxLength)=>({type:'string',maxLength});
const tags={type:'array',maxItems:40,items:str(80)};
const confirm={type:'boolean',description:'本人が具体的な登録・改訂・移行を依頼した場合のみtrue'};
const revision={type:'integer',minimum:1};
const metadata={title:str(300),summary:str(3000),tags};
function tool(name,description,properties,required=[],readOnly=false){return {name,description,inputSchema:{type:'object',properties,required,additionalProperties:false},annotations:{readOnlyHint:readOnly,destructiveHint:false}};}
const TOOLS=[
tool('prompt_list','専用プロンプトDBの一覧。実行指示の正本。成果物DBとは別。',{query:str(500),tag:str(80),includeArchived:{type:'boolean'}},[],true),
tool('prompt_get','プロンプトの現行版と全履歴を取得。',{id:str(180)},['id'],true),
tool('prompt_create','再利用するプロンプトを専用DBに登録。実行はしない。',{...metadata,content:str(50000),changeSummary:str(2000),confirm},['title','content','confirm']),
tool('prompt_update','プロンプト基本情報・アーカイブ状態を更新。本文は版追加で変更。',{id:str(180),expectedRevision:revision,...metadata,status:{type:'string',enum:['active','archived']},confirm},['id','expectedRevision','confirm']),
tool('prompt_version_create','旧版を保持してプロンプト本文を改訂。',{id:str(180),expectedRevision:revision,content:str(50000),changeSummary:str(2000),confirm},['id','expectedRevision','content','changeSummary','confirm']),
tool('prompt_migrate_legacy','2026-11-30の誤登録3件のみを専用DBに非破壊移行。旧データをアーカイブ。',{confirm},['confirm'])
];
module.exports={TOOLS};
