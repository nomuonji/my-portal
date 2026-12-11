'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { quickLinearList } = require('../functions/quickLinearList');
test('paginates, excludes closed, limits projected fields and pins read-only team', async () => {
 const calls=[];
 const client={isConfigured:()=>true,teamKey:()=> 'MY',callTool:async x=>{
  calls.push(x);
  return {data:x.arguments.cursor ? {issues:[{id:'MY-3',title:'Todo',statusType:'unstarted'},{id:'MY-4',title:'Canceled',statusType:'canceled'}],hasNextPage:false} :
   {issues:[{id:'MY-1',title:'Current',statusType:'started',priority:{value:2},description:'private detail'},{id:'MY-2',title:'Done',statusType:'completed'}],hasNextPage:true,cursor:'next'}};
 }};
 const {items}=await quickLinearList(client);
 assert.deepEqual(items.map(x=>x.id),['MY-1','MY-3']);
 assert.equal(items[0].priority,2);
 assert.equal('description' in items[0],false);
 assert.equal(calls[1].arguments.cursor,'next');
 assert.ok(calls.every(x=>x.name==='list_issues'&&x.arguments.team==='MY'&&!x.arguments.fields.includes('description')));
});
test('fails instead of presenting partial results when pagination is invalid',async()=>{
 await assert.rejects(quickLinearList({isConfigured:()=>true,teamKey:()=> 'MY',callTool:async()=>({data:{issues:[],hasNextPage:true,cursor:'same'}})}),/pagination incomplete/);
});
test('fails when not configured',async()=>assert.rejects(quickLinearList({isConfigured:()=>false}),/not configured/));
