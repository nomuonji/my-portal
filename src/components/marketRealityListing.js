// A search cursor belongs to the applied filter, not the text currently being edited.
function initialListing(){
 return {items:[],nextCursor:null,applied:{},status:'idle',error:''};
}
function beginListing(previous,filter,more=false){
 if(more&&!previous.nextCursor)throw Error('No further search page');
 const applied=more?previous.applied:Object.fromEntries(Object.entries(filter).filter(([,v])=>v));
 const state={...(more?previous:initialListing()),applied,status:'loading',error:''};
 return {state,args:{...applied,...(more?{cursor:previous.nextCursor}:{})}};
}
function completeListing(state,page){
 return {...state,items:[...state.items,...page.items],nextCursor:page.nextCursor,status:'success',error:''};
}
function failListing(state,error){
 return {...state,status:'error',error:String(error)};
}
function emptyListingMessage(state){
 if(state.status!=='success'||state.items.length)return null;
 return state.nextCursor?'この範囲に一致するレポートはありません。続きの検索が可能です。':'一致するレポートなし';
}
module.exports={initialListing,beginListing,completeListing,failListing,emptyListingMessage};
