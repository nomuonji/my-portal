'use strict';

// Read-only projections. A signal cannot adopt, dispatch, unblock, or publish work.
const weights = {critical:3,high:2,normal:1};
const fields = ['area','at','scope','metric','unit','goal','progress','impact','concern','next','fix','verify','evidence','priority','state','taskId','decision','alternative'];
const clean = value => typeof value === 'string' ? value.trim().slice(0,420) : '';
function parseEvent(e,now) {
  if(e.contextId!=='chige-room-inbox'||e.source!=='room-signal'||e.kind!=='finding')return null;
  let raw;
  try{raw=JSON.parse(e.detail)}catch{return null}
  if(!raw || typeof raw!=='object')return null;
  const s=Object.fromEntries(fields.map(k=>[k,clean(raw[k])]));
  if(!['SNS','サイト','錬金','自己改善'].includes(s.area)||!['active','blocked','resolved'].includes(s.state))return null;
  if(!s.scope||!s.metric||!s.evidence||!s.goal||!s.progress||!s.next||!s.fix||!s.verify||!s.concern)return null;
  const time=Date.parse(s.at);
  if(!Number.isFinite(time)||time>now||![raw.value,raw.target].every(Number.isFinite))return null;
  s.at=new Date(time).toISOString();
  s.stale=now-time>86400000;
  s.value=raw.value;s.target=raw.target;
  if(!Object.hasOwn(weights,s.priority))s.priority='normal';
  if(s.state==='resolved' && s.value!==s.target)s.state='active';
  if(Number.isFinite(raw.netYen)&&s.impact)s.netYen=raw.netYen;
  return s;
}
function project(events,now=Date.now()){
  const all=events.map(e=>parseEvent(e,now)).filter(Boolean).sort((a,b)=>b.at.localeCompare(a.at));
  const result=[];
  for(const s of all){
    if(result.some(t=>t.area===s.area&&t.scope===s.scope))continue;
    const prev=all.find(p=>p.area===s.area&&p.scope===s.scope&&p.metric===s.metric&&p.unit===s.unit&&p.target===s.target&&p.at<s.at);
    s.previous=prev?.value??null;
    s.trend='初回';
    if(prev){
      const diff=Math.abs(s.target-s.value)-Math.abs(s.target-prev.value);
      s.trend=diff>0?'悪化':diff<0?'改善':'横ばい';
    }
    s.problem=s.state!=='resolved'&&(s.trend==='悪化'||s.trend==='横ばい'||s.state==='blocked'||s.priority==='critical');
    s.followup=s.stale?'最新の実測と担当状況を再確認':s.problem&&s.alternative?s.alternative:s.next;
    result.push(s);
  }
  // Keep unmeasured income unknown. Compare estimates only after urgency and feasibility.
  return result.sort((a,b)=>Number(a.state==='resolved')-Number(b.state==='resolved')||
    Number(a.stale)-Number(b.stale)||Number(a.state==='blocked')-Number(b.state==='blocked')||
    weights[b.priority]-weights[a.priority]||Number(b.problem)-Number(a.problem)||
    Number(Number.isFinite(b.netYen))-Number(Number.isFinite(a.netYen))||
    (Number.isFinite(a.netYen)?b.netYen-a.netYen:0)||
    b.at.localeCompare(a.at)).slice(0,8);
}
async function load(db){
  try{
    const snap=await db.collection('contextEvents').where('contextId','==','chige-room-inbox')
      .where('source','==','room-signal').orderBy('createdAt','desc').limit(100).get();
    return project(snap.docs.map(doc=>doc.data()));
  }catch{return null}
}
module.exports={load,project};
