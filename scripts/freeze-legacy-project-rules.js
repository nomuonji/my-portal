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
 if(desired.split(frozen).length!==2||content!==normalize(desired.replace(frozen,prior))){
  // Read-only drift evidence: redact string literals except known collection
  // paths, and do not print UID lists, credentials or arbitrary literal values.
  const shape=content.split('\n').map(l=>l.replace(/\/\/.*$/,'').trim()).filter(Boolean)
    .map(l=>l.replace(/(['"])(?:\\.|(?!\1).)*\1/g,(v)=>/^['"][12]['"]$/.test(v)?v:'"<redacted>"'));
  console.log('LIVE_RULE_SHAPE '+JSON.stringify(shape));
  throw Error('LIVE_RULE_SOURCE_DRIFT');
 }
 const created=await request('POST',endpoint+resource+'/rulesets',{source:{files:[{name:files[0].name||'firestore.rules',content:desired}]}});
 if(!created.name?.startsWith(resource+'/rulesets/'))throw Error('RULESET_CREATE_UNVERIFIED');
 // Re-read immediately before update; never overwrite a different live release.
 if((await request('GET',endpoint+release)).rulesetName!==current.rulesetName)throw Error('RELEASE_CHANGED');
 await request('PATCH',endpoint+release,{release:{name:release,rulesetName:created.name},updateMask:'rulesetName'});
 const live=await request('GET',endpoint+release);
 if(live.rulesetName!==created.name)throw Error('RELEASE_READBACK_MISMATCH');
 const check=await request('GET',endpoint+live.rulesetName);
 if(check.source?.files?.length!==1||normalize(check.source.files[0].content)!==normalize(desired))throw Error('RULE_SOURCE_READBACK_MISMATCH');
 return {verified:true,changed:true};
}
async function main(){
 const auth=new GoogleAuth({scopes:['https://www.googleapis.com/auth/cloud-platform']});
 const client=await auth.getClient();
 const request=async(method,url,data)=>(await client.request({url,method,...(data?{data}:{})})).data;
 const result=await freeze(request,fs.readFileSync('firestore.rules','utf8'));
 console.log('LEGACY_PROJECT_RULE_FREEZE '+JSON.stringify(result));
}
if(require.main===module)main().catch(e=>{const status=e.response?.status;console.error('RULE_FREEZE_FAILED '+(Number.isInteger(status)?'HTTP_'+status:/^[A-Z_]+$/.test(e.message)?e.message:'REQUEST_FAILED'));process.exitCode=1;});
module.exports={freeze};
