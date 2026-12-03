import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Divider, IconButton, Stack, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material';
import { Refresh, ContentCopy, Search } from '@mui/icons-material';
import { Link as RouterLink } from 'react-router-dom';
import { auth } from '../firebase';
import { treeText, recordFreshnessCaption } from './purposeTree';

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
const label=r=>r.status==='paused'?'保留':r.explicit?'現在地カード':r.kind==='dojo'?'次の研究課題':'現在地未記録';
function brief(groups,data) {
  return ['# 全体イマココ — '+data.generatedAt,'正本からの短縮投影。分類は暫定。…は省略。稼働・完了を保証しない。','coverage: '+JSON.stringify(data.coverage),...(data.warnings||[]),
    ...groups.flatMap(g=>['## '+g.title+'（表示 '+g.items.length+'/'+g.total+'）',
      ...g.items.map(r=>['- '+r.title+' ['+key(r)+', rev '+(r.revision??'不明')+', '+formatDate(r.updatedAt)+']',
        '  '+label(r)+': '+(r.pathLabels?.join(' > ')||r.current||r.activePath||'未記録'),
        r.goal&&'  目的: '+r.goal,r.next&&'  次: '+r.next,r.exit&&'  完了条件（要正本照合）: '+r.exit,
        r.kind==='dojo'&&'  版: '+(r.version??'不明')+' / 本人合格: '+(r.metrics?.rated>0&&r.metrics.pass!=null?r.metrics.pass+'/'+r.metrics.rated:'未評価')+' / 直近: '+recent(r.metrics),
        r.summary&&'  概要: '+r.summary, !r.explicit&&r.stateBrief&&'  状態記録（抜粋）: '+r.stateBrief, r.decisionBrief&&'  既決事項（抜粋）: '+r.decisionBrief].filter(Boolean).join('\n'))])].join('\n');
}
function TreeLines({nodes,open,prefix=''}) {
  return <Box component="ul" sx={{m:0,p:0,listStyle:'none'}}>
    {nodes.map((n,i)=>{
      const last=i===nodes.length-1;
      return <Box component="li" key={n.title+'-'+i} sx={{m:0,p:0}}>
        <Box sx={{display:'flex',alignItems:'baseline',gap:0,minWidth:0}}>
          <Box component="span" aria-hidden sx={{whiteSpace:'pre',fontFamily:'monospace',color:'text.disabled',flexShrink:0,fontSize:13}}>{prefix+(last?'└─ ':'├─ ')}</Box>
          <Box component={n.record?'button':'span'} type={n.record?'button':undefined} onClick={n.record?()=>open(n.record,n.related):undefined} sx={{minWidth:0,border:0,p:0,background:'transparent',textAlign:'left',font:'inherit',fontSize:{xs:13,md:14},lineHeight:1.7,cursor:n.record?'pointer':'default',color:n.current?'warning.main':'text.primary',fontWeight:n.current?750:500,overflowWrap:'anywhere','&:hover':n.record?{textDecoration:'underline'}:{}}}>
            {n.title}{n.current&&' ← イマココ'}{n.current&&n.basis&&<Box component="span" sx={{fontWeight:400,fontSize:11,color:'text.secondary'}}>（{n.basis}）</Box>}{n.note&&<Box component="span" sx={{color:'text.secondary',fontSize:11,fontWeight:400}}> — {n.note}</Box>}{!n.children?.length&&recordFreshnessCaption(n.record)&&<Box component="span" sx={{color:n.record?.freshness?.state==='review'?'warning.main':'text.secondary',fontSize:10,fontWeight:400}}> [{recordFreshnessCaption(n.record)}]</Box>}
          </Box>
        </Box>
        {!!n.children?.length&&<TreeLines nodes={n.children} open={open} prefix={prefix+(last?'   ':'│  ')}/>}
      </Box>;
    })}
  </Box>;
}
export default function GlobalOverview() {
  const [data,setData]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true);
  const [mode,setMode]=useState('all'),[query,setQuery]=useState(''),[showRecords,setShowRecords]=useState(true),[searchOpen,setSearchOpen]=useState(false);
  const [selected,setSelected]=useState(null),[detail,setDetail]=useState(null),[detailError,setDetailError]=useState('');
  const [copyMessage,setCopyMessage]=useState('');
  const [related,setRelated]=useState([]);
  const reload=useCallback(async()=>{
    setLoading(true);setError('');setCopyMessage('');
    try{const next=await get('?resource=world_map&detail=overview');if(!next.purposeTree||typeof next.treeText!=='string')throw Error('サーバーのツリー応答が未対応です');setData(next);}
    catch(e){setError(e.message);}
    finally{setLoading(false);}
  },[]);
  useEffect(()=>{reload();},[reload]);
  const tree=data?.purposeTree||{roots:[],additional:[]};
  const roots=tree.roots.filter(r=>mode==='all'||r.layer===mode);
  const additional=tree.additional.filter(r=>mode==='all'||r.layer===mode);
  const searchResults=useMemo(()=>{
    const q=query.trim().toLowerCase();
    return q?(data?.groups||[]).flatMap(g=>g.items||[]).filter(r=>JSON.stringify(r).toLowerCase().includes(q)):[];
  },[data,query]);
  const open=async (r,links=[])=>{
    setRelated(links||[]);setSelected(r);setDetail(null);setDetailError('');
    try{
      const raw=await get('?resource='+(r.kind==='context'?'context':'exploration_base')+'&id='+encodeURIComponent(r.id));
      setDetail({key:key(r),raw});
    }catch(e){setDetailError(e.message);}
  };
  const copy=async(full=false)=>{
    try{const groups=(data.groups||[]).filter(g=>mode==='all'||g.layer===mode).map(g=>({...g,total:g.items.length,items:g.items.filter((r,i)=>i<4||r.explicit)}));await navigator.clipboard.writeText(full?brief(groups,data):mode==='all'?data.treeText:treeText({...tree,roots,additional},data.generatedAt,{warnings:data.warnings,hierarchy:data.hierarchy}));setCopyMessage(full?'Contextブリーフをコピーしました。':'ツリーをコピーしました。');}
    catch(e){setCopyMessage('コピーできませんでした。ブラウザのクリップボード権限を確認してください。');}
  };
  const raw=detail&&selected&&detail.key===key(selected)?detail.raw:null;
  const c=raw?.context;
  return <Box sx={{maxWidth:1240,mx:'auto',pb:3}}>
    <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1} sx={{mb:1.5,flexWrap:'wrap'}}>
      <Box><Typography variant="h5" fontWeight={850}>全体イマココ</Typography><Typography variant="caption" color="text.secondary">{data?formatDate(data.generatedAt)+' ｜ 主要な活動の現在地'+(data.hierarchy?.source==='context'?' ｜ 目的階層 rev.'+data.hierarchy.revision:''):''}</Typography></Box>
      <Stack direction="row" alignItems="center" gap={.4}>
        <ToggleButtonGroup exclusive size="small" value={mode} onChange={(_,v)=>v&&setMode(v)} aria-label="俯瞰範囲" sx={{'& .MuiToggleButton-root':{px:1,py:.4,fontSize:12}}}>
          <ToggleButton value="all">全体</ToggleButton><ToggleButton value="human">人生</ToggleButton><ToggleButton value="agent">自己改善</ToggleButton>
        </ToggleButtonGroup>
        <Tooltip title="記録を検索"><IconButton size="small" aria-label="記録を検索" aria-expanded={searchOpen} onClick={()=>{setSearchOpen(v=>!v);setQuery('');}}><Search fontSize="small"/></IconButton></Tooltip>
        <Tooltip title="ツリーをコピー"><span><IconButton size="small" aria-label="ツリーをコピー" onClick={()=>copy()} disabled={!data||loading}><ContentCopy fontSize="small"/></IconButton></span></Tooltip>
        <Tooltip title="更新"><span><IconButton size="small" aria-label="更新" onClick={reload} disabled={loading}><Refresh fontSize="small"/></IconButton></span></Tooltip>
      </Stack>
    </Stack>
    {searchOpen&&<TextField autoFocus size="small" placeholder="Context・改善課題を検索" value={query} onChange={e=>setQuery(e.target.value)} fullWidth inputProps={{'aria-label':'全体イマココ検索'}} sx={{mb:1.5}}/>}
    {copyMessage&&<Alert severity="info" onClose={()=>setCopyMessage('')} sx={{mb:1}}>{copyMessage}</Alert>}
    {error&&<Alert severity="error" sx={{mb:1}}>更新失敗: {error}{data?' — 前回取得分を表示中':''}</Alert>}
    {loading&&<Box sx={{py:2}}><CircularProgress size={22}/></Box>}
    {data&&<>
      {(data.warnings||[]).map(w=><Alert key={w} severity="warning" sx={{mb:1}}>{w}。欠落を不存在と扱わないでください。</Alert>)}
      {query.trim()?<Box>
        <Typography variant="caption" color="text.secondary">{searchResults.length} 件の正本</Typography>
        {searchResults.map(r=><Button key={key(r)} onClick={()=>open(r)} sx={{display:'block',textAlign:'left',textTransform:'none',color:'text.primary'}}>{r.title}</Button>)}
      </Box>:<>
        <Box sx={{display:'grid',gridTemplateColumns:{xs:'1fr',lg:mode==='all'?'minmax(0,1fr) minmax(0,1fr)':'1fr'},gap:{xs:2,lg:4},alignItems:'start'}}>
          {['human','agent'].map(layer=>{
            const rs=roots.filter(r=>r.layer===layer);
            return rs.length?<Box key={layer} sx={{minWidth:0}}>{rs.map(root=><Box key={root.id} component="section" sx={{mb:2.1,overflowWrap:'anywhere'}}>
              <Typography component="h2" variant="subtitle1" fontWeight={850} sx={{borderBottom:'1px solid',borderColor:'divider',pb:.65,mb:.6,lineHeight:1.5}}>{root.title}</Typography>
              <TreeLines nodes={root.children} open={open}/>
            </Box>)}</Box>:null;
          })}
        </Box>
        <Divider sx={{mt:.5,mb:.75}}/>
        <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1}>
          <Typography variant="caption" color="text.secondary">← イマココ：記録上の現在地・次の課題。更新日・要照合は実行中や検証済みを意味しない。</Typography>
          <Button size="small" onClick={()=>copy(true)} disabled={loading} sx={{fontSize:11,color:'text.secondary'}}>ブリーフ</Button>
          <Button size="small" onClick={()=>setShowRecords(v=>!v)} sx={{flexShrink:0,fontSize:11,color:'text.secondary'}}>{showRecords?'関連Contextを折り畳む':'関連Contextを表示'}</Button>
        </Stack>
        {showRecords&&additional.length>0&&<Box sx={{mt:2}}><Typography variant="subtitle1" fontWeight={850} sx={{mb:1}}>関連Contextの最終記録・次の課題</Typography><Box sx={{display:'grid',gridTemplateColumns:{xs:'1fr',lg:'minmax(0,1fr) minmax(0,1fr)'},gap:2}}>{additional.map(g=><Box key={g.id} sx={{minWidth:0}}><Typography variant="subtitle2" fontWeight={750} color="text.secondary">{g.title}</Typography><TreeLines nodes={g.children} open={open}/></Box>)}</Box></Box>}
      </>}
    </>}
    <Dialog open={Boolean(selected)} onClose={()=>setSelected(null)} maxWidth="md" fullWidth>
      <DialogTitle>{selected?.title}</DialogTitle>
      <DialogContent dividers>
        {selected&&<Stack gap={.6} sx={{mb:2}}>
          <Typography variant="caption" color="text.secondary">{label(selected)} · {formatDate(selected.updatedAt)} 更新</Typography>
          {selected.explicit&&<Typography variant="body2" color="warning.main" fontWeight={700}>{selected.pathLabels?.join(' › ')||selected.current||selected.activePath}</Typography>}
          {selected.kind==='dojo'&&<Typography variant="body2">v{selected.version??'不明'} · 合格 {selected.metrics?.rated>0&&selected.metrics.pass!=null?selected.metrics.pass+'/'+selected.metrics.rated:'未評価'} · 直近 {recent(selected.metrics)}</Typography>}
          {selected.next&&<Typography variant="body2">次：{selected.next}</Typography>}
          {related.map(r=><Button key={key(r)} size="small" onClick={()=>open(r,[selected,...related.filter(x=>key(x)!==key(r))])} sx={{justifyContent:'flex-start',textTransform:'none'}}>関連正本：{r.title}</Button>)}
        </Stack>}
        {detailError&&<Alert severity="error">{detailError}</Alert>}
        {!raw&&!detailError&&<CircularProgress size={24}/>}
        {c&&[['概要',c.summary],['目的',c.purpose],['既決事項・境界',c.decisions],['現在地・証拠',c.currentState],['次の操作',c.nextActions]].map(([title,value])=><Box key={title} sx={{mb:2}}><Typography fontWeight={800} variant="subtitle2">{title}</Typography><Typography variant="body2" sx={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{value||'未記録'}</Typography></Box>)}
        {raw&&!c&&<><Typography variant="body2" color="text.secondary">研究の最新取得データ。実験・評価の詳細は改善システムへ。</Typography><Box component="pre" sx={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',fontSize:12}}>{JSON.stringify(raw,null,2)}</Box></>}
      </DialogContent>
      <DialogActions>{selected?.kind==='dojo'&&<Button component={RouterLink} to={'/self-improvement?id='+encodeURIComponent(selected.id)}>改善課題を開く</Button>}<Button onClick={()=>setSelected(null)}>閉じる</Button></DialogActions>
    </Dialog>
  </Box>;
}
