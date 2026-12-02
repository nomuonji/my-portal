// Projection of the canonical Context.currentState. No separate research store.
const OUTLINE='## 目的階層と目次';
const CARD='## 現在地カード';
const FIELDS=['sectionGoal','exitEvidence','evidence','next','parked','boundary'];
function parseResearchOutline(value){
  const source=String(value||'');
  const newline=source.includes('\r\n')?'\r\n':'\n';
  const lines=source.split(/\r?\n/);
  const heading=lines.indexOf(OUTLINE), card=lines.indexOf(CARD);
  if(heading<0&&card<0)return null;
  const invalid=message=>({error:message});
  if(heading<0||card<=heading||lines.lastIndexOf(OUTLINE)!==heading||lines.lastIndexOf(CARD)!==card)return invalid('目次・現在地カードの見出しが不正です。');
  const end=lines.findIndex((line,i)=>i>card&&/^#{1,2} /.test(line));
  const stop=end<0?lines.length:end;
  const nodes=[], byId=new Map();
  let parent=null;
  for(let i=heading+1;i<card;i++){
    const raw=lines[i];
    const numbered=raw.match(/^\s*(\d+(?:\.\d+)*)(?:\.)?\s+(.+?)\s*$/);
    const letter=raw.match(/^\s*(\([a-zA-Z0-9]+\))\s+(.+?)\s*$/);
    if(!numbered&&!letter)continue;
    if(letter&&!parent)return invalid('小項目の親セクションがありません。');
    const id=numbered?numbered[1]:parent+'.'+letter[1];
    const parentId=letter?parent:id==='0'?null:id.includes('.')?id.slice(0,id.lastIndexOf('.')):(byId.has('0')?'0':null);
    if(byId.has(id)||(parentId&&!byId.has(parentId)))return invalid('章IDが重複しているか、親が見つかりません。');
    const label=(numbered||letter)[2].replace(/\s*\[(?:★現在の研究セクション|現在の中間目標)\]\s*/g,'').trim();
    const path=parentId?[...byId.get(parentId).path,letter?letter[1]:id]:[id];
    const node={id,parentId,path,label,line:i,children:[]};
    byId.set(id,node);nodes.push(node);
    if(parentId)byId.get(parentId).children.push(node);
    if(numbered)parent=id;
  }
  const positions={}, fields={};
  for(let i=card+1;i<stop;i++){
    const m=lines[i].match(/^(activePath)\s*=\s*(.*)$/)||lines[i].match(/^(sectionGoal|exitEvidence|evidence|next|parked|boundary)[：:]\s*(.*)$/);
    if(!m){if(lines[i].trim())return invalid('現在地カードは各項目を1行で記載してください。');continue;}
    if(Object.prototype.hasOwnProperty.call(positions,m[1]))return invalid('現在地カードに重複する項目があります。');
    positions[m[1]]=i;fields[m[1]]=m[2];
  }
  if(!nodes.length||!fields.activePath||!FIELDS.every(k=>Object.prototype.hasOwnProperty.call(fields,k)))return invalid('目次または現在地カードに必須項目がありません。');
  const path=fields.activePath.split('>').map(x=>x.trim());
  const active=nodes.find(n=>n.path.join(' > ')===path.join(' > '));
  if(!active)return invalid('現在地が目次の章IDと一致しません。');
  return {nodes,roots:nodes.filter(n=>!n.parentId),active,fields,positions,lines,newline};
}
const singleLine=value=>String(value||'').replace(/\s*[\r\n]+\s*/g,' ').trim();
function updateResearchCard(context,targetId,patch){
  const map=parseResearchOutline(context.currentState);
  if(!map||map.error)throw Error(map?.error||'研究目次がありません。');
  const target=map.nodes.find(n=>n.id===targetId);
  if(!target)throw Error('移動先の章が見つかりません。');
  const moving=target.id!==map.active.id;
  const next={...map.fields};
  for(const key of ['sectionGoal','exitEvidence','evidence','next','parked']){
    if(Object.prototype.hasOwnProperty.call(patch,key))next[key]=singleLine(patch[key]);
  }
  if(moving&&!['sectionGoal','exitEvidence','next'].every(k=>Object.prototype.hasOwnProperty.call(patch,k)))throw Error('移動先の到達目標・完了条件・次の操作を明示してください。');
  if(!next.sectionGoal||!next.exitEvidence||!next.next)throw Error('到達目標・完了条件・次の操作を入力してください。');
  if(moving){
    const reason=singleLine(patch.reason);
    if(!reason)throw Error('セクション移動の理由を入力してください。');
    // A move cannot silently drop the former section, evidence or existing parked work.
    const old=map.fields;
    const saved=singleLine('保留した前セクション '+old.activePath+'｜移動理由：'+reason+'｜目標：'+old.sectionGoal+'｜完了条件：'+old.exitEvidence+'｜証拠：'+old.evidence+'｜次：'+old.next+'｜旧Context次：'+(context.nextActions||''));
    next.parked=[old.parked,next.parked===old.parked?'':next.parked,saved].filter(Boolean).join(' ／ ');
  }else if(context.nextActions&&singleLine(context.nextActions)!==map.fields.next&&singleLine(context.nextActions)!==next.next){
    const saved='更新前のContext次（再確認用）：'+singleLine(context.nextActions);
    if(!next.parked.includes(saved))next.parked=[next.parked,saved].filter(Boolean).join(' ／ ');
  }
  const lines=[...map.lines];
  for(const n of map.nodes)lines[n.line]=lines[n.line].replace(/\s*\[(?:★現在の研究セクション|現在の中間目標)\]/g,'');
  lines[map.positions.activePath]='activePath = '+target.path.join(' > ');
  for(const k of FIELDS)lines[map.positions[k]]=k+'：'+next[k];
  const currentState=lines.join(map.newline);
  if(currentState.length>6500||next.next.length>3500)throw Error('Contextの保存上限を超えます。履歴を保全してから整理してください。');
  const verified=parseResearchOutline(currentState);
  if(!verified||verified.error||verified.active.id!==target.id)throw Error('更新後の現在地が不正です。');
  return {currentState,nextActions:next.next};
}
module.exports={parseResearchOutline,updateResearchCard};
