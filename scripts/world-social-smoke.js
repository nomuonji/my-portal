'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {runSocial,projectModel}=require('../functions/worldSocialEngine');
const example=()=>({seed:17,rounds:3,
 actors:[{id:'a',goal:'protect the venue',voice:'practical',balance:0,modelRefs:[]},
 {id:'b',goal:'win recognition',voice:'competitive',balance:0,modelRefs:[]},
 {id:'c',goal:'avoid debt',voice:'plain',balance:0,modelRefs:[]}],
 facts:[{id:'permit',text:'A holds the only permit',audience:['a']},{id:'announcement',text:'One grant is available',audience:'public'}],
 relations:[{from:'a',to:'b',kind:'colleague'},{from:'b',to:'c',kind:'colleague'},{from:'a',to:'c',kind:'colleague'}],
 institutions:[{id:'fund',members:['a','b'],rule:'permit holder may claim 10',pool:10,grant:10,perRound:1,requiresFact:'permit'}]});
const pass={kind:'pass'};
test('private facts, reported claims and contrary interpretations remain separate; no same-round information leakage',async()=>{
 const observed={};
 const r=await runSocial(example(),{provider:v=>{
   observed[v.round+v.actor.id]=v;
   if(v.round===0&&v.actor.id==='a')return {kind:'message',to:'b',text:'I have a permit',evidence:['fact:permit']};
   if(v.round===1&&v.actor.id==='a')return {kind:'interpret',text:'The permit is a duty',evidence:['fact:permit']};
   if(v.round===1&&v.actor.id==='b')return {kind:'interpret',text:'The permit is an unfair advantage',evidence:[v.knowledge.find(x=>x.kind==='REPORTED_CLAIM').id]};
   if(v.round===2&&v.actor.id==='b')return {kind:'claim',institutionId:'fund',evidence:['fact:permit']};
   if(v.round===2&&v.actor.id==='a')return {kind:'claim',institutionId:'fund',evidence:['fact:permit']};
   return pass;
 }});
 assert.ok(!observed['0b'].knowledge.some(x=>x.kind==='REPORTED_CLAIM'));
 assert.ok(observed['1b'].knowledge.some(x=>x.kind==='REPORTED_CLAIM'));
 assert.ok(!observed['1b'].knowledge.some(x=>x.id==='fact:permit'));
 assert.ok(!observed['2c'].knowledge.some(x=>x.kind==='REPORTED_CLAIM'));
 assert.equal(r.actors[0].beliefs[0].text,'The permit is a duty');
 assert.equal(r.actors[1].beliefs[0].text,'The permit is an unfair advantage');
 assert.deepEqual(r.actors[1].events.filter(e=>e.kind==='rejected').map(e=>e.round),[2]);
 assert.equal(r.actors[0].actor.balance,10);assert.equal(r.pools.fund,0);
 assert.equal(r.actors[1].actor.balance,0);assert.ok(!r.actors[2].events.some(e=>e.kind==='claim-granted'));
 assert.ok(!observed['0b'].actor.models.some(m=>m.id==='a'));
});
test('scarce institutional resources create real effects; no same-round spending of incoming money',async()=>{
 const s=example();s.rounds=2;s.facts[0].audience='public';
 const run=async input=>runSocial(input,{provider:v=>v.round===0&&v.actor.id!=='c'?{kind:'claim',institutionId:'fund',evidence:['fact:permit']}:
  v.round===1&&v.actor.id!=='c'?{kind:'transfer',to:'c',amount:10}:pass});
 const r=await run(s);
 assert.equal(r.events.filter(x=>x.kind==='claim-granted').length,1);
 assert.equal(r.events.filter(x=>x.kind==='claim-denied').length,1);
 assert.equal(r.events.filter(x=>x.kind==='transfer').length,1);
 assert.equal(r.events.filter(x=>x.kind==='transfer-denied').length,1);
 assert.equal(r.actors.find(a=>a.actor.id==='c').actor.balance,10);assert.equal(r.pools.fund,0);
 assert.deepEqual(await run({...s,actors:[...s.actors].reverse(),relations:[...s.relations].reverse()}),r);
 const chain=example();chain.rounds=1;chain.actors[0].balance=10;
 const x=await runSocial(chain,{provider:v=>v.actor.id==='a'?{kind:'transfer',to:'b',amount:10}:v.actor.id==='b'?{kind:'transfer',to:'c',amount:10}:pass});
 assert.equal(x.actors[1].actor.balance,10);assert.equal(x.actors[2].actor.balance,0);
 assert.equal(x.events.filter(e=>e.kind==='transfer-denied').length,1);
 assert.equal(x.actors.reduce((sum,a)=>sum+a.actor.balance,0)+x.pools.fund,x.initialTotal);
});
test('malformed action, invented evidence, unauthorized recipient and mutated view fail closed',async()=>{
 const s=example();s.rounds=1;
 const r=await runSocial(s,{provider:v=>{
   if(v.actor.id==='a'){v.actor.balance=100;return {kind:'transfer',to:'c',amount:100};}
   if(v.actor.id==='b'){v.knowledge.push({id:'fact:permit'});return {kind:'claim',institutionId:'fund',evidence:['fact:permit']};}
   return {kind:'message',to:'a',text:'unauthorized',evidence:[]};
 }});
 assert.equal(r.actors[0].actor.balance,0);assert.equal(r.pools.fund,10);
 assert.equal(r.events.filter(e=>e.kind==='rejected').length,2);
 assert.equal(r.events.filter(e=>e.kind==='transfer-denied').length,1);
 assert.ok(r.events.every(e=>!e.text));
});
test('actual model shape projection keeps only scoped qualitative evidence and rejects contrast refs',async()=>{
 const s=example();s.rounds=1;
 const ref={id:'example-model',version:'1.0',revision:3};
 s.actors[0].modelRefs=[ref];s.actors[1].modelRefs=[ref];
 const model={...ref,name:'Example',summary:'Summary',definition:{model:'Definition',notAssumed:['Not a person']},
  thinking:[{statement:'Claim',label:'COUNTEREVIDENCE',evidenceRefs:['source']}],
  objectives:{reach:['Notice'],conversion:['Buy']},preferences:{like:['Evidence']},
  personas:[{key:'composite',isComposite:true,phrases:['Really?']},{key:'private',isComposite:false,phrases:['PRIVATE']}],
  voices:[{quote:'PRIVATE_RAW_QUOTE'}],provenance:{secret:'PRIVATE'}};
 let calls=0;
 const r=await runSocial(s,{resolver:async()=>{calls++;return {model}},provider:v=>{if(v.actor.id==='c')assert.deepEqual(v.actor.models,[]);return pass;}});
 assert.equal(calls,1);
 assert.equal(r.actors[0].actor.models[0].thinking[0].label,'COUNTEREVIDENCE');
 assert.equal(r.actors[0].actor.models[0].compositeExamples.length,1);
 assert.ok(!JSON.stringify(projectModel(model)).includes('PRIVATE'));
 await assert.rejects(()=>runSocial(s,{provider:()=>pass,resolver:async()=>({model:{...model,revision:4}})}),/MODEL_MISMATCH/);
 await assert.rejects(()=>runSocial(s,{provider:()=>pass,resolver:async()=>({model:{...model,definition:{contrast:{role:'negative_comparison'}}}})}),/CONTRAST_ONLY/);
});

test('preview only selected actor at boundary; explicit complete action prefix and replay equality',async()=>{
 const {replaySocial}=require('../functions/worldSocialReplay');
 const scenario=example();scenario.rounds=2;
 const actions=[{round:0,actor:'a',action:{kind:'message',to:'b',text:'I hold the permit',evidence:['fact:permit']}},
   {round:0,actor:'b',action:pass},{round:0,actor:'c',action:pass}];
 const b=await replaySocial({scenario,actions},{actorId:'b',round:1});
 assert.deepEqual(Object.keys(b).sort(),['label','view']);
 assert.equal(b.view.actor.id,'b');
 assert.ok(b.view.knowledge.some(x=>x.kind==='REPORTED_CLAIM'));
 assert.ok(!JSON.stringify(b).includes('A holds the only permit'));
 await assert.rejects(()=>replaySocial({scenario,actions:actions.slice(0,2)},{actorId:'b',round:1}),/explicit proposal/);
 await assert.rejects(()=>replaySocial({scenario,actions:[...actions,actions[0]]},{actorId:'b',round:1}),/duplicate replay/);
 const complete=[...actions,...scenario.actors.map(a=>({round:1,actor:a.id,action:pass}))];
 const x=await replaySocial({scenario,actions:complete});
 assert.equal(x.events.length,1);
 assert.deepEqual(await replaySocial({scenario,actions:[...complete].reverse()}),x);
 await assert.rejects(()=>replaySocial({scenario,actions:complete},{actorId:'b',round:1}),/beyond requested replay prefix/);
});

test('exhibition fixture exercises scoped CLI preview and complete replay',()=>{
 const {execFileSync}=require('node:child_process'),path=require('node:path'),fs=require('node:fs'),os=require('node:os');
 const cli=path.join(__dirname,'world-social.js'),fixture=path.join(__dirname,'fixtures/world-social-exhibition.json');
 const result=JSON.parse(execFileSync(process.execPath,[cli,fixture],{encoding:'utf8'}));
 assert.equal(result.label,'SYNTHETIC_SOCIAL_TRACE');
 assert.equal(result.pools['venue-fund'],0);
 assert.equal(result.actors.find(a=>a.actor.id==='vendor').actor.balance,100);
 assert.equal(result.events.filter(e=>e.kind==='claim-granted').length,1);
 assert.equal(result.events.filter(e=>e.kind==='rejected').length,1);
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'social-preview-'));
 try{
  const p=path.join(dir,'prefix.json'),x=JSON.parse(fs.readFileSync(fixture,'utf8'));x.actions=[];
  fs.writeFileSync(p,JSON.stringify(x));
  const view=JSON.parse(execFileSync(process.execPath,[cli,p,'--view','collector','0'],{encoding:'utf8'}));
  assert.deepEqual(Object.keys(view).sort(),['label','view']);
  assert.equal(view.view.actor.id,'collector');
  assert.ok(!JSON.stringify(view).includes('署名済み補助許可は主催者だけ'));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
