'use strict';
// Narrow default-database release. The CLI failed at Service Usage preflight,
// not at Rules authorization. Check actual Rules IAM grants and stop on denial.
// Do not enable services, grant roles, or overwrite unrelated deployed rules.
const fs=require('node:fs');
const {GoogleAuth}=require('google-auth-library');
const project='my-portal-d05fd',resource='projects/'+project;
const endpoint='https://firebaserules.googleapis.com/v1/';
const release=resource+'/releases/cloud.firestore';
const required=['firebaserules.releases.get','firebaserules.rulesets.get','firebaserules.rulesets.create','firebaserules.releases.update'];
const normalize=s=>s.replace(/\r\n/g,'\n').trimEnd();
// The observed live release is an older flat list of literal collection
// matches, all with the same signed-in condition. Firestore grants are ORed:
// reject any wildcard collection, overlapping match or unrecognized rule.
// Preserve all original bytes except the exact Project permission clause.
function reconcileFlatLive(source){
 // The observed source has line comments only. Reject ambiguous block-comment
 // delimiters even inside line comments rather than accidentally hiding a grant.
 if(source.includes('/*')||source.includes('*/'))throw Error('LIVE_RULE_COMMENT_UNRECOGNIZED');
 const stripped=source.replace(/\/\/[^\n]*/g,'');
 const root=/^\s*rules_version\s*=\s*['"]2['"]\s*;\s*service\s+cloud\.firestore\s*\{\s*match\s+\/databases\/\{database\}\/documents\s*\{([\s\S]*)\}\s*\}\s*$/;
 const m=root.exec(stripped);if(!m)throw Error('LIVE_RULE_SHAPE_UNRECOGNIZED');
 const block=/\s*match\s+\/([A-Za-z_][A-Za-z0-9_]*)\/\{[A-Za-z_][A-Za-z0-9_]*(?:=\*\*)?\}\s*\{\s*(allow\s+read\s*,\s*write\s*:\s*if\s+request\.auth\s*!=\s*null\s*;|allow\s+read\s*:\s*if\s+request\.auth\s*!=\s*null\s*;\s*allow\s+write\s*:\s*if\s+false\s*;)\s*\}/gy;
 const seen=new Set();let i=0,project=null;
 while(m[1].slice(i).trim()){
  block.lastIndex=i;const row=block.exec(m[1]);if(!row||seen.has(row[1]))throw Error('LIVE_RULE_OVERLAP_OR_UNRECOGNIZED');
  seen.add(row[1]);i=block.lastIndex;if(row[1]==='projects')project=row[2];
 }
 if(!project)throw Error('LIVE_PROJECT_RULE_NOT_FOUND');
 if(/allow\s+write\s*:\s*if\s+false/.test(project))return source;
 const exact=/match\s+\/projects\/\{document=\*\*\}\s*\{\s*(allow\s+read\s*,\s*write\s*:\s*if\s+request\.auth\s*!=\s*null\s*;)\s*\}/g;
 const hits=[...source.matchAll(exact)];if(hits.length!==1)throw Error('LIVE_PROJECT_RULE_NOT_EXACT');
 const hit=hits[0],start=hit.index+hit[0].indexOf(hit[1]);
 return source.slice(0,start)+'allow read: if request.auth != null;\n      allow write: if false;'+source.slice(start+hit[1].length);
}
async function freeze(request,desired){
 const grants=await request('POST','https://cloudresourcemanager.googleapis.com/v1/'+resource+':testIamPermissions',{permissions:required});
 if(required.some(p=>!grants.permissions?.includes(p)))throw Error('RULES_IAM_DENIED');
 const current=await request('GET',endpoint+release);
 if(!current.rulesetName?.startsWith(resource+'/rulesets/'))throw Error('UNEXPECTED_RELEASE');
 const old=await request('GET',endpoint+current.rulesetName);
 const files=old.source?.files||[];
 if(files.length!==1||typeof files[0].content!=='string')throw Error('UNEXPECTED_RULE_SOURCE');
 const content=normalize(files[0].content);
 if(content===normalize(desired))return {verified:true,changed:false};
 const frozen="    // Legacy Project originals are read-only during structural-memory cutover.\n    // Only server-side verified retirement can remove them after archival proof.\n    match /projects/{document=**} {\n      allow read: if request.auth != null;\n      allow write: if false;\n    }";
 const prior="    match /projects/{document=**} {\n      allow read, write: if request.auth != null;\n    }";
 const exactPrior=desired.split(frozen).length===2&&content===normalize(desired.replace(frozen,prior));
 const target=exactPrior?desired:reconcileFlatLive(files[0].content);
 if(!exactPrior&&reconcileFlatLive(target)!==target)throw Error('LIVE_PROJECT_RULE_NOT_FROZEN');
 if(normalize(target)===content)return {verified:true,changed:false,mode:exactPrior?'exact-repo':'narrow-live'};
 const created=await request('POST',endpoint+resource+'/rulesets',{source:{files:[{name:files[0].name||'firestore.rules',content:target}]}});
 if(!created.name?.startsWith(resource+'/rulesets/'))throw Error('RULESET_CREATE_UNVERIFIED');
 // Re-read immediately before update; never overwrite a different live release.
 if((await request('GET',endpoint+release)).rulesetName!==current.rulesetName)throw Error('RELEASE_CHANGED');
 await request('PATCH',endpoint+release,{release:{name:release,rulesetName:created.name},updateMask:'rulesetName'});
 const live=await request('GET',endpoint+release);
 if(live.rulesetName!==created.name)throw Error('RELEASE_READBACK_MISMATCH');
 const check=await request('GET',endpoint+live.rulesetName);
 if(check.source?.files?.length!==1||normalize(check.source.files[0].content)!==normalize(target))throw Error('RULE_SOURCE_READBACK_MISMATCH');
 return {verified:true,changed:true,mode:exactPrior?'exact-repo':'narrow-live'};
}
async function main(){
 const auth=new GoogleAuth({scopes:['https://www.googleapis.com/auth/cloud-platform']});
 const client=await auth.getClient();
 const request=async(method,url,data)=>(await client.request({url,method,...(data?{data}:{})})).data;
 const result=await freeze(request,fs.readFileSync('firestore.rules','utf8'));
 console.log('LEGACY_PROJECT_RULE_FREEZE '+JSON.stringify(result));
}
if(require.main===module)main().catch(e=>{const status=e.response?.status;console.error('RULE_FREEZE_FAILED '+(Number.isInteger(status)?'HTTP_'+status:/^[A-Z_]+$/.test(e.message)?e.message:'REQUEST_FAILED'));process.exitCode=1;});
module.exports={freeze,reconcileFlatLive};
