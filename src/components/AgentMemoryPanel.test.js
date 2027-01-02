import React from 'react';
import {act,render,screen,fireEvent,waitFor} from '@testing-library/react';
import AgentMemoryPanel from './AgentMemoryPanel';

const empty='表示する記録がありません。';
const partial='この範囲に一致する記録はありません。続きを検索できます。';
const cursor='a'.repeat(64);
const row=(title)=>({id:title,title,domains:['fixture'],status:'candidate'});
const params=url=>Object.fromEntries(new URLSearchParams(url.slice(1)));
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};}

test('empty partial page, failed continuation, retry and terminal absence are distinct',async()=>{
 let attempts=0;
 const api=jest.fn(async url=>{
  const p=params(url);
  if(p.before){expect(p.q).toBe('target');expect(p.before).toBe(cursor);if(++attempts===1)throw Error('fixture unavailable');return {items:[row('found')],nextCursor:null};}
  if(p.q==='target')return {items:[],nextCursor:cursor};
  return {items:[],nextCursor:null};
 });
 render(<AgentMemoryPanel api={api}/>);
 await screen.findByText(empty,{exact:true});
 const input=screen.getByRole('textbox',{name:'記憶検索'});
 fireEvent.change(input,{target:{value:'target'}});
 await screen.findByText(partial,{exact:true});
 expect(screen.queryByText(empty,{exact:true})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'さらに表示'}));
 await screen.findByText('fixture unavailable');
 expect(screen.queryByText(empty,{exact:true})).not.toBeInTheDocument();
 expect(screen.queryByText(partial,{exact:true})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'さらに表示'}));
 await screen.findByText('found',{exact:true});
 expect(screen.queryByText('fixture unavailable')).not.toBeInTheDocument();
 expect(screen.queryByRole('button',{name:'さらに表示'})).not.toBeInTheDocument();
 fireEvent.change(input,{target:{value:'absent'}});
 await screen.findByText(empty,{exact:true});
 expect(screen.queryByText('found',{exact:true})).not.toBeInTheDocument();
});

test('late success and late failure cannot overwrite newer query results',async()=>{
 const old=deferred(),older=deferred();
 const api=jest.fn(url=>{
  const p=params(url);
  if(p.q==='old')return old.promise;
  if(p.q==='older')return older.promise;
  return Promise.resolve({items:p.q==='new'?[row('new result')]:[],nextCursor:null});
 });
 render(<AgentMemoryPanel api={api}/>);
 await screen.findByText(empty,{exact:true});
 const input=screen.getByRole('textbox',{name:'記憶検索'});
 fireEvent.change(input,{target:{value:'old'}});
 await waitFor(()=>expect(api.mock.calls.some(([url])=>params(url).q==='old')).toBe(true));
 fireEvent.change(input,{target:{value:'older'}});
 await waitFor(()=>expect(api.mock.calls.some(([url])=>params(url).q==='older')).toBe(true));
 fireEvent.change(input,{target:{value:'new'}});
 await screen.findByText('new result',{exact:true});
 await act(async()=>{old.resolve({items:[row('stale result')],nextCursor:cursor});older.reject(Error('stale error'));});
 expect(screen.getByText('new result',{exact:true})).toBeInTheDocument();
 expect(screen.queryByText('stale result',{exact:true})).not.toBeInTheDocument();
 expect(screen.queryByText('stale error')).not.toBeInTheDocument();
 expect(screen.queryByRole('button',{name:'さらに表示'})).not.toBeInTheDocument();
});

test('initial failure and obsolete continuation after a tab switch cannot assert absence or mix data',async()=>{
 const first=deferred(),continuation=deferred();
 let count=0;
 const api=jest.fn(url=>{
  const p=params(url);
  if(p.resource==='learning_materials')return Promise.resolve({items:[row('material')],nextCursor:null});
  if(p.before)return continuation.promise;
  if(++count===1)return first.promise;
  return Promise.resolve({items:[],nextCursor:cursor});
 });
 render(<AgentMemoryPanel api={api}/>);
 await waitFor(()=>expect(api).toHaveBeenCalledTimes(1));
 expect(screen.queryByText(empty,{exact:true})).not.toBeInTheDocument();
 await act(async()=>first.reject(Error('fixture denied')));
 await screen.findByText('fixture denied');
 expect(screen.queryByText(empty,{exact:true})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'更新'}));
 await screen.findByText(partial,{exact:true});
 fireEvent.click(screen.getByRole('button',{name:'さらに表示'}));
 await waitFor(()=>expect(api.mock.calls.some(([url])=>params(url).before===cursor)).toBe(true));
 fireEvent.click(screen.getByRole('tab',{name:'原典教材'}));
 await screen.findByText('material',{exact:true});
 await act(async()=>continuation.resolve({items:[row('stale memory')],nextCursor:cursor}));
 expect(screen.getByText('material',{exact:true})).toBeInTheDocument();
 expect(screen.queryByText('stale memory',{exact:true})).not.toBeInTheDocument();
 expect(screen.queryByRole('button',{name:'さらに表示'})).not.toBeInTheDocument();
});
