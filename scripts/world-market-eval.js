#!/usr/bin/env node
'use strict';
const fs=require('node:fs');
const {freezeForecast,evaluateForecast}=require('../functions/worldMarketEvaluation');
const {freezeNetworkForecast,evaluateNetworkForecast}=require('../functions/worldMarketForecast');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
async function main(){
  const [mode,...args]=process.argv.slice(2);
  let value;
  if(mode==='freeze'&&args.length===1)value=freezeForecast(read(args[0]));
  else if(mode==='evaluate'&&args.length===2){const input=read(args[0]);value=input.receiptHash?evaluateNetworkForecast(input,read(args[1])):evaluateForecast(input,read(args[1]));}
  else if(mode==='freeze-network'&&(args.length===1||args.length===2&&args[1]==='--live-models')){
    const resolver=args[1]==='--live-models'?undefined:async()=>{throw Error('MODEL_REFS_REQUIRE_EXPLICIT_LIVE_MODELS');};
    value=await freezeNetworkForecast(read(args[0]),{resolver});
  }else throw Error('Usage: world-market-eval.js freeze <plan-input.json> | freeze-network <network-input.json> [--live-models] | evaluate <frozen-plan.json> <holdout.json>');
  process.stdout.write(JSON.stringify(value,null,2)+'\n');
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
