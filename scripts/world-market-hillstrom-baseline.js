'use strict';
// Public historical RCT: Hillstrom MineThatData 2008. This is a retrospective
// baseline benchmark, NOT a simulation forecast or a prospective P3 result.
// Fixed file-order split: every fifth row held out. Only pre-treatment history,
// recency and randomized treatment used; never visit, spend or other outcomes.
function parseLine(line){
 const fields=[];let field='',quoted=false;
 for(let i=0;i<line.length;i++){
  const ch=line[i];
  if(ch==='"'){if(quoted&&line[i+1]==='"'){field+='"';i++;}else quoted=!quoted;}
  else if(ch===','&&!quoted){fields.push(field);field='';}
  else field+=ch;
 }
 if(quoted)throw Error('unterminated quoted field');
 fields.push(field);return fields;
}
function benchmark(csv){
 const lines=csv.trim().split(/\r?\n/);
 if(lines[0]!=='recency,history_segment,history,mens,womens,zip_code,newbie,channel,segment,visit,conversion,spend'||lines.length!==64001)throw Error('unexpected source dataset');
 const arms=new Set(["Mens E-Mail","Womens E-Mail","No E-Mail"]);
 const pooled=new Map(),strata=new Map(),test=[];
 const add=(map,k,y)=>{const r=map.get(k)||{n:0,y:0};r.n++;r.y+=y;map.set(k,r);};
 for(let i=1;i<lines.length;i++){
  const p=parseLine(lines[i]);
  const rec=Number(p[0]),history=Number(p[2]),arm=p[8],y=Number(p[10]);
  if(p.length!==12||!Number.isInteger(rec)||rec<1||rec>12||!Number.isFinite(history)||history<0||!arms.has(arm)||!['0','1'].includes(p[10]))throw Error('invalid source row '+i);
  const group=JSON.stringify([arm,rec<=3,history>=200]);
  if(i%5===0)test.push({arm,group,y});
  else{add(pooled,arm,y);add(strata,group,y);}
 }
 const score=()=>({n:0,y:0,predicted:0,brier:0,logLoss:0});
 const totals={pooled:score(),stratified:score()},byArm={};
 function assess(r,y,p){const q=Math.max(1e-12,Math.min(1-1e-12,p));r.n++;r.y+=y;r.predicted+=p;r.brier+=(p-y)**2;r.logLoss-=y*Math.log(q)+(1-y)*Math.log(1-q);}
 for(const x of test){
  const a=pooled.get(x.arm),g=strata.get(x.group)||{n:0,y:0};
  if(!a)throw Error('missing training arm');
  const p=a.y/a.n,q=(g.y+20*p)/(g.n+20);
  const group=byArm[x.arm]??=( {pooled:score(),stratified:score()} );
  assess(totals.pooled,x.y,p);assess(totals.stratified,x.y,q);
  assess(group.pooled,x.y,p);assess(group.stratified,x.y,q);
 }
 function summarize(r){return {n:r.n,purchases:r.y,observedRate:r.y/r.n,predictedRate:r.predicted/r.n,brier:r.brier/r.n,logLoss:r.logLoss/r.n};}
 function summarizePair(p){return {pooled:summarize(p.pooled),stratified:summarize(p.stratified)};}
 return {classification:'RETROSPECTIVE_OBSERVED_BASELINE_ONLY',trainingRows:lines.length-1-test.length,holdoutRows:test.length,
  split:'one-based data row modulo 5 = 0 held out',features:'randomized arm, recency <= 3 months, prior spend >= 200 USD; 20 prior pseudo-counts at training arm rate',totals:summarizePair(totals),
  byArm:Object.fromEntries(Object.entries(byArm).map(([k,v])=>[k,summarizePair(v)])),
  worldModelCapabilityVerified:false};
}
module.exports={benchmark,parseLine};
if(require.main===module){
 try{if(process.argv.length!==3)throw Error('Usage: node scripts/world-market-hillstrom-baseline.js <original.csv>');console.log(JSON.stringify(benchmark(require('node:fs').readFileSync(process.argv[2],'utf8')),null,2));}
 catch(e){console.error(e.message);process.exitCode=1;}
}
