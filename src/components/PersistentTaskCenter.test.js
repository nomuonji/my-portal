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
