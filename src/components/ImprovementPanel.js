import React,{useEffect,useMemo,useState} from 'react';
import {Alert,Box,Button,Chip,Divider,MenuItem,Paper,Stack,TextField,Typography} from '@mui/material';
const labels={open:'未解決',investigating:'調査中',validating:'検証中',blocked:'障害あり',parked:'保留',resolved:'解決済み',reopened:'再発',superseded:'置換済み（履歴）'};
const outcomes={effective:'有効',partial:'部分的',ineffective:'効果なし',inconclusive:'未判定',abandoned:'中止'};
const prose={whiteSpace:'pre-wrap',overflowWrap:'anywhere'};
const blank={id:'',parentId:'',title:'',origin:'',goal:'',criteria:'',nextAction:''};
export default function ImprovementPanel({context,api,onChange,disabled=false}){
 const data=context?.improvement,problems=useMemo(()=>data?.problems||[],[data]);
 const [selected,setSelected]=useState(data?.activeProblemId||''),[attempts,setAttempts]=useState([]),[cursor,setCursor]=useState(null),[history,setHistory]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[adding,setAdding]=useState(false),[draft,setDraft]=useState(blank),[reason,setReason]=useState(''),[status,setStatus]=useState(''),[nextAction,setNextAction]=useState(''),[section,setSection]=useState(''),[criteria,setCriteria]=useState('');
 const [scope,setScope]=useState('section');
 const [plan,setPlan]=useState(null),[inventory,setInventory]=useState(null);
 const p=problems.find(x=>x.id===selected),active=problems.find(x=>x.id===data?.activeProblemId),anchor=problems.find(x=>x.id===data?.sectionProblemId);
 useEffect(()=>{setSelected(data?.activeProblemId||problems[0]?.id||'');},[context?.id,data?.activeProblemId,problems]);
 useEffect(()=>{setStatus(p?.status||'');setNextAction(p?.nextAction||'');setSection(data?.sectionProblemId||p?.id||'');setReason('');setCriteria('');},[p,data?.sectionProblemId]);
 const historyFilter=scope==='section'&&anchor?'&sectionProblemId='+encodeURIComponent(anchor.id):'&problemId='+encodeURIComponent(selected);
 useEffect(()=>{
  let alive=true;setAttempts([]);setCursor(null);setHistory(null);setPlan(null);setInventory(null);
  if(!context?.id||!selected)return ()=>{alive=false;};
  api('?resource=improvement_attempts&id='+encodeURIComponent(context.id)+historyFilter).then(r=>{if(alive){setAttempts(r.items||[]);setCursor(r.nextBeforeSequence);}}).catch(e=>{if(alive)setError(e.message);});
  return ()=>{alive=false;};
 },[context?.id,context?.revision,selected,historyFilter,api]);
 const mutate=async(action,fields)=>{
  setBusy(true);setError('');
  try{await api('',{method:'POST',body:JSON.stringify({action,contextId:context.id,expectedRevision:context.revision,confirm:true,...fields})});await onChange();return true;}
  catch(e){setError(e.message);return false;}finally{setBusy(false);}
 };
 const readMore=async()=>{setBusy(true);try{const r=await api('?resource=improvement_attempts&id='+encodeURIComponent(context.id)+historyFilter+'&beforeSequence='+cursor);setAttempts(old=>[...old,...(r.items||[])]);setCursor(r.nextBeforeSequence);}catch(e){setError(e.message);}finally{setBusy(false);}};
 const readHistory=async()=>{setBusy(true);try{const r=await api('?resource=improvement_history&id='+encodeURIComponent(context.id));setHistory(r.items||[]);}catch(e){setError(e.message);}finally{setBusy(false);}};
 const loadPlan=async()=>{setBusy(true);try{setPlan(await api('?resource=improvement_plan&id='+encodeURIComponent(context.id)));}catch(e){setError(e.message);}finally{setBusy(false);}};
 const loadInventory=async kind=>{setBusy(true);try{setInventory(await api('?resource=improvement_research_inventory&id='+encodeURIComponent(context.id)+'&problemId='+encodeURIComponent(selected)+'&kind='+kind));}catch(e){setError(e.message);}finally{setBusy(false);}};
 const toCriteria=v=>v.split(/\r?\n/).map(x=>x.trim()).filter(Boolean).map((text,i)=>({id:'criterion-'+(i+1),text}));
 const parents=[];for(let n=p;n;n=problems.find(x=>x.id===n.parentId))parents.unshift(n);
 const renderTree=(parentId,depth=0)=>problems.filter(x=>(x.parentId||null)===parentId).map(n=><React.Fragment key={n.id}><Button size="small" variant={selected===n.id?'contained':'text'} onClick={()=>setSelected(n.id)} sx={{ml:Math.min(depth,5)*1.5,justifyContent:'flex-start',textAlign:'left',textTransform:'none',whiteSpace:'normal'}}>{n.title} — {labels[n.status]||n.status}{n.id===data?.activeProblemId?' ← いまここ':''}</Button>{renderTree(n.id,depth+1)}</React.Fragment>);
 if(!context?.id)return null;
 return <Paper variant="outlined" sx={{p:1.5,borderRadius:2}}>
  <Stack spacing={1.4}>
   <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap">
    <Typography variant="h6" fontWeight={800}>課題解決</Typography><Chip size="small" label={data?.mode==='active'?'構造化正本':data?'移行準備（shadow）':'未設定'} color={data?.mode==='active'?'primary':'default'}/>
   </Stack>
   {error&&<Alert severity="error">{error}</Alert>}
   {data?.mode==='shadow'&&<Alert severity="info">移行検証中。旧Contextが現在地の正本です。</Alert>}
   {anchor&&<Box sx={{p:1.3,bgcolor:'action.hover',borderRadius:1.5}}><Typography variant="caption" color="text.secondary">現在の研究セクション · 問題の原点</Typography><Typography fontWeight={800}>{anchor.title}</Typography><Typography variant="body2" sx={prose}>{anchor.origin}</Typography><Typography variant="subtitle2" sx={{mt:1}}>終了条件</Typography>{anchor.criteria.map(c=><Typography key={c.id} variant="body2" sx={prose}>・{c.text}</Typography>)}{active&&<Typography variant="caption">現在の操作：{active.title}</Typography>}</Box>}
   {problems.length>0&&<Box sx={{display:'flex',flexDirection:'column',alignItems:'flex-start'}}>{renderTree(null)}</Box>}
   <Button size="small" disabled={disabled||busy} onClick={()=>{setDraft({...blank,parentId:selected||''});setAdding(v=>!v);}}>{adding?'追加を閉じる':'課題を追加'}</Button>
   {adding&&<Stack spacing={1}>
    <TextField size="small" label="課題ID（英数字）" value={draft.id} onChange={e=>setDraft(d=>({...d,id:e.target.value}))}/>
    <TextField select size="small" label="親課題" value={draft.parentId} onChange={e=>setDraft(d=>({...d,parentId:e.target.value}))}><MenuItem value="">最上位</MenuItem>{problems.map(x=><MenuItem key={x.id} value={x.id}>{x.title}</MenuItem>)}</TextField>
    {[['title','課題名'],['origin','問題の原点・観測事実'],['goal','到達目標'],['criteria','終了条件（1行に1条件）'],['nextAction','次の操作']].map(([k,l])=><TextField key={k} size="small" multiline={k!=='title'} label={l} value={draft[k]} onChange={e=>setDraft(d=>({...d,[k]:e.target.value}))}/>)}
    <Button variant="contained" disabled={busy||disabled||!draft.id||!draft.title||!draft.origin||!draft.goal||!draft.criteria} onClick={async()=>{if(await mutate('improvement_problem_add',{problem:{...draft,parentId:draft.parentId||undefined,criteria:toCriteria(draft.criteria),nextAction:draft.nextAction||undefined}}))setAdding(false);}}>課題を保存</Button>
   </Stack>}
   {p&&<>
    <Divider/><Typography variant="subtitle1" fontWeight={800}>{p.title}</Typography>
    <Typography variant="caption">問題の原点</Typography><Typography variant="body2" sx={prose}>{p.origin}</Typography>
    <Typography variant="caption">解決条件・証拠</Typography>
    {p.criteria.length?p.criteria.map(c=><Box key={c.id}><Typography variant="body2" sx={prose}>{c.id} · {c.text}{c.requiresHuman?'（本人評価）':''}</Typography>{p.resolution?.evidence?.filter(e=>e.criterionId===c.id).map(e=><Typography key={e.attemptId} variant="caption" sx={prose}>{e.finding} / {e.attemptId}</Typography>)}</Box>):<Alert severity="warning">旧目次からの移行項目。終了条件は未定義のため解決扱いできません。</Alert>}
    {!p.criteria.length&&<><TextField size="small" multiline label="終了条件を定義（1行に1条件）" value={criteria} onChange={e=>setCriteria(e.target.value)}/><Button size="small" disabled={!criteria.trim()||!reason.trim()||busy||disabled} onClick={()=>mutate('improvement_criteria_define',{problemId:p.id,criteria:toCriteria(criteria),reason})}>終了条件を保存</Button></>}
    {p.replacementIds?.length>0&&<Alert severity="info">置換先：{p.replacementIds.map(k=>problems.find(x=>x.id===k)?.title||k).join(' / ')}。置換先がすべて解決するまで、親の完了条件は満たしません。</Alert>}
    {p.links?.map(l=><Typography key={l.kind+':'+l.id} variant="caption" sx={prose}>参照：{l.kind} / {l.id}</Typography>)}
    <TextField select size="small" label="状態" value={status} onChange={e=>setStatus(e.target.value)}>{Object.entries(labels).filter(([k])=>p.status==='resolved'?['resolved','reopened'].includes(k):!['resolved','reopened','superseded'].includes(k)||k===p.status).map(([k,l])=><MenuItem key={k} value={k}>{l}</MenuItem>)}</TextField>
    <TextField size="small" multiline label="次の操作" value={nextAction} onChange={e=>setNextAction(e.target.value)}/>
    <TextField select size="small" label="作業の親セクション" value={parents.some(x=>x.id===section)?section:''} onChange={e=>setSection(e.target.value)}><MenuItem value="">選択</MenuItem>{parents.filter(x=>x.criteria.length).map(x=><MenuItem key={x.id} value={x.id}>{x.title}</MenuItem>)}</TextField>
    <TextField size="small" multiline label="変更・判断の理由" value={reason} onChange={e=>setReason(e.target.value)}/>
    <Stack direction="row" flexWrap="wrap" gap={1}><Button disabled={busy||disabled||!reason.trim()||p.status==='superseded'} onClick={()=>mutate('improvement_problem_change',{problemId:p.id,...(status!==p.status?{status}:{}),nextAction,reason,...(['parked','blocked'].includes(status)&&data?.activeProblemId===p.id?{focus:false}:{})})}>状態を保存</Button><Button disabled={busy||disabled||!reason.trim()||!section||p.status==='superseded'} variant="outlined" onClick={()=>mutate('improvement_problem_change',{problemId:p.id,focus:true,sectionProblemId:section,reason})}>ここを現在地にする</Button></Stack>
    <Typography variant="caption" color="text.secondary">解決済みへの変更は、終了条件ごとに有効な実験証拠が必要なため、改善APIで行います。</Typography>
    <Divider/><Typography variant="subtitle2" fontWeight={800}>課題間の関係・次の一手</Typography>
    {(data.problemRelations||[]).filter(e=>e.sourceId===p.id||e.targetId===p.id).map(e=><Typography key={e.id} variant="body2" sx={prose}>{problems.find(x=>x.id===e.sourceId)?.title} → {({depends_on:'前提',contributes_to:'寄与',supersedes:'継承'})[e.relation]} → {problems.find(x=>x.id===e.targetId)?.title}：{e.rationale}</Typography>)}
    <Button size="small" disabled={busy||data.mode!=='active'} onClick={loadPlan}>未解決の条件・候補・前提を照合</Button>
    {plan&&<Box>{plan.researchGuidance&&<Alert severity={plan.researchGuidance.level==='diagnostic'?'warning':'info'} sx={{my:1}}>{({direct:'通常の実行・実測',compare:'原因を区別する対照比較',diagnostic:'停滞：方法・測定・課題分解から見直す'})[plan.researchGuidance.level]} · 否定的結果 {plan.researchGuidance.negativeObservations??'—'}件／反復 {plan.researchGuidance.repeatObservations??'—'}件（部分進展は停滞と同一視しない）{plan.researchGuidance.historyIncomplete?'／履歴の続きあり':''}</Alert>}{plan.prerequisites?.map(x=><Alert key={x.id} severity="warning">前提未解決：{x.title}{x.contextId?'（Context '+x.contextId+'）':''}</Alert>)}{plan.candidates?.map(x=><Typography key={x.id} variant="body2">{x.title} · {x.recentAttempts?.length||0}件の直近施策</Typography>)}{plan.localHypotheses?.map(h=><Box key={h.id} sx={{mt:1}}><Typography variant="subtitle2">{h.claim}（{h.status}）</Typography><Typography variant="body2" sx={prose}>予測：{h.prediction} ／ 反証：{h.falsifier}</Typography></Box>)}{plan.hypothesisRelations?.map(e=><Typography key={e.id} variant="caption" display="block">{e.sourceId} → {e.relation} → {e.targetId}</Typography>)}</Box>}
    <Typography variant="subtitle2" fontWeight={800}>関連研究の仮説・実験・評価</Typography>
    <Stack direction="row" flexWrap="wrap">{[['hypotheses','仮説'],['runs','実験'],['trials','評価'],['relations','仮説関係']].map(([k,l])=><Button key={k} size="small" disabled={busy} onClick={()=>loadInventory(k)}>{l}</Button>)}</Stack>
    {inventory?.sources?.map(source=><Box key={source.baseId}><Typography variant="caption">{source.baseId} · rev {source.revision}</Typography>{source.items?.map(x=><Typography key={x.reference} variant="body2" sx={prose}>{x.id} · {x.title||x.objective||x.label||x.relation} · {x.verdict||x.status||x.stage||''}</Typography>)}{source.nextBeforeId&&<Typography variant="caption">直近20件を表示。続きは改善APIで取得できます。</Typography>}</Box>)}
    <Divider/><Typography variant="subtitle2" fontWeight={800}>施策履歴</Typography><TextField select size="small" label="履歴範囲" value={scope} onChange={e=>setScope(e.target.value)}><MenuItem value="section">現在の親セクション全体</MenuItem><MenuItem value="problem">選択課題のみ</MenuItem></TextField>
    {attempts.map(a=><Paper key={a.id} variant="outlined" sx={{p:1}}><Typography variant="subtitle2">{a.action}</Typography><Typography variant="caption">{a.id} · {a.historical?'移行記録 · ':''}{a.status==='running'?'実行中':a.status==='unavailable'?'正本取得不能':outcomes[a.outcome]||a.outcome||(a.kind==='dojo_run_ref'?'実験終了・課題への効果未判定':'未判定')}</Typography><Typography variant="body2" sx={prose}>{a.result||a.expectedEffect}</Typography>{a.researchDesign&&<Box sx={{my:1}}><Typography variant="caption" display="block">事前設計：{a.researchDesign.mode==='compare'?'対照比較':'観測'} ／ {a.researchDesign.measurement}</Typography><Typography variant="caption" display="block">反証条件：{a.researchDesign.falsifier}</Typography>{a.researchObservation&&<Typography variant="body2" sx={prose}>観測判定：{a.researchObservation.verdict} ／ 反例：{a.researchObservation.counterevidence} ／ 限界：{a.researchObservation.limitations}</Typography>}</Box>}{a.nativeRef&&<Typography variant="caption" display="block">実験の正本：{a.nativeRef.baseId} / {a.nativeRef.runId}</Typography>}<Typography variant="caption" sx={prose}>{a.conditions}{a.previousAttemptId?' / 前回 '+a.previousAttemptId:''}</Typography>{a.evidenceRefs?.map(r=><Typography key={r} variant="caption" display="block" sx={prose}>{r}</Typography>)}</Paper>)}
    {!attempts.length&&<Typography variant="body2" color="text.secondary">選択した課題の施策記録なし</Typography>}{cursor&&<Button size="small" disabled={busy} onClick={readMore}>過去の施策を追加表示</Button>}
    <Button size="small" disabled={busy} onClick={readHistory}>状態変更・移行履歴を表示</Button>{history?.map(h=><Typography key={h.sequence} variant="caption" sx={prose}>{h.sequence} · {h.kind} · {h.problemId} · {h.reason||h.link?.reason}</Typography>)}
   </>}
  </Stack>
 </Paper>;
}
