#!/usr/bin/env node
'use strict';
const fs=require('node:fs');
const {replaySocial}=require('../functions/worldSocialReplay');
async function main(){
 const [path,...flags]=process.argv.slice(2);
 if(!path)throw Error('Usage: world-social.js <input.json> [--live-models] [--view actor round]');
 const live=flags[0]==='--live-models';if(live)flags.shift();
 let options={resolver:live?undefined:async()=>{throw Error('MODEL_REFS_REQUIRE_EXPLICIT_LIVE_MODELS');}};
 if(flags.length===3&&flags[0]==='--view'&&/^\d+$/.test(flags[2]))options={...options,actorId:flags[1],round:Number(flags[2])};
 else if(flags.length)throw Error('Invalid flags');
 const input=JSON.parse(fs.readFileSync(path,'utf8'));
 console.log(JSON.stringify(await replaySocial(input,options),null,2));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
