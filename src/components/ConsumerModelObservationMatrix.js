import React,{useEffect,useState} from 'react';
import {Alert,Box,Button,CircularProgress,Stack,Typography} from '@mui/material';

const actionNames={CONTRACT:'契約',PURCHASE:'購入報告',USE:'利用',ORDER:'注文',ACQUISITION:'取得',NONPURCHASE:'非購入',BUSINESS_EXPENSE:'業務費',GIFT_USE:'贈答・利用',INTENT:'意向',PARTICIPATION:'参加',MEDIA_USE:'媒体接触',REPORTED_EXPENSE:'支出報告',CONTINUATION:'継続',BENEFIT_USE:'優待利用',CANCELLATION:'解約報告',DISCONTINUATION:'利用中止報告'};
const matrixSx={borderCollapse:'collapse',fontSize:12,width:'100%','& th,& td':{border:'1px solid',borderColor:'divider',p:.5,textAlign:'center'},'& th:first-of-type':{position:'sticky',left:0,bgcolor:'background.paper',minWidth:136,zIndex:1},'& button':{fontSize:11,textTransform:'none',lineHeight:1.4,minWidth:56}};
export default function ConsumerModelObservationMatrix({api,index,markets,onOpenMarket}){
 const [group,setGroup]=useState('文化・娯楽'),[cell,setCell]=useState(null),[sourceId,setSourceId]=useState(''),[source,setSource]=useState(null),[sourceError,setSourceError]=useState('');
 const observations=index.observations||[],rows=index.items||[];
 const groups=[...new Set(markets.map(m=>m.axisGroup))];
 const activeGroup=groups.includes(group)?group:groups[0];
 const columns=markets.filter(m=>m.axisGroup===activeGroup);
 const byMarket=new Map(markets.map(m=>[m.id,m]));
 const matched=observations.filter(o=>o.personStatus==='MATCH'&&o.marketStatus==='MATCH');
 const historical=observations.filter(o=>o.personStatus!=='MATCH'||o.marketStatus!=='MATCH');
 const currentCell=cell?observations.filter(o=>o.personId===cell.personId&&o.marketId===cell.marketId):[];
 const selectedRow=rows.find(r=>r.id===cell?.personId),selectedMarket=byMarket.get(cell?.marketId);
 useEffect(()=>{let active=true;setSource(null);setSourceError('');if(sourceId)api('consumer_model_draft_observation',{id:sourceId,indexId:index.indexId}).then(d=>{if(active)setSource(d);}).catch(e=>{if(active)setSourceError(e.message);});return()=>{active=false;};},[api,sourceId,index.indexId]);
 const select=(p,m)=>{setCell({personId:p,marketId:m});setSourceId('');};
 return <Box sx={{mb:2}}>
  <Typography variant="subtitle1" fontWeight={600}>人物草案 × 市場：行動観測</Typography>
  <Typography variant="body2" color="text.secondary" sx={{mb:1}}>保存研究に含まれる限定事例です。購入報告、利用、意向、非購入、解約報告、利用中止報告を区別します。解約の検討は意向であり、解約実績とは別です。テーマ一致だけでは観測になりません。件数は市場規模・購買率・親和度ではありません。</Typography>
  {(index.observationWarnings||[]).map(w=><Alert key={w} severity="warning" sx={{mb:1}}>{w} 未取得分は未確認です。</Alert>)}
  <Stack direction="row" sx={{gap:2,flexWrap:'wrap',mb:1}}>
   <Typography variant="body2">版一致 {matched.length} 観測</Typography>
   <Typography variant="body2">版一致の接続 {new Set(matched.map(o=>o.personId+'|'+o.marketId)).size}</Typography>
   <Typography variant="body2">旧版・市場未参照 {historical.length} 観測</Typography>
  </Stack>
  <Stack direction="row" sx={{gap:1,flexWrap:'wrap',mb:1}}>{groups.map(g=><Button key={g} size="small" variant={g===activeGroup?'contained':'outlined'} onClick={()=>{setGroup(g);setCell(null);setSourceId('');}}>{g}</Button>)}</Stack>
  <Box sx={{overflowX:'auto'}}><Box component="table" aria-label="未承認人物草案と市場の行動観測交差表" sx={matrixSx}>
   <thead><tr><th scope="col">研究草案</th>{columns.map(m=><th scope="col" key={m.id} style={{minWidth:90}}>{m.axisName||m.name}</th>)}</tr></thead>
   <tbody>{rows.map(r=><tr key={r.id}><th scope="row">{r.theme}</th>{columns.map(m=>{
    const entries=observations.filter(o=>o.personId===r.id&&o.marketId===m.id);
    const current=entries.filter(o=>o.personStatus==='MATCH'&&o.marketStatus==='MATCH'),stale=entries.length-current.length;
    const theme=r.marketTopics.some(t=>t.marketId===m.id);
    const counts=current.reduce((a,o)=>({...a,[o.action]:(a[o.action]||0)+1}),{});
    const label=current.length?Object.entries(counts).map(([a,n])=>actionNames[a]+' '+n).join(' / ')+(stale?'・旧版 '+stale:''):stale?'旧版 '+stale:theme?'テーマのみ':'未調査';
    return <td key={m.id}><Button aria-label={r.theme+' × '+(m.axisName||m.name)+'：'+label} size="small" color={current.length?'success':stale?'warning':'inherit'} variant={cell?.personId===r.id&&cell?.marketId===m.id?'contained':'text'} onClick={()=>select(r.id,m.id)}>{label}</Button></td>;
   })}</tr>)}</tbody>
  </Box></Box>
  {historical.some(o=>!byMarket.has(o.marketId)||!rows.some(r=>r.id===o.personId))&&<Alert severity="warning" sx={{mt:1}}>現行索引または市場一覧にない観測は表のセルに表示できません。原本との照合が必要です。</Alert>}
  {cell&&selectedRow&&selectedMarket&&<Box sx={{border:1,borderColor:'divider',borderRadius:1,p:2,mt:1}}>
   <Typography variant="subtitle1" fontWeight={600}>{selectedRow.theme} × {selectedMarket.axisName||selectedMarket.name}</Typography>
   {!currentCell.length&&<Typography variant="body2">{selectedRow.marketTopics.some(t=>t.marketId===cell.marketId)?'テーマ対応のみです。個別の行動観測は未収録です。':'行動観測は未収録です。関心や購買がないという意味ではありません。'}</Typography>}
   {currentCell.map(o=><Box key={o.id} sx={{py:1,borderBottom:'1px solid',borderColor:'divider'}}>
    <Typography variant="caption" color="text.secondary">{actionNames[o.action]} · {o.caseId} · 草案 {o.personVersion} · 市場 v{o.marketVersion} · {o.personStatus==='MATCH'&&o.marketStatus==='MATCH'?'版一致':'旧版・要再照合'}</Typography>
    <Typography variant="body2">{o.observation}</Typography>
    {o.personStatus==='MATCH'&&<Button size="small" onClick={()=>setSourceId(o.id)}>元の研究記録</Button>}
   </Box>)}
   <Stack direction="row" spacing={1}><Button size="small" onClick={()=>onOpenMarket(cell.marketId)}>現行市場モデルを読む</Button><Button size="small" onClick={()=>{setCell(null);setSourceId('');}}>閉じる</Button></Stack>
   {sourceId&&<Box sx={{mt:1,p:1,bgcolor:'action.hover',borderRadius:1}}>
    {sourceError?<Alert severity="warning">{sourceError}</Alert>:!source?<CircularProgress size={20}/>:<><Typography variant="subtitle2">{source.summary} · {source.caseId}</Typography><Typography variant="caption" sx={{overflowWrap:'anywhere'}}>{source.eventId}</Typography><Typography variant="body2" sx={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{source.detail}</Typography>{source.sourceUrl&&<a href={source.sourceUrl} target="_blank" rel="noreferrer">研究記録の出典リンク</a>}</>}
    <Button size="small" onClick={()=>setSourceId('')}>研究記録を閉じる</Button>
   </Box>}
  </Box>}
  <Typography variant="caption" color="text.secondary" display="block" sx={{mt:1}}>市場未対応の語は下の草案一覧に「テーマのみ」として残します。実際に市場モデルが存在しない場合と、まだ語の対応がない場合は区別できていません。</Typography>
 </Box>;
}
