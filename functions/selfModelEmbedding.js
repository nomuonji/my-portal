'use strict';
const {createHash}=require('node:crypto');
const MODEL={model:'google/embeddinggemma-2',revision:'f9972ac22e696a105c482202646979e33e4b5a1e',dimension:768,role:'document',normalized:true,chunkSize:360,overlap:60,representation:'typed-record-v2'};
const KINDS=new Set(['explicit','explicit_reaction','self_report','experience_report']);
const LABELS={evidence:'根拠',axis:'価値観の軸',observation:'観測',hypothesis:'仮説',tension:'葛藤',trajectory:'変遷',role_model:'ロールモデル',role_aspect:'参考側面',unknown:'未解明',exploration:'探索'};
const LINK_KEYS=new Set(['evidence','evidenceRefs','axes','aspectLinks','questionRefs','counterEvidenceRefs','axisId','roleModelId','supersedes','axisKey']);
const MAX_CHUNKS=1500,SHARD_SIZE=80;
const CANARIES=['図書館で本を借りる手続き','A bicycle needs regular maintenance.','窓の断熱で熱の損失を減らす。'];
const hash=text=>createHash('sha256').update(text,'utf8').digest('hex');
function fail(){throw Object.assign(Error('SELF_MODEL_EMBEDDING_INVALID'),{status:400});}
function stable(v){if(Array.isArray(v))return v.map(stable);if(v&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])]));return v;}
function provenance(r){return r.kind==='evidence'?(KINDS.has(r.data.evidenceKind)?'owner-evidence':r.data.evidenceKind==='agent_hypothesis'?'hypothesis':'reference'):r.kind==='hypothesis'?'hypothesis':['unknown','exploration','tension'].includes(r.kind)?'open-question':'model-record';}
function recordText(r,by){
 const d=r.data;
 if(!LABELS[r.kind]||!d||typeof d!=='object')fail();
 const fields=Object.keys(d).sort().filter(k=>!LINK_KEYS.has(k)&&!(r.kind==='trajectory'&&k==='source'));
 const lines=['種別: '+LABELS[r.kind],'根拠区分: '+provenance(r)];
 for(const id of [d.axisId,d.roleModelId,...(d.axes||[])].filter(Boolean)){
  const linked=by.get(id);
  if(linked?.data?.label)lines.push('関連概念: '+linked.data.label);
 }
 for(const k of fields)lines.push(k+': '+(typeof d[k]==='string'?d[k]:JSON.stringify(stable(d[k]))));
 return lines.join('\n');
}
function chunks(records,includeText=false){
 const rows=[],by=new Map(records.map(r=>[r.id,r]));
 if(by.size!==records.length)fail();
 for(const r of records){
  const text=recordText(r,by),chars=Array.from(text);
  for(let start=0;start<chars.length;start+=300){
   const end=Math.min(start+360,chars.length),value=chars.slice(start,end).join('');
   rows.push({id:r.id+':'+start,recordId:r.id,start,end,sha256:hash(value),recordKind:r.kind,evidenceKind:r.kind==='evidence'?r.data.evidenceKind:null,provenance:provenance(r),verbatim:r.kind==='evidence'&&r.data.verbatim===true,...(includeText?{text:value}:{})});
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
function sameModel(m){return m&&Object.keys(MODEL).every(k=>m[k]===MODEL[k])&&Object.keys(m).length===Object.keys(MODEL).length;}
function validate(index,records,revision){
 if(!index||index.schemaVersion!==2||index.sourceRevision!==revision||!sameModel(index.embedding)||!Array.isArray(index.rows))fail();
 const required=chunks(records),byId=new Map(index.rows.map(r=>[r.id,r]));
 if(!required.length||required.length!==index.rows.length||byId.size!==required.length||required.length>MAX_CHUNKS)fail();
 const rows=required.map(r=>{
  const x=byId.get(r.id);
  if(!x||Object.keys(r).some(k=>x[k]!==r[k])||!Number.isFinite(x.x)||!Number.isFinite(x.y)||Math.abs(x.x)>4||Math.abs(x.y)>4)fail();
  decode(x.vector);
  return {...r,vector:x.vector,x:x.x,y:x.y};
 });
 const canaries=index.canaries;if(!Array.isArray(canaries)||canaries.length!==CANARIES.length)fail();for(const v of canaries)decode(v);
 return {schemaVersion:2,embedding:MODEL,sourceRevision:revision,rows,canaries};
}
function prior(index){
 if(!index||index.schemaVersion!==2||!sameModel(index.embedding)||!Array.isArray(index.rows))return null;
 try{return {schemaVersion:2,embedding:MODEL,sourceRevision:index.sourceRevision,rows:index.rows.map(r=>({sha256:r.sha256,vector:decode(r.vector)}))};}catch{return null;}
}
module.exports={MODEL,CANARIES,KINDS,LABELS,MAX_CHUNKS,SHARD_SIZE,chunks,recordText,decode,validate,prior,sameModel};
