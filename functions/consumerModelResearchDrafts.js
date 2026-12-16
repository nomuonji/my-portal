// Read-only research catalogue. The Context event is the source of truth.
// Never turn an index topic into a verified person-market evidence edge.
const CONTEXT_ID='market-atlas-product';
const EVENT=/^[a-f0-9]{64}$/;
const ROW=/^(H-[A-Z0-9-]+) (v\d+\.\d+-(?:draft|research)) \| ([^|]+) \| ([^|]+) \| ([^|]+) \| eventId:([a-f0-9]{64})$/;
const aliases={
 '家電':'home-appliance','読書':'reading-culture-media','旅行':'travel-discovery-booking',
 '運動':'fitness-practice','鑑賞':'museum-exhibition','住環境':'home-interior','観戦':'sports-spectator',
 '服飾':'fashion-discovery','住宅':'housing-rental-moving','車':'vehicle-discovery-ownership','ゴルフ':'golf-practice',
 'サウナ':'sauna-bathing-facility','DIY':'diy-tools-repair','ジム':'fitness-practice','香水':'fragrance-perfume',
 '家具':'home-interior','陶芸':'ceramics-tableware','裁縫':'sewing-garment-making','食':'food-cooking-dining',
 '飲食':'food-cooking-dining','ランニング':'running-marathon','時計':'wristwatch-maintenance',
 '食材宅配':'food-cooking-dining'
};
// Ambiguous terms (e.g. education, shoes, communication, finance) remain unmapped.
function parseIndex(event,marketIds=[]){
 if(!event||event.contextId!==CONTEXT_ID||event.kind!=='handoff'||!EVENT.test(event.id)||!String(event.summary).startsWith('MA-13/14 人物モデル研究草案参照索引'))throw Error('Invalid research draft index');
 const rows=String(event.detail||'').split('\n').filter(l=>l.startsWith('H-'));
 const seen=new Set();
 const items=rows.map(row=>{
  const m=row.match(ROW);
  if(!m||seen.has(m[1]))throw Error('Invalid or duplicate research draft row');
  seen.add(m[1]);
  const [_,id,version,theme,markets,limitations,eventId]=m;
  const topics=markets.trim().split('/').map(t=>t.trim()).filter(Boolean);
  const marketTopics=topics.map(topic=>({topic,marketId:aliases[topic]?aliases[topic]+'-consumer':null})).map(t=>({...t,marketId:marketIds.includes(t.marketId)?t.marketId:null}));
  return {id,version,theme:theme.trim(),topics,marketTopics,limitations:limitations.trim(),eventId,status:version.endsWith('-draft')?'REGISTRATION_PROPOSAL':'RESEARCH',population:'UNKNOWN'};
 });
 if(!items.length)throw Error('Empty research draft index');
 return {indexId:event.id,items};
}
async function loadIndex(registry,marketIds=[]){
 const {context}=await registry.get({id:CONTEXT_ID,includeHistory:false,includeEvents:false});
 const matches=[...String(context?.nextActions||'').matchAll(/参照索引 event ([a-f0-9]{64})(?![a-f0-9])/g)];
 if(matches.length!==1)throw Error('Research draft index pointer unavailable');
 const {items}=await registry.listEvents({contextId:CONTEXT_ID,eventId:matches[0][1]});
 return parseIndex(items?.[0],marketIds);
}
async function loadDraft(registry,{id,indexId}){
 const index=await loadIndex(registry);
 if(index.indexId!==indexId)throw Error('研究草案の索引が更新されました。一覧を再読み込みしてください。');
 const row=index.items.find(x=>x.id===id);
 if(!row)throw Error('Research draft not found in current index');
 const {items}=await registry.listEvents({contextId:CONTEXT_ID,eventId:row.eventId});
 const event=items?.[0];
 if(!event||event.contextId!==CONTEXT_ID||event.id!==row.eventId||event.kind!=='finding'||!String(event.detail||'').startsWith(row.id+' '))throw Error('Research draft identity mismatch');
 return {indexId:index.indexId,id:row.id,version:row.version,summary:event.summary,detail:event.detail,sourceUrl:/^https:\/\//.test(event.sourceUrl||'')?event.sourceUrl:null,createdAt:event.createdAt};
}
module.exports={parseIndex,loadIndex,loadDraft};
