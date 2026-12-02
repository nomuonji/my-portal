import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Divider, IconButton, Stack, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material';
import { Refresh, ContentCopy, Search, ExpandMore, ChevronRight } from '@mui/icons-material';
import { Link as RouterLink } from 'react-router-dom';
import { auth } from '../firebase';
import { atlasGroups, shortTitle } from './globalAtlas';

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
  const [searchOpen,setSearchOpen]=useState(false);
  const reload=useCallback(async()=>{
    setLoading(true);setError('');setCopyMessage('');
    try{setData(await get('?resource=world_map&detail=overview'));}
    catch(e){setError(e.message);}
    finally{setLoading(false);}
  },[]);
  useEffect(()=>{reload();},[reload]);
  const groups=useMemo(()=>atlasGroups(data,{mode,query,expanded}),[data,mode,query,expanded]);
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
  return <Box sx={{maxWidth:1480,mx:'auto',pb:3}}>
    <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1} sx={{mb:1.5,flexWrap:'wrap'}}>
      <Typography variant="h5" fontWeight={850}>全体イマココ</Typography>
      <Stack direction="row" alignItems="center" gap={.4}>
        <ToggleButtonGroup exclusive size="small" value={mode} onChange={(_,v)=>v&&setMode(v)} aria-label="俯瞰範囲" sx={{'& .MuiToggleButton-root':{px:1.1,py:.5,fontSize:12,borderColor:'divider'}}}>
          <ToggleButton value="all">全体</ToggleButton><ToggleButton value="human">人生</ToggleButton><ToggleButton value="agent">自己改善</ToggleButton>
        </ToggleButtonGroup>
        <Tooltip title="検索"><IconButton size="small" aria-label="検索" aria-expanded={searchOpen} onClick={()=>{setSearchOpen(v=>!v);setQuery('');}}><Search fontSize="small"/></IconButton></Tooltip>
        <Tooltip title="ブリーフをコピー"><span><IconButton size="small" aria-label="ブリーフをコピー" onClick={copy} disabled={!data||loading}><ContentCopy fontSize="small"/></IconButton></span></Tooltip>
        <Tooltip title="更新"><span><IconButton size="small" aria-label="更新" onClick={reload} disabled={loading}><Refresh fontSize="small"/></IconButton></span></Tooltip>
      </Stack>
    </Stack>
    {searchOpen&&<TextField autoFocus size="small" placeholder="テーマ・現在地を検索" value={query} onChange={e=>setQuery(e.target.value)} fullWidth inputProps={{'aria-label':'全体イマココ検索'}} sx={{mb:1.5}}/>}
    {copyMessage&&<Alert severity="info" onClose={()=>setCopyMessage('')} sx={{mb:1}}>{copyMessage}</Alert>}
    {error&&<Alert severity="error" sx={{mb:1}}>更新失敗: {error}{data?' — 前回取得分を表示中':''}</Alert>}
    {loading&&<Box sx={{py:2}}><CircularProgress size={22}/></Box>}
    {data&&<>
      {(data.warnings||[]).map(w=><Alert key={w} severity="warning" sx={{mb:1}}>{w}。欠落を不存在と扱わないでください。</Alert>)}
      {['human','agent','other'].map(layer=>{
        const gs=groups.filter(g=>g.layer===layer);
        if(!gs.length)return null;
        return <Box key={layer} sx={{mb:layer==='other'?1:2}}>
          {layer!=='other'&&<Typography variant="overline" color="text.secondary" sx={{fontWeight:750,letterSpacing:'.07em',lineHeight:2}}>{layer==='human'?'人生の三大課題':'エージェントの能力進化'}</Typography>}
          <Box sx={{display:'grid',gridTemplateColumns:layer==='other'?'1fr':{xs:'1fr',sm:'repeat(2,minmax(0,1fr))',lg:'repeat(3,minmax(0,1fr))'},gap:{xs:1.25,lg:1.5},alignItems:'start'}}>
            {gs.map(g=><Box key={g.id} component="section" aria-label={g.title} sx={{borderTop:'2px solid',borderColor:layer==='other'?'divider':'text.primary',minWidth:0,pt:.8,pb:.3,px:.25}}>
              <Stack direction="row" justifyContent="space-between" alignItems="center" gap={1} sx={{mb:.5}}>
                <Typography variant="subtitle2" fontWeight={850}>{g.title}</Typography>
                <Typography variant="caption" color="text.secondary">{g.total}</Typography>
              </Stack>
              {g.items.filter(r=>layer!=='other'||expanded[g.id]||query||r.explicit).map(r=><Box key={key(r)} component="button" type="button" onClick={()=>open(r)} title={r.title} sx={{
                width:'100%',textAlign:'left',border:0,borderRadius:1,background:'transparent',color:'text.primary',cursor:'pointer',font:'inherit',display:'flex',alignItems:'flex-start',gap:.8,px:.4,py:.45,minHeight:28,
                '&:hover':{bgcolor:'action.hover'},'&:focus-visible':{outline:'2px solid',outlineColor:'primary.main'}}}>
                <Box aria-hidden sx={{flexShrink:0,width:6,height:6,mt:'7px',borderRadius:'50%',bgcolor:r.explicit?'warning.main':'transparent',border:'1px solid',borderColor:r.explicit?'warning.main':'text.disabled',opacity:r.status==='paused'?.4:1}}/>
                <Box sx={{minWidth:0,flex:1}}>
                  <Typography variant="body2" component="span" sx={{display:'block',fontSize:13.5,lineHeight:1.45,fontWeight:r.explicit?750:500,color:r.status==='paused'?'text.secondary':'text.primary',overflowWrap:'anywhere'}}>{shortTitle(r)}{r.status==='paused'?'（保留）':''}</Typography>
                  {r.explicit&&<Typography variant="caption" component="span" sx={{display:'block',color:'warning.main',fontWeight:650,lineHeight:1.45,overflowWrap:'anywhere'}}>イマココ：{r.current||r.activePath}</Typography>}
                </Box>
                <ChevronRight aria-hidden sx={{fontSize:15,color:'text.disabled',mt:.2,flexShrink:0}}/>
              </Box>)}
              {!g.total&&<Typography variant="caption" color="text.secondary">記録なし（取得範囲内）</Typography>}
              {(layer==='other'||g.total>g.items.length||expanded[g.id])&&!query&&<Button size="small" onClick={()=>setExpanded(x=>({...x,[g.id]:!x[g.id]}))} endIcon={<ExpandMore sx={{transform:expanded[g.id]?'rotate(180deg)':'none'}}/>} sx={{color:'text.secondary',fontSize:11,mt:.25,py:.1,px:.5,minHeight:24}}>{expanded[g.id]?'折り畳む':layer==='other'?'その他を表示':'他 '+(g.total-g.items.length)+' 件'}</Button>}
            </Box>)}
          </Box>
        </Box>;
      })}
      <Divider sx={{mt:.5,mb:1}}/>
      <Typography variant="caption" color="text.secondary" sx={{display:'block',fontSize:11}}>● 明示的な現在地　○ 関連記録（稼働状態ではない）　・　{formatDate(data.generatedAt)} 取得</Typography>
    </>}
    <Dialog open={Boolean(selected)} onClose={()=>setSelected(null)} maxWidth="md" fullWidth>
      <DialogTitle>{selected?.title}</DialogTitle>
      <DialogContent dividers>
        {selected&&<Stack gap={.6} sx={{mb:2}}>
          <Typography variant="caption" color="text.secondary">{label(selected)} · {formatDate(selected.updatedAt)} 更新</Typography>
          {selected.explicit&&<Typography variant="body2" color="warning.main" fontWeight={700}>{selected.pathLabels?.join(' › ')||selected.current||selected.activePath}</Typography>}
          {selected.kind==='dojo'&&<Typography variant="body2">v{selected.version??'不明'} · 合格 {selected.metrics?.rated>0&&selected.metrics.pass!=null?selected.metrics.pass+'/'+selected.metrics.rated:'未評価'} · 直近 {recent(selected.metrics)}</Typography>}
          {selected.next&&<Typography variant="body2">次：{selected.next}</Typography>}
        </Stack>}
        {detailError&&<Alert severity="error">{detailError}</Alert>}
        {!raw&&!detailError&&<CircularProgress size={24}/>}
        {c&&[['概要',c.summary],['目的',c.purpose],['既決事項・境界',c.decisions],['現在地・証拠',c.currentState],['次の操作',c.nextActions]].map(([title,value])=><Box key={title} sx={{mb:2}}><Typography fontWeight={800} variant="subtitle2">{title}</Typography><Typography variant="body2" sx={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{value||'未記録'}</Typography></Box>)}
        {raw&&!c&&<><Typography variant="body2" color="text.secondary">道場の最新取得データ。評価の詳細は道場画面へ。</Typography><Box component="pre" sx={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',fontSize:12}}>{JSON.stringify(raw,null,2)}</Box></>}
      </DialogContent>
      <DialogActions>{selected?.kind==='dojo'&&<Button component={RouterLink} to="/exploration">道場へ</Button>}<Button onClick={()=>setSelected(null)}>閉じる</Button></DialogActions>
    </Dialog>
  </Box>;
}
