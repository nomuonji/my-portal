import React,{useMemo,useState} from 'react';
import {Alert,Box,Button,Card,CardContent,Chip,Stack,Typography} from '@mui/material';
const workflow='https://github.com/nomuonji/my-portal/actions/workflows/worldview-embedding-sync.yml';
function decode(s){const raw=atob(s),buf=new ArrayBuffer(raw.length),bytes=new Uint8Array(buf);for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);const d=new DataView(buf);return Array.from({length:raw.length/4},(_,i)=>d.getFloat32(i*4,true));}
function dot(a,b){return a.reduce((sum,x,i)=>sum+x*b[i],0);}
export default function SelfModelEmbedding({value,items}){
 const [selected,setSelected]=useState(null);
 const points=useMemo(()=>{
  if(value?.status!=='ready')return [];
  const by=new Map(items.map(r=>[r.id,r]));
  return value.index.rows.flatMap(r=>{
   const source=by.get(r.recordId)?.data?.statement;
   if(typeof source!=='string')return [];
   return [{...r,text:Array.from(source).slice(r.start,r.end).join(''),v:decode(r.vector)}];
  });
 },[value,items]);
 const p=points.find(x=>x.id===selected)||points[0];
 const neighbors=p?points.filter(x=>x.id!==p.id).map(x=>({...x,score:dot(p.v,x.v)})).sort((a,b)=>b.score-a.score).slice(0,8):[];
 const mx=Math.max(.00001,...points.map(x=>Math.abs(x.x))),my=Math.max(.00001,...points.map(x=>Math.abs(x.y)));
 return <Stack spacing={2} sx={{mt:2}}>
 <Card variant="outlined"><CardContent><Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}><Box><Typography variant="h6">世界観 Embedding</Typography><Typography variant="body2" color="text.secondary">Ruri v3 310m · 768次元 · 無料CPU推論</Typography></Box><Button href={workflow} target="_blank" rel="noreferrer" variant="outlined">Actionsで更新</Button></Stack><Typography variant="body2" sx={{mt:1}}>本人の根拠を取得し、GitHub Actionsで処理して非公開の自己モデルへ保存します。Actionsのログ・Artifactsには原文やベクトルを出しません。</Typography></CardContent></Card>
 {value?.status!=='ready'?<Alert severity="info">{value?.status==='stale'?'自己モデルが更新されました。Actionsを実行すると最新の思想マップを作成します。':'まだ現在のベクトルがありません。Actionsを実行してください。'}</Alert>:<>
 <Stack direction="row" spacing={1} flexWrap="wrap"><Chip label={'rev '+value.index.sourceRevision}/><Chip label={points.length+' 断片'}/><Chip label="非公開"/></Stack>
 <Box sx={{display:'grid',gridTemplateColumns:{xs:'1fr',md:'1.2fr 1fr'},gap:2}}>
 <Card variant="outlined"><CardContent><Typography fontWeight={700}>思想空間</Typography><Typography color="text.secondary" variant="caption">PCAの2次元投影。点を選択すると類似する根拠を確認できます。</Typography>
 <Box component="svg" viewBox="0 0 640 400" role="img" aria-label="世界観の意味空間" sx={{width:'100%',mt:1,bgcolor:'action.hover',borderRadius:2}}>
 <line x1="20" y1="200" x2="620" y2="200" stroke="currentColor" opacity=".15"/><line x1="320" y1="20" x2="320" y2="380" stroke="currentColor" opacity=".15"/>
 {points.map(x=><circle key={x.id} cx={320+x.x/mx*285} cy={200-x.y/my*165} r={x.id===p?.id?9:5.5} fill={x.id===p?.id?'#f0bf74':'#60b6a9'} opacity=".85" tabIndex={0} role="button" aria-label={x.recordId+' '+x.text.slice(0,35)} style={{cursor:'pointer'}} onClick={()=>setSelected(x.id)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setSelected(x.id);}}}><title>{x.text.slice(0,80)}</title></circle>)}
 </Box><Typography variant="caption" color="text.secondary">2次元の位置は近似。賛否・思想の一致度を表しません。</Typography></CardContent></Card>
 <Card variant="outlined"><CardContent><Typography fontWeight={700}>根拠・類似する思想</Typography>{p&&<><Typography variant="caption" color="text.secondary">{p.recordId} · {p.verbatim?'原文指定あり':'根拠記述'}</Typography><Typography sx={{whiteSpace:'pre-wrap',mt:1,overflowWrap:'anywhere'}}>{p.text}</Typography><Typography fontWeight={700} sx={{mt:2}}>意味的に近い根拠</Typography>{neighbors.map(n=><Box key={n.id} onClick={()=>setSelected(n.id)} sx={{cursor:'pointer',borderBottom:'1px solid',borderColor:'divider',py:1}}><Typography variant="caption" color="primary">{n.recordId} · {n.score.toFixed(3)}</Typography><Typography variant="body2">{n.text.slice(0,140)}</Typography></Box>)}</>}</CardContent></Card>
 </Box><Alert severity="info">Embeddingは文章の意味的関係を表す派生データです。本人の明示的な思想軸・観測・葛藤を上書きしません。</Alert></>}
 </Stack>;
}
