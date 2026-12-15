import React,{useCallback,useEffect,useRef,useState} from 'react';
import {Alert,Box,Button,Chip,Dialog,DialogActions,DialogContent,DialogTitle,Paper,Stack,Tab,Tabs,TextField,Typography,CircularProgress} from '@mui/material';
export default function AgentMemoryPanel({api}){
 const [tab,setTab]=useState('memories'),[items,setItems]=useState([]),[cursor,setCursor]=useState(null);
 const [operationBusy,setBusy]=useState(false),[error,setError]=useState(''),[detail,setDetail]=useState(null),[query,setQuery]=useState(''),[domain,setDomain]=useState('');
 const [captureKey,setCaptureKey]=useState(''),[keyOpen,setKeyOpen]=useState(false);
 const request=useRef(0);
 const [listingStatus,setListingStatus]=useState('idle'),[listingError,setListingError]=useState('');
 const busy=operationBusy||listingStatus==='loading';
 const rotateCaptureKey=async()=>{
  setBusy(true);setError('');setCaptureKey('');
  try{const result=await api('/learning-source-key',{method:'POST',body:JSON.stringify({confirm:true})});if(!result.key)throw Error('送信キーを取得できません');setCaptureKey(result.key);}
  catch(e){setError(e.message);setKeyOpen(false);}finally{setBusy(false);}
 };
 const load=useCallback(async(before)=>{
  const version=++request.current;
  setListingStatus('loading');setListingError('');
  if(!before){setItems([]);setCursor(null);}
  try{
   const resource=tab==='materials'?'learning_materials':'agent_memories';
   const params=new URLSearchParams({resource});
   if(before)params.set('before',before);
   if(tab==='memories'){if(query)params.set('q',query);if(domain)params.set('domain',domain);}
   const result=await api('?'+params.toString());
   if(version!==request.current)return;
   const rows=result.items||[];
   setItems(old=>before?[...old,...rows]:rows);
   setCursor(result.nextCursor||(tab==='materials'&&rows.length===30?rows.at(-1).id:null));
   setListingStatus('success');
  }catch(e){
   if(version!==request.current)return;
   setListingError(e.message||'記録の取得に失敗しました');setListingStatus('error');
  }
 },[api,tab,query,domain]);
 useEffect(()=>{load();return ()=>{request.current++;};},[load]);
 const open=async(id)=>{
  setError('');setBusy(true);
  try{setDetail(await api('?resource='+(tab==='materials'?'learning_material':'agent_memory')+'&id='+encodeURIComponent(id)));}
  catch(e){setError(e.message);}finally{setBusy(false);}
 };
 return <Box sx={{mt:4,pt:2,borderTop:theme=>'1px solid '+theme.palette.divider}}>
  <Typography variant="overline" color="text.secondary">AGENT KNOWLEDGE</Typography>
  <Typography variant="h6" component="h2" fontWeight={850}>Agent Memory — エージェント専用記憶</Typography>
  <Typography variant="body2" color="text.secondary" sx={{mb:2}}>ユーザー提供教材、自律研究、経験・仮説の蓄積。Contextの進捗やSkillの実行規則とは独立しています。受領・研究記録は正式採用を意味しません。</Typography>
  <Paper variant="outlined" sx={{p:2,borderRadius:2}}>
   <Tabs value={tab} onChange={(_,v)=>{setTab(v);setDetail(null);}} variant="scrollable" scrollButtons="auto" sx={{mt:2}}>
    <Tab value="materials" label="原典教材"/><Tab value="memories" label="研究・経験・仮説"/>
   </Tabs>
   {tab==='materials'&&<Stack spacing={1} sx={{my:1}}><Typography variant="body2" color="text.secondary">X / Threads の「学」ボタンから原典を直接保存します。定期受領や自動採用は行いません。既存の送信キーはそのまま利用できます。</Typography><Button size="small" disabled={busy} onClick={()=>{setCaptureKey('');setKeyOpen(true);}}>送信キーの再発行</Button></Stack>}
   {tab==='memories'&&<Stack spacing={1} direction={{xs:'column',sm:'row'}} sx={{my:1}}>
    <TextField size="small" label="記憶検索" value={query} onChange={e=>setQuery(e.target.value)}/><TextField size="small" label="分野（完全一致）" value={domain} onChange={e=>setDomain(e.target.value)}/>
   </Stack>}
   <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{my:1}}>
    <Typography variant="caption" color="text.secondary">{items.length} 件表示</Typography><Button size="small" disabled={busy} onClick={()=>load()}>更新</Button>
   </Stack>
   {error&&<Alert severity="error" sx={{mb:1}}>{error}</Alert>}
   {busy&&<CircularProgress size={20}/>}
   {listingError&&<Alert severity="error" sx={{mb:1}}>{listingError}</Alert>}
   {listingStatus==='success'&&!items.length&&<Typography color="text.secondary" sx={{py:2}}>{cursor?'この範囲に一致する記録はありません。続きを検索できます。':'表示する記録がありません。'}</Typography>}
   <Stack spacing={1}>
   {items.map(item=><Paper key={item.id} variant="outlined" sx={{p:1.5,overflowWrap:'anywhere'}}>
    <Stack direction="row" alignItems="start" justifyContent="space-between" spacing={1}>
      <Typography fontWeight={700}>{item.title||item.postKey||item.id}</Typography>
      <Chip size="small" variant="outlined" label={item.learningStatus==='unverified'?'未検証':item.status==='candidate'?'候補':item.status||'記録'}/>
    </Stack>
    {item.sourceUrl&&<Typography variant="body2" component="a" href={item.sourceUrl} target="_blank" rel="noreferrer">{item.sourceUrl}</Typography>}
    {item.truncated&&<Typography variant="caption" color="text.secondary" display="block">元投稿の省略あり</Typography>}
    {item.domains?.length>0&&<Typography variant="caption" color="text.secondary" display="block">{item.domains.join(' / ')}</Typography>}
    <Button size="small" disabled={busy} onClick={()=>open(item.id)}>詳細を表示</Button>
   </Paper>)}
   </Stack>
   {cursor&&<Button disabled={busy} onClick={()=>load(cursor)}>さらに表示</Button>}
  </Paper>
  <Dialog open={keyOpen} onClose={()=>{setKeyOpen(false);setCaptureKey('');}} fullWidth maxWidth="sm"><DialogTitle>手動原典送信キー</DialogTitle><DialogContent dividers>{captureKey?<Stack spacing={1}><Typography variant="body2">以下のキーをViolentmonkeyの学習送信キー設定に貼り付けてください。この画面を閉じると再表示できません。</Typography><TextField value={captureKey} fullWidth InputProps={{readOnly:true}} onFocus={e=>e.target.select()}/></Stack>:<Typography>再発行すると既存の送信キーは無効になります。必要な場合だけ実行してください。</Typography>}</DialogContent><DialogActions>{!captureKey&&<Button disabled={busy} onClick={rotateCaptureKey}>再発行する</Button>}<Button onClick={()=>{setKeyOpen(false);setCaptureKey('');}}>閉じる</Button></DialogActions></Dialog>
  <Dialog open={Boolean(detail)} onClose={()=>setDetail(null)} maxWidth="md" fullWidth>
    <DialogTitle>{detail?.title||'教材原典'}</DialogTitle>
    <DialogContent dividers>
      {detail?.post?<Stack spacing={1}><Typography variant="subtitle2">{detail.post.author?.name} {detail.post.author?.handle}</Typography>
      <Typography variant="body2" sx={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{detail.post.text}</Typography>
      {detail.post.quoted&&<Typography variant="body2" sx={{whiteSpace:'pre-wrap'}}>引用: {detail.post.quoted.text}</Typography>}
      <Typography component="a" href={detail.sourceUrl} target="_blank" rel="noreferrer">投稿元</Typography></Stack>:
      <Stack spacing={2}>{[['観測・根拠','observation'],['推論','inference'],['反例・限界','counterexamples'],['実務応用','application'],['検証状況','validation']].map(([label,k])=><Box key={k}><Typography fontWeight={700}>{label}</Typography><Typography variant="body2" sx={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{detail?.[k]||'未記録'}</Typography></Box>)}
      {detail?.sourceUrls?.map(u=><Typography key={u} variant="body2" sx={{overflowWrap:'anywhere'}}>{u}</Typography>)}</Stack>}
    </DialogContent><DialogActions><Button onClick={()=>setDetail(null)}>閉じる</Button></DialogActions>
  </Dialog>
 </Box>;
}
