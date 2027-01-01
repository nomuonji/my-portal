import React, {useEffect,useState} from 'react';
import {Alert,Box,Button,CircularProgress,Divider,Stack,Tab,Tabs,Typography} from '@mui/material';
import {auth} from '../firebase';
import ConsumerModelResearch from './ConsumerModelResearch';

async function api(resource, params={}){
 const user=auth.currentUser;
 if(!user)throw new Error('My Portal にログインしてください');
 const search=new URLSearchParams({resource,...params});
 const response=await fetch('/api/agent-ideas?'+search,{headers:{Authorization:'Bearer '+await user.getIdToken()}});
 const data=await response.json();
 if(!response.ok)throw new Error(data.error||'取得に失敗しました');
 return data;
}
export default function ConsumerModels(){
 const [axes,setAxes]=useState(null),[axis,setAxis]=useState('human'),[group,setGroup]=useState('文化・娯楽'),[person,setPerson]=useState(''),[market,setMarket]=useState(''),[query,setQuery]=useState('');
 const [models,setModels]=useState([]),[migration,setMigration]=useState(null),[selected,setSelected]=useState(''),[detail,setDetail]=useState(null),[version,setVersion]=useState(''),[tab,setTab]=useState(0),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 useEffect(()=>{let active=true;api('consumer_models',{view:'axes'}).then(data=>{if(active){setModels(data.items||[]);setAxes(data.axes||null);setMigration(data.migration);setLoading(false);}}).catch(e=>{if(active){setError(e.message);setLoading(false);}});return()=>{active=false;};},[]);
 useEffect(()=>{if(!selected)return;let active=true;setDetail(null);setError('');api('consumer_model',{id:selected,...(version?{version}:{})}).then(data=>{if(active)setDetail(data);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[selected,version]);
 const m=detail?.model;
 const open=id=>{setSelected(id);setVersion('');setTab(0);};
 const people=models.filter(m=>m.axisRole==='human'),markets=models.filter(m=>m.axisRole==='market');
 const columns=markets.filter(m=>m.axisGroup===group);
 const links=axes?.links||[];
 const cell=(p,k)=>links.filter(l=>l.personId===p&&l.marketId===k);
 const selectedPerson=people.find(m=>m.id===person),selectedMarket=markets.find(m=>m.id===market);
 const roleLabels={human:'人物・界隈',situation:'状況・判断レンズ',market:'分野別市場',unclassified:'未分類'};
 const shown=models.filter(m=>(!axes||axis==='all'||(m.axisRole||'unclassified')===axis)&&(!query||[m.name,m.id,m.summary].join(' ').toLowerCase().includes(query.toLowerCase())));
 const label=(m)=>m.axisName||m.name;
 const currentLinks=cell(person,market);
 return <Box sx={{maxWidth:1200,mx:'auto',px:2,py:3}}>
 <Typography variant="h4" component="h1" sx={{mb:1}}>Consumer Models</Typography>
 <Typography color="text.secondary" sx={{mb:2}}>人物の生活世界と市場行動を別軸で探索する。関係は既存の根拠に限定し、人口比・親和度を推定しない。</Typography>
 {migration&&!migration.keywordsCutoverVerified&&<Alert severity="warning" sx={{mb:2}}>移管途中：Firestoreのコピー {migration.firestoreSnapshotVerified?'検証済み':'未確認'}。{migration.legacySqliteRequirementWaived?'旧SQLiteは移管対象外（本人承認）。':'SQLite全行の照合は未完了。'} Keywordsの切替は未完了。</Alert>}
 {error&&<Alert severity="error" sx={{mb:2}}>{error}</Alert>}
 {loading?<CircularProgress size={25}/>:!selected?<><Stack spacing={2}>
 {axes&&<><Typography variant="h6">人物 × 市場</Typography>
 <Typography variant="body2" color="text.secondary">縦：人物・界隈。横：市場。本人報告は限定事例、仮説は人物像の記述と市場テーマの対応。空欄は未調査であり、関心がないという意味ではありません。</Typography>
 <Box sx={{display:'flex',gap:1,flexWrap:'wrap'}}>{(axes.groups||[]).map(g=><Button key={g} variant={group===g?'contained':'outlined'} size="small" onClick={()=>{setGroup(g);setMarket('');}}>{g}</Button>)}</Box>
 <Box sx={{overflowX:'auto',maxWidth:'100%'}}><Box component="table" aria-label="人物と市場の交差表" sx={{borderCollapse:'collapse',width:'100%',fontSize:13,'& th,& td':{border:'1px solid',borderColor:'divider',p:.7,textAlign:'center'},'& th:first-of-type':{minWidth:120},'& button':{fontSize:12,minWidth:48}}}><thead><tr><th scope="col">人物・界隈</th>{columns.map(k=><th scope="col" key={k.id} style={{minWidth:90}}>{label(k)}</th>)}</tr></thead><tbody>{people.map(p=><tr key={p.id}><th scope="row">{label(p)}</th>{columns.map(k=>{const evidence=cell(p.id,k.id),kind=evidence.some(l=>l.label==='REPORTED')?'本人報告':evidence.length?'仮説':'未調査';return <td key={k.id}><Button aria-label={label(p)+' × '+label(k)+'：'+kind} variant={person===p.id&&market===k.id?'contained':'text'} color={kind==='本人報告'?'success':'inherit'} onClick={()=>{setPerson(p.id);setMarket(k.id);}}>{kind}</Button></td>})}</tr>)}</tbody></Box></Box>
 {selectedPerson&&selectedMarket&&<Box sx={{border:1,borderColor:'divider',borderRadius:1,p:2}}><Typography variant="h6">{label(selectedPerson)} × {label(selectedMarket)}</Typography>{currentLinks.length?currentLinks.map((l,i)=><Box key={i} sx={{my:1}}><Typography variant="caption" color="text.secondary">{l.label==='REPORTED'?'限定本人報告':'未検証の人物像仮説'} · {l.personId} v{l.version} · {l.sourceRef}</Typography><Typography>{l.description}</Typography>{l.url&&<Typography variant="caption"><a href={l.url} target="_blank" rel="noreferrer">原典</a></Typography>}</Box>):<Typography>関係の証拠は未収録です。別々のモデルを結合して人物の購買を推定しません。</Typography>}<Stack direction="row" spacing={1}><Button onClick={()=>open(person)}>人物モデルを読む</Button><Button onClick={()=>open(market)}>市場モデルを読む</Button></Stack></Box>}
 <Divider/><ConsumerModelResearch api={api} markets={markets} onOpenMarket={open}/>
 <Divider/><Typography variant="h6">モデル一覧</Typography><Box sx={{display:'flex',gap:1,flexWrap:'wrap'}}>{['human','situation','market','unclassified','all'].map(k=><Button size="small" key={k} variant={axis===k?'contained':'outlined'} onClick={()=>setAxis(k)}>{k==='all'?'すべて':roleLabels[k]} ({k==='all'?models.length:models.filter(m=>(m.axisRole||'unclassified')===k).length})</Button>)}</Box></>}
 <Box component="input" aria-label="モデル検索" placeholder="モデル名・ID・概要で検索" value={query} onChange={e=>setQuery(e.target.value)} sx={{width:'100%',boxSizing:'border-box',p:1,border:'1px solid',borderColor:'divider',borderRadius:1,color:'text.primary',bgcolor:'background.paper'}}/>
 <Stack divider={<Divider/>} spacing={1}>{shown.map(model=><Box key={model.id} sx={{py:1}}><Typography variant="h6"><Button sx={{textTransform:'none',p:0,fontSize:'1.1rem'}} onClick={()=>open(model.id)}>{model.name}</Button></Typography><Typography variant="caption" color="text.secondary">{axes?(roleLabels[model.axisRole]||'未分類')+' · ':''}v{model.version} · 調査語 {model.keywordCount} · ペルソナ {model.personaCount}</Typography><Typography sx={{mt:1}}>{model.summary}</Typography></Box>)}{!shown.length&&<Typography>該当モデルなし</Typography>}</Stack></Stack></>:<>
 <Button onClick={()=>{setSelected('');setVersion('');setDetail(null);}}>← モデル一覧</Button>
 {!m&&!error&&<CircularProgress size={25}/>}
 {m&&<><Typography variant="h5" sx={{my:2}}>{m.name} · v{m.version}</Typography>
 <Tabs value={tab} onChange={(_,v)=>setTab(v)} variant="scrollable" scrollButtons="auto">{['概要','人物像','観測・証拠','版履歴'].map(name=><Tab key={name} label={name}/>)}</Tabs>
 <Box sx={{pt:2}}>
 {tab===0&&<><Typography sx={{mb:2}}>{m.summary}</Typography>{(m.definition?.narrative||[]).map((section,i)=><Box key={i} sx={{mb:2}}><Typography variant="h6">{section.title}</Typography><Typography sx={{whiteSpace:"pre-wrap"}}>{section.text}</Typography></Box>)}{(m.provenance?.sources||[]).filter(s=>s.url).map((s,i)=><Typography key={i} variant="caption" display="block">原典：<a href={s.url} target="_blank" rel="noreferrer">{s.title||s.url}</a> · {s.label}</Typography>)}<Typography variant="h6" sx={{mt:2}}>考え方</Typography>{(m.thinking||[]).map((t,i)=><Typography key={i} sx={{py:1}}><Typography component="span" variant="caption" color="text.secondary">{t.label||'UNKNOWN'}　</Typography>{t.statement}</Typography>)}<Typography variant="h6" sx={{mt:2}}>好み</Typography><Typography>好む：{m.preferences?.like?.join('、')||'未確認'}</Typography><Typography>避ける：{m.preferences?.avoid?.join('、')||'未確認'}</Typography></>}
 {tab===1&&(m.personas||[]).map(p=><Box key={p.key} sx={{mb:3}}><Typography variant="h6">{p.name}</Typography><Typography color="text.secondary" variant="caption">合成ペルソナ</Typography><Typography>{p.oneLine}</Typography><Typography>{p.situation}</Typography><Typography>欲しいもの：{p.wants?.join('、')}</Typography><Typography>避けるもの：{p.avoids?.join('、')}</Typography></Box>)}
 {tab===2&&<><Typography variant="h6">検索観測</Typography>{(m.searchEvidence||[]).map((e,i)=><Box key={i} sx={{py:1,borderBottom:'1px solid var(--p-rule)'}}><Typography>{e.keyword}</Typography><Typography variant="caption" color="text.secondary">{e.volume==null?'需要不明':e.volume.toLocaleString()+' / 月'} · {e.side} · {e.sideCertainty||'未分類'} · {e.source} · {e.measuredAt}</Typography></Box>)}<Typography variant="h6" sx={{mt:3}}>本人側の声</Typography>{(m.voices||[]).map((v,i)=><Box key={i} sx={{py:1}}><Typography>{v.quote}</Typography><Typography variant="caption">{v.fit} · {v.observedAt} · <a href={v.url} target="_blank" rel="noreferrer">原典</a></Typography></Box>)}</>}
 {tab===3&&<Stack spacing={1}>{detail.versions.map(v=><Box key={v.version}><Button sx={{textTransform:'none'}} onClick={()=>setVersion(v.version)} disabled={v.version===m.version}>v{v.version}</Button><Typography color="text.secondary" variant="caption">{v.changeReason||''}</Typography></Box>)}<Button onClick={()=>setVersion('')}>最新版に戻る</Button></Stack>}
 </Box></>}
 </>}
 </Box>;
}
