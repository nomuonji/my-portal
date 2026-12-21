'use strict';
const {createHash}=require('node:crypto');
const LOCAL_MAX=16384;
const FIXED_UPPER_BOUND=1179;
const digest=x=>createHash('sha256').update(x,'utf8').digest('hex');
// Official local tokenizer at 22b75507981345858dd152fbd9a6f8c0c4068b0a:
// NFC → lossless ByteLevel without added prefix → merges (256 byte alphabet
// verified). Each NFC byte contributes at most one pre-merge token. 1179
// includes the fixed encoder wrapper, questions, options and special markers.
// This is NOT proof of Workers AI's hosted tokenizer or state processing.
const QUESTIONS_SHA='0fb8b7ab002dcf03a59180e7bbe21dd55ca985194326f97215828067d87660e6';
function localInputTokensUpperBound(payload){
 if(!payload||Object.keys(payload).length!==3||!payload.state||Object.keys(payload.state).length!==1||typeof payload.state.article!=='string'||payload.model!=='clef-flash'||
    digest(JSON.stringify(payload.questions))!==QUESTIONS_SHA)return null;
 const count=Buffer.byteLength(JSON.stringify(payload.state).normalize('NFC'),'utf8')+FIXED_UPPER_BOUND;
 return count<=LOCAL_MAX?count:null;
}
module.exports={localInputTokensUpperBound,LOCAL_MAX};
