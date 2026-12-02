'use strict';
const {execFileSync}=require('node:child_process');
function shouldSkip(env, paths) {
  if(env.NETLIFY_FORCE_BUILD==='1'||env.TURSO_MIGRATE_ON_BUILD==='1'||env.NETLIFY_FORCE_PREVIEW==='1')return false;
  if(env.CONTEXT==='deploy-preview'){
    const head=env.HEAD||env.BRANCH||'';
    return Boolean(head)&&!head.startsWith('preview/');
  }
  if(env.CONTEXT!=='production')return false;
  const a=env.CACHED_COMMIT_REF,b=env.COMMIT_REF;
  if(!/^[a-f0-9]{40}$/i.test(a||'')||!/^[a-f0-9]{40}$/i.test(b||'')||a===b)return false;
  if(!Array.isArray(paths)||!paths.length)return false;
  return paths.every(p=>p==='README.md'||p==='CLAUDE.md'||/^\.agents\/skills\/[^/]+\/SKILL\.md$/.test(p));
}
function run(env=process.env){
  try{
    const paths=env.CONTEXT==='production'&&env.CACHED_COMMIT_REF!==env.COMMIT_REF&&/^[a-f0-9]{40}$/i.test(env.CACHED_COMMIT_REF||'')&&/^[a-f0-9]{40}$/i.test(env.COMMIT_REF||'')
      ?execFileSync('git',['diff','--name-only','--no-renames','-z',env.CACHED_COMMIT_REF,env.COMMIT_REF,'--'],{encoding:'utf8'}).split('\0').filter(Boolean):null;
    const skip=shouldSkip(env,paths);
    console.log('[build-ignore] '+(skip?'skip':'build'));
    return skip?0:1;
  }catch(e){console.warn('[build-ignore] unable to determine changes; build');return 1;}
}
if(require.main===module)process.exitCode=run();
module.exports={shouldSkip,run};
