import React,{useCallback,useEffect,useState} from 'react';
import {Alert,Box,Button,Card,CardContent,Chip,CircularProgress,Divider,Stack,Table,TableBody,TableCell,TableContainer,TableHead,TableRow,TextField,Typography} from '@mui/material';
import {auth} from '../firebase';
import {initialListing,beginListing,completeListing,failListing,emptyListingMessage} from './marketRealityListing.mjs';
const template={business:'',source:'',series:'',sourceType:'csv',sourceRef:'',observedOn:new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Tokyo'}),periodLabel:'',aggregation:'none',columns:[['クリック数','count','sum']]};
async function api(action,args={}){
 const user=auth.currentUser;if(!user)throw Error('ログインが必要です');
 const res=await fetch('/api/document-db',{method:'POST',cache:'no-store',headers:{Authorization:'Bearer '+await user.getIdToken(),'Content-Type':'application/json'},body:JSON.stringify({action,args})});
 const data=await res.json().catch(()=>({}));if(!res.ok)throw Error(data.error||'取得に失敗しました');return data;
}
const number=v=>v==null?'未確認':v.toLocaleString('ja-JP',{maximumFractionDigits:8});
function Period({row}){return <>{row.periodLabel||[row.from,row.to].filter(Boolean).join(' ～ ')||'—'}{row.periodLabel&&(row.from||row.to)?<Typography variant="caption" display="block">{row.from||'不明'} ～ {row.to||'不明'}</Typography>:null}</>;}
export default function MarketReality(){
 const [listing,setListing]=useState(initialListing),[selected,setSelected]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[filter,setFilter]=useState({business:'',source:'',series:'',from:'',to:''}),[json,setJson]=useState(''),[csv,setCsv]=useState(''),[meta,setMeta]=useState(JSON.stringify(template,null,2));
 const load=useCallback(async(f={},previous=null)=>{
  const {state,args}=beginListing(previous||initialListing(),f,Boolean(previous));
  setListing(state);setBusy(true);setError('');if(!previous)setSelected(null);
  try{
   const page=await api('market_reality_list',args);
   setListing(completeListing(state,page));
  }catch(e){setListing(failListing(state,e.message));}finally{setBusy(false);}
 },[]);
 const {items,nextCursor:cursor}=listing;
 const emptyMessage=emptyListingMessage(listing);
 useEffect(()=>{load();},[load]);
 const open=async id=>{setBusy(true);setError('');try{setSelected(await api('market_reality_get',{id}));}catch(e){setError(e.message);}finally{setBusy(false);}};
 const run=async(action,args)=>{setBusy(true);setError('');setMessage('');try{const r=await api(action,{...args,confirm:true});setMessage('登録 '+r.created+' 件 / 重複 '+r.reused+' 件 / 観測行 '+r.rows+' 件'+(r.verified?'（読戻し確認済み）':''));await load(filter);}catch(e){setError(e.message);}finally{setBusy(false);}};
 const parseAndImport=()=>{try{const parsed=JSON.parse(json);run('market_reality_import',{reports:Array.isArray(parsed)?parsed:[parsed]});}catch(e){setError('JSON形式を確認してください');}};
 const csvImport=()=>{try{run('market_reality_import',{report:JSON.parse(meta),csv});}catch(e){setError('CSVメタデータのJSONを確認してください');}};
 const download=()=>{if(!selected)return;const a=document.createElement('a'),url=URL.createObjectURL(new Blob([JSON.stringify(selected.report,null,2)],{type:'application/json'}));a.href=url;a.download='market-reality-report.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 return <Stack spacing={2} sx={{maxWidth:1400,mx:'auto',pb:3}}>
 <Box><Typography variant="h4">市場実績</Typography><Typography color="text.secondary">実際の市場観測・取引・支払記録。探索候補や推測とは分離。非公開。</Typography></Box>
 <Alert severity="info">レポートは独立した観測スナップショットです。集計期間が重なるレポートを合算しません。0と未確認、成果発生と承認、売上と支払を区別します。</Alert>
 {error&&<Alert severity="error">{error}</Alert>}{message&&<Alert severity="success">{message}</Alert>}
 <Card variant="outlined"><CardContent><Stack spacing={2}>
 <Typography variant="h6">観測レポート</Typography>
 <Stack direction={{xs:'column',md:'row'}} spacing={1}>
 {Object.entries({business:'事業（完全一致）',source:'ソース（完全一致）',series:'系列（完全一致）',from:'観測日・開始',to:'観測日・終了'}).map(([k,label])=><TextField key={k} size="small" label={label} value={filter[k]} type={k==='from'||k==='to'?'date':'text'} slotProps={k==='from'||k==='to'?{inputLabel:{shrink:true}}:undefined} onChange={e=>setFilter(f=>({...f,[k]:e.target.value}))}/>)}
 <Button disabled={busy} onClick={()=>load(filter)} variant="contained">検索</Button></Stack>
 {busy&&<CircularProgress size={22}/>}
 <TableContainer><Table size="small"><TableHead><TableRow>{['観測日','事業','ソース / 系列','対象期間','行数',''].map((v,i)=><TableCell key={i}>{v}</TableCell>)}</TableRow></TableHead><TableBody>{items.map(r=><TableRow key={r.id} hover selected={selected?.id===r.id}><TableCell>{r.observedOn}</TableCell><TableCell>{r.business}</TableCell><TableCell>{r.source}<Typography display="block" variant="caption">{r.series}</Typography></TableCell><TableCell>{r.periodLabel}</TableCell><TableCell>{r.rowCount}</TableCell><TableCell><Button size="small" disabled={busy} onClick={()=>open(r.id)}>詳細</Button></TableCell></TableRow>)}</TableBody></Table></TableContainer>
 {listing.error&&<Alert severity="error">{listing.error}</Alert>}
 {emptyMessage&&<Typography color="text.secondary">{emptyMessage}</Typography>}{cursor&&<Button disabled={busy} onClick={()=>load({},listing)}>さらに表示（適用済み検索条件）</Button>}
 </Stack></CardContent></Card>
 {selected&&<Card variant="outlined"><CardContent><Stack spacing={2}><Typography variant="h6">{selected.report.business} / {selected.report.series}</Typography>
 <Typography color="text.secondary">{selected.report.source} · {selected.report.sourceType} · {selected.report.periodLabel}</Typography>
 <Typography variant="body2" sx={{overflowWrap:'anywhere'}}>原典：{selected.report.sourceRef}</Typography>
 {selected.report.note&&<Typography variant="body2">{selected.report.note}</Typography>}
 <Box><Chip size="small" label={'観測日 '+selected.report.observedOn}/>{selected.report.aggregation==='disjoint'&&<Chip sx={{ml:1}} size="small" label="レポート内の指定指標のみ合計可"/>}</Box>
 <TableContainer><Table size="small"><TableHead><TableRow><TableCell>対象</TableCell><TableCell>対象期間</TableCell><TableCell>支払日</TableCell><TableCell>現地通貨</TableCell>{selected.report.columns.map(c=><TableCell align="right" key={c.name}>{c.name}<Typography display="block" variant="caption">{c.unit}</Typography></TableCell>)}<TableCell>注記</TableCell></TableRow></TableHead>
 <TableBody>{selected.report.rows.map((r,i)=><TableRow key={i}><TableCell>{r.subject}</TableCell><TableCell><Period row={r}/></TableCell><TableCell>{r.paymentDate||'—'}</TableCell><TableCell>{r.currency||'—'}</TableCell>{r.values.map((v,j)=><TableCell key={j} align="right">{number(v)}</TableCell>)}<TableCell>{r.note||'—'}</TableCell></TableRow>)}
 {selected.totals&&<TableRow><TableCell colSpan={4}><b>このレポート内の合計</b></TableCell>{selected.totals.map((v,i)=><TableCell key={i} align="right">{v===null?'—':number(v)}</TableCell>)}<TableCell>欠測を含む指標は合計しない</TableCell></TableRow>}</TableBody></Table></TableContainer>
 <Button onClick={download}>選択レポートをJSONで保存</Button></Stack></CardContent></Card>}
 <Card variant="outlined"><CardContent><Stack spacing={2}><Typography variant="h6">取り込み</Typography>
 <Typography variant="body2">既存の初回実績を移行します。同じデータの再取り込みは重複しません。</Typography><Button variant="outlined" disabled={busy} onClick={()=>run('market_reality_initialize',{})}>初回実績を移行・検証</Button><Divider/>
 <Typography variant="subtitle1">JSONレポート</Typography><TextField multiline minRows={3} label="レポートオブジェクトまたは配列" value={json} onChange={e=>setJson(e.target.value)}/><Button disabled={busy||!json.trim()} variant="contained" onClick={parseAndImport}>JSON取り込み</Button><Divider/>
 <Typography variant="subtitle1">標準CSV</Typography><Typography variant="body2" color="text.secondary">UTF-8。先頭7列は subject,from,to,paymentDate,periodLabel,currency,note。以降はメタデータの指標名と同順。空欄は未確認、0は数値ゼロ。日付は YYYY-MM-DD。</Typography>
 <TextField multiline minRows={4} label="レポートメタデータ（JSON）" value={meta} onChange={e=>setMeta(e.target.value)}/>
 <Button component="label" variant="outlined">CSV選択<input hidden type="file" accept=".csv,text/csv" onChange={async e=>{const f=e.target.files?.[0];if(!f)return;if(f.size>300000){setError('CSVは300KB以下にしてください');return;}setCsv(await f.text());setMessage(f.name+' を読み込みました（未登録）');}}/></Button>
 <TextField multiline minRows={2} maxRows={8} label="CSV本文" value={csv} onChange={e=>setCsv(e.target.value)}/><Button disabled={busy||!csv.trim()} variant="contained" onClick={csvImport}>CSV取り込み</Button>
 </Stack></CardContent></Card></Stack>;
}
