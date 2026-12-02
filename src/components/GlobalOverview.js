import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Divider, Paper, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { Refresh, ContentCopy, AccountTreeOutlined, ArrowForward } from '@mui/icons-material';
import { Link as RouterLink } from 'react-router-dom';
import { auth } from '../firebase';

async function get(path) {
  const user=auth.currentUser;
  if(!user) throw Error('ログインが必要です。');
  const response=await fetch('/api/agent-ideas'+path,{headers:{Authorization:'Bearer '+await user.getIdToken()}});
  const data=await response.json().catch(()=>({}));
  if(!response.ok) throw Error(data.error||'取得失敗 ('+response.status+')');
  return data;
}
const formatDate=v=>v&&Number.isFinite(Date.parse(v))?new Date(v).toLocaleDateString('ja-JP',{timeZone:'Asia/Tokyo'}):'日付不明';
const recent=m=>m?.recentRated>0&&m.recentPassRate!=null?Math.round(m.recentPassRate*100)+'% / '+m.recentRated+'件':'未評価';
const key=r=>r.kind+':'+r.id;
const label=r=>r.status==='paused'?'保留':r.explicit?'現在地カード':r.kind==='dojo'?'道場・次の研究':'現在地未記録';
function brief(groups,data) {
  return ['# 全体イマココ — '+data.generatedAt,'正本からの短縮投影。分類は暫定。…は省略。稼働・完了を保証しない。','coverage: '+JSON.stringify(data.coverage),...(data.warnings||[]),
    ...groups.flatMap(g=>['## '+g.title+'（表示 '+g.items.length+'/'+g.total+'）',
      ...g.items.map(r=>['- '+r.title+' ['+key(r)+', rev '+(r.revision??'不明')+', '+formatDate(r.updatedAt)+']',
        '  '+label(r)+': '+(r.pathLabels?.join(' > ')||r.current||r.activePath||'未記録'),
        r.goal&&'  目的: '+r.goal,r.next&&'  次: '+r.next,r.exit&&'  完了条件（要正本照合）: '+r.exit,
        r.kind==='dojo'&&'  版: '+(r.version??'不明')+' / 本人合格: '+(r.metrics?.rated>0&&r.metrics.pass!=null?r.metrics.pass+'/'+r.metrics.rated:'未評価')+' / 直近: '+recent(r.metrics),
        r.summary&&'  概要: '+r.summary, !r.explicit&&r.stateBrief&&'  状態記録（抜粋）: '+r.stateBrief, r.decisionBrief&&'  既決事項（抜粋）: '+r.decisionBrief].filter(Boolean).join('\n'))])].join('\n');
}
export default function GlobalOverview() {
  const [data,setData]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true);
  const [mode,setMode]=useState('all'),[query,setQuery]=useState(''),[expanded,setExpanded]=useState({});
  const [selected,setSelected]=useState(null),[detail,setDetail]=useState(null),[detailError,setDetailError]=useState('');
  const [copyMessage,setCopyMessage]=useState('');
  const reload=useCallback(async()=>{
    setLoading(true);setError('');setCopyMessage('');
    try{setData(await get('?resource=world_map&detail=overview'));}
    catch(e){setError(e.message);}
    finally{setLoading(false);}
  },[]);
  useEffect(()=>{reload();},[reload]);
  const q=query.trim().toLowerCase();
  const groups=useMemo(()=>(data?.groups||[]).filter(g=>mode==='all'||g.layer===mode).map(g=>{
    const items=g.items.filter(r=>!q||JSON.stringify(r).toLowerCase().includes(q));
    return {...g,total:items.length,items:expanded[g.id]||q?items:items.slice(0,4)};
  }),[data,mode,q,expanded]);
  const open=async r=>{
    setSelected(r);setDetail(null);setDetailError('');
    try{
      const raw=await get('?resource='+(r.kind==='context'?'context':'exploration_base')+'&id='+encodeURIComponent(r.id));
      setDetail({key:key(r),raw});
    }catch(e){setDetailError(e.message);}
  };
  const copy=async()=>{
    try{await navigator.clipboard.writeText(brief(groups,data));setCopyMessage('表示中のブリーフをコピーしました。');}
    catch(e){setCopyMessage('コピーできませんでした。ブラウザのクリップボード権限を確認してください。');}
  };
  const raw=detail&&selected&&detail.key===key(selected)?detail.raw:null;
  const c=raw?.context;
  return <Box sx={{maxWidth:1560,mx:'auto',pb:5}}>
    <Stack direction={{xs:'column',sm:'row'}} alignItems={{sm:'center'}} justifyContent="space-between" gap={1.5}>
      <Box>
        <Typography variant="overline" color="text.secondary">WORLD MAP / CONTINUITY BRIEF</Typography>
        <Typography variant="h4" fontWeight={900} sx={{fontSize:{xs:26,md:34}}}>全体イマココ</Typography>
        <Typography variant="body2" color="text.secondary">目的から並行する研究・活動の現在地を俯瞰する。正本は既存Contextと道場。</Typography>
      </Box>
      <Stack direction="row" gap={1} flexWrap="wrap" useFlexGap>
        <Button variant="outlined" startIcon={<Refresh/>} onClick={reload} disabled={loading}>更新</Button>
        <Button variant="contained" startIcon={<ContentCopy/>} onClick={copy} disabled={!data||loading}>ブリーフをコピー</Button>
      </Stack>
    </Stack>
    {copyMessage&&<Alert severity="info" sx={{mt:1}}>{copyMessage}</Alert>}
    {error&&<Alert severity="error" sx={{mt:1}}>更新失敗: {error}{data?' — 前回取得分を表示中':''}</Alert>}
    {loading&&<Box sx={{py:2}}><CircularProgress size={24}/></Box>}
    {data&&<>
      {(data.warnings||[]).map(w=><Alert key={w} severity="warning" sx={{mt:1}}>{w}。欠落を不存在と扱わないでください。</Alert>)}
      <Stack direction={{xs:'column',md:'row'}} gap={1} sx={{my:2}} alignItems={{md:'center'}}>
        <ToggleButtonGroup exclusive size="small" value={mode} onChange={(_,v)=>v&&setMode(v)} aria-label="俯瞰範囲">
          <ToggleButton value="all">全体</ToggleButton><ToggleButton value="human">人生・事業</ToggleButton><ToggleButton value="agent">自己改善</ToggleButton>
        </ToggleButtonGroup>
        <TextField size="small" placeholder="テーマ・現在地・次の操作を検索" value={query} onChange={e=>setQuery(e.target.value)} fullWidth inputProps={{'aria-label':'全体イマココ検索'}}/>
        <Button size="small" sx={{whiteSpace:'nowrap'}} onClick={()=>setExpanded(Object.fromEntries(data.groups.map(g=>[g.id,true])))}>全件展開</Button>
        <Button size="small" sx={{whiteSpace:'nowrap'}} onClick={()=>setExpanded({})}>要約表示</Button>
      </Stack>
      <Typography variant="caption" color="text.secondary" sx={{display:'block',mb:2}}>
        Context {data.counts.contexts} · 道場 {data.counts.dojos} · 明示的な現在地 {data.counts.explicit} · 取得 {new Date(data.generatedAt).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})} JST。{data.note}
      </Typography>
      {['human','agent','other'].map(layer=>{
        const gs=groups.filter(g=>g.layer===layer);
        if(!gs.length)return null;
        return <Box key={layer} sx={{mb:3}}>
          <Stack direction="row" gap={1} alignItems="center" sx={{mb:1}}><AccountTreeOutlined fontSize="small" color="action"/><Typography variant="h6" fontWeight={850}>{layer==='human'?'本人の根本目的':layer==='agent'?'エージェントの能力進化・横断支援':'未分類のContext'}</Typography></Stack>
          <Box sx={{display:'grid',gridTemplateColumns:{xs:'1fr',md:'repeat(2,minmax(0,1fr))',xl:'repeat(3,minmax(0,1fr))'},gap:1.25,alignItems:'start'}}>
          {gs.map(g=><Paper key={g.id} variant="outlined" sx={{p:1.5,borderRadius:2,minWidth:0}}>
            <Stack direction="row" justifyContent="space-between" alignItems="center" gap={1}><Typography fontWeight={850}>{g.title}</Typography><Typography variant="caption" color="text.secondary">{g.total}件</Typography></Stack>
            <Divider sx={{my:1}}/>
            {g.items.map(r=><Box key={key(r)} sx={{borderLeft:'1px solid',borderColor:'divider',pl:1.5,py:1.1,ml:.5,position:'relative','&:before':{content:'""',width:9,borderTop:'1px solid',borderColor:'divider',position:'absolute',left:0,top:21}}}>
              <Stack direction="row" alignItems="start" justifyContent="space-between" gap={1}>
                <Typography variant="body2" fontWeight={750} sx={{overflowWrap:'anywhere'}}>{r.title}</Typography>
                <Chip size="small" variant="outlined" label={r.kind==='dojo'?'道場':'Context'} sx={{height:20,fontSize:10}}/>
              </Stack>
              {r.explicit?<Typography variant="body2" sx={{color:'warning.main',fontWeight:650,mt:.4,overflowWrap:'anywhere'}}>← イマココ：{r.current||r.activePath}</Typography>:<Typography variant="caption" color="text.secondary">{label(r)}</Typography>}
              {r.pathLabels?.length>1&&<Typography variant="caption" color="text.secondary" display="block" sx={{overflowWrap:'anywhere'}}>{r.pathLabels.slice(0,-1).join(' › ')}</Typography>}
              {(r.next||r.stateBrief||r.summary)&&<Typography variant="body2" color="text.secondary" sx={{mt:.4,overflowWrap:'anywhere',display:'-webkit-box',WebkitLineClamp:3,WebkitBoxOrient:'vertical',overflow:'hidden'}}>{r.next?'次：'+r.next:r.stateBrief||r.summary}</Typography>}
              {r.kind==='dojo'&&<Typography variant="caption" display="block" sx={{mt:.4}}>v{r.version??'不明'} · 合格 {r.metrics?.rated>0&&r.metrics.pass!=null?r.metrics.pass+'/'+r.metrics.rated:'未評価'} · 直近 {recent(r.metrics)}{r.metrics?.awaiting>0?' · 評価待ち '+r.metrics.awaiting:''}</Typography>}
              <Stack direction="row" justifyContent="space-between" alignItems="center" gap={.5}><Typography variant="caption" color="text.secondary">{formatDate(r.updatedAt)} 更新{r.status==='paused'?' · 保留':''}</Typography><Button size="small" onClick={()=>open(r)} endIcon={<ArrowForward fontSize="inherit"/>}>正本</Button></Stack>
            </Box>)}
            {!g.items.length&&<Typography variant="body2" color="text.secondary">該当レコードなし（取得範囲内）</Typography>}
            {g.total>4&&!q&&<Button fullWidth size="small" onClick={()=>setExpanded(x=>({...x,[g.id]:!x[g.id]}))}>{expanded[g.id]?'折り畳む':'残り '+(g.total-4)+'件を表示'}</Button>}
          </Paper>)}
          </Box>
        </Box>;
      })}
    </>}
    <Dialog open={Boolean(selected)} onClose={()=>setSelected(null)} maxWidth="md" fullWidth>
      <DialogTitle>{selected?.title}</DialogTitle>
      <DialogContent dividers>
        {detailError&&<Alert severity="error">{detailError}</Alert>}
        {!raw&&!detailError&&<CircularProgress size={24}/>}
        {c&&[['概要',c.summary],['目的',c.purpose],['既決事項・境界',c.decisions],['現在地・証拠',c.currentState],['次の操作',c.nextActions]].map(([title,value])=><Box key={title} sx={{mb:2}}><Typography fontWeight={800} variant="subtitle2">{title}</Typography><Typography variant="body2" sx={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{value||'未記録'}</Typography></Box>)}
        {raw&&!c&&<><Typography variant="body2" color="text.secondary">道場の最新取得データ。評価の詳細は道場画面へ。</Typography><Box component="pre" sx={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',fontSize:12}}>{JSON.stringify(raw,null,2)}</Box></>}
      </DialogContent>
      <DialogActions>{selected?.kind==='dojo'&&<Button component={RouterLink} to="/exploration">道場へ</Button>}<Button onClick={()=>setSelected(null)}>閉じる</Button></DialogActions>
    </Dialog>
  </Box>;
}
