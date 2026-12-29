import { cert, getApp, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import * as worldMarketReleaseImport from "../../functions/worldMarketRelease.js";
import * as structuralProjectReleaseImport from "../../functions/structuralProjectRelease.js";
const structuralProjectRelease:any=(structuralProjectReleaseImport as any).default??structuralProjectReleaseImport;
import * as worldMarketLiveSmokeImport from "../../functions/worldMarketLiveSmoke.js";
const worldMarketRelease: any = (worldMarketReleaseImport as any).default ?? worldMarketReleaseImport;
const worldMarketLiveSmoke: any = (worldMarketLiveSmokeImport as any).default ?? worldMarketLiveSmokeImport;
import * as selfModelImport from "../../functions/selfModelStore.js";
import * as selfModelReleaseImport from "../../functions/selfModelRelease.js";
import * as selfModelEmbeddingReleaseImport from "../../functions/selfModelEmbeddingRelease.js";
import * as knowledgeVectorReleaseImport from "../../functions/knowledgeVectorRelease.js";
import * as knowledgeVectorStoreImport from "../../functions/knowledgeVectorStore.js";
const knowledgeVectorRelease:any=(knowledgeVectorReleaseImport as any).default??knowledgeVectorReleaseImport;
const knowledgeVectorStore:any=(knowledgeVectorStoreImport as any).default??knowledgeVectorStoreImport;
import * as creativeStyleReleaseImport from "../../functions/creativeStyleBenchmarkRelease.js";
import * as creativeStyleReferencesImport from "../../functions/creativeStyleReferenceStore.js";
const creativeStyleReferences:any=(creativeStyleReferencesImport as any).default??creativeStyleReferencesImport;
const creativeStyleRelease:any=(creativeStyleReleaseImport as any).default??creativeStyleReleaseImport;
import * as selfModelCloudImport from "../../functions/selfModelCloudEmbedding.js";
const selfModelCloud:any = (selfModelCloudImport as any).default ?? selfModelCloudImport;
const selfModelEmbeddingRelease: any = (selfModelEmbeddingReleaseImport as any).default ?? selfModelEmbeddingReleaseImport;
const selfModelRelease: any = (selfModelReleaseImport as any).default ?? selfModelReleaseImport;
const selfModel: any = (selfModelImport as any).default ?? selfModelImport;
import { initializeFirestore } from "firebase-admin/firestore";
import * as consumerModelStoreImport from "../../functions/consumerModelStore.js";
import * as consumerModelAxesImport from "../../functions/consumerModelAxes.js";
import * as consumerModelDraftsImport from "../../functions/consumerModelResearchDrafts.js";
import * as storeImport from "../../functions/agentIdeasStoreAgentDb.js";
import * as documentDbImport from "../../functions/documentDb.js";
import * as contextStoreImport from "../../functions/contextStore.js";
import * as worldMapImport from "../../functions/worldMap.js";
import * as chatContextImport from "../../functions/chatContextRegistry.js";
import * as skillRelationPoliciesImport from "../../functions/chatSkillRelationsStore.js";
import * as improvementToolsImport from "../../functions/improvementToolSchemas.js";
import * as contextRegistryImport from "../../functions/contextRegistry.js";
import * as explorationCandidateImport from "../../functions/explorationCandidateStore.js";
import * as explorationCenterImport from "../../functions/explorationCenter.js";
import * as persistentTaskCenterImport from "../../functions/persistentTaskCenter.js";
const persistentTaskCenter: any = (persistentTaskCenterImport as any).default ?? persistentTaskCenterImport;
const explorationCenter: any = (explorationCenterImport as any).default ?? explorationCenterImport;
import * as learningInboxImport from "../../functions/learningInboxStore.js";
import * as agentMemoryImport from "../../functions/agentMemoryStore.js";
import * as metaStoreImport from "../../functions/metaStrategyStore.js";
import * as roomGlobalImport from "../../functions/roomGlobalView.js";
import * as personalFeedImport from "../../functions/personalFeedStore.js";
import * as discoverReaderImport from "../../functions/discoverReaderStore.js";
import * as personalTasteImport from "../../functions/personalTasteStore.js";
import * as personalTasteExternalImport from "../../functions/personalTasteExternalStore.js";
import * as anilistImport from "../../functions/anilistIntegration.js";
import * as mediaConnectionsImport from "../../functions/mediaAccountConnections.js";
import * as routineStoreImport from "../../functions/routineJobStore.js";
import * as jobOpportunityStoreImport from "../../functions/jobOpportunityStore.js";
import * as explorationBaseStoreImport from "../../functions/explorationBaseStore.js";
import * as agentIntelligenceRegistryImport from "../../functions/agentIntelligenceRegistry.js";
import * as skillPackImport from "../../functions/skillPackRegistry.js";
import * as submarineStoreImport from "../../functions/submarineStore.js";
import * as submarineFleetImport from "../../functions/submarineFleet.js";
import * as submarineExecutionImport from "../../functions/submarineExecutionStore.js";

const consumerModels: any = (consumerModelStoreImport as any).default ?? consumerModelStoreImport;
const store: any = (storeImport as any).default ?? storeImport;
const contextStore: any = (contextStoreImport as any).default ?? contextStoreImport;
const worldMap: any = (worldMapImport as any).default ?? worldMapImport;
const chatContext: any = (chatContextImport as any).default ?? chatContextImport;
const skillRelationPolicies: any = (skillRelationPoliciesImport as any).default ?? skillRelationPoliciesImport;
const improvementTools: any = (improvementToolsImport as any).default ?? improvementToolsImport;
const explorationCandidate: any = (explorationCandidateImport as any).default ?? explorationCandidateImport;
const contextRegistry: any = (contextRegistryImport as any).default ?? contextRegistryImport;
const learningInbox: any = (learningInboxImport as any).default ?? learningInboxImport;
const agentMemory: any = (agentMemoryImport as any).default ?? agentMemoryImport;
const metaStore: any = (metaStoreImport as any).default ?? metaStoreImport;
const roomGlobal: any = (roomGlobalImport as any).default ?? roomGlobalImport;
const personalFeed: any = (personalFeedImport as any).default ?? personalFeedImport;
const discoverReader: any = (discoverReaderImport as any).default ?? discoverReaderImport;
const personalTaste: any = (personalTasteImport as any).default ?? personalTasteImport;
const externalTaste: any = (personalTasteExternalImport as any).default ?? personalTasteExternalImport;
const anilist: any = (anilistImport as any).default ?? anilistImport;
const mediaConnections: any = (mediaConnectionsImport as any).default ?? mediaConnectionsImport;
const routineStore: any = (routineStoreImport as any).default ?? routineStoreImport;
const jobOpportunityStore: any = (jobOpportunityStoreImport as any).default ?? jobOpportunityStoreImport;
const explorationBaseStore: any = (explorationBaseStoreImport as any).default ?? explorationBaseStoreImport;
const agentIntelligenceRegistry: any = (agentIntelligenceRegistryImport as any).default ?? agentIntelligenceRegistryImport;
const skillPackRegistry: any = (skillPackImport as any).default ?? skillPackImport;
const submarineStore: any = (submarineStoreImport as any).default ?? submarineStoreImport;
const submarineFleet: any = (submarineFleetImport as any).default ?? submarineFleetImport;
const submarineExecution: any = (submarineExecutionImport as any).default ?? submarineExecutionImport;
const documentDb: any = (documentDbImport as any).default ?? documentDbImport;
const AGENT_DATABASE_ID = "(default)";

function env(name: string): string | undefined {
  try {
    const value = (globalThis as any).Netlify?.env?.get(name);
    return value ? String(value) : undefined;
  } catch {
    return undefined;
  }
}

function json(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function ensureFirebaseAdmin() {
  let app;
  if (getApps().length) {
    app = getApp();
  } else {
    const raw = env("FIREBASE_SERVICE_ACCOUNT_JSON");
    if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not configured on Netlify");
    let serviceAccount: any;
    try {
      serviceAccount = JSON.parse(raw);
    } catch {
      throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON");
    }
    app = initializeApp({
      credential: cert(serviceAccount),
      projectId: serviceAccount.project_id || "my-portal-d05fd",
    });
  }

  // Bind the existing default database to the exact Admin app and prefer REST
  // transport in the serverless runtime.
  initializeFirestore(app, { preferRest: true });
  return app;
}

async function requireFirebaseUser(request: Request) {
  const app = ensureFirebaseAdmin();
  const bearer = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!bearer) throw new Error("UNAUTHORIZED");
  try {
    return await getAuth(app).verifyIdToken(bearer);
  } catch {
    throw new Error("UNAUTHORIZED");
  }
}

function serialize(value: any): any {
  if (value === null || value === undefined) return value;
  if (typeof value?.toDate === "function") return value.toDate().toISOString();
  if (Array.isArray(value)) return value.map(serialize);
  if (typeof value === "object") {
    const result: Record<string, any> = {};
    for (const [key, item] of Object.entries(value)) result[key] = serialize(item);
    return result;
  }
  return value;
}

async function listCollection(name: string, limitValue: number) {
  const database = documentDb.getDocumentDb(AGENT_DATABASE_ID);
  const snapshot = await database.collection(name).limit(limitValue).get();
  return snapshot.docs
    .map((doc) => serialize({ id: doc.id, ...doc.data() }))
    .sort((a, b) => {
      const left = Date.parse(a.updatedAt || a.createdAt || a.startedAt || "") || 0;
      const right = Date.parse(b.updatedAt || b.createdAt || b.startedAt || "") || 0;
      return right - left;
    });
}

async function parseBody(request: Request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

export default async (request: Request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204 });

  try {
    const url = new URL(request.url);
    // The clipper credential grants POST submission only, never access to the
    // general authenticated API or the receipt/administration operations.
    if (url.pathname === "/api/agent-ideas/learning-inbox") {
      if(request.method!=="POST") return json({error:"Method not allowed"},405);
      ensureFirebaseAdmin();
      return json(await learningInbox.submitRequest(request));
    }
    // Fixed read-only release check; no model content or caller-selected references.
    if (url.pathname === "/api/agent-ideas/world-market/release-verify") {
      if(request.method!=="POST")return json({error:"Method not allowed"},405);
      const proof=await parseBody(request);
      if(!worldMarketRelease.verifyProof(proof,env))return json({error:"WORLD_MARKET_RELEASE_FORBIDDEN"},403);
      try {
        ensureFirebaseAdmin();
        return json(await worldMarketLiveSmoke.verifyLive());
      } catch {
        return json({error:"WORLD_MARKET_RELEASE_UNVERIFIED"},500);
      }
    }
    // Fixed reference cutover, gated by the approved Work Item and existing release proof.
    // This endpoint never deletes Project originals or accepts caller-selected data.
    if(url.pathname==="/api/agent-ideas/structure/release-retire-references"){
      if(request.method!=="POST")return json({error:"Method not allowed"},405);
      const proof=await parseBody(request);
      if(!structuralProjectRelease.verifyProof(proof,env))return json({error:"STRUCTURAL_RELEASE_FORBIDDEN"},403);
      try{
        ensureFirebaseAdmin();
        return json(await structuralProjectRelease.retireApprovedReferences());
      }catch(e){
        const code=e instanceof Error&&/^STRUCTURAL_RELEASE_[A-Z_]+$/.test(e.message)?e.message:"STRUCTURAL_RELEASE_UNAVAILABLE";
        return json({error:code},503);
      }
    }
    // Release-only migration of the fixed legacy owner source. No model values or arbitrary writes.
    if (url.pathname === "/api/agent-ideas/self-model/release-initialize") {
      if(request.method !== "POST")return json({error:"Method not allowed"},405);
      const proof=await parseBody(request);
      if(!selfModelRelease.verifyProof(proof,env))return json({error:"SELF_MODEL_RELEASE_FORBIDDEN"},403);
      try {
        const uid=await selfModel.owner(getAuth(ensureFirebaseAdmin()));
        return json(await selfModel.initializeVerified(uid));
      } catch(e) {
        const code=e instanceof Error&&/^[A-Za-z0-9_/-]{1,80}$/.test(e.message)?e.message:"SELF_MODEL_RELEASE_UNAVAILABLE";
        const stage=typeof (e as any)?.stage==="string"?(e as any).stage:"owner-resolution";
        return json({error:code,stage},Number((e as any)?.status)||500);
      }
    }
    // Derived style-neighbor index; no raw texts or individual predictions in responses.
    if(url.pathname.startsWith("/api/agent-ideas/self-model/embedding-sync/style-reference-")){
      if(request.method!=="POST")return json({error:"Method not allowed"},405);
      const action=url.pathname.split("/").pop()||"";
      if(Number(request.headers.get("content-length")||0)>creativeStyleRelease.GRAPH_LIMIT)return json({error:"STYLE_REFERENCE_CAPACITY"},413);
      const raw=await request.text();
      if(!creativeStyleRelease.verifyGraphProof(env,action,raw,request.headers.get("x-style-graph-time"),request.headers.get("x-style-graph-signature")))return json({error:"STYLE_REFERENCE_FORBIDDEN"},403);
      try{
        const uid=await selfModel.owner(getAuth(ensureFirebaseAdmin()));
        const result=action==="style-reference-status"?await creativeStyleReferences.status(uid):await creativeStyleReferences.publish(uid,JSON.parse(raw));
        return json(result);
      }catch(e){return json({error:e instanceof Error&&/^STYLE_REFERENCE_[A-Z_]+$/.test(e.message)?e.message:"STYLE_REFERENCE_UNAVAILABLE"},Number((e as any)?.status)||503);}
    }
    // Fixed owner-authorized benchmark corpus; no generic export or chosen source.
    if(url.pathname==="/api/agent-ideas/self-model/embedding-sync/style-benchmark-input"){
      if(request.method!=="POST")return json({error:"Method not allowed"},405);
      if(Number(request.headers.get("content-length")||0)>2)return json({error:"CREATIVE_BENCHMARK_FORBIDDEN"},403);
      const raw=await request.text();
      if(!creativeStyleRelease.verifyProof(env,raw,request.headers.get("x-style-time"),request.headers.get("x-style-signature")))return json({error:"CREATIVE_BENCHMARK_FORBIDDEN"},403);
      try{
        await selfModel.owner(getAuth(ensureFirebaseAdmin()));
        const data=await explorationBaseStore.ratedCreativeBenchmarkCorpus();
        const body=JSON.stringify(data);
        if(new TextEncoder().encode(body).length>1000000)return json({error:"CREATIVE_BENCHMARK_CAPACITY"},413);
        return new Response(body,{status:200,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}});
      }catch(e){return json({error:"CREATIVE_BENCHMARK_UNAVAILABLE"},503);}
    }
    // Owner-only derived knowledge index. No arbitrary collection, source or owner selection.
    if(url.pathname.startsWith("/api/agent-ideas/self-model/embedding-sync/knowledge-")){
      if(request.method!=="POST")return json({error:"Method not allowed"},405);
      const action=url.pathname.split("/").pop()||"";
      if(Number(request.headers.get("content-length")||0)>knowledgeVectorRelease.LIMIT)return json({error:"KNOWLEDGE_VECTOR_CAPACITY"},413);
      const raw=await request.text();
      if(!knowledgeVectorRelease.verifyProof(env,action,raw,request.headers.get("x-knowledge-time"),request.headers.get("x-knowledge-signature")))return json({error:"KNOWLEDGE_VECTOR_FORBIDDEN"},403);
      try{
        const uid=await selfModel.owner(getAuth(ensureFirebaseAdmin())),body=JSON.parse(raw);
        if(action==="knowledge-status")return json(await knowledgeVectorStore.status(uid));
        const methods:Record<string,string>={"knowledge-prepare":"prepare","knowledge-prior":"prior","knowledge-batch":"batch","knowledge-finalize":"finalize"};
        const value=await knowledgeVectorStore[methods[action]](uid,body);
        const response=JSON.stringify(value);
        if(new TextEncoder().encode(response).length>selfModelEmbeddingRelease.LIMIT)return json({error:"KNOWLEDGE_VECTOR_CAPACITY"},413);
        return new Response(response,{status:200,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}});
      }catch(e){
        const code=e instanceof Error&&/^KNOWLEDGE_VECTOR_[A-Z_]+$/.test(e.message)?e.message:"KNOWLEDGE_VECTOR_UNAVAILABLE";
        return json({error:code},Number((e as any)?.status)||503);
      }
    }
    // Dedicated, narrowly scoped owner-authorized embedding transfer; no caller-selected owner.
    if (url.pathname.startsWith("/api/agent-ideas/self-model/embedding-sync/")) {
      if(request.method!=="POST")return json({error:"Method not allowed"},405);
      const action=url.pathname.split("/").pop()||"";
      const declared=Number(request.headers.get("content-length")||0);
      if(declared>selfModelEmbeddingRelease.LIMIT)return json({error:"SELF_MODEL_EMBEDDING_TRANSFER_CAPACITY"},413);
      const raw=await request.text();
      if(!selfModelEmbeddingRelease.verifyProof(env,action,raw,request.headers.get("x-worldview-timestamp"),request.headers.get("x-worldview-signature")))return json({error:"SELF_MODEL_EMBEDDING_FORBIDDEN"},403);
      if(!["begin","batch","finalize"].includes(action)&&raw!=="{}")return json({error:"SELF_MODEL_INVALID"},400);
      try {
        if(action==="status")return json({schemaVersion:3,available:true,model:'google/embeddinggemma-2'});
        const uid=await selfModel.owner(getAuth(ensureFirebaseAdmin()));
        if(action==="input"){
          const input=await selfModel.embeddingInput(uid);
          const body=JSON.stringify(input);
          if(new TextEncoder().encode(body).length>selfModelEmbeddingRelease.LIMIT)return json({error:"SELF_MODEL_EMBEDDING_TRANSFER_CAPACITY"},413);
          return new Response(body,{status:200,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"}});
        }
        if(action==="begin")return json(await selfModel.beginEmbeddingUpload(uid,JSON.parse(raw)));
        if(action==="batch")return json(await selfModel.uploadEmbeddingBatch(uid,JSON.parse(raw)));
        if(action==="finalize")return json(await selfModel.finalizeEmbeddingUpload(uid,JSON.parse(raw)));
        if(action==="verify"){
          const result=await selfModel.getEmbeddingIndex(uid);
          if(result.status!=="ready")return json({status:result.status,sourceRevision:result.sourceRevision});
          return json({status:"ready",sourceRevision:result.index.sourceRevision,count:result.index.rows.length,recordCount:result.recordCount,dimension:result.index.embedding.dimension});
        }
      } catch(e) {
        const known=new Set(["SELF_MODEL_NOT_INITIALIZED","SELF_MODEL_EMBEDDING_CAPACITY","SELF_MODEL_EMBEDDING_SOURCE_COUNT","SELF_MODEL_EMBEDDING_SHARDS","SELF_MODEL_EMBEDDING_UPLOAD_MISSING","SELF_MODEL_EMBEDDING_UPLOAD_INCOMPLETE","SELF_MODEL_REVISION_CONFLICT","SELF_MODEL_EMBEDDING_INVALID","SELF_MODEL_FORBIDDEN","SELF_MODEL_CAPACITY"]);
        const code=e instanceof Error&&known.has(e.message)?e.message:"SELF_MODEL_EMBEDDING_UNAVAILABLE";
        return json({error:code},Number((e as any)?.status)||500);
      }
      return json({error:"SELF_MODEL_INVALID"},400);
    }
    const user = await requireFirebaseUser(request);
    if (url.pathname === "/api/agent-ideas/learning-source-key") {
      if (request.method !== "POST") return json({error:"Method not allowed"},405);
      await selfModel.webOwner(getAuth(ensureFirebaseAdmin()), user);
      const body=await parseBody(request);
      if(body.confirm!==true) return json({error:"Confirmation required"},400);
      return new Response(JSON.stringify(await learningInbox.rotateKey()), {status:200,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
    }
    if (url.pathname === "/api/agent-ideas/self-model") {
      try {
        const uid = await selfModel.webOwner(getAuth(ensureFirebaseAdmin()), user);
        if (request.method === "GET") {
          const action = url.searchParams.get("action");
          if (action === "history") return json(await selfModel.history(uid,{before:url.searchParams.has("before")?Number(url.searchParams.get("before")):undefined}));
          if (action === "plan") return json(await selfModel.plan(uid));
          if (action === "export") return json(await selfModel.exportModel(uid));
          if (action === "vector") return json(await selfModel.vector(uid));
          if (action === "embedding") return json(await selfModel.getEmbeddingIndex(uid));
          return json(await selfModel.get(uid, {kind:url.searchParams.get("kind")||undefined,cursor:url.searchParams.get("cursor")||undefined,limit:url.searchParams.get("limit")||undefined}));
        }
        if (request.method === "POST") {
          const body:any = await parseBody(request);
          if (body.action === "embedding_search") return json(await selfModelCloud.search(uid,body));
          if (body.action === "initialize" && body.confirm === true) return json(await selfModel.migrate(uid));
          if (body.action === "revise") return json(await selfModel.revise(uid,body));
          if (body.action === "observe") return json(await selfModel.observe(uid,body));
          if (body.action === "remove" && body.confirm === true) return json(await selfModel.removeRecords(uid,body));
          if (body.action === "erase") return json(await selfModel.erase(uid,body));
          if (body.action === "create_empty" && body.confirm === true) return json(await selfModel.createEmpty(uid,body));
          return json({error:"SELF_MODEL_INVALID_ACTION"},400);
        }
        return json({error:"Method not allowed"},405);
      } catch (error) {
        const code = error instanceof Error && /^SELF_MODEL_[A-Z_]+$/.test(error.message) ? error.message : "SELF_MODEL_UNAVAILABLE";
        return json({error:code}, Number((error as any)?.status)||403);
      }
    }

    if (request.method === "GET") {
      const resource = url.searchParams.get("resource") || "status";
      if (resource === "status") {
        return json({
          ok: true,
          user: { uid: user.uid },
          databaseId: store.DATABASE_ID,
          database: await store.healthCheck(),
          contextStore: await contextStore.healthCheck(),
        });
      }
      if (resource === "lastfm_connection") return json(await mediaConnections.lastfmConnection());
      if (resource === "lastfm_profile") return json(await mediaConnections.lastfmProfile({period:url.searchParams.get("period")||"overall"}));
      if (resource === "filmarks_trakt_migration") return json(await mediaConnections.filmarksImportReport());
      if (resource === "trakt_connection") return json(await mediaConnections.traktConnection());
      if (resource === "trakt_profile") return json(await mediaConnections.traktProfile({limit:Math.min(120,Number(url.searchParams.get("limit"))||80)}));
      if (resource === "anilist_connection") return json(await anilist.connection());
      if (resource === "anilist_profile") return json(await anilist.profile({type:url.searchParams.get("type")||"ALL",limit:20}));
      if (resource === "taste_external_sources") return json(await externalTaste.list({includeItems:url.searchParams.get("includeItems")==="true"}));
      if (resource === "taste_evidence") return json(await personalTaste.list({limit:Number(url.searchParams.get("limit"))||120,includeInactive:url.searchParams.get("includeInactive")==="true",domain:url.searchParams.get("domain")||undefined,evidenceKind:url.searchParams.get("evidenceKind")||undefined,direction:url.searchParams.get("direction")||undefined}));
      if (resource === "taste_profile") return json(await personalTaste.profile({domain:url.searchParams.get("domain")||undefined}));
      if (resource === "taste_evidence_history") return json(await personalTaste.history({id:url.searchParams.get("id")||"",limit:40}));
      if (resource === "discover_reader") return json(await discoverReader.list({
        sort: url.searchParams.get("sort") || "score",
        includeSkipped: url.searchParams.get("includeSkipped") === "true",
        limit: Math.min(Math.max(Number(url.searchParams.get("limit")) || 500, 1), 600),
      }));
      if (resource === "discover_queue") return json(await discoverReader.queue({
        sort: url.searchParams.get("sort") || "score",
        view: url.searchParams.get("view") || "unread",
        type: url.searchParams.get("type") || undefined,
        sourceId: url.searchParams.get("sourceId") || undefined,
        q: url.searchParams.get("q") || undefined,
        includeSkipped: url.searchParams.get("includeSkipped") === "true",
        pageSize: Number(url.searchParams.get("pageSize")) || 30,
      }));
      if (resource === "discover_items") return json(await discoverReader.itemsByIds({ ids: url.searchParams.get("ids") || "" }));
      if (resource === "discover_sources") return json(await discoverReader.sourcesList({ includeArchived: url.searchParams.get("includeArchived") === "true" }));
      if (resource === "discover_model") return json(await discoverReader.modelGet({ limit: 20 }));
      if (resource === "personal_feed") return json(await personalFeed.list({limit:Math.min(Math.max(Number(url.searchParams.get("limit"))||160,1),500),includeSkipped:url.searchParams.get("includeSkipped")==="true"}));
      if (resource === "personal_feed_rejected") return json(await personalFeed.rejected({limit:Math.min(Math.max(Number(url.searchParams.get("limit"))||20,1),40)}));
      if (resource === "job_opportunities") return json(await jobOpportunityStore.search({
        query: url.searchParams.get("q") || undefined,
        status: url.searchParams.get("status") || undefined,
        limit: Math.min(Math.max(Number(url.searchParams.get("limit")) || 100, 1), 100),
        scanLimit: 1000,
      }));
      if (resource === "exploration_awaiting_trials") return json(await explorationBaseStore.awaitingTrials({ limit: Number(url.searchParams.get("limit")) || 60 }));
      if (resource === "consumer_model_draft_observation") {
        await selfModel.webOwner(getAuth(ensureFirebaseAdmin()),user);
        const drafts: any = (consumerModelDraftsImport as any).default ?? consumerModelDraftsImport;
        return json(await drafts.loadObservationSource(contextRegistry,{id:url.searchParams.get("id")||"",indexId:url.searchParams.get("indexId")||""}));
      }
      if (resource === "consumer_model_drafts" || resource === "consumer_model_draft") {
        await selfModel.webOwner(getAuth(ensureFirebaseAdmin()),user);
        const drafts: any = (consumerModelDraftsImport as any).default ?? consumerModelDraftsImport;
        if(resource === "consumer_model_draft") return json(await drafts.loadDraft(contextRegistry,{id:url.searchParams.get("id")||"",indexId:url.searchParams.get("indexId")||""}));
        const axes: any = (consumerModelAxesImport as any).default ?? consumerModelAxesImport;
        const result = await consumerModels.list({limit:200});
        return json(await drafts.loadComparison(contextRegistry,result.items.filter((m:any)=>axes.roleOf(m.id)==="market").map((m:any)=>({id:m.id,version:m.version}))));
      }
      if (resource === "consumer_models") {
        const result = await consumerModels.list({limit:200});
        if(url.searchParams.get("view")==="axes"){
          const axes: any = (consumerModelAxesImport as any).default ?? consumerModelAxesImport;
          return json({...result,...axes.projectAxes(result.items)});
        }
        return json(result);
      }
      if (resource === "consumer_model") return json(await consumerModels.get({id:url.searchParams.get("id")||"",version:url.searchParams.get("version")||undefined}));
      if (resource === "dojo_dependency_audit") return json(await agentIntelligenceRegistry.dependencyAudit({}));
      if (resource === "dojo_cross_learning") return json(await agentIntelligenceRegistry.crossDojoLearning({
        targetBaseId: url.searchParams.get("id") || "",
        limit: Math.min(Math.max(Number(url.searchParams.get("limit")) || 5, 1), 10),
      }));
      if (resource === "exploration_skill_graph") return json(await explorationBaseStore.graphGet({baseId:url.searchParams.get("id")||"",view:url.searchParams.get("view")==="full"?"full":"summary"}));
    if (resource === "exploration_bases") return json(await explorationBaseStore.list({ status: url.searchParams.get("status") || undefined }));
      if (resource === "exploration_base") return json(await explorationBaseStore.get({
        id: url.searchParams.get("id") || "",
        view: "full",
        eventLimit: Math.min(Math.max(Number(url.searchParams.get("eventLimit")) || 40, 1), 300),
      }));
      if (resource === "persistent_tasks" || resource === "persistent_task") {
        await selfModel.webOwner(getAuth(ensureFirebaseAdmin()),user);
        return json(resource === "persistent_tasks" ? await persistentTaskCenter.list() : await persistentTaskCenter.get({taskId:url.searchParams.get("taskId")||""}));
      }
      if (resource === "exploration_center") {
        await selfModel.webOwner(getAuth(ensureFirebaseAdmin()),user);
        return json(await explorationCenter.list());
      }
      if (resource === "submarines") {
        await submarineFleet.ensureFleet(submarineStore, { actor: "My Portal UI" }).catch((error: any) => console.error("fleet ensure failed", String(error?.message || error)));
        return json(await submarineStore.list({ status: url.searchParams.get("status") || undefined }));
      }
      if (resource === "submarine") return json(await submarineStore.get({ id: url.searchParams.get("id") || "", view: "full" }));
      if (resource === "submarine_variant") return json(await submarineExecution.get({versionId:url.searchParams.get("id")||""}));
      if (resource === "submarine_variants") return json(await submarineExecution.list({submarineId:url.searchParams.get("id")||""}));
      if (resource === "submarine_executions") return json(await submarineExecution.runs({submarineId:url.searchParams.get("id")||"",limit:Number(url.searchParams.get("limit"))||30}));
      if (resource === "submarine_haul") return json(await submarineStore.haulList({ status: url.searchParams.get("status") || undefined, submarineId: url.searchParams.get("sub") || undefined, cursor: url.searchParams.get("cursor") || undefined, limit: Number(url.searchParams.get("limit")) || 15 }));
      if (resource === "room_global") return json(await roomGlobal.load());
      if (resource === "todo_board") return json(await metaStore.board());
      if (resource === "meta_proposals") return json(await metaStore.list({limit: Math.min(Math.max(Number(url.searchParams.get("limit")) || 150, 1), 200), status: url.searchParams.get("status") || undefined}));
      if (resource === "meta_proposal") return json(await metaStore.get({ id: url.searchParams.get("id") || "" }));
      if (resource === "ideas") {
        return json(await store.ideaSearch({ limit: 500, scanLimit: 2000 }));
      }
      if (resource === "categories") {
        return json(await store.categoryList({ limit: 300 }));
      }
      if (resource === "generation_work") {
        return json(await store.generationWork({ includeSatisfied: true }));
      }
      if (resource === "runs") {
        return json({ items: await listCollection(store.COLLECTIONS.runs, 150), databaseId: store.DATABASE_ID });
      }
      if (resource === "chat_skills") return json(await chatContext.listSkills({ includeArchived: url.searchParams.get("includeArchived") === "true" }));
      if (resource === "chat_skill") return json(await chatContext.getSkill({ id:url.searchParams.get("id")||"", referencePaths:url.searchParams.getAll("referencePath"),referencesOnly:url.searchParams.get("referencesOnly")==="true" }));
      if (resource === "chat_skill_versions") return json(await chatContext.skillVersions({ id:url.searchParams.get("id")||"" }));
      if (resource === "chat_skill_relation_policy") return json(await skillRelationPolicies.get({id:url.searchParams.get("id")||""}));
      if (resource === "improvement_catalog") return json(await improvementTools.handlers.improvement_catalog({projectId:url.searchParams.get("projectId")||undefined}));
      if (resource === "improvement_cross_graph") return json(await improvementTools.handlers.improvement_cross_graph_get({contextId:url.searchParams.get("id")||undefined}));
      if (resource === "improvement_research_inventory") return json(await improvementTools.handlers.improvement_research_inventory({contextId:url.searchParams.get("id")||undefined,problemId:url.searchParams.get("problemId")||undefined,baseId:url.searchParams.get("baseId")||undefined,kind:url.searchParams.get("kind")||undefined,beforeId:url.searchParams.get("beforeId")||undefined}));
      if (resource === "improvement_plan") return json(await improvementTools.handlers.improvement_plan({contextId:url.searchParams.get("id")||""}));
      if (resource === "improvement_resume") return json(await improvementTools.handlers.improvement_resume({contextId:url.searchParams.get("id")||""}));
      if (resource === "improvement_hypotheses") return json(await improvementTools.handlers.improvement_hypothesis_list({contextId:url.searchParams.get("id")||"",problemId:url.searchParams.get("problemId")||undefined,beforeSequence:url.searchParams.has("beforeSequence")?Number(url.searchParams.get("beforeSequence")):undefined}));
      if (resource === "improvement_links") return json(await improvementTools.handlers.improvement_links_get({contextId:url.searchParams.get("id")||"",problemId:url.searchParams.get("problemId")||""}));
      if (resource === "improvement_legacy_preview") return json(await improvementTools.handlers.improvement_legacy_preview({contextId:url.searchParams.get("id")||""}));
      if (resource === "improvement_history") return json(await improvementTools.handlers.improvement_history_list({contextId:url.searchParams.get("id")||"",beforeSequence:url.searchParams.has("beforeSequence")?Number(url.searchParams.get("beforeSequence")):undefined}));
      if (resource === "improvement") return json(await improvementTools.handlers.improvement_get({contextId:url.searchParams.get("id")||""}));
      if (resource === "improvement_attempts") return json(await improvementTools.handlers.improvement_attempt_list({contextId:url.searchParams.get("id")||"",problemId:url.searchParams.get("problemId")||undefined,sectionProblemId:url.searchParams.get("sectionProblemId")||undefined,beforeSequence:url.searchParams.has("beforeSequence")?Number(url.searchParams.get("beforeSequence")):undefined}));
      if (resource === "contexts") return json(await contextRegistry.list({projectId:url.searchParams.get("projectId")||undefined,domain:url.searchParams.get("domain")||undefined,includeArchived:url.searchParams.get("includeArchived")==="true"}));
      if (resource === "exploration_candidate_feedback") {
        await selfModel.webOwner(getAuth(ensureFirebaseAdmin()),user);
        return json(await explorationCandidate.feedbackList({contextId:url.searchParams.get("contextId")||"",candidateId:url.searchParams.get("candidateId")||"",limit:Number(url.searchParams.get("limit"))||20,cursor:url.searchParams.get("cursor")||undefined}));
      }
      if (resource === "exploration_candidate_identity") {
        await selfModel.webOwner(getAuth(ensureFirebaseAdmin()),user);
        return json(await explorationCandidate.identityGet({identityId:url.searchParams.get("identityId")||"",limit:Number(url.searchParams.get("limit"))||20,cursor:url.searchParams.get("cursor")||undefined}));
      }
      if (resource === "exploration_center_runs") {
        await selfModel.webOwner(getAuth(ensureFirebaseAdmin()),user);
        return json(await explorationCandidate.runList({contextId:url.searchParams.get("contextId")||"",limit:Number(url.searchParams.get("limit"))||20,cursor:url.searchParams.get("cursor")||undefined}));
      }
      if (resource === "exploration_candidates" || resource === "exploration_candidate" || resource === "exploration_conditions") {
        await selfModel.webOwner(getAuth(ensureFirebaseAdmin()),user);
        const args={contextId:url.searchParams.get("contextId")||"",candidateId:url.searchParams.get("candidateId")||undefined,sort:url.searchParams.get("sort")||undefined,query:url.searchParams.get("q")||undefined,includeControls:url.searchParams.get("includeControls")==="true",cursor:url.searchParams.get("cursor")||undefined,limit:Number(url.searchParams.get("limit"))||20};
        return json(await (resource==="exploration_candidates"?explorationCandidate.list:resource==="exploration_candidate"?explorationCandidate.get:explorationCandidate.conditionsGet)(args));
      }
      if (resource === "context") return json(await contextRegistry.get({id:url.searchParams.get("id")||"",includeEvents:url.searchParams.get("includeEvents")!=="false"}));
      if (resource === "learning_inbox") return json(await learningInbox.list({limit:30}));
      if (resource === "learning_materials") return json(await learningInbox.materials({limit:30,before:url.searchParams.get("before")||undefined}));
      if (resource === "learning_material") return json(await learningInbox.getMaterial({id:url.searchParams.get("id")||""}));
      if (resource === "agent_memories") return json(await agentMemory.list({limit:30,domain:url.searchParams.get("domain")||undefined,query:url.searchParams.get("q")||undefined,before:url.searchParams.get("before")||undefined,preview:url.searchParams.get("preview")==="true"}));
      if (resource === "agent_memory") return json(await agentMemory.get({id:url.searchParams.get("id")||""}));
      if (resource === "context_history") return json(await contextRegistry.listEvents({contextId:url.searchParams.get("id")||""}));
      if (resource === "intelligence") return json(await agentIntelligenceRegistry.getPack({id:url.searchParams.get("id")||""}));
      if (resource === "skill_packs") return json(await skillPackRegistry.list());
      if (resource === "skill_pack") return json(await skillPackRegistry.get({id:url.searchParams.get("id")||"",resolve:url.searchParams.get("resolve")==="true",intent:url.searchParams.get("intent")||undefined,consumerModelId:url.searchParams.get("consumerModelId")||undefined,consumerModelVersion:url.searchParams.get("consumerModelVersion")||undefined}));
      if (resource === "world_map") {
        const detail=url.searchParams.get("detail");
        if(detail==='structure'){await selfModel.webOwner(getAuth(ensureFirebaseAdmin()),user);return json(await worldMap.getStructure({includeEntities:true}));}
        return json(detail === "tree" ? await worldMap.getTree() : detail === "overview" ? await worldMap.getOverview({includeTree:true}) : await worldMap.get({includeLegacy:false}));
      }
      if (resource === "spaces") {
        // Additive, idempotent bootstraps. Loading the Thinking Workspace is
        // enough to make durable starter Spaces/Methods available.
        await Promise.all([
          contextStore.bootstrapIncomeSearchMigration(),
          contextStore.bootstrapYoutubeEssayMethod(),
        ]);
        return json(await contextStore.spaceSearch({ limit: 100, scanLimit: 300 }));
      }
      if (resource === "space_context") {
        const id = url.searchParams.get("id") || "";
        if (id === "youtube-content-methodology") await contextStore.bootstrapYoutubeEssayMethod();
        return json(await contextStore.spaceGetContext({ id, includeArtifacts: true, includeInferred: true }));
      }
      if (resource === "profile") {
        return json(await contextStore.profileGetContext({ includeInferred: true, limit: 200 }));
      }
      if (resource === "organizations") {
        return json(await contextStore.organizationList({ limit: 100 }));
      }
      if (resource === "routine_jobs") return json(await routineStore.list());
      if (resource === "routine_job_runs") return json(await routineStore.runs({jobId:url.searchParams.get("jobId") || undefined,limit:30,includeCoverage:false}));
      if (resource === "manager_jobs") {
        return json(await contextStore.managerJobSearch({ limit: 100, scanLimit: 500 }));
      }
      if (resource === "methods") {
        return json(await contextStore.methodSearch({ limit: 100, scanLimit: 300 }));
      }
      if (resource === "method_context") {
        return json(await contextStore.methodGetContext({
          id: url.searchParams.get("id") || "",
          versionLimit: 20,
          runLimit: 20,
        }));
      }
      if (resource === "manager_job_context") {
        return json(await contextStore.managerJobGetContext({
          id: url.searchParams.get("id") || "",
          historyLimit: Math.min(Math.max(Number(url.searchParams.get("historyLimit")) || 20, 1), 100),
        }));
      }
      if (resource === "manager_job_history") {
        return json(await contextStore.managerJobHistory({
          id: url.searchParams.get("id") || "",
          limit: Math.min(Math.max(Number(url.searchParams.get("limit")) || 30, 1), 200),
        }));
      }
      if (resource === "manager_run") {
        return json(await contextStore.managerRunGet({ id: url.searchParams.get("id") || "" }));
      }
      if (resource === "control_plane") {
        return json(await contextStore.controlPlaneOverview({
          limit: Math.min(Math.max(Number(url.searchParams.get("limit")) || 80, 10), 200),
          includeLinear: url.searchParams.get("includeLinear") !== "false",
        }));
      }
      if (resource === "agent_hq_governance") {
        return json(await contextStore.agentHqGovernanceView());
      }
      if (resource === "context") {
        const id = url.searchParams.get("id") || "";
        return json(await store.ideaGetContext({ id, includeArtifacts: true }));
      }
      return json({ error: "Unknown resource" }, 400);
    }

    if (request.method === "POST") {
      const body: any = await parseBody(request);
      const action = String(body.action || "");
      if (action === "exploration_candidate_feedback") {
        await selfModel.webOwner(getAuth(ensureFirebaseAdmin()),user);
        return json(await explorationCandidate.feedbackRecord({contextId:body.contextId,candidateIds:[body.candidateId],feedbackId:body.feedbackId,verdict:body.verdict,userWords:body.userWords,confirm:body.confirm},{source:'owner-ui'}));
      }
      if (action === "lastfm_configure") return json(await mediaConnections.lastfmConfigure({apiKey:body.apiKey}));
      if (action === "trakt_client_configure") return json(await mediaConnections.traktConfigure({clientId:body.clientId}));
      if (action === "filmarks_trakt_migration_run") return json(await mediaConnections.filmarksImportBatch({limit:body.limit}));
      if (action === "trakt_authorize_start") return json(await mediaConnections.traktStart());
      if (action === "trakt_authorize_finish") return json(await mediaConnections.traktFinish({code:body.code,state:body.state}));
      if (action === "anilist_client_configure") return json(await anilist.configure({clientId:body.clientId}));
      if (action === "anilist_authorize_url") return json(await anilist.authorizeUrl());
      if (action === "anilist_authorize_token") return json(await anilist.authorize({token:body.token}));
      if (action === "taste_external_import") return json(await externalTaste.importRecords({source:body.source,rows:body.rows}));
      if (action === "taste_evidence_upsert") return json(await personalTaste.upsert({id:body.id,record:body.record,expectedRevision:body.expectedRevision,changeReason:body.changeReason||"Manual user interface edit"}));
      if (action === "discover_feedback" && /^rss-/.test(String(body.id || ""))) {
        const updated = await discoverReader.feedback({ id: body.id, status: body.status, note: body.note, expectedRevision: body.expectedRevision });
        try {
          await personalTaste.fromDiscover({ itemId: updated.id, feedback: updated.feedback, title: updated.title, url: updated.url, note: body.note });
        } catch (error) {
          return json({ error: "Reaction was saved, but taste ledger sync failed; reload before retrying", detail: String((error as any)?.message || error) }, 503);
        }
        return json(updated);
      }
      if (action === "discover_opened") return json(await discoverReader.opened({ id: body.id }));
      if (action === "discover_mark_read") return json(await discoverReader.markRead({ ids: body.ids, read: body.read }));
      if (action === "discover_fetch_now") return json(await discoverReader.fetchDue({ sourceId: body.sourceId, force: body.force === true, budgetMs: 6000 }));
      if (action === "discover_source_test") return json(await discoverReader.sourceTest({ url: body.url }));
      if (action === "discover_source_upsert") return json(await discoverReader.sourceUpsert(body.source || {}));
      if (action === "personal_feed_feedback" || action === "discover_feedback") {
        const updated=await personalFeed.feedback({id:body.id,status:body.status,note:body.note,expectedRevision:body.expectedRevision});
        await discoverReader.signalForLegacy(updated).catch(() => null);
        // Keep the direct-user taste ledger aligned with Discover's explicit reaction.
        // Saved/seen/new are never positive signals; ledger entry becomes inactive.
        try{
          await personalTaste.fromDiscover({itemId:updated.id,feedback:updated.feedback,title:updated.title,url:updated.url,note:updated.feedbackNote});
        }catch(error){
          return json({error:"Discover feedback was saved, but taste ledger sync failed; reload before retrying",detail:String(error?.message||error)},503);
        }
        // A 好き confirms the Discover submarine's haul (mirrored to the 道場 that trains its gear); withdrawing it
        // takes it back. Before the submarine exists, the 道場 records it directly as before.
        const reaction={ref:"personal_feed:"+updated.id,label:String(updated.title||updated.id),url:String(updated.url||""),
          liked:updated.feedback==="loved",evidence:"本人が Discover で「好き」を付けた（"+String(updated.url||"")+"）",actor:"My Portal Discover"};
        const viaSub=await submarineStore.recordReaction({submarineId:"discover",...reaction}).catch((error:any)=>{console.error("discover submarine sync failed",String(error?.message||error));return null;});
        if(!viaSub||(viaSub.changed===false&&!viaSub.haulId)){
          await explorationBaseStore.recordUserReaction({baseId:"personal-discovery",...reaction})
            .catch((error:any)=>console.error("discover base sync failed",String(error?.message||error)));
        }
        return json(updated);
      }
      if (action === "submarine_variant_register") return json(await submarineExecution.register(body));
      if (action === "submarine_execution_preview") return json(await submarineExecution.preview(body));
      if (action === "submarine_execution_prepare") return json(await submarineExecution.prepare(body));
      if (action === "submarine_execution_record") return json(await submarineExecution.record(body));
      if (action === "submarine_variant_import") return json(await submarineExecution.importPool(body));
      if (action === "submarine_execute") return json(await submarineExecution.execute(body));
      if (action === "submarine_execution_harvest") return json(await submarineExecution.harvest(body));
      if (action === "submarine_haul_feedback") {
        // The signed-in owner evaluating in the UI is the user's own feedback.
        const day = new Date().toISOString().slice(0, 10);
        return json(await submarineStore.haulFeedback({
          submarineId: body.submarineId, haulId: body.haulId, action: String(body.feedbackAction || "").trim() || undefined,
          comment: String(body.comment || "").trim().slice(0, 1000),
          userAuthorized: true, authorizationNote: "My Portal の潜水艦画面で本人が評価（" + day + "）", actor: "My Portal UI", light: body.light === true,
        }));
      }
      if (action === "submarine_haul_decide") {
        // The signed-in user deciding in the UI is the owner's own decision, so it is applied directly.
        const decision = body.decision === "confirmed" ? "confirmed" : body.decision === "declined" ? "declined" : "";
        if (!decision) return json({ error: "decision must be confirmed or declined" }, 400);
        const day = new Date().toISOString().slice(0, 10);
        const note = String(body.note || "").trim().slice(0, 500);
        return json(await submarineStore.haulDecide({
          submarineId: body.submarineId, haulId: body.haulId, decision, note,
          userAuthorized: true, authorizationNote: "My Portal の潜水艦画面で本人が判断（" + day + "）" + (note ? "：" + note : ""), actor: "My Portal UI",
        }));
      }
      if (action === "exploration_trial_rate") {
        // A single click and a staged batch share the same underlying per-base transaction.
        // Each submitted choice is the signed-in owner's explicit rating; unselected rows are not sent.
        const inputs = Array.isArray(body.ratings) ? body.ratings : [body];
        if (!inputs.length || inputs.length > 30) return json({ error: "ratings must contain 1 to 30 items" }, 400);
        const ids = new Set();
        const labels = { pass: "合格", partial: "惜しい", fail: "ボツ" };
        const ratings = [];
        for (const input of inputs) {
          const id = String(input?.id || "").trim();
          const verdict = input?.verdict;
          if (!id || !Object.hasOwn(labels, verdict)) return json({ error: "Each rating needs an id and pass, partial or fail verdict" }, 400);
          if (ids.has(id)) return json({ error: "Duplicate trial id in batch: " + id }, 400);
          ids.add(id);
          const comment = String(input?.comment || "").trim().slice(0, 1000);
          ratings.push({ id, verdict, userWords: labels[verdict] + (comment ? "：" + comment : "") + "（道場画面）" });
        }
        return json(await explorationBaseStore.rateTrials({
          baseId: body.baseId, ratings, actor: "My Portal UI",
        }));
      }
      if (action === "exploration_achievement_decide") {
        // The signed-in user deciding in the UI is the owner's own decision, so it is applied directly.
        const decision = body.decision === "confirmed" ? "confirmed" : body.decision === "declined" ? "declined" : "";
        if (!decision) return json({ error: "decision must be confirmed or declined" }, 400);
        const day = new Date().toISOString().slice(0, 10);
        const note = String(body.note || "").trim().slice(0, 500);
        return json(await explorationBaseStore.setOutcome({
          baseId: body.baseId,
          confirmAchievements: [{ id: body.id, decision, note }],
          userAuthorized: true,
          authorizationNote: "My Portal の探索拠点画面で本人が判断（" + day + "）" + (note ? "：" + note : ""),
          actor: "My Portal UI",
        }));
      }
      if (action === "job_opportunity_upsert") return json(await jobOpportunityStore.upsert({
        title: body.title,
        sourcePublisher: body.sourcePublisher,
        sourceUrl: body.sourceUrl,
        summary: body.summary,
        reward: body.reward,
        deadline: body.deadline,
        status: body.status,
        tags: body.tags,
        attributes: body.attributes || {},
      }));
      if (action === "meta_proposal_feedback") return json(await metaStore.feedback({ id:body.id, status:body.status, feedback:body.feedback, expectedRevision:body.expectedRevision }));
      if (action === "category_upsert") {
        return json(await store.categoryUpsert({
          id: body.id,
          expectedRevision: body.expectedRevision,
          description: body.description,
          instructions: body.instructions,
          targetCount: body.targetCount,
          status: body.status || "active",
        }));
      }
      if (action === "replenish_request") {
        return json(await store.requestReplenishment({
          categoryId: body.categoryId,
          count: body.count,
        }));
      }
      if (action === "idea_archive") {
        return json(await store.ideaArchive({
          id: body.id,
          expectedRevision: body.expectedRevision,
          reason: body.reason || "Archived from Agent Ideas board",
        }));
      }
      if (action === "idea_promote") {
        return json(await store.promoteToPortal({
          id: body.id,
          expectedRevision: body.expectedRevision,
          content: body.content,
        }));
      }
      if (action === "run_start") {
        return json(await store.runStart({
          objective: body.objective,
          instructions: body.instructions,
          agent: "portal-session",
          trigger: "manual",
          seedIdeaIds: body.seedIdeaIds || [],
          spaceId: body.spaceId || null,
          metadata: { source: "my-portal-ui", ...(body.metadata || {}) },
        }, { agent: "portal-session" }));
      }
      if (action === "run_finish") {
        return json(await store.runFinish({
          id: body.id,
          status: body.status || "completed",
          expectedRevision: body.expectedRevision,
          findings: body.findings || [],
          nextActions: body.nextActions || [],
        }));
      }
      if (action === "cleanup_exploration_base") return json(await explorationBaseStore.remove({id:body.id,expectedRevision:body.expectedRevision,confirm:body.confirm===true}));
      if (action === "cleanup_chat_skill") return json(await chatContext.removeSkill({id:body.id,expectedRevision:body.expectedRevision,confirm:body.confirm===true}));
      if (action === "cleanup_context") return json(await contextRegistry.remove({id:body.id,expectedRevision:body.expectedRevision,confirm:body.confirm===true}));
      if (action === "cleanup_routine_job") return json(await routineStore.remove({id:body.id,expectedRevision:body.expectedRevision,confirm:body.confirm===true}));
      if (action === "chat_skill_upsert") return json(await chatContext.upsertSkill({skill:body.skill,bodyEdits:body.bodyEdits,referenceEdits:body.referenceEdits,expectedRevision:body.expectedRevision,changeReason:body.changeReason,confirm:body.confirm===true}));
      if (action === "chat_skill_relation_policy_publish") return json(await skillRelationPolicies.publish({policy:body.policy,expectedRevision:body.expectedRevision,changeReason:body.changeReason,benchmark:body.benchmark,confirm:body.confirm===true}));
      if (Object.hasOwn(improvementTools.handlers,action)&&!["improvement_get","improvement_attempt_list","improvement_history_list","improvement_legacy_preview","improvement_action_check","improvement_links_get","improvement_resolution_check","improvement_resume","improvement_hypothesis_list","improvement_plan","improvement_research_inventory","improvement_catalog","improvement_cross_graph_get","improvement_cross_graph_history"].includes(action)) return json(await improvementTools.handlers[action](body));
      if (action === "context_save") return json(await contextRegistry.save({id:body.id,context:body.context,conditionChangeReason:body.conditionChangeReason,expectedRevision:body.expectedRevision,confirm:body.confirm===true},{includeEvents:body.includeEvents!==false}));
      // Legacy learning handoff write action retired.
      // Legacy learning handoff write action retired.
      if (action === "context_event_create") return json(await contextRegistry.addEvent({contextId:body.contextId,kind:body.kind,summary:body.summary,detail:body.detail,source:body.source||"portal-ui",sourceUrl:body.sourceUrl,idempotencyKey:body.idempotencyKey,confirm:body.confirm===true}));
      if (action === "world_map_update") {
        return json(await worldMap.update({
          expectedRevision: body.expectedRevision,
          routes: body.routes,
          hiddenRouteIds: body.hiddenRouteIds,
          boundaries: body.boundaries,
          agentGuide: body.agentGuide,
          confirm: body.confirm === true,
        }));
      }
      if (action === "space_update") {
        return json(await contextStore.spaceUpdate({
          id: body.id,
          expectedRevision: body.expectedRevision,
          patch: body.patch || {},
        }));
      }
      if (action === "profile_update") {
        return json(await contextStore.profileFactUpdate({
          id: body.id,
          patch: body.patch || {},
        }));
      }
      if (action === "method_update") {
        return json(await contextStore.methodUpdate({
          id: body.id,
          expectedRevision: body.expectedRevision,
          patch: body.patch || {},
        }));
      }
      if (action === "method_version_create") {
        return json(await contextStore.methodVersionCreate({
          methodId: body.methodId,
          label: body.label,
          changeSummary: body.changeSummary,
          instructions: body.instructions,
          protocol: body.protocol || {},
          qualityGates: body.qualityGates || [],
          activate: body.activate === true,
        }, { agent: "portal-ui", model: "my-portal-ui" }));
      }
      if (action === "organization_create") {
        return json(await contextStore.organizationCreate(body));
      }
      if (action === "organization_update") {
        return json(await contextStore.organizationUpdate(body));
      }
      if (action === "organization_graduate") {
        return json(await contextStore.organizationGraduate(body));
      }
      if (action === "routine_job_upsert") return json(await routineStore.upsert({
        id:body.id,title:body.title,description:body.description,instructions:body.instructions,
        targetSystem:body.targetSystem,slots:body.slots,status:body.status,priority:body.priority,
        maxAccountsPerRun:body.maxAccountsPerRun,expectedRevision:body.expectedRevision,
      }));
      if(action==='work_item_create')return json(await contextStore.workItemCreate({title:body.title,objective:body.objective,instructions:body.instructions,priority:body.priority,status:body.status,executionMode:body.executionMode,humanReason:body.humanReason,spaceId:body.spaceId,projectId:body.projectId,scopeRefs:body.scopeRefs,sourceType:body.sourceType,sourceId:body.sourceId,metadata:body.metadata||{}},{agent:'portal-ui',model:'my-portal-ui'}));
      if (action === "manager_job_create") {
        return json(await contextStore.managerJobCreate({
          id: body.id,
          title: body.title,
          objective: body.objective,
          instructions: body.instructions,
          status: body.status || "active",
          priority: body.priority || "medium",
          spaceId: body.spaceId,
          projectId: body.projectId,
          scopeRefs:body.scopeRefs,
          organizationId: body.organizationId,
          methodId: body.methodId,
          defaultWorkerMethodId: body.defaultWorkerMethodId,
          concurrencyPolicy: body.concurrencyPolicy || "skip_if_open",
          rotationTargets: body.rotationTargets || [],
          requireExecutionReceipt: body.requireExecutionReceipt === true,
          allowedActionTypes: body.allowedActionTypes || [],
          tags: body.tags || [],
          metadata: body.metadata || {},
        }, { agent: "portal-ui", model: "my-portal-ui" }));
      }
      if (action === "manager_job_update") {
        return json(await contextStore.managerJobUpdate({
          id: body.id,
          expectedRevision: body.expectedRevision,
          patch: body.patch || {},
        }));
      }
      if (action === "manager_job_start") {
        return json(await contextStore.managerJobStart({
          id: body.id,
          invocationId: body.invocationId,
          requestedBy: body.requestedBy || "portal-ui",
        }, { agent: "portal-ui", model: "my-portal-ui" }));
      }
      if (action === "manager_run_claim") {
        return json(await contextStore.managerRunClaim({
          id: body.id,
          agent: body.agent || "portal-ui",
          model: body.model || "my-portal-ui",
          runnerId: body.runnerId || "my-portal-ui",
          availableCapabilities: body.availableCapabilities || [],
          availableTools: body.availableTools || [],
          leaseMinutes: body.leaseMinutes,
        }));
      }
      if (action === "manager_run_finish") {
        return json(await contextStore.managerRunFinish({
          id: body.id,
          agent: body.agent || "portal-ui",
          status: body.status || "completed",
          summary: body.summary,
          observations: body.observations || [],
          decisions: body.decisions || [],
        }));
      }
      if (action === "linear_issue_import") {
        return json(await contextStore.linearIssueImportToWorkItem({
          issue: body.issue,
          workItemId: body.workItemId,
          executionMode: body.executionMode || "agent",
          humanReason: body.humanReason,
          spaceId: body.spaceId,
          projectId: body.projectId,
          syncStatus: body.syncStatus !== false,
        }, { agent: "portal-ui", model: "my-portal-ui" }));
      }
      if (action === "linear_work_item_push") {
        return json(await contextStore.workItemPushToLinear({
          id: body.id,
          issue: body.issue,
          team: body.team,
          project: body.project,
          assignee: body.assignee,
          syncStatus: body.syncStatus !== false,
        }));
      }
      return json({ error: "Unknown action" }, 400);
    }

    return json({ error: "Method not allowed" }, 405);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message === "UNAUTHORIZED") return json({ error: "Unauthorized" }, 401);
    const status = Number((error as any)?.status);
    return json({ error: message }, status >= 400 && status < 500 ? status : 500);
  }
};

export const config = {
  path: ["/api/agent-ideas", "/api/agent-ideas/*"],
};
