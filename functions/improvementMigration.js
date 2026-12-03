// Conservative legacy preview. A source revision/digest binds the entire import.
// Legacy status labels are retained in provenance; never infer a solved problem.
const crypto=require('node:crypto');
function preview(d){
 const source=String(d.currentState||''),next=String(d.nextActions||'');
 const lines=source.split(/\r?\n/),headings=lines.map((l,i)=>/^## (?:目的階層と目次|最新の目的階層(?:（[^）]+）)?)$/.test(l)?i:-1).filter(i=>i>=0);
 if(headings.length!==1)throw Error('Legacy research outline missing or ambiguous');
 const heading=headings[0],explicitCard=lines.indexOf('## 現在地カード',heading+1);
 const inlineCards=lines.map((l,i)=>i>heading&&/^activePath\s*[=:：]/.test(l)?i:-1).filter(i=>i>=0);
 if(inlineCards.length!==1)throw Error('Legacy active path missing or ambiguous');
 const card=explicitCard>=0?explicitCard:inlineCards[0];
 if(card<=heading||inlineCards[0]<card||lines.slice(heading+1,card).some(l=>/^#{1,2} /.test(l)))throw Error('Legacy research outline missing or ambiguous');
 const problems=[],byId=new Map();let parent=null;
 for(const line of lines.slice(heading+1,card)){
  const num=line.match(/^\s*(\d+(?:\.\d+)*)(?:\.)?\s+(.+?)\s*$/),letter=line.match(/^\s*(\([a-zA-Z0-9]+\))\s+(.+?)\s*$/);
  if(!num&&!letter)continue;
  if(letter&&!parent)throw Error('Legacy subproblem missing parent');
  const id=num?num[1]:parent+'.'+letter[1];
  const parentId=letter?parent:id==='0'?null:id.includes('.')?id.slice(0,id.lastIndexOf('.')):byId.has('0')?'0':null;
  if(byId.has(id)||(parentId&&!byId.has(parentId)))throw Error('Invalid legacy hierarchy');
  const label=(num||letter)[2];
  const title=label.split(/\s*\[/)[0].replace(/\s*←\s*(?:いまここ|イマココ)\s*$/,'').replace(/（(?:未達|進行中|保留|保留中|現在は保留)）$/,'').trim();
  const node={id,parentId,title,origin:'旧研究目次：'+label,goal:title,criteria:[],status:/\[[^\]]*(?:現在は保留|保留中)[^\]]*\]|（(?:現在は保留|保留中|保留)）(?:\s*←\s*(?:いまここ|イマココ))?$/.test(label)?'parked':'open',nextAction:'',sourceRefs:['legacy-context-revision:'+d.revision],resolution:null,legacyLabel:label};
  problems.push(node);byId.set(id,node);
  if(num)parent=id;
 }
 const fields={};for(const line of lines.slice(explicitCard>=0?card+1:card)){if(/^#{1,2} /.test(line))break;const m=line.match(/^(activePath|sectionGoal|exitEvidence|evidence|next|parked|boundary)\s*[=:：]\s*(.+)$/);if(m){if(fields[m[1]])throw Error('Duplicate legacy field');fields[m[1]]=m[2];}}
 if(!fields.activePath||!fields.sectionGoal||!fields.exitEvidence)throw Error('Legacy section contract missing');
 const parts=fields.activePath.split('>').map(x=>x.trim()),last=parts.at(-1);
 const activeProblemId=last.startsWith('(')?parts.at(-2)+'.'+last:last;
 const active=byId.get(activeProblemId);
 if(!active)throw Error('Unresolved legacy path');
 const path=[];let n=active;while(n){path.unshift(n.id);n=byId.get(n.parentId);}
 const expected=parts.map((v,i)=>v.startsWith('(')?parts[i-1]+'.'+v:v);
 if(path.join('|')!==expected.join('|'))throw Error('Legacy path mismatch');
 const sectionProblemId=last.startsWith('(')?active.parentId:active.id,section=byId.get(sectionProblemId);
 section.origin=fields.sectionGoal;section.goal=fields.sectionGoal;
 section.legacyExitContract=fields.exitEvidence;
// Never infer that showing work for human review is a passing-rating gate.
// The exact known owner contract distinguishes submission from a claim of acceptance.
const explicitSubmission=fields.exitEvidence.includes('改善稿の原文を本人評価に接続。本人採否なしに本人合格を主張しない。');
const clauses=explicitSubmission?fields.exitEvidence.split(/(?=[①②③④])/):[fields.exitEvidence];
if(explicitSubmission&&clauses.length===5){
 const prefix=clauses.shift();
 section.criteria=clauses.map((text,i)=>({id:'legacy-exit-'+(i+1),text:(i===0?prefix:'')+text,requiresHuman:false}));
}else{
 const ambiguous=/本人合格|本人採否|本人評価/.test(fields.exitEvidence);
 section.criteria=[{id:'legacy-exit',text:fields.exitEvidence,requiresHuman:false,reviewRequired:ambiguous}];
}
 if(path.some(k=>byId.get(k).status==='parked'))throw Error('Legacy active path is parked; review before import');
 section.status='investigating';active.status='investigating';
 return {digest:crypto.createHash('sha256').update(JSON.stringify([d.revision,source,next])).digest('hex'),sourceRevision:d.revision,problems,activeProblemId,sectionProblemId,legacyNext:next||fields.next||'',legacyBoundary:fields.boundary||'',legacyParked:fields.parked||'',legacyEvidence:fields.evidence||'',note:'All legacy text is retained. Unverified old closure labels stay open; criteria must be defined before resolution.'};
}
module.exports={preview};