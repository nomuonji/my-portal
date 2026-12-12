'use strict';
// No migration copies: one common index, with typed source and existing gates.
const store=()=>require('./improvementStore');
const scopes=require('./executionScopes');
function project(contexts,dojos){
 const linked=new Map(),structured=[];
 for(const c of contexts.filter(x=>x.status!=='archived'&&x.improvement?.problems?.length)){
  const s=c.improvement,active=s.mode==='active',links=[];
  for(const p of s.problems)for(const l of p.links||[])if(l.kind==='dojo'){
   const mount={contextId:c.id,contextTitle:c.title,problemId:p.id,problemTitle:p.title,mode:s.mode};
   links.push({baseId:l.id,...mount});
   if(!linked.has(l.id))linked.set(l.id,[]);linked.get(l.id).push(mount);
  }
  structured.push({sourceRef:'context:'+c.id,id:c.id,title:c.title,revision:c.revision,projectIds:c.projectIds||[],historicalProjectIds:c.historicalProjectIds||[],scopeRefs:c.scopeRefs||[],status:c.status,mode:s.mode,position:active?store().position(s):null,problemCount:s.problems.length,links});
 }
 const bases=dojos.map(d=>({...d,sourceRef:'dojo:'+d.id,integration:{mode:(linked.get(d.id)||[]).some(l=>l.mode==='active')?'linked':(linked.get(d.id)||[]).length?'shadow-link':'native-adapter',mounts:linked.get(d.id)||[],writeAuthority:'exploration_base',outcomeAuthority:'existing dojo contract',releaseAuthority:'existing approval gate'}}));
 const active=bases.filter(d=>d.status==='active');
 return {structured,dojos:bases,counts:{structured:structured.length,activeDojo:active.length,linkedActive:active.filter(d=>d.integration.mode==='linked').length,adapterActive:active.filter(d=>d.integration.mode!=='linked').length},missingLinks:[...linked.keys()].filter(id=>!bases.some(d=>d.id===id)),note:'All dojos are represented without duplicating H/R/T records or changing evaluation/release gates. Native-adapter is a read federation, not migrated write ownership.'};
}
async function get(input={}){
 const [c,d]=await Promise.all([require('./contextRegistry').list({}),require('./explorationBaseStore').list({})]);
 const contexts=c.items||[],dojos=d.items||[];
 const result=project(contexts,dojos);
 if(input.projectId){const id=store().id(input.projectId);return {...result,structured:result.structured.filter(x=>scopes.legacyReadMatches(x,id)),dojos:result.dojos.filter(x=>scopes.legacyReadMatches(x,id)),filterProjectId:id,note:result.note+' Counts refer to the unfiltered catalog.'};}
 return {...result,contextCoverage:contexts.length>=250?'possibly_truncated':'loaded'};
}
module.exports={project,get};
