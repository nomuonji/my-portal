import React, { useCallback, useEffect, useState } from 'react';
import { Accordion, AccordionSummary, AccordionDetails, Alert, Box, Button, Chip, Paper, Stack, TextField, Typography, MenuItem } from '@mui/material';
import { ExpandMore } from '@mui/icons-material';
import { auth } from '../firebase';

export default function SavedXPosts() {
  return <><SavedXInbox dataset="saved"/><SavedXInbox dataset="timeline"/></>;
}
function SavedXInbox({dataset}) {
  const research=dataset==='timeline';
  const [open,setOpen] = useState(false);
  const [items,setItems] = useState([]);
  const [cursor,setCursor] = useState(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [key,setKey] = useState('');
  const [filter,setFilter] = useState('');
  const [query,setQuery] = useState('');
  const [importStatus,setImportStatus] = useState('');
  const api = useCallback(async (method='GET',body=null,next=null) => {
    const token = await auth.currentUser?.getIdToken();
    if (!token) throw new Error('ログインが必要です');
    const res = await fetch('/api/x-saved-posts?dataset='+dataset+(next?'&cursor='+encodeURIComponent(next):''), {method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'}, ...(body?{body:JSON.stringify({...body,dataset})}:{})});
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || '通信エラー');
    return data;
  },[dataset]);
  const load = useCallback(async (next=null) => {
    setBusy(true); setError('');
    try { const data=await api('GET',null,next); setItems(prev=>next?[...prev,...data.items.filter(p=>!prev.some(i=>i.postId===p.postId))]:data.items); setCursor(data.nextCursor); }
    catch(e){setError(e.message);} finally{setBusy(false);}
  },[api]);
  useEffect(()=>{if(open) load();},[open,load]);
  const action = async (name,postId) => {
    if(name==='issue' && !window.confirm('新しい送信キーを発行すると旧キーは失効します。続行しますか？')) return;
    if(name==='revoke' && !window.confirm('送信キーを失効させますか？')) return;
    if(name==='remove' && !window.confirm('My Portalの保存投稿だけを削除しますか？')) return;
    setBusy(true); setError('');
    try{
      const data=await api('POST',{action:name,postId});
      if(name==='issue') setKey(data.token);
      if(name==='revoke') setKey('');
      if(name==='remove') setItems(prev=>prev.filter(i=>i.postId!==postId));
    }catch(e){setError(e.message);}finally{setBusy(false);}
  };
  const importArchive = async event => {
    const file=event.target.files?.[0];event.target.value='';
    if(!file||busy)return;
    setBusy(true);setError('');setImportStatus('');
    let done=0,created=0,existing=0,missing=0,total=0;
    try{
      if(file.size>50*1024*1024)throw new Error('ファイルが大きすぎます');
      const parsed=JSON.parse(await file.text());
      if(!Array.isArray(parsed.posts)||!parsed.posts.length||typeof parsed.archiveCapturedAt!=='string')throw new Error('いいね履歴のインポート用JSONを選択してください');
      const uid=auth.currentUser?.uid;
      if(!uid)throw new Error('ログインが必要です');
      const unique=new Set();
      for(const p of parsed.posts){
        if(typeof p?.postId!=='string'||!/^\d{1,24}$/.test(p.postId)||typeof p.text!=='string'||p.text.length>20000||unique.has(p.postId))throw new Error('無効または重複した投稿IDがあります');
        unique.add(p.postId);
      }
      total=parsed.posts.length;
      if(!window.confirm(total+'件のいいね履歴を現在ログイン中の受信箱へ取り込みますか？'))return;
      const encoder=new TextEncoder();
      for(let i=0;i<total;){
        if(auth.currentUser?.uid!==uid)throw new Error('ログインユーザーが変更されました');
        const batch=[];
        while(i<total&&batch.length<40){
          const next=[...batch,parsed.posts[i]];
          if(encoder.encode(JSON.stringify({action:'importLikes',archiveCapturedAt:parsed.archiveCapturedAt,posts:next})).length>90000){if(!batch.length)throw new Error('投稿データが大きすぎます');break;}
          batch.push(parsed.posts[i++]);
        }
        const result=await api('POST',{action:'importLikes',archiveCapturedAt:parsed.archiveCapturedAt,posts:batch});
        if(result.ok!==true||result.total!==batch.length||result.created+result.existing!==batch.length)throw new Error('取り込み応答を確認できません');
        done+=result.total;created+=result.created;existing+=result.existing;missing+=result.missingText;
        setImportStatus(done+'/'+total+'件｜新規 '+created+'｜既存 '+existing+'｜本文なし '+missing);
      }
      setImportStatus('取り込み完了：'+done+'/'+total+'件｜新規 '+created+'｜既存 '+existing+'｜本文なし '+missing);
      await load();
    }catch(e){setError('取り込み停止（'+done+'/'+total+'件確認済み）。同じファイルで再開可能：'+e.message);}
    finally{setBusy(false);}
  };
  return <Accordion expanded={open} onChange={(_,v)=>{setOpen(v);if(!v)setKey('');}} sx={{mb:2}}>
    <AccordionSummary expandIcon={<ExpandMore/>}><Typography fontWeight={800}>{research?'X バズ文章研究用ストック':'X いいね・ブックマーク受信箱'}</Typography></AccordionSummary>
    <AccordionDetails><Stack spacing={1.5}>
      <Typography variant="body2" color="text.secondary">{research?'通常のタイムライン閲覧で自動選別された文章主体の反応良好候補です。本人のいいね・ブックマークとは別データ。創作の品質やバズの因果を保証しません。':'Xで自分が選んだ投稿を保存します。自分の過去投稿アーカイブとは別管理です。'}</Typography>
      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
        {!research&&<><Button disabled={busy} onClick={()=>action('issue')}>送信キー発行・再発行</Button>
        <Button disabled={busy} onClick={()=>action('revoke')}>キー失効</Button></>}
        <Button disabled={busy} onClick={()=>load()}>更新</Button>
        {!research&&<Button component="label" disabled={busy}>いいね履歴JSONを取り込む<input hidden type="file" accept=".json,application/json" disabled={busy} onChange={importArchive}/></Button>}
      </Stack>
      {key && <Alert severity="info">Violentmonkeyの「My Portal X保存：送信キー設定」に貼り付けてください。再表示できません。
        <TextField value={key} fullWidth size="small" InputProps={{readOnly:true}} onFocus={e=>e.target.select()} sx={{mt:1}}/>
        <Button onClick={()=>navigator.clipboard.writeText(key).catch(()=>setError('コピーできません。手動でコピーしてください。'))}>コピー</Button>
      </Alert>}
      {importStatus&&<Alert severity="info">{importStatus}</Alert>}
      {error && <Alert severity="error">{error}</Alert>}
      <Stack direction={{xs:'column',sm:'row'}} spacing={1}>
        <TextField size="small" fullWidth label="読み込み済み投稿を検索" value={query} onChange={e=>setQuery(e.target.value)}/>
        {!research&&<TextField select size="small" label="取得元" value={filter} onChange={e=>setFilter(e.target.value)} sx={{minWidth:150}}>
          <MenuItem value="">すべて</MenuItem><MenuItem value="likes">いいね</MenuItem><MenuItem value="bookmarks">ブックマーク</MenuItem>
        </TextField>}
      </Stack>
      <Typography variant="caption">{items.length}件読み込み済み{busy?' · 処理中…':''}</Typography>
      {items.filter(p=>(!filter||p.sources?.[filter])&&[p.text,p.handle,p.context?.author?.displayName,p.context?.quote?.text,...(p.context?.hashtags||[])].join(' ').toLowerCase().includes(query.toLowerCase())).map(p=><Paper key={p.postId} variant="outlined" sx={{p:1.5}}>
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap alignItems="center">
          <Typography fontWeight={700}>{p.context?.author?.displayName||''} {p.handle?'@'+p.handle:'投稿者不明'}</Typography>{p.context?.author?.verified===true&&<Chip size="small" label="認証マークあり"/>}
          {research&&<Chip size="small" label={"自動選別 · "+({balanced:"標準",strict:"厳選",discovery:"発掘"}[p.research?.preset]||"未分類")}/>}{p.sources?.likes&&<Chip size="small" label="いいね"/>}{p.sources?.bookmarks&&<Chip size="small" label="ブックマーク"/>}{p.provenance?.completeness==='note-tweet-response'?<Chip size="small" label="NoteTweet本文取得" color="success"/>:p.provenance?.completeness==='legacy-response-unverified'?<Chip size="small" label="応答本文・完全性未確認"/>:p.textStatus==='archive-unverified'?<Chip size="small" label="アーカイブ本文・完全性未確認"/>:p.textStatus==='missing'?<Chip size="small" label="本文なし"/>:p.truncated&&<Chip size="small" label="表示部分のみ"/>}
          <Typography variant="caption">{p.postedAt?new Date(p.postedAt).toLocaleString('ja-JP'):'投稿日時不明'}</Typography>
        </Stack>
        <Typography component="div" variant="caption" color="text.secondary" data-testid="saved-x-verification">投稿ID {p.postId} · 本文 {p.text?.length||0} UTF-16 · 取得元 {p.provenance?.textSourceField||p.textStatus||'旧形式'}{p.provenance?.observedAt?' · 観測 '+new Date(p.provenance.observedAt).toLocaleString('ja-JP'):''}</Typography>
        <Typography sx={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',my:1}}>{p.text||(p.media?.length?'（画像投稿）':'（本文未取得）')}</Typography>
        {p.media?.length>0&&<Typography variant="caption">画像URL {p.media.length}件保存済み（外部画像は自動取得しません）</Typography>}
        <Box>{Object.entries(p.metrics||{}).map(([k,v])=><Chip key={k} size="small" variant="outlined" label={k+' '+v} sx={{mr:.5}}/>)}</Box>
        {p.context?.quote&&<Paper variant="outlined" sx={{p:1,my:1}}><Typography variant="caption">引用投稿 @{p.context.quote.handle}</Typography>{p.context.quote.provenance?.completeness==='note-tweet-response'&&<Chip size="small" label="引用NoteTweet本文"/>}<Typography sx={{whiteSpace:'pre-wrap'}}>{p.context.quote.text||'本文未取得'}</Typography><Button component="a" href={p.context.quote.url} target="_blank" rel="noopener noreferrer">引用元</Button></Paper>}
        {(p.context?.replyContext||p.context?.threadContext)&&<Typography variant="body2">{p.context.replyContext} {p.context.threadContext}</Typography>}
        {!!p.context?.links?.length&&<Typography variant="body2" sx={{overflowWrap:'anywhere'}}>リンク：{p.context.links.map(l=>l.url).join(' / ')}</Typography>}
        {!!p.context?.hashtags?.length&&<Typography variant="caption">{p.context.hashtags.join(' ')}</Typography>}
        {!!p.context?.mediaDetails?.length&&<Typography variant="caption" display="block">メディア：{p.context.mediaDetails.map(m=>m.type).join(' / ')}</Typography>}
        {!!p.metricHistory?.length&&<Box component="details"><Typography component="summary" variant="body2" sx={{cursor:'pointer'}}>反応指標の観測履歴（{p.metricHistory.length}件）</Typography>{p.metricHistory.slice().reverse().map((h,i)=><Typography key={i} variant="caption" display="block">{new Date(h.observedAt).toLocaleString('ja-JP')} · {h.source} · {Object.entries(h.metrics||{}).map(([k,v])=>k+' '+v).join(' / ')}</Typography>)}</Box>}
        {!!p.context?.missing?.length&&<Typography variant="caption" color="text.secondary" display="block">未取得：{p.context.missing.join('、')}</Typography>}
        <Button component="a" href={p.handle?'https://x.com/'+p.handle+'/status/'+p.postId:'https://x.com/i/web/status/'+p.postId} target="_blank" rel="noopener noreferrer">原文</Button>
        <Button disabled={busy} color="error" onClick={()=>action('remove',p.postId)}>削除</Button>
      </Paper>)}
      {cursor&&<Button disabled={busy} onClick={()=>load(cursor)}>さらに読み込む</Button>}
      {!busy&&!items.length&&<Typography color="text.secondary">まだ保存された投稿はありません。</Typography>}
    </Stack></AccordionDetails>
  </Accordion>;
}
