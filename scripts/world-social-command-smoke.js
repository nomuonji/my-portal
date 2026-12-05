'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {runSocialCommand}=require('../functions/worldSocialCommand');
const {replaySocial}=require('../functions/worldSocialReplay');
const s=()=>({seed:1,rounds:2,actors:[
 {id:'a',goal:'send secret report',voice:'plain',balance:0,modelRefs:[]},
 {id:'b',goal:'verify before acting',voice:'skeptical',balance:0,modelRefs:[]}],
 facts:[{id:'secret',text:'PRIVATE_CANARY_X',audience:['a']}],relations:[{from:'a',to:'b',kind:'peer'}],institutions:[]});
function run(input,code,options={}){return runSocialCommand(input,{command:process.execPath,args:['-e',code],providerLabel:'synthetic-test-not-LLM',...options});}
const pre=`const fs=require('node:fs');const p=JSON.parse(fs.readFileSync(0,'utf8')),v=p.view;const out=x=>console.log(JSON.stringify(x));`;
test('real child processes receive only actor-scoped inputs and fresh workspace; trace replays exactly',async()=>{
 const r=await run(s(),pre+`
 if(fs.existsSync('state')||fs.readdirSync('.').length||process.env.HOME!==process.cwd())process.exit(9);
 fs.writeFileSync('state','written');
 if(v.actor.id==='b'&&v.round===0&&JSON.stringify(p).includes('PRIVATE_CANARY_X'))process.exit(10);
 if(v.actor.id==='a'&&v.round===0)out({kind:'message',to:'b',text:'I have a report',evidence:['fact:secret']});
 else if(v.actor.id==='b'&&v.round===1){if(!v.knowledge.some(x=>x.kind==='REPORTED_CLAIM')||v.knowledge.some(x=>x.id==='fact:secret'))process.exit(11);out({kind:'interpret',text:'A report is not proof',evidence:[v.knowledge[0].id]});}
 else out({kind:'pass'});`);
 assert.equal(r.execution.callCount,4);assert.equal(r.execution.failedCalls,0);
 assert.equal(r.execution.providerIdentityVerified,false);
 assert.equal(new Set(r.execution.receipts.map(x=>x.inputHash)).size,4);
 assert.ok(r.execution.receipts.every(x=>/^[a-f0-9]{64}$/.test(x.outputHash)));
 assert.equal(r.events.filter(e=>e.kind==='rejected').length,0);
 assert.equal(r.actors[1].beliefs[0].text,'A report is not proof');
 const {execution,...trace}=r;
 assert.deepEqual(await replaySocial({scenario:r.scenario,actions:r.actionJournal}),trace);
});
test('invalid output, invented evidence, and process failures are preserved as replayable rejection',async()=>{
 const r=await run(s(),pre+`
 if(v.round===0&&v.actor.id==='a')console.log('not-json');
 else if(v.round===0&&v.actor.id==='b')out({kind:'interpret',text:'I know it',evidence:['fact:secret']});
 else if(v.actor.id==='a')process.exit(7);
 else out({kind:'pass'});`);
 assert.equal(r.execution.failedCalls,2);
 assert.equal(r.events.filter(e=>e.kind==='rejected').length,3);
 assert.equal(r.actionJournal.filter(e=>e.action===null).length,3);
 const {execution,...trace}=r;assert.deepEqual(await replaySocial({scenario:r.scenario,actions:r.actionJournal}),trace);
});
test('bounded command execution times out and rejects large output, with no silent fallback',async()=>{
 const input=s();input.rounds=1;
 const r=await run(input,pre+`if(v.actor.id==='a')setInterval(()=>{},100);else console.log('x'.repeat(17000));`,{timeoutMs:700});
 assert.deepEqual(r.execution.receipts.map(x=>x.error),['TIMEOUT','OUTPUT_LIMIT']);
 assert.equal(r.execution.failedCalls,2);
 await assert.rejects(runSocialCommand(input,{command:'node',providerLabel:'x'}),/INVALID_PROVIDER_CONFIG/);
 const big=s();big.rounds=20;big.actors.push({id:'c',goal:'x',voice:'x',balance:0,modelRefs:[]});
 await assert.rejects(run(big,'process.exit(1)'),/CALL_BUDGET_EXCEEDED/);
});
