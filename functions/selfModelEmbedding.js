'use strict';
const {createHash}=require('node:crypto');
const MODEL={model:'cl-nagoya/ruri-v3-310m',revision:'18b60fb8c2b9df296fb4212bb7d23ef94e579cd3',dimension:768,role:'document',normalized:true,chunkSize:360,overlap:60};
const KINDS=new Set(['explicit','explicit_reaction','self_report','experience_report']);
const hash=text=>createHash('sha256').update(text,'utf8').digest('hex');
function fail(){throw Object.assign(Error('SELF_MODEL_EMBEDDING_INVALID'),{status:400});}
function chunks(records){
 const rows=[];
 for(const r of records){
  const d=r.data;
  if(r.kind!=='evidence'||!KINDS.has(d.evidenceKind)||typeof d.statement!=='string'||!d.statement.trim())continue;
  const chars=Array.from(d.statement);
  for(let start=0;start<chars.length;start+=300){
   const end=Math.min(start+360,chars.length);
   rows.push({id:r.id+':'+start,recordId:r.id,start,end,sha256:hash(chars.slice(start,end).join('')),verbatim:d.verbatim===true});
   if(end===chars.length)break;
  }
 }
 return rows;
}
function decode(s){
 if(typeof s!=='string'||s.length!==4096||!/^[A-Za-z0-9+/]+$/.test(s))fail();
 const b=Buffer.from(s,'base64');
 if(b.length!==3072||b.toString('base64')!==s)fail();
 const v=Array.from({length:768},(_,i)=>b.readFloatLE(i*4));
 const norm=v.reduce((a,x)=>a+x*x,0);
 if(!Number.isFinite(norm)||Math.abs(Math.sqrt(norm)-1)>.002)fail();
 return v;
}
function validate(index,records,revision){
 if(!index||index.schemaVersion!==1||index.sourceRevision!==revision||!index.embedding||Object.keys(MODEL).some(k=>index.embedding[k]!==MODEL[k])||Object.keys(index.embedding).length!==Object.keys(MODEL).length||!Array.isArray(index.rows))fail();
 const required=chunks(records),byId=new Map(index.rows.map(r=>[r.id,r]));
 if(!required.length||required.length!==index.rows.length||byId.size!==required.length||required.length>150)fail();
 const rows=required.map(r=>{
  const x=byId.get(r.id);
  if(!x||Object.keys(r).some(k=>x[k]!==r[k])||!Number.isFinite(x.x)||!Number.isFinite(x.y)||Math.abs(x.x)>4||Math.abs(x.y)>4)fail();
  decode(x.vector);
  return {...r,vector:x.vector,x:x.x,y:x.y};
 });
 const result={schemaVersion:1,embedding:MODEL,sourceRevision:revision,rows};
 if(Buffer.byteLength(JSON.stringify(result))>700000)fail();
 return result;
}
function prior(index){
 if(!index||index.schemaVersion!==1||!index.embedding||Object.keys(MODEL).some(k=>index.embedding[k]!==MODEL[k])||!Array.isArray(index.rows))return null;
 try{return {schemaVersion:1,embedding:MODEL,sourceRevision:index.sourceRevision,rows:index.rows.map(r=>({sha256:r.sha256,vector:decode(r.vector)}))};}catch{return null;}
}
module.exports={MODEL,KINDS,chunks,decode,validate,prior};
