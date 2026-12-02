'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {shouldSkip}=require('./netlify-ignore');
const prod={CONTEXT:'production',CACHED_COMMIT_REF:'a'.repeat(40),COMMIT_REF:'b'.repeat(40)};
test('normal PR skips; visual preview and missing metadata build',()=>{
  assert.equal(shouldSkip({CONTEXT:'deploy-preview',HEAD:'fix/abc'}),true);
  assert.equal(shouldSkip({CONTEXT:'deploy-preview',HEAD:'preview/abc'}),false);
  assert.equal(shouldSkip({CONTEXT:'deploy-preview',HEAD:'fix/abc',NETLIFY_FORCE_PREVIEW:'1'}),false);
  assert.equal(shouldSkip({CONTEXT:'deploy-preview'}),false);
});
test('production skips only positively identified non-runtime files',()=>{
  assert.equal(shouldSkip(prod,['README.md','CLAUDE.md','.agents/skills/abc/SKILL.md']),true);
  for(const p of ['src/App.js','functions/store.js','netlify.toml','package.json','docs/AGENT_HQ_OPERATING_MODEL.md','scripts/netlify-build.js','unknown.md'])assert.equal(shouldSkip(prod,['README.md',p]),false,p);
  assert.equal(shouldSkip(prod,[]),false);
  assert.equal(shouldSkip(prod,null),false);
  assert.equal(shouldSkip({...prod,COMMIT_REF:prod.CACHED_COMMIT_REF},['README.md']),false);
  assert.equal(shouldSkip({...prod,CACHED_COMMIT_REF:''},['README.md']),false);
});
test('forced builds and other deployment contexts remain enabled',()=>{
  assert.equal(shouldSkip({...prod,NETLIFY_FORCE_BUILD:'1'},['README.md']),false);
  assert.equal(shouldSkip({...prod,TURSO_MIGRATE_ON_BUILD:'1'},['README.md']),false);
  assert.equal(shouldSkip({CONTEXT:'branch-deploy',HEAD:'fix/abc'},['README.md']),false);
});
