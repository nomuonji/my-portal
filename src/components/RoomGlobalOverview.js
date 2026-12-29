import React, { useEffect, useState } from 'react';
import { Box, Button, Link, Typography } from '@mui/material';
import { auth } from '../firebase';
import { Link as RouterLink } from 'react-router-dom';

function freshnessLabel(entry) {
  const f=entry.freshness;
  if (!f?.date) return '記録日不明';
  return '記録 '+f.date+(f.state==='review'?'・要照合':'');
}

export default function RoomGlobalOverview({revision=0}) {
  const [data,setData]=useState(null);
  const [error,setError]=useState('');
  useEffect(()=>{
    let current=true;
    setData(null);setError('');
    (async()=>{
      const user=auth.currentUser;
      if(!user) throw Error('ログインが必要です');
      const response=await fetch('/api/agent-ideas?resource=room_global',{
        headers:{Authorization:'Bearer '+await user.getIdToken()}
      });
      const body=await response.json().catch(()=>({}));
      if(!response.ok||!Array.isArray(body.roots))throw Error(body.error||'全体イマココを取得できません');
      if(current)setData(body);
    })().catch(e=>{if(current)setError(e.message)});
    return ()=>{current=false};
  },[revision]);
  return <Box component="section" aria-label="全体イマココ" sx={{border:1,borderColor:'divider',borderRadius:3,p:2,mb:2}}>
    <Box sx={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:1,flexWrap:'wrap'}}>
      <Typography variant="h6" fontWeight={800}>全体イマココ</Typography>
      <Button component={RouterLink} to="/imakoko">全体の階層を開く</Button>
    </Box>
    <Typography variant="body2" color="text.secondary">人生の目的と横断支援の記録を確認。実際の稼働・停止は各担当の正本で照合します。</Typography>
    {error?<Typography color="error" variant="body2">{error}</Typography>:!data?<Typography variant="body2">取得中…</Typography>:<>
      {!!data.warnings?.length&&<Typography color="warning.main" variant="body2">{data.warnings.join(' / ')}</Typography>}
      <Box sx={{display:'grid',gridTemplateColumns:{xs:'1fr',md:'repeat(2,minmax(0,1fr))'},gap:1,mt:1}}>
        {data.roots.map(root=><Box component="details" key={root.id} sx={{border:1,borderColor:'divider',borderRadius:2,p:1}}>
          <Box component="summary" sx={{cursor:'pointer',fontWeight:700}}>{root.title}</Box>
          {root.branches.map((branch,i)=><Box key={i} sx={{mt:1,pl:1,borderLeft:2,borderColor:'divider'}}>
            <Typography variant="body2" fontWeight={700}>{branch.title}</Typography>
            {branch.entries.length?branch.entries.map((entry,j)=><Typography key={j} variant="caption" component="div" sx={{overflowWrap:'anywhere'}}>
              {entry.path?.length?entry.path.join(' › ')+' › ':''}{entry.title} · {entry.basis} · {freshnessLabel(entry)}
            </Typography>):<Typography variant="caption" color="text.secondary">現在地の記録なし</Typography>}
            {branch.remaining>0&&<Typography variant="caption" color="text.secondary">ほか {branch.remaining} 件</Typography>}
          </Box>)}
        </Box>)}
      </Box>
      <Typography variant="caption" color="text.secondary" sx={{display:'block',mt:1}}>
        取得 {new Date(data.generatedAt).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})} · 補足記録 {data.supplementaryCount} 件は <Link component={RouterLink} to="/imakoko">全体表示</Link>へ
      </Typography>
    </>}
  </Box>;
}
