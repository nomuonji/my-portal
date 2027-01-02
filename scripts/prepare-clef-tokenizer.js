'use strict';
// Immutable public tokenizer assets are fetched at build time only. No article
// text, tokens or credentials are sent. Apache-2.0; see contract documentation.
const {mkdirSync,readFileSync,writeFileSync,renameSync}=require('node:fs');
const {join}=require('node:path');
const {RELEASE,ASSETS,directory,verified}=require('../functions/clefLongInput');
async function prepare(){
 const dir=directory();mkdirSync(dir,{recursive:true});
 for(const [name,spec] of Object.entries(ASSETS)){
  const path=join(dir,name);
  try{if(verified(readFileSync(path),spec))continue;}catch{}
  const res=await fetch('https://huggingface.co/Cloudflare/clef-flash/resolve/'+RELEASE+'/'+name,{signal:AbortSignal.timeout(90000),redirect:'follow'});
  if(!res.ok||!res.body||Number(res.headers.get('content-length')||0)>spec.bytes)throw Error('Clef pinned asset download failed');
  const chunks=[];let size=0;const reader=res.body.getReader();
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>spec.bytes)throw Error('Clef pinned asset size');chunks.push(value);}}finally{await reader.cancel().catch(()=>{});}
  const bytes=Buffer.concat(chunks);if(!verified(bytes,spec))throw Error('Clef pinned asset checksum');
  const tmp=path+'.tmp';writeFileSync(tmp,bytes);renameSync(tmp,path);
 }
 console.log('[clef] pinned public tokenizer assets verified');
}
if(require.main===module)prepare().catch(e=>{console.error(e.message);process.exitCode=1;});
module.exports={prepare};
