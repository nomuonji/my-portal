'use strict';
// Text-only encoder segments from Cloudflare/clef-flash joint_schema_model.py,
// Apache-2.0, pinned release 22b75507981345858dd152fbd9a6f8c0c4068b0a.
// No weights, inference, Hub client or network at runtime.
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {createHash}=require('node:crypto');
const RELEASE='22b75507981345858dd152fbd9a6f8c0c4068b0a';
const SHORT_BYTES=16000,LONG_BYTES=48000,LONG_TOKENS=12000;
const ASSETS=Object.freeze({
 'tokenizer.json':{bytes:19989325,sha:'06b9509352d2af50381ab2247e083b80d32d5c0aba91c272ca9ff729b6a0e523'},
 'LICENSE':{bytes:11544,sha:'bbedc3fda3305820b977265f01b8619d87570a6739de3a5582c3464840f1e57a'},
 'tokenizer_config.json':{bytes:1075,sha:'91a08f825d370d085d692e04cf117cdd7faad7bf18e996f1e6031b6dab03db72'},
});
const directory=()=>join(process.cwd(),'functions','clef-tokenizer-assets');
const verified=(bytes,spec)=>bytes.length===spec.bytes&&createHash('sha256').update(bytes).digest('hex')===spec.sha;
const SYSTEM_PROMPT="Read the complete state and schema. Decide every field jointly. Each answer must be exactly one of that field's allowed options.";
const OPTIONS=[['true','The proposition is true or the answer is yes.'],['false','The proposition is false or the answer is no.']];
// The official release sorts keys and uses compact non-ASCII-escaped JSON.
// These objects are flat, containing one public page or one option only.
const render=x=>typeof x==='string'?x:JSON.stringify(x,Object.keys(x).sort());
let tokenizer;
function loadTokenizer(){
 if(tokenizer)return tokenizer;
 const files=Object.fromEntries(Object.entries(ASSETS).filter(([name])=>name.endsWith('.json')).map(([name,spec])=>{
  const bytes=readFileSync(join(directory(),name));
  if(!verified(bytes,spec))throw Error('Clef tokenizer asset unavailable');
  return [name,JSON.parse(bytes.toString('utf8'))];
 }));
 if(files['tokenizer.json'].truncation!==null||files['tokenizer.json'].padding!==null)throw Error('Clef tokenizer truncation or padding');
 const {Tokenizer}=require('@huggingface/tokenizers');
 tokenizer=new Tokenizer(files['tokenizer.json'],files['tokenizer_config.json']);
 return tokenizer;
}
// Exact public encoder sequence for only the existing text-only singleton
// payload; never a generic model/prompt proxy. Stop before native inference
// when the full input exceeds even the conservative public context ceiling.
function longInputTokens(body){
 try{
  if(body?.model!=='clef-flash'||Object.keys(body).length!==3||Object.keys(body.state||{}).join(',')!=='page0'||typeof body.state.page0!=='string'||Object.keys(body.questions||{}).join(',')!=='c0,c1'||Buffer.byteLength(JSON.stringify(body),'utf8')>LONG_BYTES)return null;
  const parts=['<|im_start|>system\n'+SYSTEM_PROMPT+'<|im_end|>\n<|im_start|>user\nSTATE:\n',render(body.state),'\n\nSCHEMA FIELDS:\n'];
  for(const [i,[id,q]] of Object.entries(body.questions).entries()){
   if(q?.type!=='noul'||typeof q.instructions!=='string'||Object.keys(q).length!==2)return null;
   parts.push('\nFIELD '+(i+1)+'\nID: '+id+'\nTYPE: noul\nINSTRUCTION: ',q.instructions,'\nALLOWED OPTIONS:\n');
   OPTIONS.forEach(([oid,description],k)=>parts.push('OPTION '+(k+1)+': ',render({option_id:oid,description}),'\n'));
   parts.push('END FIELD\n');
  }
  parts.push('\n<|im_end|>\n<|im_start|>assistant\n<think>\n\n</think>\n\nJOINT SCHEMA DECISIONS:');
  const t=loadTokenizer();let total=0;
  for(const part of parts){total+=t.encode(part,{add_special_tokens:false}).ids.length;if(total>LONG_TOKENS)return null;}
  return Number.isSafeInteger(total)&&total>0?total:null;
 }catch{return null;}
}
module.exports={RELEASE,SHORT_BYTES,LONG_BYTES,LONG_TOKENS,ASSETS,directory,verified,longInputTokens};
