import React from 'react';
import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import ExplorationCenter from './ExplorationCenter';
let mockQuery='';
jest.mock('react-router-dom',()=>{
 const React=require('react');
 return {Link:({to,children,...props})=><a href={to} {...props}>{children}</a>,useSearchParams:()=>{const [p,setP]=React.useState(()=>new URLSearchParams(mockQuery));return [p,v=>setP(new URLSearchParams(v))]}};
},{virtual:true});
jest.mock('../firebase',()=>({auth:{currentUser:{getIdToken:async()=> 'token'}}}));
jest.mock('./Submarines',()=>function MockSubmarines(){return <div>既存の評価操作</div>});
jest.mock('./ExplorationCandidates',()=>function MockCandidates({context}){return <div>候補評価 {context.id}</div>});
beforeEach(()=>{
 mockQuery='';
 global.fetch=jest.fn(url=>{
  const p=new URL(url,'https://example.test').searchParams;
  const resource=p.get('resource');
  const response=resource==='exploration_center'?{items:[{id:'legacy:treasure-kw',legacyId:'treasure-kw',title:'お宝キーワード探索',group:'revenue',status:'paused',canonicalStore:'keywordTreasury',routineJobIds:[],methods:[]},{id:'context:alchemy-system',contextId:'alchemy-system',title:'金脈探索',group:'revenue',status:null}],support:[{id:'legacy:viral-post',legacyId:'viral-post',title:'バズ制作',improvementId:'viral-post-method-discovery'}],counts:{tasks:2,legacy:1,context:1}}:resource==='context'?{context:{id:'alchemy-system',title:'錬金',revision:3,status:'active',conditionSet:{status:'ready',items:[{id:'AL-01',typeLabel:'必須',text:'収益性'}]}}}:resource==='exploration_center_runs'?{items:[],openRunId:null,nextCursor:null}:null;
  return Promise.resolve({ok:!!response,json:async()=>response||{error:'unexpected resource'}});
 });
});
test('catalog opens only selected Context, keeps paused legacy task and excludes production from task count',async()=>{
 render(<ExplorationCenter/>);
 expect(await screen.findByText('探索タスク 2')).toBeInTheDocument();
 expect(screen.getByText('バズ制作')).toBeInTheDocument();
 expect(screen.getByText(/保留/)).toBeInTheDocument();
 expect(global.fetch).toHaveBeenCalledTimes(1);
 fireEvent.click(screen.getAllByRole('button',{name:'詳細'})[1]);
 expect(await screen.findByText('候補評価 alchemy-system')).toBeInTheDocument();
 expect(global.fetch.mock.calls.some(([url])=>url.includes('includeEvents=false'))).toBe(true);
 expect(global.fetch.mock.calls.some(([url])=>url.includes('exploration_center_runs'))).toBe(false);
 fireEvent.click(screen.getByRole('button',{name:'取得'}));
 await waitFor(()=>expect(global.fetch.mock.calls.some(([url])=>url.includes('exploration_center_runs'))).toBe(true));
});
test('legacy compatibility route renders only existing evaluation view',()=>{
 mockQuery='legacy=1&sub=discover';
 render(<ExplorationCenter/>);
 expect(screen.getByText('既存の評価操作')).toBeInTheDocument();
 expect(global.fetch).not.toHaveBeenCalled();
});
