'use strict';
const {normalizeSocial,runSocial}=require('./worldSocialEngine');
const {object,integer,fail}=require('./worldMarketEngine');
async function replaySocial(input,{actorId,round,resolver}={}){
  object(input,'social replay',['scenario','actions']);
  const scenario=normalizeSocial(input.scenario);
  const preview=actorId!==undefined||round!==undefined;
  const until=preview?integer(round,'view round',0,scenario.rounds-1):scenario.rounds;
  if(preview&&!scenario.actors.some(a=>a.id===actorId))fail('unknown view actor');
  if(!Array.isArray(input.actions)||input.actions.length>scenario.actors.length*scenario.rounds)fail('replay actions size');
  const actions=new Map();
  for(const row of input.actions){
    object(row,'action row',['round','actor','action']);
    integer(row.round,'action round',0,scenario.rounds-1);
    if(!scenario.actors.some(a=>a.id===row.actor)||!Object.hasOwn(row,'action')||(row.action!==null&&(typeof row.action!=='object'||Array.isArray(row.action))))fail('invalid replay row');
    const key=JSON.stringify([row.round,row.actor]);
    if(actions.has(key))fail('duplicate replay proposal');
    if(row.round>=until)fail('action beyond requested replay prefix');
    actions.set(key,row.action);
  }
  if(actions.size!==scenario.actors.length*until)fail('every previous actor requires explicit proposal, including pass');
  let selected;
  const result=await runSocial({...scenario,rounds:preview?until+1:until},{resolver,provider:view=>{
    if(preview&&view.round===until){
      if(view.actor.id===actorId)selected=view;
      return {kind:'pass'};
    }
    return actions.get(JSON.stringify([view.round,view.actor.id]));
  }});
  return preview?{label:'SYNTHETIC_ACTOR_VIEW',view:selected}:result;
}
module.exports={replaySocial};
