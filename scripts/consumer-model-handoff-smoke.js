'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DESTINATIONS,buildConsumerHandoff}=require('../functions/consumerModelHandoff');
const {TOOLS}=require('../functions/consumerModelToolSchemas');

function fixture(){
  return {
    id:'example-consumer',name:'Example',version:'0.2',revision:2,status:'active',
    role:'audience_research_hypothesis',
    definition:{
      marketGraph:{
        entities:[{id:'book',name:'Example book'},{id:'course',name:'Example course'}],
        cases:[
          {id:'case-01',sourceId:'source-01',sourceUrl:'https://example.org/a',
            checkedAt:'2026-12-20',period:'2025',evidenceLabel:'REPORTED',denominator:1,
            order:'partial_order',limit:'One self-report only',
            steps:[{action:'USE',entity:'book',detail:'Reported use'},
              {action:'RECOMMEND',entity:'course',detail:'Recommendation only'}]},
          {id:'case-02',sourceUrl:'https://example.org/b',checkedAt:'2026-12-21',
            evidenceLabel:'REPORTED',denominator:1,limit:'Another source',steps:[]},
        ],
        distribution:{status:'UNKNOWN',n:null,uncertainty:'No population sample'},
      },
      marketApplication:{useCases:[
        {caseRefs:['case-01'],content:'Hypothesis A'},
        {caseRefs:['case-02'],content:'Hypothesis B'},
      ]},
    },
  };
}
const request=(destination='sites',caseIds=['case-01'])=>({destination,caseIds});

test('all destinations retain version, source, actions and limits without inferring outcomes',()=>{
  for(const destination of DESTINATIONS){
    const m=fixture(), h=buildConsumerHandoff(m,request(destination),'0.2');
    assert.deepEqual(h.model,{id:m.id,name:m.name,version:'0.2',revision:2,status:'active',role:m.role});
    assert.equal(h.destination,destination);
    assert.equal(h.cases[0].sourceUrl,'https://example.org/a');
    assert.equal(h.cases[0].denominator,1);
    assert.deepEqual(h.cases[0].steps.map(s=>[s.action,s.entityName]),
      [['USE','Example book'],['RECOMMEND','Example course']]);
    assert.equal(h.distribution.n,null);
    assert.deepEqual(h.applicationHypotheses,[{caseRefs:['case-01'],content:'Hypothesis A'}]);
    assert.match(h.warnings.join(' '),/does not authorize/);
    assert.deepEqual(m,fixture());
  }
});
test('missing, unpinned, duplicate or unrelated cases fail closed',()=>{
  for(const [req,version,pattern] of [
    [request(),undefined,/exact.*version/],
    [request(),'0.3',/version mismatch/],
    [request('unknown'),'0.2',/destination/],
    [request('sites',[]),'0.2',/unique/],
    [request('sites',['case-01','case-01']),'0.2',/unique/],
    [request('sites',['case-99']),'0.2',/Unknown/],
    [request('sites',['a','b','c','d','e','f']),'0.2',/unique/],
  ]) assert.throws(()=>buildConsumerHandoff(fixture(),req,version),pattern);
  const duplicate=fixture();duplicate.definition.marketGraph.cases.push(duplicate.definition.marketGraph.cases[0]);
  assert.throws(()=>buildConsumerHandoff(duplicate,request(),'0.2'),/ambiguous/);
});
test('missing provenance and entity references remain explicit; long cases are marked',()=>{
  const m=fixture(),c=m.definition.marketGraph.cases[0];
  m.status='archived';delete m.revision;
  c.sourceUrl='javascript:alert(1)';delete c.checkedAt;delete c.limit;
  c.steps=Array.from({length:21},()=>({action:'USE',entity:'missing'}));
  const h=buildConsumerHandoff(m,request(),'0.2');
  assert.equal(h.cases[0].sourceUrl,null);
  assert.equal(h.cases[0].steps.length,20);
  assert.equal(h.cases[0].stepsTruncated,true);
  assert.equal(h.cases[0].steps[0].entityName,null);
  assert.deepEqual(h.cases[0].warnings,['source_url_unavailable',
    'source_check_date_unavailable','case_limit_unavailable','entity_not_found']);
  assert.ok(h.warnings.includes('This model version is not active.'));
  assert.ok(h.warnings.includes('Model revision unavailable.'));
});
test('ambiguous entity identities and absent graphs cannot be projected',()=>{
  const m=fixture();m.definition.marketGraph.entities.push({id:'book',name:'Other'});
  assert.throws(()=>buildConsumerHandoff(m,request(),'0.2'),/Ambiguous consumer entity/);
  delete m.definition.marketGraph;
  assert.throws(()=>buildConsumerHandoff(m,request(),'0.2'),/no source-local/);
});
test('the existing read tool exposes an optional handoff without changing its required fields',()=>{
  const schema=TOOLS.find(t=>t.name==='consumer_model_get').inputSchema;
  assert.deepEqual(schema.required,['id']);
  assert.deepEqual(schema.properties.handoff.properties.destination.enum,DESTINATIONS);
  assert.equal(schema.properties.handoff.properties.caseIds.maxItems,5);
});

test('store reads the requested frozen version and preserves the legacy response',async()=>{
  const current=fixture(), old=fixture();
  old.version='0.1';old.revision=1;old.name='Earlier example';
  const doc=(id,value)=>({id,exists:Boolean(value),data:()=>value});
  const versions=[doc('0.1',old),doc('0.2',current)];
  const database={collection(name){
    if(name==='consumerModelAliases')return {doc:id=>({get:async()=>doc(id,{modelId:current.id})})};
    if(name!=='consumerModels')throw Error('Unexpected collection');
    return {doc:id=>({
      get:async()=>doc(id,id===current.id?current:null),
      collection:()=>({get:async()=>({docs:versions})}),
    })};
  }};
  const store=require('../functions/consumerModelStore');
  const legacy=await store.get({id:current.id},database);
  assert.equal(legacy.model.version,'0.2');
  assert.equal(legacy.versions.length,2);
  assert.equal(legacy.handoff,undefined);
  const result=await store.get({id:'example-alias',version:'0.1',handoff:request('keywords')},database);
  assert.deepEqual(Object.keys(result),['handoff']);
  assert.equal(result.handoff.model.id,current.id);
  assert.equal(result.handoff.model.version,'0.1');
  assert.equal(result.handoff.model.revision,1);
  await assert.rejects(()=>store.get({id:current.id,handoff:request()},database),/exact.*version/);
  await assert.rejects(()=>store.get({id:current.id,version:'0.3',handoff:request()},database),/Version not found/);
});

test('Skill handoff requires an active declared resource and the exact resolved version',async()=>{
  const {resolveSkillResources}=require('../functions/skillResourceResolution');
  const resource={kind:'consumer_model',id:'audience',requiredness:'required',intents:['serious_creation'],rationale:'Research'};
  const policies=new Map([['example-skill',{defaultIntent:'serious_creation',resources:[resource]}]]);
  const input={policies,rootSkillId:'example-skill',consumerModelId:'example-consumer',
    consumerModelVersion:'0.2',consumerModelHandoff:request('video'),
    getConsumerModel:async()=>({model:fixture()})};
  const result=await resolveSkillResources(input);
  assert.equal(result.consumerModelHandoff.destination,'video');
  assert.equal(result.consumerModelHandoff.model.version,'0.2');
  assert.equal(result.selectedConsumerModel.id,'example-consumer');
  await assert.rejects(()=>resolveSkillResources({...input,consumerModelVersion:'0.1'}),/version mismatch/);
  await assert.rejects(()=>resolveSkillResources({...input,consumerModelVersion:''}),/exact.*version/);
  await assert.rejects(()=>resolveSkillResources({...input,policies:new Map()}),/active Skill/);
  const legacy=await resolveSkillResources({...input,consumerModelHandoff:undefined});
  assert.equal(legacy.consumerModelHandoff,undefined);
});
