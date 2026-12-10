import React,{useState,useEffect,useCallback,useRef} from 'react';
import {Alert,Box,Button,Chip,Dialog,DialogTitle,DialogContent,DialogActions,MenuItem,Paper,Stack,TextField,Typography,CircularProgress} from '@mui/material';
import {auth} from '../firebase';
async function api(action,args={}) {
  const token=await auth.currentUser.getIdToken();
  const res=await fetch('/api/document-db',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({action,args})});
  const data=await res.json();if(!res.ok)throw Error(data.error||'Request failed');return data;
}
function ChromeConnection(){
  const [open,setOpen]=useState(false),[credential,setCredential]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const run=async(action)=>{
    setBusy(true);setError('');setNotice('');setCredential(null);
    try{
      const token=await auth.currentUser.getIdToken();
      const response=await fetch('/api/document-db',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({action,confirm:true})});
      const data=await response.json();if(!response.ok)throw Error(data.error||'接続キーの操作に失敗しました');
      if(data.token)setCredential(data);else setNotice('拡張専用キーを無効化しました。');
    }catch(e){setError(e.message);}finally{setBusy(false);}
  };
  const close=()=>{if(!busy){setOpen(false);setCredential(null);setError('');setNotice('');}};
  return <><Button variant="outlined" onClick={()=>setOpen(true)}>Chrome拡張の接続</Button>
    <Dialog open={open} onClose={close} fullWidth maxWidth="sm"><DialogTitle>Chrome拡張専用キー</DialogTitle><DialogContent><Stack spacing={2}>
      <Typography>アクセスキーで接続できない場合は、ここからChrome拡張専用キーを発行し、拡張の設定画面のアクセスキー欄に貼り付けてください。</Typography>
      <Alert severity="info">有効期間90日。発行すると以前の拡張専用キーは無効になります。MCPキー・X同期キーには影響しません。</Alert>
      {credential&&<><TextField label="拡張専用キー（一度だけ表示）" value={credential.token} fullWidth InputProps={{readOnly:true}}/><Button variant="contained" onClick={async()=>{try{await navigator.clipboard.writeText(credential.token);setNotice('コピーしました');}catch{setError('コピーできません。手動で選択してください。');}}}>キーをコピー</Button><Typography variant="caption">有効期限: {new Date(credential.expiresAt).toLocaleString('ja-JP')}</Typography></>}
      {notice&&<Alert severity="success">{notice}</Alert>}{error&&<Alert severity="error">{error}</Alert>}
    </Stack></DialogContent><DialogActions><Button disabled={busy} onClick={close}>閉じる</Button><Button disabled={busy} color="error" onClick={()=>run('chrome_extension_revoke')}>無効化</Button><Button disabled={busy} variant="contained" onClick={()=>run('chrome_extension_issue')}>発行・再発行</Button></DialogActions></Dialog></>;
}

const empty={title:'',summary:'',tagsText:'',content:'',changeSummary:''};
export default function Prompts(){
  const [items,setItems]=useState([]),[selected,setSelected]=useState(()=>new URLSearchParams(window.location.search).get('prompt')||''),[detail,setDetail]=useState(null),[version,setVersion]=useState(''),[search,setSearch]=useState(''),[tag,setTag]=useState(''),[archived,setArchived]=useState(false),[draft,setDraft]=useState(empty),[mode,setMode]=useState(''),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const request=useRef(0);
  const load=useCallback(async()=>{try{const r=await api('prompt_list',{includeArchived:true});setItems(r.items);}catch(e){setError(e.message);}finally{setLoading(false);}},[]);
  const read=useCallback(async(id)=>{const n=++request.current;setDetail(null);setVersion('');if(!id)return;try{const r=await api('prompt_get',{id});if(n===request.current){setDetail(r);setVersion(r.current?.id||'');}}catch(e){if(n===request.current)setError(e.message);}},[]);
  useEffect(()=>{load();},[load]);useEffect(()=>{read(selected);return()=>{request.current++;};},[selected,read]);
  const entry=detail?.item.id===selected?detail:null;
  const shown=entry?.versions.find(v=>v.id===version)||entry?.current;
  const tags=[...new Set(items.flatMap(x=>x.tags||[]))].sort();
  const filtered=items.filter(x=>(archived||x.status!=='archived')&&(!tag||x.tags?.includes(tag))&&[x.title,x.summary,...(x.tags||[])].join(' ').toLowerCase().includes(search.toLowerCase()));
  const edit=(kind)=>{setDraft(kind==='create'?empty:{title:entry.item.title,summary:entry.item.summary||'',tagsText:(entry.item.tags||[]).join(', '),content:shown?.content||'',changeSummary:''});setMode(kind);};
  const run=async(action,args)=>{setBusy(true);setError('');try{const r=await api(action,{...args,confirm:true});await load();if(r.item){if(selected===r.item.id)await read(selected);else setSelected(r.item.id);}setMode('');setNotice(action==='prompt_migrate_legacy'?'旧登録を移行しました':'保存しました');}catch(e){setError(e.message);}finally{setBusy(false);}};
  const save=()=>{const meta={title:draft.title,summary:draft.summary,tags:draft.tagsText.split(/[,、\n]/).map(s=>s.trim()).filter(Boolean)};if(mode==='create')return run('prompt_create',{...meta,content:draft.content});const base={id:selected,expectedRevision:entry.item.revision};return run(mode==='version'?'prompt_version_create':'prompt_update',mode==='version'?{...base,content:draft.content,changeSummary:draft.changeSummary}:{...base,...meta});};
  const copy=async(v)=>{try{if(!v?.content)throw Error('本文がありません');await navigator.clipboard.writeText(v.content);setNotice('v'+v.versionNumber+' をコピーしました');}catch(e){setError(e.message);}};
  return <Box sx={{maxWidth:1300,mx:'auto',pb:5}}>
    <Stack direction={{xs:'column',sm:'row'}} justifyContent="space-between" gap={2} sx={{mb:2}}>
      <Box><Typography variant="overline" color="text.secondary">PROMPT LIBRARY</Typography><Typography variant="h4" fontWeight={900}>プロンプト管理</Typography><Typography color="text.secondary" variant="body2">繰り返し使う指示文。実行結果やSkillとは独立して管理します。</Typography></Box>
      <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap"><ChromeConnection/><Button onClick={load}>再読み込み</Button><Button variant="contained" onClick={()=>edit('create')} disabled={busy}>新規登録</Button></Stack>
    </Stack>
    {error&&<Alert severity="error" onClose={()=>setError('')} sx={{mb:1}}>{error}</Alert>}{notice&&<Alert onClose={()=>setNotice('')} sx={{mb:1}}>{notice}</Alert>}
    {!loading&&['CUkIc7P4uq4fDGb9p8YM','6z4YYZY0xI1A8VuuBKJd','Po1fRi9yz4gkQSUkZ3jD'].some(id=>!items.some(item=>item.id===id))&&<Alert severity="info" sx={{mb:2}} action={<Button disabled={busy} onClick={()=>run('prompt_migrate_legacy',{})}>移行</Button>}>旧アウトプットDBに登録した3件が未移行の場合は、ここから移行できます。</Alert>}
    <Box sx={{display:'grid',gridTemplateColumns:{xs:'1fr',md:'minmax(250px, 1fr) minmax(0, 2fr)'},gap:2}}>
      <Paper variant="outlined" sx={{p:2,minWidth:0}}>
        <TextField fullWidth size="small" label="タイトル・用途検索" value={search} onChange={e=>setSearch(e.target.value)}/>
        <Stack direction="row" spacing={1} sx={{my:1}}><TextField select fullWidth size="small" label="用途タグ" value={tag} onChange={e=>setTag(e.target.value)}><MenuItem value="">すべて</MenuItem>{tags.map(t=><MenuItem key={t} value={t}>{t}</MenuItem>)}</TextField><Button sx={{flexShrink:0}} variant={archived?'contained':'outlined'} onClick={()=>setArchived(!archived)}>保管庫</Button></Stack>
        {loading?<CircularProgress size={24}/>:filtered.map(x=><Box key={x.id} component="button" type="button" onClick={()=>setSelected(x.id)} sx={{textAlign:'left',width:'100%',cursor:'pointer',p:1.5,mb:1,border:'1px solid',borderColor:selected===x.id?'primary.main':'divider',borderRadius:1,bgcolor:selected===x.id?'action.selected':'background.paper',color:'text.primary'}}><Typography fontWeight={800}>{x.title}</Typography><Typography variant="caption" color="text.secondary">v{x.currentVersion} {x.status==='archived'?' · アーカイブ':''}</Typography><Stack direction="row" useFlexGap flexWrap="wrap" gap={0.5} sx={{mt:0.5}}>{(x.tags||[]).map(t=><Chip key={t} size="small" label={t}/>)}</Stack></Box>)}
        {!loading&&!filtered.length&&<Typography variant="body2" color="text.secondary">該当するプロンプトはありません。</Typography>}
      </Paper>
      <Paper variant="outlined" sx={{p:2,minWidth:0}}>
        {!entry?<Typography color="text.secondary">{selected?'読み込み中…':'プロンプトを選択してください'}</Typography>:<>
          <Typography variant="h5" fontWeight={900}>{entry.item.title}</Typography><Typography variant="body2" color="text.secondary" sx={{my:1}}>{entry.item.summary}</Typography>
          <Stack direction="row" useFlexGap flexWrap="wrap" gap={1} sx={{my:2}}><Button variant="contained" disabled={!entry.current} onClick={()=>copy(entry.current)}>現行版コピー</Button><Button variant="outlined" disabled={busy||entry.item.status==='archived'} onClick={()=>edit('version')}>改訂</Button><Button disabled={busy} onClick={()=>edit('meta')}>基本情報</Button><Button disabled={busy} onClick={()=>run('prompt_update',{id:selected,expectedRevision:entry.item.revision,status:entry.item.status==='archived'?'active':'archived'})}>{entry.item.status==='archived'?'復元':'アーカイブ'}</Button></Stack>
          <Stack direction="row" gap={1} alignItems="center"><TextField select size="small" label="版履歴" fullWidth value={version} onChange={e=>setVersion(e.target.value)}>{entry.versions.map(v=><MenuItem key={v.id} value={v.id}>v{v.versionNumber} {v.id===entry.item.currentVersionId?'（現行版）':''}</MenuItem>)}</TextField><Button sx={{flexShrink:0}} disabled={!shown} onClick={()=>copy(shown)}>表示版コピー</Button></Stack>
          <Typography variant="caption" color="text.secondary">{shown?.changeSummary} {shown?.createdAt}</Typography><Box component="pre" sx={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',fontFamily:'inherit',lineHeight:1.75,p:2,bgcolor:'action.hover',borderRadius:1}}>{shown?.content}</Box>
        </>}
      </Paper>
    </Box>
    <Dialog open={!!mode} onClose={()=>!busy&&setMode('')} fullWidth maxWidth="md"><Box component="form" onSubmit={e=>{e.preventDefault();save();}}><DialogTitle>{mode==='create'?'新規プロンプト':mode==='version'?'新しい版':'基本情報'}</DialogTitle><DialogContent><Stack spacing={2} sx={{pt:1}}>
      {mode!=='version'&&<><TextField required label="タイトル" value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})}/><TextField label="用途・概要" value={draft.summary} onChange={e=>setDraft({...draft,summary:e.target.value})}/><TextField label="タグ（カンマ区切り）" value={draft.tagsText} onChange={e=>setDraft({...draft,tagsText:e.target.value})}/></>}
      {mode!=='meta'&&<TextField required multiline minRows={12} label="プロンプト本文" value={draft.content} onChange={e=>setDraft({...draft,content:e.target.value})}/>}
      {mode==='version'&&<TextField required label="変更理由" value={draft.changeSummary} onChange={e=>setDraft({...draft,changeSummary:e.target.value})}/>}
      {error&&<Alert severity="error">{error}</Alert>}
    </Stack></DialogContent><DialogActions><Button disabled={busy} onClick={()=>setMode('')}>キャンセル</Button><Button type="submit" disabled={busy} variant="contained">保存</Button></DialogActions></Box></Dialog>
  </Box>;
}
