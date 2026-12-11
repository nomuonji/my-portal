'use strict';
const {createHash}=require('node:crypto');
const {getDocumentDb}=require('./documentDb');
const COLLECTION='marketReality';
const CONTEXT_ID='market-reality-db';
const hash=s=>createHash('sha256').update(s).digest('hex');
const invalid=()=>{throw Object.assign(Error('MARKET_REALITY_INVALID_INPUT'),{status:400});};
const check=x=>{if(!x)invalid();};
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const fields=(v,keys)=>{check(plain(v)&&Object.keys(v).every(k=>keys.includes(k)));};
function str(v,max,optional=false){if(optional&&(v==null||v===''))return null;check(typeof v==='string'&&v.trim().length>0&&v.length<=max);return v.trim();}
function date(v,optional=false){if(optional&&(v==null||v===''))return null;check(typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v));const d=new Date(v+'T00:00:00Z');check(!Number.isNaN(+d)&&d.toISOString().slice(0,10)===v);return v;}
const types=['csv','xlsx','dashboard','api','owner','manual'];
const aggregates=['sum','none'];
function normalizeReport(input){
 fields(input,['business','source','series','sourceType','sourceRef','observedOn','periodLabel','aggregation','note','columns','rows']);
 const out={business:str(input.business,120),source:str(input.source,120),series:str(input.series,120),sourceType:input.sourceType,sourceRef:str(input.sourceRef,500),observedOn:date(input.observedOn),periodLabel:str(input.periodLabel,160),aggregation:input.aggregation||'none',note:str(input.note,1500,true)};
 check(types.includes(out.sourceType)&&['none','disjoint'].includes(out.aggregation));
 check(Array.isArray(input.columns)&&input.columns.length>0&&input.columns.length<=30);
 out.columns=input.columns.map(c=>{
  if(Array.isArray(c)){check(c.length===3);c={name:c[0],unit:c[1],aggregate:c[2]};}
  fields(c,['name','unit','aggregate']);
  const col={name:str(c.name,100),unit:str(c.unit,32),aggregate:c.aggregate||'none'};
  check(aggregates.includes(col.aggregate));
  if(col.aggregate==='sum')check(!['%','percent','ratio','local_currency','rate'].includes(col.unit.toLowerCase()));
  return col;
 });
 check(new Set(out.columns.map(c=>c.name)).size===out.columns.length);
 check(Array.isArray(input.rows)&&input.rows.length>0&&input.rows.length<=150);
 const rowKey=r=>JSON.stringify([r.subject,r.from,r.to,r.paymentDate,r.periodLabel,r.currency]);
 out.rows=input.rows.map(r=>{
  if(Array.isArray(r)){check(r.length===8);r={subject:r[0],from:r[1],to:r[2],paymentDate:r[3],periodLabel:r[4],currency:r[5],note:r[6],values:r[7]};}
  fields(r,['subject','from','to','paymentDate','periodLabel','currency','note','values']);
  const row={subject:str(r.subject,240),from:date(r.from,true),to:date(r.to,true),paymentDate:date(r.paymentDate,true),periodLabel:str(r.periodLabel,160,true),currency:str(r.currency,12,true),note:str(r.note,800,true)};
  check(!row.from||!row.to||row.from<=row.to);
  check(row.periodLabel||row.from||row.to||row.paymentDate);
  check(Array.isArray(r.values)&&r.values.length===out.columns.length&&r.values.every(v=>v===null||(typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=1e15)));
  row.values=r.values.map(v=>Object.is(v,-0)?0:v);
  if(out.columns.some((c,i)=>c.unit==='local_currency'&&row.values[i]!==null))check(row.currency&&/^[A-Z]{3}$/.test(row.currency));
  return row;
 }).sort((a,b)=>rowKey(a)<rowKey(b)?-1:rowKey(a)>rowKey(b)?1:0);
 check(new Set(out.rows.map(rowKey)).size===out.rows.length);
 // Never claim a disjoint time series when rows for the same subject overlap.
 if(out.aggregation==='disjoint'){
  for(let i=0;i<out.rows.length;i++)for(let j=i+1;j<out.rows.length;j++){
   const a=out.rows[i],b=out.rows[j];
   if(a.subject===b.subject){
    check((a.to&&b.from&&a.to<b.from)||(b.to&&a.from&&b.to<a.from));
   }
  }
 }
 check(Buffer.byteLength(JSON.stringify(out),'utf8')<=200000);
 return out;
}
function canonical(v){
 if(Array.isArray(v))return v.map(canonical);
 if(plain(v))return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));
 return v;
}
function idFor(report){return report.observedOn+'-'+hash(JSON.stringify(canonical(report)));}
function totals(report){
 if(report.aggregation!=='disjoint')return null;
 return report.columns.map((c,i)=>{
  if(c.aggregate!=='sum')return null;
  const values=report.rows.map(r=>r.values[i]);
  return values.some(v=>v===null)?null:values.reduce((a,b)=>a+b,0);
 });
}
function csvCells(text){
 check(typeof text==='string'&&text.length<=300000);
 text=text.replace(/^\uFEFF/,'');
 const rows=[];let row=[],cell='',quoted=false,closed=false;
 const push=()=>{row.push(cell);cell='';closed=false;};
 const line=()=>{push();if(row.some(s=>s!==''))rows.push(row);row=[];};
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(quoted){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else cell+=c;continue;}
  if(c===','){push();continue;}
  if(c==='\r'||c==='\n'){if(c==='\r'&&text[i+1]==='\n')i++;line();continue;}
  check(!closed);
  if(c==='"'){check(cell==='');quoted=true;}else cell+=c;
 }
 check(!quoted);if(row.length||cell.length||closed)line();return rows;
}
function reportFromCsv(metadata,csv){
 fields(metadata,['business','source','series','sourceType','sourceRef','observedOn','periodLabel','aggregation','note','columns']);
 check(Array.isArray(metadata.columns));
 const header=['subject','from','to','paymentDate','periodLabel','currency','note',...metadata.columns.map(c=>Array.isArray(c)?c[0]:c.name)];
 const [head,...rows]=csvCells(csv);
 check(head&&head.length===header.length&&head.every((c,i)=>c===header[i]));
 return normalizeReport({...metadata,rows:rows.map(r=>{
  check(r.length===header.length);
  return [...r.slice(0,7).map(s=>s===''?null:s),r.slice(7).map(s=>{
   if(s.trim()==='')return null;
   check(/^-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(s.trim()));
   return Number(s);
  })];
 })});
}
function createStore(dbFactory=()=>getDocumentDb(process.env.AGENT_IDEAS_DATABASE_ID||'(default)')){
 function collection(uid){check(typeof uid==='string'&&uid.length>0);return dbFactory().collection(COLLECTION+'/'+hash(uid)+'/reports');}
 async function importReports(uid,input){
  fields(input,['reports','report','csv','confirm']);
  check(input.confirm===true);
  const normalized=input.csv!==undefined?(check(input.reports===undefined),[reportFromCsv(input.report,input.csv)]):(check(input.report===undefined&&Array.isArray(input.reports)&&input.reports.length>0&&input.reports.length<=12),input.reports.map(normalizeReport));
  check(Buffer.byteLength(JSON.stringify(normalized),'utf8')<=600000);
  const entries=[...new Map(normalized.map(report=>[idFor(report),report])).entries()];
  const col=collection(uid),db=dbFactory(),refs=entries.map(([id])=>col.doc(id));
  return db.runTransaction(async tx=>{
   const existing=await Promise.all(refs.map(ref=>tx.get(ref)));
   const ids=[];let created=0;
   for(let i=0;i<entries.length;i++){
    const [id,report]=entries[i];
    if(existing[i].exists){const old=existing[i].data();check(old.ownerId===uid&&old.id===id&&idFor(old.report)===id);}
    else{tx.set(refs[i],{id,ownerId:uid,schemaVersion:1,report,createdAt:new Date().toISOString()});created++;}
    ids.push(id);
   }
   return {created,reused:entries.length-created,ids,rows:entries.reduce((n,[,r])=>n+r.rows.length,0)};
  });
 }
 async function list(uid,input={}){
  fields(input,['business','source','series','from','to','cursor','limit']);
  const business=str(input.business,120,true),source=str(input.source,120,true),series=str(input.series,120,true),from=date(input.from,true),to=date(input.to,true);
  check(!from||!to||from<=to);
  const limit=input.limit??20;check(Number.isInteger(limit)&&limit>=1&&limit<=50);
  const cursor=str(input.cursor,80,true);check(!cursor||/^\d{4}-\d{2}-\d{2}-[a-f0-9]{64}$/.test(cursor));
  let query=collection(uid).orderBy('id','desc');
  if(cursor)query=query.startAfter(cursor);
  const scan=await query.limit(201).get(),items=[];let consumed=0,last=null;
  for(const snap of scan.docs.slice(0,200)){
   const d=snap.data();check(d.ownerId===uid&&d.id===snap.id);
   consumed++;last=d.id;
   const r=d.report;
   if((!business||business===r.business)&&(!source||source===r.source)&&(!series||series===r.series)&&(!from||r.observedOn>=from)&&(!to||r.observedOn<=to)){
    const {rows,...summary}=r;items.push({id:d.id,...summary,rowCount:rows.length});
    if(items.length===limit)break;
   }
  }
  return {items,nextCursor:scan.docs.length>consumed?last:null,scanned:consumed};
 }
 async function get(uid,input){
  fields(input,['id']);const id=str(input.id,80);check(/^\d{4}-\d{2}-\d{2}-[a-f0-9]{64}$/.test(id));
  const snap=await collection(uid).doc(id).get();
  if(!snap.exists)throw Object.assign(Error('MARKET_REALITY_NOT_FOUND'),{status:404});
  const d=snap.data();check(d.ownerId===uid&&d.id===id&&idFor(d.report)===id);
  return {id,report:d.report,totals:totals(d.report),createdAt:d.createdAt};
 }
 async function initialize(uid,input){
  fields(input,['confirm']);check(input.confirm===true);
  const snap=await dbFactory().collection('contexts').doc(CONTEXT_ID).get();
  if(!snap.exists)throw Object.assign(Error('MARKET_REALITY_IMPORT_NOT_STAGED'),{status:409});
  let stage;try{stage=JSON.parse(snap.data().currentState);}catch{throw Object.assign(Error('MARKET_REALITY_IMPORT_NOT_STAGED'),{status:409});}
  check(stage.kind==='market-reality-initial-import-v1'&&Array.isArray(stage.reports));
  const result=await importReports(uid,{reports:stage.reports,confirm:true});
  const verified=await Promise.all(result.ids.map(id=>get(uid,{id})));
  check(verified.reduce((n,d)=>n+d.report.rows.length,0)===result.rows);
  return {...result,verified:true,contextRevision:snap.data().revision};
 }
 return {importReports,list,get,initialize};
}
const store=createStore();
module.exports={...store,createStore,normalizeReport,reportFromCsv,idFor,totals,COLLECTION};
