import React,{useEffect,useState} from 'react';
import {Alert,Box,Button,CircularProgress,Stack,Typography} from '@mui/material';
import ConsumerModelObservationMatrix from './ConsumerModelObservationMatrix';

export default function ConsumerModelResearch({api,markets,onOpenMarket}){
 const [index,setIndex]=useState(null),[error,setError]=useState(''),[selected,setSelected]=useState(''),[detail,setDetail]=useState(null),[detailError,setDetailError]=useState(''),[filter,setFilter]=useState(''),[reload,setReload]=useState(0);
 useEffect(()=>{let active=true;setIndex(null);setError('');setSelected('');api('consumer_model_drafts').then(d=>{if(active)setIndex(d);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[api,reload]);
 useEffect(()=>{let active=true;setDetail(null);setDetailError('');if(selected&&index)api('consumer_model_draft',{id:selected,indexId:index.indexId}).then(d=>{if(active)setDetail(d);}).catch(e=>{if(active)setDetailError(e.message);});return()=>{active=false;};},[api,index,selected]);
 const items=index?.items||[];
 const shown=items.filter(r=>!filter||r.marketTopics.some(t=>t.marketId===filter));
 const modelById=new Map(markets.map(m=>[m.id,m]));
 const eligible=markets.filter(m=>items.some(r=>r.marketTopics.some(t=>t.marketId===m.id)));
 const name=m=>m.axisName||m.name;
 return <Box>
  <Typography variant="h6">人物モデル研究草案</Typography>
  <Typography variant="body2" color="text.secondary" sx={{mb:1}}>正式モデルとは別の未承認研究です。テーマ対応は索引の語と市場名の照合に限り、購買実績・親和度・人口分布を意味しません。関連しないという判定も行いません。</Typography>
  {error?<Alert severity="warning" action={<Button onClick={()=>setReload(n=>n+1)}>再取得</Button>}>草案を取得できません：{error}</Alert>:!index?<CircularProgress size={20}/>:<>
   <Stack direction="row" sx={{alignItems:'center',flexWrap:'wrap',gap:1,mb:1}}>
    <Typography variant="body2">登録用草案 {items.filter(r=>r.status==='REGISTRATION_PROPOSAL').length} 件 · 研究段階 {items.filter(r=>r.status==='RESEARCH').length} 件</Typography>
    <Button size="small" onClick={()=>{setFilter('');setReload(n=>n+1);}}>更新</Button>
   </Stack>
   <ConsumerModelObservationMatrix api={api} index={index} markets={markets} onOpenMarket={onOpenMarket}/>
   <Box component="select" aria-label="関連市場テーマで草案を絞る" value={filter} onChange={e=>{setFilter(e.target.value);setSelected('');}} sx={{width:'100%',maxWidth:400,p:1,mb:1,color:'text.primary',bgcolor:'background.paper',border:'1px solid',borderColor:'divider',borderRadius:1}}>
    <option value="">すべての関連テーマ</option>{eligible.map(m=><option key={m.id} value={m.id}>{name(m)}</option>)}
   </Box>
   <Box sx={{overflowX:'auto'}}><Box component="table" aria-label="研究草案と市場テーマの比較" sx={{borderCollapse:'collapse',width:'100%',fontSize:13,'& td,& th':{borderBottom:'1px solid',borderColor:'divider',p:1,textAlign:'left',verticalAlign:'top'}}}>
    <thead><tr><th scope="col">人物草案・生活世界</th><th scope="col">関連市場テーマ</th><th scope="col">根拠の限界</th></tr></thead>
    <tbody>{shown.map(r=><tr key={r.id}><td><Button size="small" sx={{textTransform:'none',p:0,justifyContent:'flex-start',textAlign:'left'}} onClick={()=>setSelected(r.id)}>{r.theme}</Button><Typography display="block" variant="caption">{r.id} · {r.version} · {r.status==='REGISTRATION_PROPOSAL'?'登録用草案':'研究段階'}</Typography></td><td><Box sx={{display:'flex',flexWrap:'wrap',gap:.5}}>{r.marketTopics.map((t,i)=>{const m=modelById.get(t.marketId);return m?<Button key={i} size="small" variant="outlined" sx={{textTransform:'none',minWidth:0}} onClick={()=>onOpenMarket(m.id)}>{t.topic}</Button>:<Typography key={i} variant="caption" sx={{p:.5}}>{t.topic}（テーマのみ）</Typography>;})}</Box></td><td>{r.limitations}</td></tr>)}</tbody>
   </Box></Box>
   {!shown.length&&<Typography>該当する草案なし（未調査を含む）</Typography>}
   {selected&&<Box sx={{mt:2,p:2,border:1,borderColor:'divider',borderRadius:1}}><Stack direction="row" sx={{justifyContent:'space-between'}}><Typography variant="h6">{selected} の研究記録</Typography><Button onClick={()=>setSelected('')}>閉じる</Button></Stack>
    {detailError?<Alert severity="warning">{detailError}</Alert>:!detail?<CircularProgress size={20}/>:<><Typography color="text.secondary" variant="caption">未承認草案 · {detail.version} · {detail.createdAt}</Typography><Typography sx={{mt:1,fontWeight:500}}>{detail.summary}</Typography><Typography variant="body2" sx={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',mt:1}}>{detail.detail}</Typography>{detail.sourceUrl&&<Typography variant="body2" sx={{mt:1}}><a href={detail.sourceUrl} target="_blank" rel="noreferrer">記録の出典リンク</a></Typography>}</>}
   </Box>}
  </>}
 </Box>;
}
