import React, {useMemo,useState} from 'react';
import {Alert,Box,Button,Chip,MenuItem,Paper,Stack,TextField,Typography} from '@mui/material';
export default function StructuralMemoryPanel({structure,query='',error=''}) {
 const [type,setType]=useState('all');
 const [selected,setSelected]=useState(null);
 const [limit,setLimit]=useState(24);
 const entities=structure?.entities||[],relations=structure?.relations||[];
 const byId=useMemo(()=>new Map(entities.map(e=>[e.id,e])),[entities]);
 const types=[...new Set(entities.map(e=>e.type))].sort();
 const q=query.trim().toLowerCase();
 const filtered=entities.filter(e=>(type==='all'||e.type===type)&&(!q||[e.id,e.label,...(e.aliases||[])].join(' ').toLowerCase().includes(q)));
 const node=byId.get(selected);
 if(error||structure?.status!=='loaded')return <Alert severity="warning">{error||structure?.reason||'構造記憶を取得できませんでした。未取得は不存在を意味しません。'}</Alert>;
 return <Stack spacing={1.5}>
  <Typography variant="body2" color="text.secondary">rev {structure.revision} · {entities.length}実体 · {relations.length}関係。記憶は参照用で、実行権限を付与しません。</Typography>
  <TextField select size="small" label="実体の種類" value={type} onChange={e=>{setType(e.target.value);setLimit(24);}}>
   <MenuItem value="all">すべて</MenuItem>{types.map(t=><MenuItem value={t} key={t}>{t}</MenuItem>)}
  </TextField>
  <Box sx={{display:'grid',gridTemplateColumns:{xs:'1fr',sm:'repeat(2,minmax(0,1fr))',lg:'repeat(3,minmax(0,1fr))'},gap:1}}>
   {filtered.slice(0,limit).map(e=><Paper key={e.id} variant="outlined" sx={{p:1.5}}><Button fullWidth onClick={()=>setSelected(e.id)} sx={{justifyContent:'flex-start',textAlign:'left'}}>{e.label}</Button><Typography variant="caption" sx={{overflowWrap:'anywhere'}}>{e.id}</Typography><Stack direction="row" spacing={.5} sx={{mt:.5}}><Chip size="small" label={e.type}/>{e.lifecycle==='retired'&&<Chip size="small" label="退役"/>}</Stack></Paper>)}
  </Box>
  {filtered.length>limit&&<Button onClick={()=>setLimit(v=>v+24)}>さらに表示（{filtered.length-limit}件）</Button>}
  {node&&<Paper variant="outlined" sx={{p:2}}><Stack spacing={1}><Typography variant="h6">{node.label}</Typography><Typography variant="caption">{node.id}</Typography><Typography variant="subtitle2">関係・根拠</Typography>{relations.filter(e=>e.from===node.id||e.to===node.id).map((e,i)=>{const other=e.from===node.id?e.to:e.from;return <Box key={i}><Button size="small" onClick={()=>setSelected(other)}>{byId.get(other)?.label||other}</Button> <Typography component="span" variant="caption">{e.rel} · {e.state}</Typography><Typography variant="caption" display="block" sx={{overflowWrap:'anywhere'}}>{e.ref}</Typography></Box>})}<Typography variant="subtitle2">出典</Typography>{(node.refs||[]).map(ref=><Typography key={ref} variant="body2" sx={{overflowWrap:'anywhere'}}>{ref}</Typography>)}<Button onClick={()=>setSelected(null)}>閉じる</Button></Stack></Paper>}
  <Box component="details"><Typography component="summary" variant="body2">旧Projectの履歴対応（{structure.legacyScopes?.length||0}件）</Typography>{(structure.legacyScopes||[]).map(s=><Box key={s.legacyProjectId} sx={{py:1}}><Typography variant="subtitle2">{s.legacyTitle} — {s.legacyProjectId}</Typography><Stack direction="row" flexWrap="wrap" useFlexGap gap={.5}>{s.entityIds.map(id=><Chip key={id} label={byId.get(id)?.label||id} size="small" onClick={()=>setSelected(id)}/>)}</Stack></Box>)}</Box>
 </Stack>;
}
