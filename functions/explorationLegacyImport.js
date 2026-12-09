'use strict';
// Legacy alchemy log adapter. Originals remain in Context history. No inference or live ranking.
function parseLegacy(events){
 const num='(?:0?\\.\\d+|[01](?:\\.\\d+)?)', triple=new RegExp('('+num+')\\s*/\\s*('+num+')\\s*/\\s*(-?(?:\\d+)?\\.\\d+)','g'), pair=new RegExp('('+num+')\\s*/\\s*('+num+')','g');
 const rows=[],issues=[],known=new Map();
 const aliases={9:['ilc-publisher'],11:['harunobu-audit'],12:['puzzlehunt-itch'],13:['kintone-productize'],14:['expertedge-licensing'],15:['seichi-booking','parts-lifecycle','browser-reuse'],16:['versioned-video-docs','graded-parallel-classics','menu-version-sync'],17:['transit-licensed-diagram','sewing-release-pack','crowdfunding-gap-research'],18:['wp-adoption-query','linkoff-handoff','prerev-operator-partner'],19:['local-sound-corpus','historical-ornament-design','source-acquisition-index'],20:['licensed-backlist','game-locale-revshare','licensed-score-arrangements'],21:['clip-scene-kit','foundry-logic-module','streamdeck-workflow'],24:['embroidery-compatibility','riichi-learning-kit'],25:['modular-paper-street','record-catalog-portability'],26:['workflow-cloud-referral','esim-eligibility-referral','legal-diff-actor'],27:['moving-overlap','audiobook-wishlist','rental-fov','printer-cost-fit'],28:['retired-refill-crosswalk','floss-label-sheets'],29:['reading-video-production-pack','editable-deck-jp-check']};
 const axis=s=>{const m=s.match(/9軸(?:暫定)?\s*([1-5](?:\/[1-5]){8})(?!\/)/);return m?m[1].split('/').map(Number):null};
 const cond=s=>{const m=[...s.matchAll(pair)];return m.length===8?m.map((p,i)=>({id:'AL-'+String(i+1).padStart(2,'0'),met:Number(p[1]),notMet:Number(p[2])})):[]};
 const score=(a,b)=>({submit:Number(a),reject:b==null?null:Number(b),margin:b==null?null:Math.round((Number(a)-Number(b))*1e8)/1e8});
 const ordered=events.filter(e=>/^Clef候補保存\s*\d+/.test(e.summary)).sort((a,b)=>Number(a.summary.match(/保存\s*(\d+)/)[1])-Number(b.summary.match(/保存\s*(\d+)/)[1])||String(a.createdAt).localeCompare(String(b.createdAt)));
 for(const e of ordered){
  const n=Number(e.summary.match(/保存\s*(\d+)/)[1]),detail=e.detail||'',lines=detail.split('\n'),model=detail.includes('@cf/cloudflare/clef-flash')?'@cf/cloudflare/clef-flash':null,eventRows=[];
  if(/補足/.test(e.summary))continue;
  const bad=(reason,id)=>issues.push({eventId:e.id,reason,id:id||null});
  function add(id,title,overall,evidence,extra={}){
   if(title&&!known.has(id))known.set(id,title);
   const row={candidateId:id,title:known.get(id)||title||id,kind:'candidate',evaluationId:'legacy-'+e.id.slice(0,32)+'-'+id+'-'+eventRows.filter(r=>r.candidateId===id).length,model,overall,conditions:[],axes:axis(evidence),evidence,sourceEventId:e.id,recordedAt:e.createdAt||null,evaluatedAt:null,conditionRevision:null,provenance:n<=5?'historical-transcription':'legacy-event',verdict:'not_adopted',...extra};
   eventRows.push(row);return row;
  }
  if(n===4){
    for(const line of lines.filter(l=>/^[a-z][a-z0-9-]*｜AL-01:/.test(l))){const id=line.split('｜')[0],cs=cond(line);if(!known.has(id)||cs.length!==8)bad('condition-only row invalid',id);else add(id,null,null,line,{conditions:cs})}
    const control=lines.find(l=>l.startsWith('審査器の対照実験'))||'';
    const m=[...control.matchAll(new RegExp('(陽性対照[12]|陰性対照)\\s*(?:submit\\s*)?('+num+')\\s*/(?:reject\\s*)?('+num+')','g'))];
    for(const [i,p] of m.entries())add('clef-control-'+(i+1),p[1],score(p[2],p[3]),control,{kind:'control',verdict:'not_applicable'});
    if(m.length!==3)bad('control count');
  }else if([7,22,23].includes(n)){
    const id=n===7?'ime-regression':'native-ruby-regression',m=detail.match(new RegExp('submit\\s*('+num+')\\s*/\\s*reject\\s*('+num+')')),c=detail.match(/条件別\s*met\/not_met(?:\s*AL01〜08)?\s*[:：]\s*([^\n。]+)/),cs=c?cond(c[1]):[];
    const title=n===7?'日本語IME変換確定時の誤送信を検出するCI用回帰テストパック':n===22?'縦書きPDFの本文/ルビ分離・回帰検証資産':null;
    const axes=n===7?detail.match(/ime-regression\s+([1-5](?:\/[1-5]){8})/)?.[1].split('/').map(Number):axis(detail);
    if(m&&cs.length===8)add(id,title,score(m[1],m[2]),detail,{conditions:cs,axes:axes||null,stage:n===23?'reassessment':'recorded'});else bad('special row invalid',id);
    if(n===7)for(const p of detail.matchAll(/\b(print-web-puzzle|apple-crossword|laser-fit|doujin-preflight)\s+([1-5](?:\/[1-5]){8})/g))add(p[1],null,null,p[0],{axes:p[2].split('/').map(Number)});
  }else{
    for(const line of lines.filter(l=>/^[a-z][a-z0-9-]*｜/.test(l))){
      const [id,title,...rest]=line.split('｜'),body=rest.join('｜');let scores=[];
      if(n===12&&id==='pnp'){const m=title.match(triple);const p=[...title.matchAll(triple)][0];if(m&&p)scores=[score(p[1],p[2])]}
      else if(n<=3&&rest.length>=4&&/^\d?\.\d+$/.test(rest[0])&&/^\d?\.\d+$/.test(rest[1]))scores=[score(rest[0],rest[1])];
      else if(n===5){const m=body.match(new RegExp('submit\\s+('+num+')')),j=body.match(new RegExp('reject\\s+('+num+')'));if(m)scores=[score(m[1],j?.[1]??null)]}
      else scores=[...body.matchAll(triple)].map(p=>score(p[1],p[2]));
      if(!scores.length){bad('unparsed scores',id);continue}
      for(let i=0;i<scores.length;i++)add(id,n===12&&id==='pnp'?null:title,scores[i],line,{axes:i===scores.length-1?axis(line):null,verdict:n===5&&id==='lureo'?'unverified':'not_adopted',stage:scores.length>1?(i===0?'initial':'reassessment'):(n===12&&id==='pnp'?'reassessment':'recorded')});
    }
    const targets=aliases[n]||[];
    if(targets.length){
      const csLines=n<=14?lines.filter(l=>/条件別.*met\/not_met/.test(l)&&/AL-01\s/.test(l)):lines.filter(l=>/^[a-z][a-z0-9-]*\s+\.?\d+\/\.?\d+;/.test(l));
      if(csLines.length!==targets.length)bad('condition group count');
      else for(const [i,id] of targets.entries()){
        const cs=cond(csLines[i].split('。')[0]),row=eventRows.filter(r=>r.candidateId===id).at(-1);
        if(!row||cs.length!==8)bad('condition group invalid',id);else row.conditions=cs;
      }
    }
  }
  rows.push(...eventRows);
 }
 return {rows,issues,candidateCount:new Set(rows.filter(r=>r.kind==='candidate').map(r=>r.candidateId)).size,controlCount:rows.filter(r=>r.kind==='control').length,conditionCount:rows.reduce((s,r)=>s+r.conditions.length,0)};
}
module.exports={parseLegacy};
