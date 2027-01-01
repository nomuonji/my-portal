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
async function loadSnapshot(registry,marketIds=[]){
 const {context}=await registry.get({id:CONTEXT_ID,includeHistory:false,includeEvents:false});
 const nextActions=String(context?.nextActions||'');
 const matches=[...nextActions.matchAll(/参照索引 event ([a-f0-9]{64})(?![a-f0-9])/g)];
 if(matches.length!==1)throw Error('Research draft index pointer unavailable');
 const {items}=await registry.listEvents({contextId:CONTEXT_ID,eventId:matches[0][1]});
 if(items?.[0]?.id!==matches[0][1])throw Error('Research draft index pointer mismatch');
 return {index:parseIndex(items[0],marketIds),nextActions};
}
async function loadIndex(registry,marketIds=[]){
 return (await loadSnapshot(registry,marketIds)).index;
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

const ACTIONS=new Set(['CONTRACT','PURCHASE','USE','ORDER','ACQUISITION','NONPURCHASE','BUSINESS_EXPENSE','GIFT_USE','INTENT','PARTICIPATION','MEDIA_USE','REPORTED_EXPENSE','CONTINUATION','BENEFIT_USE','CANCELLATION','DISCONTINUATION']);
const COLUMNS=['personId','caseId','marketBaseId','action','observation'];
function parseLedger(event,index,markets=[]){
 if(!event||event.contextId!==CONTEXT_ID||event.kind!=='finding'||!EVENT.test(event.id))throw Error('Invalid observation ledger');
 const raw=String(event.detail||'');
 const jsonStart=raw.lastIndexOf('\n{');
 if(jsonStart<0)throw Error('Observation ledger payload missing');
 const ledger=JSON.parse(raw.slice(jsonStart+1));
 if(ledger.schema!==1||ledger.marketSuffix!=='-consumer'||ledger.sourceLabel!=='REPORTED_IN_SAVED_RESEARCH'||ledger.population!=='UNKNOWN'||!/^v\d+\.\d+-(draft|research)$/.test(ledger.personVersion)||JSON.stringify(ledger.columns)!==JSON.stringify(COLUMNS)||!Array.isArray(ledger.rows)||!ledger.sourceEvents||!ledger.marketVersions)throw Error('Invalid observation ledger schema');
 const byPerson=new Map(index.items.map(r=>[r.id,r]));
 const byMarket=new Map(markets.map(m=>[m.id,m]));
 const seen=new Set();
 return ledger.rows.map((row,i)=>{
  if(!Array.isArray(row)||row.length!==5)throw Error('Invalid observation row');
  const [personId,caseId,marketBaseId,action,observation]=row;
  const draft=byPerson.get(personId);
  const primaryEvent=ledger.sourceEvents[personId];
  const supplemental=ledger.supplementalSourceEvents?.[personId+':'+caseId];
  const marketVersion=ledger.marketVersions[marketBaseId];
  if(!/^H-[A-Z0-9-]+$/.test(personId)||!(/^[A-Z]\d{2}$/.test(caseId))||!(/^[a-z0-9-]+$/.test(marketBaseId))||!ACTIONS.has(action)||typeof observation!=='string'||!observation.trim()||!EVENT.test(primaryEvent||'')||(supplemental!==undefined&&!EVENT.test(supplemental))||!/^\d+\.\d+(\.\d+)?$/.test(marketVersion||''))throw Error('Invalid observation identity or version');
  const rowKey=JSON.stringify(row);
  if(seen.has(rowKey))throw Error('Duplicate observation row');seen.add(rowKey);
  const marketId=marketBaseId+'-consumer',market=byMarket.get(marketId);
  const personStatus=draft&&draft.version===ledger.personVersion&&draft.eventId===primaryEvent?'MATCH':'STALE';
  const marketStatus=!market?'UNAVAILABLE':market.version===marketVersion?'MATCH':'STALE';
  return {id:event.id+':'+i,personId,personVersion:ledger.personVersion,caseId,marketId,marketVersion,action,observation,sourceEventId:supplemental||primaryEvent,personStatus,marketStatus,sourceLabel:ledger.sourceLabel};
 });
}
async function loadComparison(registry,markets=[]){
 const {index,nextActions}=await loadSnapshot(registry,markets.map(m=>m.id));
 const pointers=[...new Set([...nextActions.matchAll(/対応台帳 event ([a-f0-9]{64})(?![a-f0-9])/g)].map(m=>m[1]))];
 if(pointers.length>12)throw Error('Too many observation ledger pointers');
 const observations=[],warnings=[];
 if(!pointers.length)warnings.push('限定行動台帳の参照先が未登録です。');
 for(const eventId of pointers){
  try{
   const {items}=await registry.listEvents({contextId:CONTEXT_ID,eventId});
   if(items?.[0]?.id!==eventId)throw Error('Observation ledger pointer mismatch');
   observations.push(...parseLedger(items[0],index,markets));
  }catch(e){warnings.push('台帳 '+eventId.slice(0,12)+' を取得・検証できませんでした。');}
 }
 // No aggregation of observations as population, propensity, or purchases.
 const unique=new Map();
 for(const row of observations){
  const key=JSON.stringify([row.personId,row.personVersion,row.caseId,row.marketId,row.marketVersion,row.action,row.observation,row.sourceEventId]);
  if(!unique.has(key))unique.set(key,row);
 }
 return {...index,observations:[...unique.values()],observationWarnings:warnings};
}
async function loadObservationSource(registry,{indexId,id}){
 const comparison=await loadComparison(registry);
 if(comparison.indexId!==indexId)throw Error('研究草案の索引が更新されました。一覧を再読み込みしてください。');
 const row=comparison.observations.find(r=>r.id===id);
 if(!row||row.personStatus!=='MATCH')throw Error('Observation not found in current research index');
 const {items}=await registry.listEvents({contextId:CONTEXT_ID,eventId:row.sourceEventId});
 const event=items?.[0];
 if(!event||event.id!==row.sourceEventId||event.contextId!==CONTEXT_ID||event.kind!=='finding'||!String(event.detail||'').includes(row.personId))throw Error('Observation source identity mismatch');
 return {id:row.id,eventId:event.id,caseId:row.caseId,summary:event.summary,detail:event.detail,sourceUrl:/^https:\/\//.test(event.sourceUrl||'')?event.sourceUrl:null,createdAt:event.createdAt};
}
module.exports={parseIndex,loadIndex,loadDraft,parseLedger,loadComparison,loadObservationSource};

