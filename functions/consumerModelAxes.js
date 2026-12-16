// Read-only discovery projection. Models retain their immutable identity and role.
const human=['flappe','otaku','culture-nerd','comedy-nerd','gomi','reply-crowd'];
const situation=['daishu','ero','marriage-search','romance-observer','relationship-repair','dating-fatigue','workplace-reading','work-life-choice','english-restart','qualification-investment','fixed-cost-switch','japan-context'];
const marketGroups={
 '文化・娯楽':['comedy-audience','game-play-purchase','boardgame-tabletop','film-streaming','reading-culture-media','theatre-musical','museum-exhibition','music-live-fan','sports-spectator','instrument-performance','art-illustration-making','photography-camera'],
 '身だしなみ・所有':['fashion-discovery','beauty-media','fragrance-perfume','wristwatch-maintenance','leather-shoe-care-repair','fountain-pen-ink','stationery-planner','audio-headphone','gadget-review-purchase','desk-input-device'],
 '暮らし・食':['food-cooking-dining','household-essentials','home-interior','home-appliance','housing-rental-moving','coffee-home-brewing','tea-brewing-teaware','ceramics-tableware','home-baking-bread','home-fermentation','pet-care-supplies','gardening-practice','indoor-plant-collection','aquarium-fishkeeping','diy-tools-repair','knitting-craft','sewing-garment-making','disaster-preparedness','plastic-model-building'],
 '移動・運動':['travel-discovery-booking','railway-travel','vehicle-discovery-ownership','camping-outdoor','cycling-bicycle','running-marathon','hiking-mountaineering','golf-practice','fitness-practice','fishing-practice','ski-snowboard','sauna-bathing-facility','dance-ballet-class']
};
const id=s=>s+'-consumer';
const roleOf=modelId=>human.map(id).includes(modelId)?'human':situation.map(id).includes(modelId)?'situation':Object.values(marketGroups).flat().map(id).includes(modelId)?'market':'unclassified';
const groupOf=modelId=>Object.entries(marketGroups).find(([,members])=>members.map(id).includes(modelId))?.[0]||'未分類';
const groups=Object.keys(marketGroups);
const shortNames={'flappe-consumer':'フラッペ女子','otaku-consumer':'オタク','culture-nerd-consumer':'文化ナード','comedy-nerd-consumer':'お笑いナード','gomi-consumer':'ゴミ人間','reply-crowd-consumer':'ヤフコメ・クソリプ','fashion-discovery-consumer':'服飾','beauty-media-consumer':'美容','film-streaming-consumer':'映画・配信','reading-culture-media-consumer':'読書・文化媒体','game-play-purchase-consumer':'ゲーム','boardgame-tabletop-consumer':'ボードゲーム','music-live-fan-consumer':'音楽・ライブ','fitness-practice-consumer':'運動・フィットネス','museum-exhibition-consumer':'美術館・展覧会','travel-discovery-booking-consumer':'旅行','home-interior-consumer':'家具・住環境'};
const displayName=m=>shortNames[m.id]||m.name.replace(/モデル$/,'');
// Link to the *topic* of another model, not its population. Only pinned
// source-model assertions/cases. No inferred prevalence, affinity or joining people.
const entries=[
 ['flappe','0.3','fashion-discovery','HYPOTHESIS','文化資本：ルミネ、ららぽーと、ジェラピケ。原記事由来の人物像。','文化資本',null],
 ['flappe','0.3','beauty-media','HYPOTHESIS','性的資本：ネイル、メイク、写真の写り方。原記事由来の人物像。','性的資本',null],
 ['flappe','0.3','music-live-fan','HYPOTHESIS','文化資本：back number、あいみょん、K-POP。視聴・購入実測ではない。','文化資本',null],
 ['flappe','0.3','film-streaming','HYPOTHESIS','文化資本：恋愛リアリティ番組、韓ドラ、ディズニー。契約・視聴実測ではない。','文化資本',null],
 ['flappe','0.3','home-interior','HYPOTHESIS','文化資本：Francfrancを部屋に置きたいという類型描写。購入証拠ではない。','文化資本',null],
 ['otaku','0.7','film-streaming','REPORTED','ROF-MAOのライブ映画に来場し、ライブBlu-rayを購入したという本人報告。','ot-v-01','https://note.com/yuuzu_lemoon/n/n1f1e1688bbd8'],
 ['otaku','0.7','music-live-fan','REPORTED','ROF-MAOの楽曲聴取、ライブ映画来場・物販購入という同一事例。','ot-v-01','https://note.com/yuuzu_lemoon/n/n1f1e1688bbd8'],
 ['otaku','0.7','game-play-purchase','REPORTED','あんさんぶるスターズ！とリングフィットを遊び、夢追翔の配信・投げ銭・有料会員へ進んだ本人報告。','ot-v-03','https://note.com/frozentyokodayo/n/n4fc111f5debe'],
 ['otaku','0.7','fitness-practice','REPORTED','リングフィットの運動継続のため配信者を探し、夢追翔へ投げ銭した本人報告。','ot-v-03','https://note.com/frozentyokodayo/n/n4fc111f5debe'],
 ['otaku','0.7','boardgame-tabletop','REPORTED','ゲームマーケット2025秋で約9万円購入、試遊・新作案内・友人依頼などの選択理由を記録。','gm25-buyer-log','https://note.com/kirierenko/n/n1dbf3db5300e']
].map(([person,version,market,label,description,sourceRef,url])=>({personId:id(person),version,marketId:id(market),label,description,sourceRef,url}));
function cellEvidence(person,market){
 if(!person||!market||roleOf(person.id)!=='human'||roleOf(market.id)!=='market')return [];
 return entries.filter(e=>e.personId===person.id&&e.version===person.version&&e.marketId===market.id);
}
module.exports={roleOf,groupOf,groups,displayName,cellEvidence};

function projectAxes(models){
 const items=models.map(m=>({...m,axisRole:roleOf(m.id),axisGroup:groupOf(m.id),axisName:displayName(m)}));
 const humans=items.filter(m=>m.axisRole==='human'),markets=items.filter(m=>m.axisRole==='market');
 return {items,axes:{schemaVersion:1,groups,links:humans.flatMap(p=>markets.flatMap(m=>cellEvidence(p,m))),unknownMeaning:'未収録・未検証。親和度ゼロではない。'}};
}
module.exports.projectAxes=projectAxes;
