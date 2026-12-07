'use strict';
// Canonical current condition rows live in Context.decisions, not a second DB.
// Only explicit "## 条件一覧" sections are parsed; historic prose is never promoted.
const HEADER=/^##\s+条件一覧(?:\s|｜|$)/u;
const ROW=/^\s*-\s+([A-Z][A-Z0-9_-]{1,39})\s*｜\s*(必須|希望|禁止(?:（[^）]+）)?|チェック(?:（[^）]+）)?)\s*｜\s*(\S.*)$/u;
const KINDS={'必須':'required','希望':'preferred','禁止':'prohibited','チェック':'check'};
function projectConditions(context){
 const items=[],issues=[],seen=new Set();
 let active=false,scope='',found=false;
 for(const [index,line] of String(context?.decisions||'').split(/\r?\n/).entries()){
  if(/^#{1,2}\s/.test(line)){
   active=HEADER.test(line);
   if(active){found=true;scope=line.replace(/^##\s+/,'');}
   continue;
  }
  if(!active||!/^\s*-\s/.test(line))continue;
  const m=line.match(ROW);
  if(!m){issues.push({line:index+1,reason:'malformed_condition_row'});continue;}
  if(seen.has(m[1])){issues.push({line:index+1,id:m[1],reason:'duplicate_condition_id'});continue;}
  seen.add(m[1]);
  items.push({id:m[1],kind:KINDS[m[2].split('（')[0]],typeLabel:m[2],scope,text:m[3].trim()});
 }
 if(found&&!items.length)issues.push({reason:'empty_condition_list'});
 if(!found)return null;
 return {contextId:context.id,revision:context.revision??null,status:issues.length?'invalid':'ready',items,issues};
}
// Verifies completeness, freshness and explicit judgments, NOT truth of evidence.
function checkConditions(set,{expectedRevision,judgments=[]}={}){
 if(!set)return {status:'unavailable',reason:'no_current_condition_list',items:[]};
 if(set.revision!==expectedRevision)return {status:'stale',reason:'context_revision_changed',items:[]};
 if(set.status!=='ready')return {status:'invalid',issues:set.issues,items:[]};
 if(!Array.isArray(judgments))throw Error('judgments must be an array');
 const byId=new Map(),ids=new Set(set.items.map(x=>x.id));
 for(const j of judgments){
  if(!j||!ids.has(j.id)||byId.has(j.id))throw Error('Unknown or duplicate condition judgment');
  if(!['pass','fail','unverified','not_applicable'].includes(j.result))throw Error('Invalid condition judgment');
  byId.set(j.id,j);
 }
 const items=set.items.map(c=>{
  const j=byId.get(c.id),evidence=typeof j?.evidence==='string'?j.evidence.trim():'';
  let result=j?.result||'unverified';
  if(!evidence&&result!=='unverified')result='unverified';
  // The caller chooses the scoped Context. A hard constraint may not be
  // bypassed by declaring it inapplicable; explicit owner exceptions live in the canonical list.
  if(result==='not_applicable'&&['required','prohibited'].includes(c.kind))result='unverified';
  return {...c,result,evidence,blocking:c.kind!=='preferred'&&result!=='pass'&&!(c.kind==='check'&&result==='not_applicable')};
 });
 const statusOf=rows=>rows.some(x=>x.blocking&&x.result==='fail')?'fail':rows.some(x=>x.blocking)?'incomplete':'pass';
 const groups=new Map();
 for(const item of items){if(!groups.has(item.scope))groups.set(item.scope,[]);groups.get(item.scope).push(item);}
 const scopeChecks=[...groups].map(([scope,rows])=>({scope,status:statusOf(rows),conditionIds:rows.map(x=>x.id),blockingIds:rows.filter(x=>x.blocking).map(x=>x.id)}));
 return {contextId:set.contextId,revision:set.revision,status:statusOf(items),items,scopeChecks,note:'Completeness of supplied judgments only. Scope checks describe individual canonical condition sections; one passing section is not whole-Context approval. All applicable scopes must be evaluated. Does not independently verify evidence or authorize publication.'};
}
function conditionChanges(before,after){
 const old=new Map((before?.items||[]).map(x=>[x.id,x]));
 const next=new Map((after?.items||[]).map(x=>[x.id,x]));
 return [...new Set([...old.keys(),...next.keys()])].flatMap(id=>{
  const a=old.get(id)||null,b=next.get(id)||null;
  return JSON.stringify(a)===JSON.stringify(b)?[]:[{id,operation:!a?'added':!b?'removed':'revised',before:a,after:b}];
 });
}
module.exports={projectConditions,checkConditions,conditionChanges};
