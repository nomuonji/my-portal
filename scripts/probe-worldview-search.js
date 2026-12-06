'use strict';
const {request}=require('./sync-worldview-embedding');
const {makeProof}=require('../functions/selfModelEmbeddingRelease');
async function call(action){const raw='{}';return request(action,raw,makeProof(n=>process.env[n],action,raw));}
async function main(){
 if(process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_REPOSITORY!=='nomuonji/my-portal'||process.env.GITHUB_REF!=='refs/heads/main')throw Error('TRUSTED_RUNNER_REQUIRED');
 let ready=false;for(let i=0;i<36;i++){try{const r=await call('status');if(r.status===200&&r.data.searchProbe===true){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,10000));}if(!ready)throw Error('DEPLOYMENT_NOT_READY');
 const r=await call('search-probe');if(r.status!==200)throw Error('PROBE_HTTP_'+r.status);
 const d=r.data;const reason=typeof d.reason==='string'&&/^SELF_MODEL_[A-Z_]+$/.test(d.reason)?d.reason:'none';
 console.log('SELF_MODEL_SEARCH_PROBE mode='+(['semantic','lexical'].includes(d.mode)?d.mode:'invalid')+' reason='+reason+' revision='+Number(d.sourceRevision)+' matches='+Number(d.matchCount)+' related='+Number(d.relatedCount)+' finite='+Boolean(d.finiteScores)+' elapsed_ms='+Number(d.elapsedMs));
 if(d.mode!=='semantic'||d.matchCount!==3||!d.finiteScores)throw Error('SEMANTIC_SEARCH_NOT_VERIFIED');
}
main().catch(e=>{console.error('SELF_MODEL_SEARCH_FAILED '+(/^[A-Z_0-9]+$/.test(e.message)?e.message:'NETWORK_OR_RUNTIME'));process.exitCode=1;});
