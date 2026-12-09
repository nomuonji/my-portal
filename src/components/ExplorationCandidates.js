import React,{useEffect,useState,useRef} from 'react';
import {Alert,Box,Button,Chip,CircularProgress,Divider,Paper,Stack,TextField,Typography} from '@mui/material';
const fmt=v=>typeof v==='number'?v.toFixed(4):'未取得';
const axisLabels=['顧客魅力','商品優位性・形式価値','集客力','収益性','制作容易性','運営容易性','固有エッジ','複利性','初動容易性'];
const time=v=>v?new Date(v).toLocaleString('ja-JP'):'不明';
function IdentityScopes({id,api}){
 const [data,setData]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function load(next=null){setBusy(true);setError('');try{const p=new URLSearchParams({resource:'exploration_candidate_identity',identityId:id,limit:'20'});if(next)p.set('cursor',next);const r=await api('?'+p);setData(old=>next?{...r,scopes:[...old.scopes,...r.scopes]}:r)}catch(e){setError(e.message)}finally{setBusy(false)}}
 return <Stack gap={.5}><Button size="small" sx={{alignSelf:'flex-start'}} disabled={busy} onClick={()=>load()}>共通候補の他条件での評価先</Button>{error&&<Alert severity="error">{error}</Alert>}{data&&!data.found&&<Typography variant="caption">共通候補参照が見つかりません。</Typography>}{data?.found&&<><Typography variant="caption" sx={{overflowWrap:'anywhere'}}>{data.identity.canonicalRef}</Typography>{data.scopes.map(s=><Button key={s.contextId} size="small" href={'/exploration-center?task='+encodeURIComponent('context:'+s.contextId)+'&candidate='+encodeURIComponent(s.candidateId)} sx={{alignSelf:'flex-start'}}>{s.contextId} ／ {s.candidateId}</Button>)}{data.nextCursor&&<Button disabled={busy} onClick={()=>load(data.nextCursor)}>次の評価先</Button>}</>}</Stack>;
}
export default function ExplorationCandidates({context,api,initialCandidateId=''}){
 const id=context.id,[open,setOpen]=useState(false),[items,setItems]=useState([]),[cursor,setCursor]=useState(null),[query,setQuery]=useState(''),[submitted,setSubmitted]=useState(''),[sort,setSort]=useState('score'),[controls,setControls]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[selected,setSelected]=useState(null),[history,setHistory]=useState([]),[historyCursor,setHistoryCursor]=useState(null),[migration,setMigration]=useState(null);
 const generation=useRef(0);
 useEffect(()=>()=>{generation.current++;},[]);
 const list=async({q=submitted,order=sort,includeControls=controls,next=null}={})=>{
  const g=++generation.current;setBusy(true);setError('');
  if(!next){setItems([]);setSelected(null);setCursor(null);}
  try{const p=new URLSearchParams({resource:'exploration_candidates',contextId:id,sort:order,limit:'20',includeControls:String(includeControls)});if(q)p.set('q',q);if(next)p.set('cursor',next);const r=await api('?'+p);if(g!==generation.current)return;setItems(old=>next?[...old,...r.items.filter(x=>!old.some(y=>y.id===x.id))]:r.items);setCursor(r.nextCursor);}
  catch(e){if(g===generation.current)setError(e.message);}
  finally{if(g===generation.current)setBusy(false);}
 };
 const detail=async(candidate,next=null)=>{
  const g=++generation.current;setBusy(true);setError('');if(!next){setSelected(candidate);setHistory([]);setHistoryCursor(null);}
  try{const p=new URLSearchParams({resource:'exploration_candidate',contextId:id,candidateId:candidate.id,limit:'15'});if(next)p.set('cursor',next);const r=await api('?'+p);if(g!==generation.current)return;setSelected(r.candidate);setHistory(old=>next?[...old,...r.evaluations]:r.evaluations);setHistoryCursor(r.nextCursor);}
  catch(e){if(g===generation.current)setError(e.message);}
  finally{if(g===generation.current)setBusy(false);}
 };
 const migrate=async(apply=false)=>{
  setBusy(true);setError('');
  try{let offset=migration?.nextOffset??0;let total=0;do{const r=await api('',{method:'POST',body:JSON.stringify({action:'exploration_candidate_migrate_legacy',contextId:id,confirm:apply,...(apply?{offset}:{})})});total+=r.inserted||0;setMigration({...r,inserted:total});offset=r.nextOffset;if(!apply||offset==null)break;}while(offset<125);if(apply)await list();}
  catch(e){setError(e.message);}
  finally{setBusy(false);}
 };
 const labels=new Map((context.conditionSet?.items||[]).map(c=>[c.id,c]));
 return <Box sx={{border:'1px solid',borderColor:'divider',borderRadius:2,p:1.5}}>
  <Stack direction="row" alignItems="center" justifyContent="space-between"><Box><Typography variant="subtitle1" fontWeight={850}>探索候補・評価DB</Typography><Typography variant="caption" color="text.secondary">Context rev.{context.revision} ／ 採点時の条件版を保存・採用とは別</Typography></Box><Button disabled={busy} onClick={()=>{if(open){generation.current++;setOpen(false);}else{setOpen(true);if(initialCandidateId)detail({id:initialCandidateId,title:initialCandidateId});else list();}}}>{open?'閉じる':initialCandidateId?'指定候補を見る':'候補を見る'}</Button></Stack>
  {open&&<Stack spacing={1.25} sx={{mt:1.5}}>
   {error&&<Alert severity="error">{error}</Alert>}
   <Stack direction={{xs:'column',sm:'row'}} spacing={1}>
    <TextField size="small" label="候補名・ID検索" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!busy){setSubmitted(query);list({q:query});}}} fullWidth/>
    <TextField select SelectProps={{native:true}} size="small" label="並び順" value={sort} onChange={e=>{setSort(e.target.value);list({order:e.target.value});}} disabled={busy} sx={{minWidth:120}}><option value="score">最新提出点</option><option value="recent">更新順</option></TextField>
    <Button disabled={busy} onClick={()=>{setSubmitted(query);list({q:query});}}>検索</Button><Button disabled={busy} onClick={()=>{setControls(!controls);list({includeControls:!controls});}}>{controls?'対照を除外':'対照も表示'}</Button>
   </Stack>
   {busy&&<CircularProgress size={20}/>}
   {items.length===0&&!selected&&!busy&&<Typography color="text.secondary" variant="body2">この範囲に候補はありません。未移行の履歴は下の移行操作から確認できます。</Typography>}
   {items.map(c=><Paper variant="outlined" key={c.id} sx={{p:1.2}}><Stack direction="row" justifyContent="space-between" alignItems="flex-start" gap={1}><Box sx={{minWidth:0}}><Typography variant="subtitle2" fontWeight={800} sx={{overflowWrap:'anywhere'}}>{c.title}</Typography><Typography variant="caption" color="text.secondary">{c.id} · 評価 {c.evaluationCount} · 条件別 {c.conditionScoreCount}</Typography></Box><Box sx={{textAlign:'right',flexShrink:0}}><Typography fontWeight={800}>{fmt(c.latestOverall?.submit)}</Typography><Typography variant="caption" color="text.secondary">差 {fmt(c.latestOverall?.margin)}</Typography></Box></Stack><Stack direction="row" alignItems="center" flexWrap="wrap" gap={.5}><Chip size="small" variant="outlined" label={c.kind==='control'?'審査器対照':c.latestVerdict==='not_adopted'?'未採用':'未確認'}/>{c.latestOverall?.conditionRevision==null&&<Chip size="small" variant="outlined" label="旧条件版不明"/>}<Button size="small" disabled={busy} onClick={()=>detail(c)}>評価履歴</Button></Stack></Paper>)}
   {cursor&&<Button disabled={busy} onClick={()=>list({next:cursor})}>次の候補を取得</Button>}
   {selected&&<Paper variant="outlined" sx={{p:1.5}}><Stack direction="row" alignItems="center" justifyContent="space-between"><Typography fontWeight={850}>{selected.title}：評価履歴</Typography><Button size="small" disabled={busy} onClick={()=>{setSelected(null);setHistory([]);}}>閉じる</Button></Stack>
    {selected.identityId&&<IdentityScopes key={selected.identityId} id={selected.identityId} api={api}/>}
    {history.map(e=><Box key={e.evaluationId} sx={{mt:1.5}}><Divider sx={{mb:1}}/><Typography variant="caption" color="text.secondary">記録 {time(e.recordedAt)} ／ 評価 {time(e.evaluatedAt)} ／ {e.model||'モデル不明'} ／ {e.stage||e.provenance}</Typography><Typography variant="body2" fontWeight={700}>提出 {fmt(e.overall?.submit)} ／ 棄却 {fmt(e.overall?.reject)} ／ 差 {fmt(e.overall?.margin)}</Typography><Typography variant="caption" color="text.secondary">条件版 {e.conditionRevision??'不明'} · {e.provenance} · {e.verdict}</Typography>
     {e.lateResult&&<Chip size="small" label="実行終了後に受信した評価" variant="outlined"/>}{e.failure&&<Alert severity="warning">{e.failure}</Alert>}{e.evidenceCheck&&<Box sx={{mt:.8}}><Typography variant="subtitle2">根拠照合：{e.evidenceCheck.status}（申告根拠の完全性。採用判定ではない）</Typography>{e.evidenceCheck.items?.map(c=><Typography key={c.id} variant="body2" sx={{overflowWrap:'anywhere'}}>{c.id}：{c.result} {c.evidence}</Typography>)}</Box>}
     {e.conditions?.length>0&&<Box sx={{mt:.8}}>{e.conditions.map(c=>{const snapshot=e.conditionSnapshot?.find(v=>v.id===c.id);return <Box key={c.id} sx={{borderTop:'1px solid',borderColor:'divider',py:.55}}><Typography variant="caption" fontWeight={700}>{c.id} · {snapshot?.typeLabel||labels.get(c.id)?.typeLabel||''}</Typography><Typography variant="body2">充足 {fmt(c.met)} ／ 不足 {fmt(c.notMet)}</Typography>{snapshot&&<Typography variant="caption" color="text.secondary">{snapshot.text}</Typography>}</Box>})}</Box>}
     {e.axes&&<Box sx={{mt:.7,display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:.5}}>{e.axes.map((v,i)=><Typography variant="caption" key={i}>{axisLabels[i]} {v}/5</Typography>)}</Box>}
     <Box component="details" sx={{mt:.8}}><Typography component="summary" variant="body2" sx={{cursor:'pointer'}}>根拠・弱点・原典</Typography><Typography variant="body2" sx={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',mt:.7}}>{e.evidence}</Typography>{e.sourceUrls?.map(u=><Typography key={u} component="a" href={u} target="_blank" rel="noopener noreferrer" variant="caption" sx={{display:'block',overflowWrap:'anywhere'}}>{u}</Typography>)}{e.sourceEventId&&<Typography variant="caption" sx={{display:'block',overflowWrap:'anywhere'}}>元Contextイベント：{e.sourceEventId}</Typography>}</Box>
    </Box>)}
    {historyCursor&&<Button disabled={busy} onClick={()=>detail(selected,historyCursor)}>過去の評価を追加取得</Button>}
   </Paper>}
   {id==='alchemy-system'&&context.status!=='archived'&&context.conditionSet?.status==='ready'&&<Box sx={{pt:1,borderTop:'1px solid',borderColor:'divider'}}><Typography variant="subtitle2">旧Clef履歴の移行</Typography><Typography variant="caption" color="text.secondary">原文は削除しません。採点し直さず、確認済みの旧記録を10件ずつ順に登録します。途中で失敗しても再開できます。</Typography><Stack direction="row" flexWrap="wrap" gap={1}><Button size="small" disabled={busy} onClick={()=>migrate(false)}>移行件数を確認</Button>{migration&&migration.issues?.length===0&&<Button size="small" disabled={busy||migration.nextOffset===null&&migration.processed!==undefined} onClick={()=>migrate(true)}>{migration.processed===undefined?'移行を開始':'残りの評価を移行'}</Button>}<Button size="small" disabled={busy} onClick={()=>list()}>一覧を更新</Button></Stack>{migration&&<Typography variant="body2">候補 {migration.candidateCount}／対照 {migration.controlCount}／評価 {migration.evaluationCount}／条件別 {migration.conditionCount}。{migration.processed!==undefined?'今回の新規登録 '+migration.inserted+'件。'+(migration.nextOffset===null?'最後まで処理済み。':'続き '+migration.nextOffset):'未書き込み。'}{migration.issues?.length>0?'要確認 '+migration.issues.length+'件':''}</Typography>}</Box>}
  </Stack>}
 </Box>;
}
