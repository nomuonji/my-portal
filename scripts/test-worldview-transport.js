'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),https=require('node:https'),{EventEmitter}=require('node:events');
const {request,networkCode}=require('./sync-worldview-embedding');
test('every upload uses a fresh connection and exact UTF8 content length',async t=>{
 const calls=[];t.mock.method(https,'request',(url,options,cb)=>{
  const req=new EventEmitter();req.destroy=e=>req.emit('error',e);
  req.end=raw=>{calls.push({options,raw});const res=new EventEmitter();res.statusCode=200;res.setEncoding=()=>{};cb(res);res.emit('data','{"ok":true}');res.emit('end');req.emit('close');};
  return req;
 });
 await request('input','{}');await request('begin','{"text":"日本"}');
 assert.equal(calls.length,2);for(const c of calls){assert.equal(c.options.agent,false);assert.equal(c.options.headers.Connection,'close');assert.equal(c.options.headers['Content-Length'],Buffer.byteLength(c.raw));}
 assert.equal(networkCode({code:'ECONNRESET'}),'NETWORK_RESET');
});
