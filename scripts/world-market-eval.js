#!/usr/bin/env node
'use strict';
const fs=require('node:fs');
const {freezeForecast,evaluateForecast}=require('../functions/worldMarketEvaluation');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
try{
  const [mode,...args]=process.argv.slice(2);
  const value=mode==='freeze'&&args.length===1?freezeForecast(read(args[0])):
    mode==='evaluate'&&args.length===2?evaluateForecast(read(args[0]),read(args[1])):null;
  if(!value)throw Error('Usage: world-market-eval.js freeze <plan-input.json> | evaluate <frozen-plan.json> <holdout.json>');
  process.stdout.write(JSON.stringify(value,null,2)+'\n');
}catch(e){console.error(e.message);process.exitCode=1;}
