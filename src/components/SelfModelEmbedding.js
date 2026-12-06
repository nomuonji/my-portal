import React,{useMemo,useState} from 'react';
import {Alert,Box,Button,Card,CardContent,Chip,Stack,Typography} from '@mui/material';
const workflow='https://github.com/nomuonji/my-portal/actions/workflows/worldview-embedding-sync.yml';
function decode(s){const raw=atob(s),buf=new ArrayBuffer(raw.length),bytes=new Uint8Array(buf);for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);const d=new DataView(buf);return Array.from({length:raw.length/4},(_,i)=>d.getFloat32(i*4,true));}
function dot(a,b){return a.reduce((sum,x,i)=>sum+x*b[i],0);}
export default function SelfModelEmbedding({value,items}){
 const [selected,setSelected]=useState(null),[kind,setKind]=useState('all');
 const points=useMemo(()=>{
  if(value?.status!=='ready')return [];
  const by=new Map(items.map(r=>[r.id,r]));
  return value.index.rows.flatMap(r=>{
   const source=value.texts?.[r.id];
   if(typeof source!=='string'||!by.has(r.recordId))return [];
   return [{...r,text:source,v:decode(r.vector)}];
  });
 },[value,items]);
 const visible=points.filter(x=>kind==='all'||x.recordKind===kind);
 const p=visible.find(x=>x.id===selected)||visible[0];
 const unique=new Map();if(p)for(const x of visible.filter(x=>x.recordId!==p.recordId)){const score=dot(p.v,x.v);if(!unique.has(x.recordId)||unique.get(x.recordId).score<score)unique.set(x.recordId,{...x,score});}
 const neighbors=[...unique.values()].sort((a,b)=>b.score-a.score).slice(0,8);
 const labels={evidence:'根拠',axis:'思想軸',observation:'観測',hypothesis:'仮説',tension:'葛藤',trajectory:'変遷',role_model:'ロールモデル',role_aspect:'参考側面',unknown:'未解明',exploration:'探索'};
 const provenance={ 'owner-evidence':'本人根拠',reference:'参照資料',hypothesis:'仮説', 'model-record':'モデル記録','open-question':'問い・探索'};
 const colors={evidence:'#60b6a9',axis:'#7399e6',observation:'#9a8de0',hypothesis:'#e89b81',tension:'#e7bd72',trajectory:'#96b87d',role_model:'#cb88b1',role_aspect:'#c8a0cf',unknown:'#aab2bf',exploration:'#72b9db'};
 const mx=Math.max(.00001,...points.map(x=>Math.abs(x.x))),my=Math.max(.00001,...points.map(x=>Math.abs(x.y)));
 return <Stack spacing={2} sx={{mt:2}}>
 <Card variant="outlined"><CardContent><Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}><Box><Typography variant="h6">世界観 Embedding</Typography><Typography variant="body2" color="text.secondary">Ruri v3 310m · 768次元 · 無料CPU推論</Typography></Box><Button href={workflow} target="_blank" rel="noreferrer" variant="outlined">Actionsで更新</Button></Stack><Typography variant="body2" sx={{mt:1}}>自己モデルの全種類の記録を取得し、GitHub Actionsで処理して非公開の自己モデルへ保存します。Actionsのログ・Artifactsには原文やベクトルを出しません。</Typography></CardContent></Card>
 {value?.status!=='ready'?<Alert severity="info">{value?.status==='stale'?'自己モデルが更新されました。Actionsを実行すると最新の思想マップを作成します。':'まだ現在のベクトルがありません。Actionsを実行してください。'}</Alert>:<>
 <Stack direction="row" spacing={1} flexWrap="wrap"><Chip label={'rev '+value.index.sourceRevision}/><Chip label={new Set(points.map(x=>x.recordId)).size+' / '+items.length+' 記録'}/><Chip label={points.length+' 断片'}/><Chip label="非公開"/></Stack>
 <Stack direction="row" gap={.7} flexWrap="wrap"><Chip label="全種別" onClick={()=>setKind('all')} variant={kind==='all'?'filled':'outlined'}/>{Object.entries(labels).map(([k,label])=><Chip key={k} label={label+' '+new Set(points.filter(x=>x.recordKind===k).map(x=>x.recordId)).size} onClick={()=>setKind(k)} variant={kind===k?'filled':'outlined'} sx={{borderColor:colors[k]}}/>)}</Stack>
 <Box sx={{display:'grid',gridTemplateColumns:{xs:'1fr',md:'1.2fr 1fr'},gap:2}}>
 <Card variant="outlined"><CardContent><Typography fontWeight={700}>思想空間</Typography><Typography color="text.secondary" variant="caption">PCAの2次元投影。色は記録種別。点を選択すると類似記録を確認できます。</Typography>
 <Box component="svg" viewBox="0 0 640 400" role="img" aria-label="世界観の意味空間" sx={{width:'100%',mt:1,bgcolor:'action.hover',borderRadius:2}}>
 <line x1="20" y1="200" x2="620" y2="200" stroke="currentColor" opacity=".15"/><line x1="320" y1="20" x2="320" y2="380" stroke="currentColor" opacity=".15"/>
 {visible.map(x=><circle key={x.id} cx={320+x.x/mx*285} cy={200-x.y/my*165} r={x.id===p?.id?9:5.5} fill={x.id===p?.id?'#f0bf74':colors[x.recordKind]||'#60b6a9'} opacity=".85" tabIndex={0} role="button" aria-label={x.recordId+' '+x.text.slice(0,35)} style={{cursor:'pointer'}} onClick={()=>setSelected(x.id)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setSelected(x.id);}}}><title>{x.text.slice(0,80)}</title></circle>)}
 </Box><Typography variant="caption" color="text.secondary">2次元の位置は近似。賛否・思想の一致度を表しません。</Typography></CardContent></Card>
 <Card variant="outlined"><CardContent><Typography fontWeight={700}>記録・類似する思想</Typography>{p&&<><Typography variant="caption" color="text.secondary">{p.recordId} · {labels[p.recordKind]} · {provenance[p.provenance]}{p.evidenceKind?' · '+p.evidenceKind:''}</Typography><Typography sx={{whiteSpace:'pre-wrap',mt:1,overflowWrap:'anywhere'}}>{p.text}</Typography><Typography fontWeight={700} sx={{mt:2}}>意味的に近い別記録</Typography>{neighbors.map(n=><Box key={n.id} onClick={()=>setSelected(n.id)} sx={{cursor:'pointer',borderBottom:'1px solid',borderColor:'divider',py:1}}><Typography variant="caption" color="primary">{labels[n.recordKind]} · {provenance[n.provenance]} · {n.score.toFixed(3)}</Typography><Typography variant="body2">{n.text.slice(0,140)}</Typography></Box>)}</>}</CardContent></Card>
 </Box><Alert severity="info">Embeddingは文章の意味的関係を表す派生データです。本人の明示的な思想軸・観測・葛藤を上書きしません。</Alert></>}
 </Stack>;
}
