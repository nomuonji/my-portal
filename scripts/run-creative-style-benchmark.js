'use strict';
const {spawnSync}=require('node:child_process');
const {request}=require('./sync-worldview-embedding');
const {makeProof,action,makeGraphProof,GRAPH_LIMIT}=require('../functions/creativeStyleBenchmarkRelease');
const safeNames=new Set(['length','lexical','style_features','features_lexical','semantic','mstyle','mstyle_semantic']);
const safeMetrics=new Set(['n','positive','auc','ap','balanced','recall','specificity','top20Pass','top20N','matchedPairs','matchedPairAccuracy']);
const safeCount=n=>Number.isSafeInteger(n)&&n>=0;
function validate(result){
 if(result?.schemaVersion!==1||!['revision','ratedCount','binaryEligible','duplicatesExcluded','overlengthExcluded','n','positive','groups','missingGroup','idOrderTrain','idOrderTest'].every(k=>safeCount(result[k])))throw Error('BENCHMARK_INVALID');
 if(result.n!==result.binaryEligible-result.duplicatesExcluded-result.overlengthExcluded||result.idOrderTrain+result.idOrderTest!==result.n)throw Error('BENCHMARK_COVERAGE');
 const out=Object.fromEntries(['revision','ratedCount','binaryEligible','duplicatesExcluded','overlengthExcluded','n','positive','groups','missingGroup','idOrderTrain','idOrderTest'].map(k=>[k,result[k]]));
 out.results={};
 for(const split of ['leave_group_out','id_order_holdout']){
  out.results[split]={};
  for(const [name,m] of Object.entries(result.results?.[split]||{})){
   if(!safeNames.has(name)||Object.keys(m).some(k=>!safeMetrics.has(k)||!(m[k]===null||typeof m[k]==='number'&&Number.isFinite(m[k]))))throw Error('BENCHMARK_INVALID');
   out.results[split][name]=m;
  }
  if(Object.keys(out.results[split]).length!==safeNames.size)throw Error('BENCHMARK_INVALID');
 }
 const dir=result.directions;
 const counts=['components','mixedComponents','largestComponent','holdoutTrain','holdoutTest','purgedTrain'];
 if(!dir||!counts.every(k=>safeCount(dir[k]))||dir.holdoutTrain+dir.holdoutTest+dir.purgedTrain!==result.n)throw Error('DIRECTION_INVALID');
 out.directions=Object.fromEntries(counts.map(k=>[k,dir[k]]));out.directions.results={};
 for(const model of ['style_features','semantic','mstyle']){
  const d=dir.results?.[model];if(!d||!safeCount(d.holdoutPairComponents))throw Error('DIRECTION_INVALID');
  const row={holdoutPairComponents:d.holdoutPairComponents};
  for(const split of ['leave_component_out','id_order_holdout']){
   row[split]={};
   for(const method of ['nearest','centroid','paired','paired_ridge']){
    const m=d[split]?.[method];if(!m||!safeCount(m.n)||!safeCount(m.positive)||Object.keys(m).some(k=>!safeMetrics.has(k)||!(m[k]===null||typeof m[k]==='number'&&Number.isFinite(m[k]))))throw Error('DIRECTION_INVALID');
    row[split][method]=m;
   }
  }
  out.directions.results[model]=row;
 }
 return out;
}
async function main(){
 if(process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_REPOSITORY!=='nomuonji/my-portal'||process.env.GITHUB_REF!=='refs/heads/main')throw Error('TRUSTED_RUNNER_REQUIRED');
 const raw='{}';let input;
 let ready=false;
 for(let i=0;i<36;i++){
  try{
   const denied=await request('style-reference-status',raw);
   if(denied.status===403){
    const r=await request('style-reference-status',raw,makeGraphProof(n=>process.env[n],'style-reference-status',raw));
    if(r.status===200&&r.data.version===1){ready=true;break;}
   }
  }catch{}
  await new Promise(r=>setTimeout(r,10000));
 }
 if(!ready)throw Error('STYLE_REFERENCE_DEPLOYMENT_NOT_READY');
 for(let i=0;i<36;i++){
  try{
   const denied=await request(action,raw);
   if(denied.status===403){
    const r=await request(action,raw,makeProof(n=>process.env[n]));
    if(r.status===200&&r.data.schemaVersion===1){input=r.data;break;}
   }
  }catch{}
  await new Promise(r=>setTimeout(r,10000));
 }
 if(!input)throw Error('CORPUS_UNAVAILABLE');
 const env={};for(const k of ['PATH','HOME','USER','LANG','LC_ALL','TMPDIR','RUNNER_TEMP','VIRTUAL_ENV','LD_LIBRARY_PATH'])if(process.env[k])env[k]=process.env[k];
 Object.assign(env,{HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1',HF_HUB_DISABLE_TELEMETRY:'1',DO_NOT_TRACK:'1',TOKENIZERS_PARALLELISM:'false',OMP_NUM_THREADS:'4',PYTHONNOUSERSITE:'1'});
 const child=spawnSync('python',['scripts/creative_style_benchmark.py','--publish-references'],{input:JSON.stringify(input),env,encoding:'utf8',stdio:['pipe','pipe','pipe'],maxBuffer:2*1024*1024,timeout:15*60*1000});
 if(child.error||child.status!==0)throw Error('BENCHMARK_PROCESS_FAILED');
 const computed=JSON.parse(child.stdout),result=validate(computed);
 if(result.revision!==input.revision||result.binaryEligible!==input.rows.length)throw Error('BENCHMARK_COVERAGE');
 console.log('CREATIVE_STYLE_BENCHMARK '+JSON.stringify(result));
 const graph=computed.styleGraph,body=JSON.stringify(graph);
 if(graph?.sourceRevision!==input.revision||graph?.nodes?.length!==result.n||Buffer.byteLength(body)>GRAPH_LIMIT)throw Error('STYLE_REFERENCE_COVERAGE');
 const saved=await request('style-reference-publish',body,makeGraphProof(n=>process.env[n],'style-reference-publish',body));
 if(saved.status!==200||saved.data.count!==result.n||saved.data.sourceRevision!==input.revision)throw Error('STYLE_REFERENCE_PUBLISH_FAILED');
 const verified=await request('style-reference-status',raw,makeGraphProof(n=>process.env[n],'style-reference-status',raw));
 if(verified.status!==200||verified.data.status!=='ready'||verified.data.count!==result.n||verified.data.sourceRevision!==input.revision)throw Error('STYLE_REFERENCE_READBACK_FAILED');
 console.log('STYLE_REFERENCE_VERIFIED count='+result.n+' revision='+input.revision);
}
if(require.main===module)main().catch(e=>{console.error('CREATIVE_STYLE_BENCHMARK_FAILED '+(/^[A-Z_]+$/.test(e.message)?e.message:'RUNTIME'));process.exitCode=1;});
module.exports={validate};
