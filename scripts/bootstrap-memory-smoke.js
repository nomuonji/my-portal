'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {MARKER,SECTIONS,splitGuide,projectGuide,readGuide}=require('../functions/bootstrapGuide');
function guide(){
  return {
    title:'Guide',version:12,minimalCustomInstruction:'world_map_get',
    instructions:'# Guide\n'+MARKER+'\nGuide/Profileの全文を適用\n## 共通\n権限と条件を保持する。\n'+
      SECTIONS.map(s=>s.heading+'\n'+s.id+' の条件と例外。\n').join('')+'## 最後\n保存規則。\n'
  };
}
test('full mode and malformed section headings retain all original instructions',()=>{
  const g=guide();
  const disabled={...g,instructions:g.instructions.replace(MARKER,'')};
  assert.deepEqual(projectGuide(disabled),{guide:disabled,mode:'full'});
  const changed={...g,instructions:g.instructions.replace(SECTIONS[0].heading,'## renamed')};
  assert.equal(projectGuide(changed).mode,'full');
  assert.equal(projectGuide(changed).guide.instructions,changed.instructions);
  assert.throws(()=>readGuide(changed,SECTIONS[0].id),/full guide/);
});
test('sectioned startup preserves common rules and exposes every section by exact ID',()=>{
  const g=guide(),p=projectGuide(g),sections=splitGuide(g.instructions);
  assert.equal(p.mode,'sections');
  assert.ok(p.guide.instructions.includes('権限と条件を保持する。'));
  assert.ok(p.guide.instructions.includes('保存規則。'));
  assert.ok(p.guide.instructions.includes('Profileの全文'));
  for(const s of SECTIONS){
    assert.ok(p.guide.instructions.includes('sectionId:"'+s.id+'"'));
    assert.ok(!p.guide.instructions.includes(s.id+' の条件と例外。'));
    const got=readGuide(g,s.id);
    assert.equal(got.guideVersion,12);
    assert.equal(got.section.instructions,sections.found.get(s.id));
  }
  assert.equal(readGuide(g).agentGuide.instructions,g.instructions);
  assert.throws(()=>readGuide(g,'unknown'),/Unknown/);
});
test('duplicate headings fall back to the complete canonical guide',()=>{
  const g=guide();g.instructions+=SECTIONS[0].heading+'\nextra';
  assert.equal(projectGuide(g).mode,'full');
  assert.equal(projectGuide(g).reason,'section-headings-changed');
});
