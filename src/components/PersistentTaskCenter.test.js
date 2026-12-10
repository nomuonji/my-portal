import React from 'react';
import {render,screen,fireEvent} from '@testing-library/react';
import PersistentTaskCenter from './PersistentTaskCenter';
jest.mock('react-router-dom',()=>{const React=require('react');return {Link:({to,children,...props})=><a href={to} {...props}>{children}</a>,useSearchParams:()=>{const [p,s]=React.useState(new URLSearchParams());return [p,v=>s(new URLSearchParams(v))]}}},{virtual:true});
jest.mock('../firebase',()=>({auth:{currentUser:{getIdToken:async()=> 'token'}}}));
test('types filter without extra fetch; native production detail reads its Context only on selection',async()=>{
 const data={items:[{id:'context:information-pool',type:'exploration',relatedTypes:['collection'],title:'情報プール',status:'active',system:'探索タスク',execution:{kind:'exploration-adapter'}},{id:'activity:abc',type:'production',title:'制作活動',status:'paused',contextId:'abc',system:'Output Library',execution:{kind:'specialized'}}],counts:{tasks:2,byType:{exploration:1,production:1}}};
 global.fetch=jest.fn(url=>Promise.resolve({ok:true,json:async()=>url.includes('resource=context&')?{context:{revision:4,purpose:'本来の目的'}}:data}));
 render(<PersistentTaskCenter/>);
 expect(await screen.findByText('情報プール')).toBeInTheDocument();
 expect(global.fetch).toHaveBeenCalledTimes(1);
 fireEvent.click(screen.getByRole('button',{name:'収集'}));expect(screen.getByText('情報プール')).toBeInTheDocument();expect(screen.queryByText('制作活動')).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'制作 1'}));expect(screen.queryByText('情報プール')).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'詳細'}));expect(await screen.findByText('本来の目的')).toBeInTheDocument();expect(screen.getByText('保留')).toBeInTheDocument();
 expect(global.fetch).toHaveBeenCalledTimes(2);
});

test('migrated improvement shows canonical position, never obsolete Context progress',async()=>{
 const data={items:[{id:'activity:imp',type:'improvement',title:'改善活動',status:'active',contextId:'imp',system:'改善システム',execution:{kind:'specialized'}}],counts:{tasks:1,byType:{improvement:1}}};
 global.fetch=jest.fn(url=>Promise.resolve({ok:true,json:async()=>url.includes('resource=context&')?{context:{revision:4,purpose:'目的の本文',improvement:{mode:'active'},currentState:'obsolete position',nextActions:'obsolete action'},legacyTextHistorical:true,canonicalPosition:{explicit:true,pathLabels:['親課題','子課題'],current:'現行課題',goal:'現行目標',exit:'現行終了条件',next:'現行操作'}}:data}));
 render(<PersistentTaskCenter/>);
 fireEvent.click(await screen.findByRole('button',{name:'詳細'}));
 expect(await screen.findByText('現行操作')).toBeInTheDocument();
 expect(screen.getByText('現行課題')).toBeInTheDocument();
 expect(screen.getByText('現行終了条件')).toBeInTheDocument();
 expect(screen.queryByText('obsolete position')).not.toBeInTheDocument();
 expect(screen.queryByText('obsolete action')).not.toBeInTheDocument();
});
test('unavailable canonical improvement position never falls back to historical text',async()=>{
 const data={items:[{id:'activity:imp',type:'improvement',title:'改善活動',status:'active',contextId:'imp',system:'改善システム',execution:{kind:'specialized'}}],counts:{tasks:1,byType:{improvement:1}}};
 global.fetch=jest.fn(url=>Promise.resolve({ok:true,json:async()=>url.includes('resource=context&')?{context:{revision:4,improvement:{mode:'active'},currentState:'old state',nextActions:'old next'},legacyTextHistorical:true,canonicalPosition:{explicit:false}}:data}));
 render(<PersistentTaskCenter/>);
 fireEvent.click(await screen.findByRole('button',{name:'詳細'}));
 expect(await screen.findByText(/現行位置が未設定または取得不能/)).toBeInTheDocument();
 expect(screen.queryByText('old state')).not.toBeInTheDocument();
 expect(screen.queryByText('old next')).not.toBeInTheDocument();
});

test('feedback contract shows native outcome and hold without extra fetch',async()=>{
 const data={items:[{id:'legacy:treasure-kw',type:'exploration',title:'KW保留',status:'paused',system:'探索タスク',execution:{kind:'exploration-adapter'},loop:{state:'hold',profile:{target:'任務の採用結果',evidence:'本人評価原文',adapt:'同じ失敗を繰り返さない'},note:'起動しない'}}],counts:{tasks:1,byType:{exploration:1}},loopProtocol:{principle:'目的→実測→改善',boundary:'既存の権限維持',promptRef:{href:'/prompts?prompt=loop-id'},turnBoundary:{continueWhen:'可能な次の操作を実行',yieldWhen:'実際の制約で区切る',evidence:'実物と実測'}}};
 global.fetch=jest.fn(()=>Promise.resolve({ok:true,json:async()=>data}));
 render(<PersistentTaskCenter/>);expect(await screen.findByRole('link',{name:'ループプロンプト'})).toHaveAttribute('href','/prompts?prompt=loop-id');expect(screen.getByRole('heading',{name:'ループタスク'})).toBeInTheDocument();fireEvent.click(await screen.findByRole('button',{name:'詳細'}));
 expect(screen.getByText('成果・改善ループ')).toBeInTheDocument();expect(screen.getByText('可能な次の操作を実行')).toBeInTheDocument();expect(screen.getByText('実際の制約で区切る')).toBeInTheDocument();expect(screen.getByText('本人評価原文')).toBeInTheDocument();expect(screen.getByText(/起動保留・状態要確認/)).toBeInTheDocument();expect(global.fetch).toHaveBeenCalledTimes(1);
});