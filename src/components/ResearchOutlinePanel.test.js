import React from 'react';
import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import '@testing-library/jest-dom';
import ContextPanel from './ContextPanel';

const state=['# 研究目次・現在地','## 目的階層と目次','0. 最終目的','1. 研究','  1.1 入力','  1.2 編集','## 現在地カード','activePath = 0 > 1 > 1.1','sectionGoal：旧目標','exitEvidence：旧条件','evidence：旧証拠','next：旧操作','parked：停止キュー','boundary：公開禁止'].join('\n');
const original={id:'test-context',revision:4,title:'試験研究',currentState:state,nextActions:'旧操作',domains:['test'],projectIds:[],status:'active'};

function setup(conflict=false){
 let stored={...original};
 const api=jest.fn(async(url,options)=>{
   if(options?.method==='POST'){
     const req=JSON.parse(options.body);
     expect(req.action).toBe('context_save');
     expect(req.expectedRevision).toBe(4);
     expect(req.id).toBe(original.id);
     if(conflict)throw Error('revision conflict');
     stored={...stored,...req.context,revision:5};
     return {context:stored};
   }
   return {context:stored,history:[]};
 });
 render(<ContextPanel contexts={[original]} api={api} afterSave={jest.fn(async()=>{})}/>);
 return api;
}
async function openMove(){
 fireEvent.click(screen.getByRole('button',{name:'研究目次・現在地を見る'}));
 await screen.findByRole('button',{name:'1.2 編集'});
 fireEvent.click(screen.getByRole('button',{name:'折り畳む 1'}));
 expect(screen.getByRole('button',{name:'展開する 1'})).toHaveAttribute('aria-expanded','false');
 fireEvent.click(screen.getByRole('button',{name:'展開する 1'}));
 fireEvent.click(screen.getByRole('button',{name:'1.2 編集'}));
 fireEvent.click(screen.getByRole('button',{name:'この章を現在地にする'}));
 expect(screen.getByRole('button',{name:'現在地を移動して保存'})).toBeDisabled();
 for(const [label,value] of [['研究目標','新目標'],['次へ進む条件','新条件'],['次の操作','新操作'],['移動理由','別工程を検証']]){
   fireEvent.change(screen.getByRole('textbox',{name:new RegExp(label)}),{target:{value}});
 }
}
test('explicit transition saves once against exact revision, reads back and highlights new path',async()=>{
 const api=setup();
 await openMove();
 expect(api.mock.calls.filter(c=>c[1]?.method==='POST')).toHaveLength(0);
 fireEvent.click(screen.getByRole('button',{name:'現在地を移動して保存'}));
 await waitFor(()=>expect(screen.getByRole('button',{name:'1.2 編集'})).toHaveAttribute('aria-current','step'));
 expect(api.mock.calls.filter(c=>c[1]?.method==='POST')).toHaveLength(1);
 expect(api.mock.calls.filter(c=>c[0].includes('resource=context'))).toHaveLength(2);
 const request=JSON.parse(api.mock.calls.find(c=>c[1]?.method==='POST')[1].body);
 expect(request.context.currentState).toContain('停止キュー');
 expect(request.context.currentState).toContain('旧証拠');
 expect(request.context.currentState).toContain('boundary：公開禁止');
 expect(request.context.nextActions).toBe('新操作');
});
test('revision conflict retains original active path and does not show successful move',async()=>{
 const api=setup(true);
 await openMove();
 fireEvent.click(screen.getByRole('button',{name:'現在地を移動して保存'}));
 await screen.findByText('revision conflict');
 expect(screen.getByRole('button',{name:'1.1 入力'})).toHaveAttribute('aria-current','step');
 expect(screen.getByRole('button',{name:'1.2 編集'})).not.toHaveAttribute('aria-current');
 expect(api.mock.calls.filter(c=>c[1]?.method==='POST')).toHaveLength(1);
});
