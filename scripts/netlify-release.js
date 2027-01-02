'use strict';
const fs=require('node:fs');
const SITE='c9bf69ef-a9f9-44d5-bd3a-3246c2777a53';
const HOST='https://my-portal-agent.netlify.app';
const ROOT='https://api.netlify.com/api/v1/sites/'+SITE;
const FILE='/tmp/my-portal-release-state.json';
const REQUIRED=['agent-ideas-api','board-capture-api','document-db-api','imagekit-auth','mcp','prompt-api','public-content-api','social-archive-api','x-saved-posts-api'];
const assert=(v,m)=>{if(!v)throw new Error(m)};
// Only use for read-only checks. Deployment mutations must never be retried blindly.
async function readFetch(url,options={},timeout=30000,fetchImpl=fetch,wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))){
  const target=new URL(url),label=target.origin+target.pathname;
  for(let attempt=0;attempt<3;attempt++){
    try{
      const r=await fetchImpl(url,{...options,signal:AbortSignal.timeout(timeout)});
      if(![502,503,504].includes(r.status)||attempt===2)return r;
      await r.body?.cancel();
    }catch(error){
      if(attempt===2)throw new Error('Read check failed for '+label+' ('+(error.cause?.code||error.name)+')',{cause:error});
    }
    await wait([1500,4000][attempt]);
  }
}
async function api(path='',method='GET',body){
  assert(process.env.NETLIFY_AUTH_TOKEN,'Missing deploy token');
  const options={method,headers:{Authorization:'Bearer '+process.env.NETLIFY_AUTH_TOKEN,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})};
  const r=method==='GET'?await readFetch(ROOT+path,options):await fetch(ROOT+path,{...options,signal:AbortSignal.timeout(30000)});
  assert(r.ok,'Netlify API '+method+' '+path+' returned '+r.status);
  return r.json();
}
async function site(){const s=await api();assert(s.id===SITE&&s.name==='my-portal-agent','Wrong deployment site');return s}
const stopped=s=>s.build_settings?.stop_builds;
const published=s=>s.published_deploy?.id;
const save=s=>fs.writeFileSync(FILE,JSON.stringify(s),{mode:0o600});
const read=()=>JSON.parse(fs.readFileSync(FILE,'utf8'));
// The only POST here is the read-only MCP initialize smoke check.
async function request(url,options={}){return readFetch(url,{...options,redirect:'error'},45000)}
async function checkRoutes(base,full){
  for(const path of ['/imakoko','/self-improvement','/self-model']){
    const r=await request(base+path);assert(r.ok&&r.headers.get('content-type')?.includes('text/html'),'SPA route '+path+' failed');
    const html=await r.text();assert(/<div[^>]+id=["']root["']/.test(html),'SPA root missing');
  }
  const rpc=await request(base+'/mcp',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'release-smoke',version:'1'}}})});
  assert(rpc.status===401,'Unauthenticated MCP must reject access (got '+rpc.status+')');
  const privateApi=await request(base+'/api/agent-ideas?resource=world_map&detail=overview');
  assert(privateApi.status===401,'Unauthenticated API must reject access (got '+privateApi.status+')');
  const selfModel=await request(base+'/api/agent-ideas/self-model');
  assert(selfModel.status===401,'Unauthenticated Self Model API must reject access');
  if(full){
    const r=await request(base+'/mcp/health');assert(r.ok,'MCP health HTTP '+r.status);
    const h=await r.json();assert(h.ok===true&&h.firebaseCredentialsConfigured===true&&h.oauth?.configured===true,'MCP/database/OAuth health failed');
  }
}
function functionsOk(d){const names=(d.available_functions||[]).map(f=>f.name||f.n);return REQUIRED.every(n=>names.includes(n))}
async function snapshot(){
  const s=await site();assert(typeof stopped(s)==='boolean','Build status not available');assert(published(s),'No published rollback target');
  assert(!s.prevent_non_git_prod_deploys,'Site disallows direct production deployments');
  const state={before:published(s),wasStopped:stopped(s),sha:process.env.GITHUB_SHA};save(state);
  if(!state.wasStopped){
    const draft=await api('/deploys/6b10d5bdf97f1cc296adc42e');
    assert(draft.state==='ready'&&functionsOk(draft),'Verified draft unavailable');
    await checkRoutes('https://6b10d5bdf97f1cc296adc42e--my-portal-agent.netlify.app',false);
  }
  await checkRoutes(HOST,true);
  console.log('Baseline checks passed; cloud builds stopped='+state.wasStopped);
}
async function verify(){
  const state=read(),result=JSON.parse(fs.readFileSync('/tmp/my-portal-direct-prod.json','utf8'));
  const id=result.deploy_id||String(result.deploy_url||'').match(/^https:\/\/([a-f0-9]+)--my-portal-agent\.netlify\.app/)?.[1];
  assert(/^[a-f0-9]{24}$/.test(id||''),'Missing direct deploy id');state.direct=id;save(state);
  const d=await api('/deploys/'+id);
  assert(d.state==='ready'&&functionsOk(d),'Production deployment not ready or Functions missing');
  assert(published(await site())===id,'Direct deployment not published');
  await checkRoutes(HOST,true);
  if(!state.wasStopped){
    await api('','PATCH',{build_settings:{stop_builds:true}});
  }
  const s=await site();
  assert(stopped(s)===true,'Netlify cloud builds not stopped');
  assert(published(s)===id,'Published deploy changed during cutover');
  console.log('VERIFIED production='+id+' sha='+state.sha+' cloud_builds_stopped=true functions='+REQUIRED.length);
}
async function rollback(){
  if(!fs.existsSync(FILE))return;
  const state=read(),s=await site();
  const current=published(s);
  if(current!==state.before){
    const d=await api('/deploys/'+current);
    // Never revert someone else's concurrent deployment.
    if(current===state.direct||d.title==='Direct production '+state.sha){
      await api('/deploys/'+state.before+'/restore','POST');
      assert(published(await site())===state.before,'Rollback publication not confirmed');
      console.log('Restored previous deployment '+state.before);
    }else console.log('Concurrent publish detected; did not restore unrelated deployment.');
  }
  if(!state.wasStopped&&stopped(await site())===true){
    await api('','PATCH',{build_settings:{stop_builds:false}});
    assert(stopped(await site())===false,'Cloud build recovery not confirmed');
    console.log('Restored previous cloud build setting');
  }
}
module.exports={readFetch};
if(require.main===module)(async()=>{const op=process.argv[2];assert(['snapshot','verify','rollback'].includes(op),'Invalid operation');await ({snapshot,verify,rollback})[op]()})().catch(e=>{console.error(e.message);process.exitCode=1});

