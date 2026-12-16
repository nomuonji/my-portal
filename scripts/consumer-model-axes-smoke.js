const test=require('node:test');const assert=require('node:assert/strict');
const {roleOf,groupOf,cellEvidence,projectAxes}=require('../functions/consumerModelAxes');
const model=(id,version)=>({id:id+'-consumer',name:id,version});
test('human, decision lens, market, and unknown stay separate',()=>{
 assert.equal(roleOf('flappe-consumer'),'human');assert.equal(roleOf('daishu-consumer'),'situation');
 assert.equal(roleOf('coffee-home-brewing-consumer'),'market');assert.equal(groupOf('coffee-home-brewing-consumer'),'暮らし・食');
 assert.equal(roleOf('new-consumer'),'unclassified');
});
test('projection preserves version-pinned evidence and never fabricates a link',()=>{
 const input=[model('flappe','0.3'),model('otaku','0.7'),model('fashion-discovery','0.1'),model('game-play-purchase','0.1'),model('coffee-home-brewing','0.1'),model('new','0.1')];
 const result=projectAxes(input);assert.equal(result.items.length,input.length);assert.equal(result.axes.links.length,2);
 assert.equal(cellEvidence(input[0],input[2])[0].label,'HYPOTHESIS');
 assert.equal(cellEvidence(input[1],input[3])[0].label,'REPORTED');
 assert.deepEqual(cellEvidence(input[0],input[4]),[]);assert.deepEqual(cellEvidence(model('flappe','0.4'),input[2]),[]);
 assert.equal(input[0].axisRole,undefined);assert.equal(result.items.at(-1).axisRole,'unclassified');
});
