// Explicitly enabled, owner-scoped read-only projection of personal likes and bookmarks.
const {resolveOwnerUid,requireSecureAccess}=require('./xResearchMcp');
const TOOLS=[{name:'x_saved_posts_list',description:'Read the configured owner’s personal X likes/bookmarks. Separate from own-post history and automatic timeline corpus. Stored data only; no X interactions. Requires explicit server opt-in and secure MCP auth. Private research input, never publish the history.',inputSchema:{type:'object',properties:{cursor:{type:'string',maxLength:300},limit:{type:'integer',minimum:1,maximum:30,default:20},source:{type:'string',enum:['all','likes','bookmarks'],default:'all'}},additionalProperties:false},annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false}}];
function requireAccess(auth,signingKey,fallback,enabled){if(enabled!=='1')throw new Error('Personal saved-post MCP access is not enabled');requireSecureAccess(auth,signingKey,fallback);}
const cursorOf=row=>Buffer.from(JSON.stringify([row.savedAt,row.postId])).toString('base64url');
function projection(row){
 const c=row.context||{},q=c.quote;
 return {postId:row.postId,handle:row.handle??null,url:row.url,text:row.text??'',sources:{likes:row.sources?.likes===true,bookmarks:row.sources?.bookmarks===true},postedAt:row.postedAt??null,savedAt:row.savedAt,firstSavedAt:row.firstSavedAt??null,textStatus:row.textStatus??null,truncated:row.truncated===true,provenance:row.provenance??null,media:row.media??[],context:{author:c.author?{displayName:c.author.displayName??null}:null,links:c.links??[],hashtags:c.hashtags??[],language:c.language??null,missing:c.missing??[],mediaDetails:c.mediaDetails??[],quote:q?{postId:q.postId,handle:q.handle,url:q.url,text:q.text,truncated:q.truncated,mediaDetails:q.mediaDetails,provenance:q.provenance}:null}};
}
async function list(input,{auth,ownerUid,ownerEmail,store,enabled}){
 if(enabled!=='1')throw new Error('Personal saved-post MCP access is not enabled');
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['cursor','limit','source'].includes(k)))throw new Error('Invalid saved-post arguments');
 const {cursor=null,limit=20,source='all'}=input;
 if(!Number.isInteger(limit)||limit<1||limit>30||!['all','likes','bookmarks'].includes(source)||(cursor!==null&&(typeof cursor!=='string'||!cursor.length||cursor.length>300)))throw new Error('Invalid saved-post arguments');
 const uid=await resolveOwnerUid(auth,{ownerUid,ownerEmail});let at=cursor,nextCursor=null,scanned=0;const items=[];
 while(scanned<100&&items.length<limit){
  const page=await store.list(uid,at,'saved');if(!Array.isArray(page.items))throw new Error('Invalid saved-post store response');nextCursor=page.nextCursor??null;if(!page.items.length){nextCursor=null;break;}
  for(let i=0;i<page.items.length;i++){
   const row=page.items[i];scanned++;
   if(!row.sources?.timeline&&(row.sources?.likes===true||row.sources?.bookmarks===true)&&(source==='all'||row.sources?.[source]===true))items.push(projection(row));
   if(scanned>=100||items.length>=limit){nextCursor=i<page.items.length-1?cursorOf(row):page.nextCursor??null;break;}
  }
  if(!nextCursor||scanned>=100||items.length>=limit)break;if(nextCursor===at)throw new Error('Saved-post cursor did not advance');at=nextCursor;
 }
 return {dataset:'saved',items,returned:items.length,scanned,nextCursor,exhausted:!nextCursor,evidenceNote:'Private stored owner-selected records. Likes do not imply agreement. Archive/legacy text may be incomplete. Never publish personal selection history.'};
}
module.exports={TOOLS,list,requireAccess};
