import React,{useEffect,useState} from 'react';
import {Alert,Box,Button,Chip,CircularProgress,Paper,Stack,Typography} from '@mui/material';
import {Link,useSearchParams} from 'react-router-dom';
import {auth} from '../firebase';
const types=[['exploration','探索'],['production','制作'],['research','研究'],['improvement','改善'],['monitoring','監視'],['collection','収集']];
const label=t=>types.find(([k])=>k===t)?.[1]||'未分類';
const status=s=>({active:'登録中',paused:'保留',archived:'保管済',decommissioned:'退役'}[s]||'未確認');
async function api(query){const user=auth.currentUser;if(!user)throw Error('ログインが必要です');const r=await fetch('/api/agent-ideas?'+query,{headers:{Authorization:'Bearer '+await user.getIdToken()}});const v=await r.json().catch(()=>({}));if(!r.ok)throw Error(v.error||'HTTP '+r.status);return v}
function useRead(query){const [state,setState]=useState({loading:true});useEffect(()=>{let stopped=false;setState({loading:true});api(query).then(data=>{if(!stopped)setState({data})}).catch(e=>{if(!stopped)setState({error:e.message})});return()=>{stopped=true}},[query]);return state}
function LoopDetail({task,protocol}){
 const loop=task.loop;if(!loop||!protocol)return null;
 const state={hold:'起動保留・状態要確認',resume_open_run:'既存runを確認',restore_native:'担当正本から再開'}[loop.state]||'未確認';
 return <Paper variant="outlined" sx={{p:1.5}}><Stack gap={.75}>
 <Typography fontWeight={800}>成果・改善ループ</Typography>
 <Typography variant="caption" color="text.secondary">{state}（実稼働・効果の判定ではありません）</Typography>
 <Typography variant="body2">{protocol.principle}</Typography>
 <Typography variant="caption" color="text.secondary">成果の基準</Typography><Typography variant="body2">{loop.profile.target}</Typography>
 <Typography variant="caption" color="text.secondary">観測する証拠</Typography><Typography variant="body2">{loop.profile.evidence}</Typography>
 <Typography variant="caption" color="text.secondary">停滞時の変更</Typography><Typography variant="body2">{loop.profile.adapt}</Typography>
 <Typography variant="body2">{loop.note}</Typography>
 {protocol.turnBoundary&&<><Typography variant="caption" color="text.secondary">一周内の実行と区切り</Typography><Typography variant="body2">{protocol.turnBoundary.continueWhen}</Typography><Typography variant="body2">{protocol.turnBoundary.yieldWhen}</Typography><Typography variant="caption" color="text.secondary">{protocol.turnBoundary.evidence}</Typography></>}
 <Typography variant="caption" color="text.secondary">{protocol.boundary}</Typography>
 </Stack></Paper>;
}
function ContextDetail({id}){
 const s=useRead('resource=context&id='+encodeURIComponent(id)+'&includeEvents=false');
 if(s.loading)return <CircularProgress size={20}/>;
 if(s.error)return <Alert severity="warning">{s.error}</Alert>;
 const c=s.data?.context;if(!c)return <Alert severity="warning">正本未取得</Alert>;
 const canonical=s.data.legacyTextHistorical===true||c.improvement?.mode==='active'||!!s.data.canonicalPosition;
 const pos=s.data.canonicalPosition;
 const fields=canonical?[['目的',c.purpose],['課題階層',pos?.pathLabels?.join(' / ')],['現在地',pos?.current],['目標',pos?.goal],['終了条件',pos?.exit],['次の行動',pos?.next]]:[['目的',c.purpose],['現在地',c.currentState],['次の行動',c.nextActions]];
 return <Stack gap={1}><Typography fontWeight={800}>担当Context · rev.{c.revision}</Typography>
 {canonical&&!pos?.explicit&&<Alert severity="info">改善システムの現行位置が未設定または取得不能です。旧記述から次の行動を推定しません。</Alert>}
 {fields.filter(([,v])=>v).map(([k,v])=><Box key={k}><Typography variant="caption" color="text.secondary">{k}</Typography><Typography variant="body2" sx={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{v}</Typography></Box>)}
 </Stack>;
}
export default function PersistentTaskCenter(){
 const [p,setP]=useSearchParams(),[refresh,setRefresh]=useState(0),filter=p.get('type')||'all',id=p.get('task')||'';
 const state=useRead('resource=persistent_tasks&refresh='+refresh),data=state.data,selected=data?.items.find(t=>t.id===id);
 const visible=data?.items.filter(t=>filter==='all'||t.type===filter||t.relatedTypes?.includes(filter))||[];
 function select(type){setP(type==='all'?{}:{type})}
 return <Stack gap={2} sx={{maxWidth:1100,mx:'auto',pb:6}}>
 <Stack direction="row" alignItems="center" justifyContent="space-between"><Typography component="h1" variant="h5" fontWeight={850}>ループタスク</Typography><Button onClick={()=>setRefresh(n=>n+1)}>再取得</Button></Stack>
 <Typography variant="body2" color="text.secondary">成果と方法改善を反復する活動を横断。1周の終了は目標達成とは別。手動・定期は起動方式であり、成果・評価・実行は既存の正本に保持します。</Typography>
 {state.loading&&<CircularProgress size={24}/>} {state.error&&<Alert severity="error">{state.error}</Alert>}
 {data&&<><Stack direction="row" gap={.75} flexWrap="wrap"><Chip label={'登録・参照 '+data.counts.tasks} color="default"/>{data.loopProtocol?.promptRef?.href&&<Button component={Link} to={data.loopProtocol.promptRef.href}>ループプロンプト</Button>}<Button component={Link} to="/exploration-center">探索候補・評価DB</Button></Stack>
 {selected?<Paper variant="outlined" sx={{p:2}}><Stack gap={2}><Button sx={{alignSelf:'flex-start'}} onClick={()=>select(filter)}>一覧に戻る</Button><Typography variant="h6">{selected.title}</Typography><Stack direction="row" gap={1} flexWrap="wrap"><Chip label={label(selected.type)}/><Chip variant="outlined" label={status(selected.status)}/></Stack><Typography>{selected.mission}</Typography><Typography variant="body2">正本：{selected.system}{selected.canonicalStore?' / '+selected.canonicalStore:''}</Typography><Typography variant="body2">起動方式：{selected.execution.mode==='one_shot'?'手動・単発契約':selected.execution.mode==='standing'?'継続契約（定期稼働とは別）':'担当契約を参照'}</Typography><Typography variant="body2">実行記録：{selected.runStateKnown?(selected.openRunId?'未終了 '+selected.openRunId:'開いている記録なし'):'担当正本で確認'}</Typography>{selected.execution.routineJobIds?.length>0&&<Typography variant="caption">既存ジョブ参照：{selected.execution.routineJobIds.join('、')}（稼働状態は別途照合）</Typography>}{selected.execution.note&&<Typography variant="body2">{selected.execution.note}</Typography>}<LoopDetail task={selected} protocol={data.loopProtocol}/>{selected.href&&<Button component={Link} to={selected.href} sx={{alignSelf:'flex-start'}}>担当画面を開く</Button>}{selected.contextId&&selected.execution.kind==='specialized'&&<ContextDetail key={selected.contextId} id={selected.contextId}/>}</Stack></Paper>:<><Stack direction="row" gap={.5} flexWrap="wrap">{[['all','すべて'],...types].map(([k,t])=><Button key={k} variant={filter===k?'contained':'outlined'} size="small" onClick={()=>select(k)}>{t}{k==='all'?' '+data.counts.tasks:k==='collection'?'': ' '+(data.counts.byType[k]||0)}</Button>)}</Stack>
 {id&&<Alert severity="warning">参照先が見つかりません。</Alert>}{!visible.length&&<Alert severity="info">該当する登録・参照タスクはありません。</Alert>}
 {visible.map(t=><Paper variant="outlined" key={t.id} sx={{p:1.5}}><Stack direction="row" gap={1} justifyContent="space-between" alignItems="center"><Box sx={{minWidth:0}}><Stack direction="row" gap={.5} flexWrap="wrap"><Chip size="small" label={label(t.type)}/>{t.relatedTypes?.map(k=><Chip key={k} size="small" variant="outlined" label={label(k)+'兼務'}/>)}</Stack><Typography fontWeight={800} sx={{mt:.5}}>{t.title}</Typography><Typography variant="body2" color="text.secondary">{t.mission}</Typography><Typography variant="caption" color="text.secondary">{status(t.status)} · {t.system}</Typography></Box><Button onClick={()=>setP({...(filter!=='all'?{type:filter}:{}),task:t.id})}>詳細</Button></Stack></Paper>)}</>}
 <Typography variant="caption" color="text.secondary">表示件数は明示的に接続した継続活動の数です。すべての仕事・定期ジョブの件数ではありません。複数分類の活動は重複集計しません。</Typography></>}
 </Stack>
}
