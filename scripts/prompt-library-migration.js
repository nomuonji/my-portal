'use strict';
const {useTurso}=require('../functions/documentDb');
const store=require('../functions/promptStore');
if(process.env.CONTEXT!=='production')throw new Error('Production only');
// The known production Turso backend does not require Firebase initialization.
// For Firestore deployments, the authenticated API/MCP migration remains available.
if(!useTurso()) {console.log('[prompts] Non-Turso backend; migrate through authenticated API');}
else store.migrate({confirm:true}).then(r=>console.log('[prompts] migration:',JSON.stringify(r))).catch(e=>{console.error('[prompts] migration failed:',e.message);process.exitCode=1;});
