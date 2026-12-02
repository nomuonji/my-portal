import React,{useState} from 'react';
import {Alert,Box,Button,Chip,Collapse,Divider,Paper,Stack,TextField,Typography} from '@mui/material';
import {ChevronRight,ExpandMore,AccountTreeOutlined} from '@mui/icons-material';
import {parseResearchOutline} from './researchOutline';

const labels={sectionGoal:'研究目標',exitEvidence:'次へ進む条件',evidence:'確認済みの証拠・未解決事項',next:'次の操作',parked:'保留・実行状態',boundary:'制約'};
function OutlineNode({node,active,selected,collapsed,toggle,select,disabled}){
  const hasChildren=node.children.length>0;
  const open=!collapsed.includes(node.id);
  const current=node.id===active.id;
  const ancestor=active.path.slice(0,node.path.length).join(' > ')===node.path.join(' > ');
  return <Box>
    <Stack direction="row" alignItems="start" spacing={.5} sx={{borderRadius:1,p:.5,backgroundColor:current?'action.selected':selected===node.id?'action.hover':'transparent',borderLeft:3,borderColor:current?'primary.main':'transparent'}}>
      {hasChildren?<Button size="small" aria-label={(open?'折り畳む ':'展開する ')+node.id} aria-expanded={open} onClick={()=>toggle(node.id)} sx={{minWidth:28,p:.2}}>{open?<ExpandMore fontSize="small"/>:<ChevronRight fontSize="small"/>}</Button>:<Box sx={{width:28,flexShrink:0}}/>}
      <Button size="small" color="inherit" disabled={disabled} onClick={()=>select(node.id)} aria-current={current?'step':undefined} sx={{flex:1,justifyContent:'start',textAlign:'left',textTransform:'none',fontWeight:ancestor?750:400,lineHeight:1.55,whiteSpace:'normal',minWidth:0}}>
        {node.path.at(-1)} {node.label}
      </Button>
      {current&&<Chip color="primary" size="small" label="現在地" sx={{mt:.4}}/>}
    </Stack>
    {hasChildren&&<Collapse in={open}><Box sx={{ml:{xs:.5,sm:2},pl:.6,borderLeft:'1px solid',borderColor:'divider'}}>{node.children.map(child=><OutlineNode key={child.id} node={child} {...{active,selected,collapsed,toggle,select,disabled}}/>)}</Box></Collapse>}
  </Box>;
}
export default function ResearchOutlinePanel({context,saving,disabled,onSave}){
  const map=parseResearchOutline(context?.currentState);
  const [collapsed,setCollapsed]=useState([]);
  const [selected,setSelected]=useState(null);
  const [draft,setDraft]=useState(null);
  if(!map)return null;
  if(map.error)return <Alert severity="warning">{map.error} 元のContext本文を編集してください。</Alert>;
  const target=map.nodes.find(n=>n.id===selected)||map.active;
  const moving=target.id!==map.active.id;
  const toggle=id=>setCollapsed(list=>list.includes(id)?list.filter(x=>x!==id):[...list,id]);
  const select=id=>{setSelected(id);setDraft(null);};
  const edit=()=>setDraft(moving?{sectionGoal:'',exitEvidence:'',evidence:'',next:'',reason:''}:{sectionGoal:map.fields.sectionGoal,exitEvidence:map.fields.exitEvidence,evidence:map.fields.evidence,next:map.fields.next});
  return <Paper variant="outlined" sx={{p:{xs:1,sm:2},borderRadius:2}}>
    <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" gap={.8}>
      <Stack direction="row" alignItems="center" spacing={1}><AccountTreeOutlined color="primary"/><Typography fontWeight={850}>研究目次・現在地</Typography></Stack>
      <Stack direction="row"><Button size="small" onClick={()=>setCollapsed([])}>全展開</Button><Button size="small" onClick={()=>setCollapsed(map.nodes.filter(n=>n.children.length&&!map.active.path.includes(n.id)).map(n=>n.id))}>現在地だけ展開</Button></Stack>
    </Stack>
    <Typography variant="caption" color="text.secondary" sx={{display:'block',my:1,overflowWrap:'anywhere'}}>現在地：{map.active.path.join(' › ')}</Typography>
    <Stack spacing={.4}>{map.roots.map(node=><OutlineNode key={node.id} node={node} active={map.active} selected={target.id} collapsed={collapsed} toggle={toggle} select={select} disabled={saving||Boolean(draft)}/>)}</Stack>
    <Divider sx={{my:1.5}}/>
    <Typography variant="subtitle2" fontWeight={800}>{target.path.join(' › ')} — {target.label}</Typography>
    {moving&&!draft&&<Typography variant="body2" color="text.secondary" sx={{my:1}}>この章はまだ現在地ではありません。移動するときは、新しい目標・到達条件・次の操作を明示します。</Typography>}
    {!moving&&!draft&&<Stack spacing={1} sx={{my:1.5}}>
      {Object.keys(labels).map(key=><Box key={key}><Typography variant="caption" color="text.secondary" fontWeight={700}>{labels[key]}</Typography><Typography variant="body2" sx={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{map.fields[key]||'未記入'}</Typography></Box>)}
    </Stack>}
    {draft?<Stack spacing={1.2} sx={{mt:1.5}}>
      {moving&&<Alert severity="info">前の現在地と証拠・次の操作・保留事項を保持します。章の完了やキューの実行は行いません。</Alert>}
      {['sectionGoal','exitEvidence','evidence','next',...(moving?['reason']:[])].map(key=><TextField key={key} size="small" multiline minRows={2} fullWidth label={key==='reason'?'移動理由':labels[key]} value={draft[key]} disabled={saving} required={key!=='evidence'} onChange={e=>setDraft(d=>({...d,[key]:e.target.value}))}/>)}
      <Stack direction="row" spacing={1} justifyContent="end"><Button disabled={saving} onClick={()=>setDraft(null)}>取消</Button><Button variant="contained" disabled={saving||disabled||!draft.sectionGoal.trim()||!draft.exitEvidence.trim()||!draft.next.trim()||(moving&&!draft.reason.trim())} onClick={async()=>{if(await onSave(target.id,draft)){setDraft(null);setSelected(null);}}}>{moving?'現在地を移動して保存':'現在地カードを保存'}</Button></Stack>
    </Stack>:<Button variant={moving?'outlined':'text'} size="small" disabled={saving||disabled} sx={{mt:1}} onClick={edit}>{moving?'この章を現在地にする':'現在地カードを編集'}</Button>}
  </Paper>;
}
