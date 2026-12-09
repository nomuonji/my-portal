import React,{useEffect,useState} from 'react';
import {Alert,Box,Button,Chip,CircularProgress,Paper,Stack,Typography} from '@mui/material';
import {Link,useSearchParams} from 'react-router-dom';
import {auth} from '../firebase';
import ExplorationCandidates from './ExplorationCandidates';
import Submarines from './Submarines';
const groups=[['revenue','収益性'],['taste','本人の好み'],['asset','横断的な資産'],['unclassified','未分類']];
async function api(path='',options={}){
 const user=auth.currentUser;if(!user)throw new Error('ログインが必要です');
 const response=await fetch('/api/agent-ideas'+path,{...options,headers:{...options.headers,Authorization:'Bearer '+await user.getIdToken(),'Content-Type':'application/json'}});
 const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||'通信エラー '+response.status);return data;
}
const statusLabel=s=>({active:'登録中',paused:'保留',decommissioned:'退役',archived:'保管済'}[s]||'状態未確認');
function useResource(path,revision=0){
 const [state,setState]=useState({loading:true});
 useEffect(()=>{let cancelled=false;setState({loading:true});api(path).then(data=>{if(!cancelled)setState({data})}).catch(e=>{if(!cancelled)setState({error:e.message})});return()=>{cancelled=true}},[path,revision]);return state;
}
function RunHistory({id}){
 const [opened,setOpened]=useState(false),[cursor,setCursor]=useState(null),[items,setItems]=useState([]),[openRun,setOpenRun]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function load(next=null){
  setBusy(true);setError('');
  try{const p=new URLSearchParams({resource:'exploration_center_runs',contextId:id,limit:'15'});if(next)p.set('cursor',next);
   const r=await api('?'+p);setItems(old=>next?[...old,...r.items.filter(x=>!old.some(y=>y.id===x.id))]:r.items);setCursor(r.nextCursor);setOpenRun(r.openRunId);setOpened(true);
  }catch(e){setError(e.message)}finally{setBusy(false)}
 }
 return <Paper variant="outlined" sx={{p:1.5}}><Stack gap={1}><Stack direction="row" justifyContent="space-between" alignItems="center"><Typography fontWeight={800}>探索実行履歴</Typography><Button disabled={busy} onClick={()=>load()}>{opened?'更新':'取得'}</Button></Stack>
 {error&&<Alert severity="error">{error}</Alert>}{busy&&<CircularProgress size={20}/>}
 {opened&&<><Typography variant="caption">開いている実行：{openRun||'なし'}（実行記録であり稼働監視ではない）</Typography>{items.map(r=><Box key={r.id} sx={{borderTop:'1px solid',borderColor:'divider',pt:1}}><Typography variant="subtitle2">{r.objective}</Typography><Typography variant="caption">{r.id} · 条件 rev.{r.conditionRevision} · 評価 {r.evaluationCount} · {r.status==='open'?'未終了':r.outcome}</Typography>{r.summary&&<Typography variant="body2" sx={{whiteSpace:'pre-wrap'}}>{r.summary}</Typography>}{r.nextAction&&<Typography variant="caption">次：{r.nextAction}</Typography>}</Box>)}{!items.length&&<Typography variant="body2">記録はありません。</Typography>}{cursor&&<Button disabled={busy} onClick={()=>load(cursor)}>次の履歴</Button>}</>}
 </Stack></Paper>;
}
function TaskContext({id,initialCandidateId=''}){
 const state=useResource('?resource=context&id='+encodeURIComponent(id)+'&includeEvents=false');
 if(state.loading)return <CircularProgress size={20}/>;
 if(state.error)return <Alert severity="warning">担当Context取得失敗：{state.error}</Alert>;
 const c=state.data?.context;if(!c)return <Alert severity="warning">担当Context未取得</Alert>;
 return <Stack gap={1.5}><Typography variant="subtitle2">{c.title} · rev.{c.revision} · {statusLabel(c.status)}</Typography><Typography variant="body2" sx={{whiteSpace:'pre-wrap'}}>{c.purpose||c.summary}</Typography>
 {c.conditionSet?.status==='ready'?<><Box component="details"><Typography component="summary" variant="body2">現行採否条件</Typography>{c.conditionSet.items.map(x=><Typography key={x.id} variant="body2" sx={{my:.5}}>{x.id} · {x.typeLabel} · {x.text}</Typography>)}</Box></>:<Alert severity="info">現行条件一覧が未整備です。過去の評価は閲覧できます。未評価を不合格や0点と扱いません。</Alert>}<ExplorationCandidates key={id+':'+initialCandidateId} context={c} api={api} initialCandidateId={initialCandidateId}/><RunHistory key={'runs-'+id} id={id}/></Stack>;
}
function ExplorationCatalog(){
 const [params,setParams]=useSearchParams(),[revision,refresh]=useState(0);
 const id=params.get('task')||'',candidate=params.get('candidate')||'',state=useResource('?resource=exploration_center',revision),data=state.data;
 const selected=data?.items.find(x=>x.id===id)||(data&&candidate&&id.startsWith('context:')&&id!=='context:private-agent-context'?{id,contextId:id.slice(8),title:'関連する候補評価',mission:''}:null);
 return <Stack gap={2} sx={{maxWidth:1100,mx:'auto',pb:6}}>
 <Stack direction="row" justifyContent="space-between" alignItems="center"><Stack><Button component={Link} to="/persistent-tasks" sx={{alignSelf:"flex-start",px:0}}>継続タスク一覧</Button><Typography component="h1" variant="h5" fontWeight={850}>探索タスク</Typography></Stack><Button onClick={()=>refresh(v=>v+1)}>再取得</Button></Stack>
 <Typography variant="body2" color="text.secondary">探索対象と能力改善を分離。候補・評価履歴は必要時だけ取得します。既存の実行契約と本人評価は正本への接続で保持します。</Typography>
 {state.error&&<Alert severity="error">{state.error}</Alert>}{state.loading&&<CircularProgress size={24}/>}
 {data&&<>
 <Stack direction="row" gap={1} flexWrap="wrap"><Chip label={'探索タスク '+data.counts.tasks}/><Chip variant="outlined" label={'既存実行アダプター '+data.counts.legacy}/><Chip variant="outlined" label={'Context参照 '+data.counts.context}/><Button component={Link} to="/exploration-center?legacy=1">既存成果・本人評価</Button></Stack>
 {id&&!selected&&<Alert severity="warning">探索タスクが見つかりません。<Button onClick={()=>setParams({})}>一覧</Button></Alert>}
 {selected?<Paper variant="outlined" sx={{p:2}}><Stack gap={2}><Button sx={{alignSelf:'flex-start'}} onClick={()=>setParams({})}>探索一覧に戻る</Button><Typography variant="h6">{selected.title}</Typography><Typography variant="body2">{selected.mission}</Typography>
 {selected.legacyId&&<><Typography variant="body2">成果正本：{selected.canonicalStore||'旧実行履歴参照'} ／ 既存定期ジョブ：{selected.routineJobIds?.join('、')||'なし'}</Typography><Stack direction="row" gap={.5} flexWrap="wrap">{selected.methods?.map(m=><Chip key={m.kind+':'+m.id} size="small" variant="outlined" label={m.id+(m.version!=null?' v'+m.version:'')}/>)}</Stack><Typography variant="body2">既存実行状態：{statusLabel(selected.status)} ／ {selected.openRunId?'開いている実行記録あり':'開いている実行記録なし'}</Typography><Stack direction="row" gap={1} flexWrap="wrap"><Button component={Link} to={'/exploration-center?legacy=1&id='+encodeURIComponent(selected.legacyId)}>実行契約・履歴・装備</Button><Button component={Link} to={'/exploration-center?legacy=1&sub='+encodeURIComponent(selected.legacyId)}>成果・本人評価</Button></Stack></>}
 {selected.contextId?<TaskContext key={selected.contextId+':'+candidate} id={selected.contextId} initialCandidateId={candidate}/>:<Alert severity="info">このタスクの候補・本人評価は既存の専門正本から取得します。未採点の候補を0点と扱いません。</Alert>}</Stack></Paper>:groups.map(([key,label])=>{const tasks=data.items.filter(t=>t.group===key);return tasks.length?<Box key={key}><Typography variant="h6" fontWeight={800} sx={{mb:1}}>{label} ({tasks.length})</Typography><Stack gap={1}>{tasks.map(t=><Paper key={t.id} variant="outlined" sx={{p:1.5}}><Stack direction="row" justifyContent="space-between" alignItems="center" gap={1}><Box sx={{minWidth:0}}><Typography fontWeight={800}>{t.title}</Typography><Typography variant="caption" color="text.secondary">{t.mission||'担当正本を開いて確認'}</Typography><Typography variant="caption" display="block" color="text.secondary">{statusLabel(t.status)}{t.legacyId?' · 既存正本接続':''}{t.contextId?' · Context参照':''}</Typography></Box><Button onClick={()=>setParams({task:t.id})}>詳細</Button></Stack></Paper>)}</Stack></Box>:null})}
 {!!data.support.length&&<Box><Typography variant="subtitle1" fontWeight={800}>能力改善・制作（探索件数の対象外）</Typography>{data.support.map(s=><Stack key={s.id} direction="row" gap={1} alignItems="center" flexWrap="wrap"><Typography variant="body2">{s.title}</Typography><Button component={Link} to={'/self-improvement?id='+encodeURIComponent(s.improvementId)}>改善研究</Button><Button component={Link} to={'/exploration-center?legacy=1&id='+encodeURIComponent(s.legacyId)}>既存実行契約</Button></Stack>)}</Box>}
 </>}
 </Stack>;
}

export default function ExplorationCenter(){
 const [params]=useSearchParams();
 if(params.get('legacy')==='1')return <Stack gap={1}><Button component={Link} to="/exploration-center" sx={{alignSelf:'flex-start'}}>探索センターに戻る</Button><Submarines embedded/></Stack>;
 return <ExplorationCatalog/>;
}
