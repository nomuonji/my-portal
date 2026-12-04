'use strict';
const {createHash}=require('node:crypto');
const MAX_BYTES=256000, MAX_FILES=32, MAX_TOTAL_BYTES=1000000;
function pathOf(path){
 if(typeof path!=='string'||path.length>180||!/^references\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*\.[a-zA-Z0-9]{1,10}$/.test(path))throw Error('Invalid reference path; use references/name.ext');
 return path;
}
const digest=content=>createHash('sha256').update(content,'utf8').digest('hex');
const manifestOf=value=>Array.isArray(value)?value:[];
function planEdits(previous,edits){
 const files=new Map(manifestOf(previous).map(x=>[x.path,x])),blobs=new Map();
 if(edits===undefined)return {manifest:[...files.values()],blobs};
 if(!Array.isArray(edits)||edits.length<1||edits.length>MAX_FILES)throw Error('referenceEdits must contain 1-32 operations');
 const seen=new Set();
 for(const edit of edits){
  const path=pathOf(edit.path);
  if(seen.has(path))throw Error('Duplicate reference path');
  seen.add(path);
  if(edit.remove===true){
   if(edit.content!==undefined||!files.has(path))throw Error('Invalid reference removal');
   files.delete(path);continue;
  }
  const content=edit.content;
  if(typeof content!=='string'||!content.trim())throw Error('Reference text required');
  const sizeBytes=Buffer.byteLength(content,'utf8');
  if(sizeBytes>MAX_BYTES)throw Error('Reference exceeds 256000 UTF-8 bytes; split the resource');
  const sha256=digest(content);
  const description=String(edit.description??files.get(path)?.description??'').trim();
  if(description.length>400)throw Error('Reference description exceeds 400 characters');
  files.set(path,{path,sha256,sizeBytes,description});
  blobs.set(sha256,{sha256,content});
 }
 const manifest=[...files.values()].sort((a,b)=>a.path.localeCompare(b.path));
 if(manifest.length>MAX_FILES||manifest.reduce((n,f)=>n+f.sizeBytes,0)>MAX_TOTAL_BYTES)throw Error('Skill reference budget exceeded');
 return {manifest,blobs};
}
function blobRef(database,skillId,hash){
 return database.collection('chatSkills').doc(skillId).collection('references').doc(hash);
}
async function select(database,skill,input={}){
 const manifest=manifestOf(skill.referenceManifest);
 const paths=input.referencePaths??[];
 if(!Array.isArray(paths)||paths.length>8)throw Error('Choose at most 8 reference paths');
 const selected=[...new Set(paths.map(pathOf))].map(path=>{
  const item=manifest.find(f=>f.path===path);
  if(!item)throw Error('Reference not found in Skill revision '+skill.revision+': '+path);
  return item;
 });
 if(selected.reduce((n,f)=>n+f.sizeBytes,0)>MAX_BYTES)throw Error('Selected reference byte budget exceeded');
 const references=await Promise.all(selected.map(async f=>{
  const snap=await blobRef(database,skill.id,f.sha256).get();
  const value=snap.exists?snap.data():null;
  if(typeof value?.content!=='string'||digest(value.content)!==f.sha256||Buffer.byteLength(value.content,'utf8')!==f.sizeBytes)throw Error('Missing or corrupt immutable reference: '+f.path);
  return {...f,content:value.content};
 }));
 const out={...skill,referenceManifest:manifest};
 if(paths.length)out.references=references;
 if(input.referencesOnly===true){
  return {id:skill.id,revision:skill.revision,versionPolicy:skill.versionPolicy??'registry_draft',referenceManifest:manifest,...(paths.length?{references}:{}),...(skill.dojoNotice?{dojoNotice:skill.dojoNotice}:{})};
 }
 return out;
}
// Explicit portable import envelope; never interpret ordinary Markdown as an edit.
const BUNDLE_PREFIX='<!-- my-portal-skill-bundle-v1 -->\n';
function decodeBundle(value){
 if(typeof value!=='string'||!value.startsWith(BUNDLE_PREFIX))return null;
 let bundle;
 try{bundle=JSON.parse(value.slice(BUNDLE_PREFIX.length));}catch{throw Error('Invalid Skill bundle JSON');}
 if(!bundle||typeof bundle.body!=='string'||bundle.body.startsWith(BUNDLE_PREFIX)||!Array.isArray(bundle.referenceEdits)||Object.keys(bundle).some(k=>!['body','referenceEdits'].includes(k)))throw Error('Invalid Skill bundle');
 return bundle;
}
module.exports={planEdits,select,blobRef,manifestOf,MAX_BYTES,decodeBundle};
