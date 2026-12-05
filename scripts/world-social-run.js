#!/usr/bin/env node
'use strict';
const fs=require('node:fs');
const {runSocialCommand}=require('../functions/worldSocialCommand');
async function main(){
 const [scenarioPath,configPath,...flags]=process.argv.slice(2);
 if(!scenarioPath||!configPath||flags.length>1||flags.length===1&&flags[0]!=='--live-models')throw Error('Usage: world-social-run.js <scenario.json> <trusted-local-provider.json> [--live-models]');
 const raw=JSON.parse(fs.readFileSync(scenarioPath,'utf8')),config=JSON.parse(fs.readFileSync(configPath,'utf8'));
 if(!config||Object.keys(config).some(k=>!['command','args','providerLabel','timeoutMs'].includes(k)))throw Error('INVALID_PROVIDER_CONFIG');
 const resolver=flags.length?undefined:async()=>{throw Error('MODEL_REFS_REQUIRE_EXPLICIT_LIVE_MODELS');};
 const r=await runSocialCommand(raw,{...config,resolver});
 console.log(JSON.stringify(r,null,2));
 if(r.execution.failedCalls||r.events.some(e=>e.kind==='rejected'))process.exitCode=2;
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
