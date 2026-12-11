import React from 'react';
import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import MarketReality from './MarketReality';

jest.mock('../firebase',()=>({auth:{currentUser:{getIdToken:async()=> 'fixture-token'}}}));
const originalFetch=global.fetch;
afterEach(()=>{global.fetch=originalFetch;});
const more=/さらに表示/;
const partial='この範囲に一致するレポートはありません。続きの検索が可能です。';
const empty='一致するレポートなし';
const cursor='2026-12-01-'+ 'a'.repeat(64);
const report={id:'fixture-match',business:'target',source:'fixture',series:'monthly',observedOn:'2026-12-01',periodLabel:'November',rowCount:1};
const reply=(body,ok=true)=>({ok,json:async()=>body});

test('rendered search keeps applied filter through edit, failed continuation and retry',async()=>{
 const requests=[];
 let attempts=0;
 global.fetch=jest.fn(async(_url,options)=>{
  const req=JSON.parse(options.body);requests.push(req);
  expect(req.action).toBe('market_reality_list');
  if(!req.args.business)return reply({items:[],nextCursor:null});
  if(req.args.business==='absent')return reply({items:[],nextCursor:null});
  if(!req.args.cursor)return reply({items:[],nextCursor:cursor});
  if(++attempts===1)return reply({error:'fixture unavailable'},false);
  return reply({items:[report],nextCursor:null});
 });
 render(<MarketReality/>);
 await screen.findByText(empty,{exact:true});
 const input=screen.getByRole('textbox',{name:'事業（完全一致）'});
 const search=screen.getByRole('button',{name:'検索'});
 fireEvent.change(input,{target:{value:'target'}});
 fireEvent.click(search);
 await screen.findByText(partial,{exact:true});
 expect(screen.queryByText(empty,{exact:true})).not.toBeInTheDocument();
 fireEvent.change(input,{target:{value:'other'}});
 fireEvent.click(screen.getByRole('button',{name:more}));
 await screen.findByText('fixture unavailable');
 expect(screen.queryByText(empty,{exact:true})).not.toBeInTheDocument();
 expect(screen.queryByText(partial,{exact:true})).not.toBeInTheDocument();
 await waitFor(()=>expect(screen.getByRole('button',{name:more})).toBeEnabled());
 fireEvent.click(screen.getByRole('button',{name:more}));
 await screen.findByText('target',{exact:true});
 expect(screen.queryByRole('button',{name:more})).not.toBeInTheDocument();
 expect(screen.queryByText('fixture unavailable')).not.toBeInTheDocument();
 expect(requests.map(x=>x.args)).toEqual([{}, {business:'target'},{business:'target',cursor},{business:'target',cursor}]);
 fireEvent.change(input,{target:{value:'absent'}});
 fireEvent.click(search);
 await screen.findByText(empty,{exact:true});
 expect(screen.queryByText('target',{exact:true})).not.toBeInTheDocument();
 expect(requests[4].args).toEqual({business:'absent'});
});

test('initial pending and failed searches do not assert absence',async()=>{
 let release;
 global.fetch=jest.fn(()=>new Promise(resolve=>{release=resolve;}));
 render(<MarketReality/>);
 await waitFor(()=>expect(global.fetch).toHaveBeenCalledTimes(1));
 expect(screen.queryByText(empty,{exact:true})).not.toBeInTheDocument();
 release(reply({error:'fixture denied'},false));
 await screen.findByText('fixture denied');
 expect(screen.queryByText(empty,{exact:true})).not.toBeInTheDocument();
 expect(screen.queryByRole('button',{name:more})).not.toBeInTheDocument();
});
