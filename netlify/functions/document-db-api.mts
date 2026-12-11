import * as managerQueueImport from '../../functions/managerQueue.js';
import * as contextStoreImport from '../../functions/contextStore.js';
const managerQueue:any=(managerQueueImport as any).default??managerQueueImport;
const contextStore:any=(contextStoreImport as any).default??contextStoreImport;
import { cert, getApp, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import * as documentDbImport from "../../functions/documentDb.js";
import * as marketRealityImport from "../../functions/marketRealityStore.js";
import * as marketRealityReleaseImport from "../../functions/marketRealityRelease.js";
const marketRealityRelease:any=(marketRealityReleaseImport as any).default??marketRealityReleaseImport;
import * as selfModelImport from "../../functions/selfModelStore.js";
const marketReality:any=(marketRealityImport as any).default??marketRealityImport;
const selfModel:any=(selfModelImport as any).default??selfModelImport;

import * as promptStoreImport from "../../functions/promptStore.js";
const promptStore: any = (promptStoreImport as any).default ?? promptStoreImport;

const documentDb: any = (documentDbImport as any).default ?? documentDbImport;

import * as chromeCredentialImport from "../../functions/chromeExtensionCredentials.js";
const chromeCredential: any = (chromeCredentialImport as any).default ?? chromeCredentialImport;

function env(name: string): string | undefined {
  try {
    const value = (globalThis as any).Netlify?.env?.get(name);
    return value ? String(value) : process.env[name];
  } catch {
    return process.env[name];
  }
}

function json(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function ensureFirebaseAdmin() {
  if (getApps().length) return getApp();
  const raw = env("FIREBASE_SERVICE_ACCOUNT_JSON");
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not configured on Netlify");
  let serviceAccount: any;
  try {
    serviceAccount = JSON.parse(raw);
  } catch {
    throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON");
  }
  return initializeApp({
    credential: cert(serviceAccount),
    projectId: serviceAccount.project_id || "my-portal-d05fd",
  });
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

function collectionPath(value: unknown) {
  const path = String(value || "").replace(/^\/+|\/+$/g, "");
  const parts = path.split("/").filter(Boolean);
  if (!path || parts.join("/") !== path || parts.length % 2 !== 1 || parts.some((part) => part.length > 500)) {
    throw new Error("Invalid collection path");
  }
  if (["prompts", "prompt_versions", chromeCredential.COLLECTION].includes(parts[0])) throw new Error("Use the dedicated prompt API");
  if (["contexts", "contextEvents", "selfModels", "selfModelRecords", "selfModelEvents", "selfModelGrants", "selfModelEmbeddingShards", "selfModelEmbeddingStaging", "knowledgeVectorIndex", "marketReality"].includes(parts[0])) throw Object.assign(new Error("Use the dedicated authorized API"), {status:403});
  return path;
}

function writableCollection(value:unknown){const path=collectionPath(value);if(path==='projects'||path.startsWith('projects/'))throw Object.assign(Error('Legacy Projects are read-only'),{status:403});return path;}
const WORK_ITEMS='memos/agent-control/workItems';
function documentId(value: unknown) {
  const id = String(value || "").trim();
  if (!id || id.length > 500 || id.includes("/")) throw new Error("Invalid document id");
  return id;
}

function decodeValue(value: any): any {
  if (Array.isArray(value)) return value.map(decodeValue);
  if (value && typeof value === "object") {
    const op = String(value.__portalDbOp || "");
    if (op === "serverTimestamp") return documentDb.FieldValue.serverTimestamp();
    if (op === "increment") return documentDb.FieldValue.increment(Number(value.value) || 0);
    if (op === "arrayUnion") return documentDb.FieldValue.arrayUnion(...(Array.isArray(value.values) ? value.values.map(decodeValue) : []));
    if (op === "arrayRemove") return documentDb.FieldValue.arrayRemove(...(Array.isArray(value.values) ? value.values.map(decodeValue) : []));
    if (op === "delete") return documentDb.FieldValue.delete();
    const out: Record<string, any> = {};
    for (const [key, item] of Object.entries(value)) out[key] = decodeValue(item);
    return out;
  }
  return value;
}

function serialize(value: any): any {
  if (value === null || value === undefined) return value;
  if (typeof value?.toDate === "function") return value.toDate().toISOString();
  if (Array.isArray(value)) return value.map(serialize);
  if (typeof value === "object") {
    const out: Record<string, any> = {};
    for (const [key, item] of Object.entries(value)) out[key] = serialize(item);
    return out;
  }
  return value;
}

function queryFrom(body: any) {
  const database = documentDb.getDocumentDb("(default)");
  let ref: any = database.collection(collectionPath(body.collection));

  for (const filter of Array.isArray(body.filters) ? body.filters.slice(0, 20) : []) {
    const field = String(filter?.field || "");
    const op = String(filter?.op || "");
    if (!field || !["==", "in", "array-contains", ">", ">=", "<", "<="].includes(op)) throw new Error("Invalid query filter");
    ref = ref.where(field, op, decodeValue(filter.value));
  }
  for (const order of Array.isArray(body.orders) ? body.orders.slice(0, 5) : []) {
    const field = String(order?.field || "");
    const direction = String(order?.direction || "asc").toLowerCase();
    if (!field || !["asc", "desc"].includes(direction)) throw new Error("Invalid query order");
    ref = ref.orderBy(field, direction);
  }
  if (Array.isArray(body.cursor) && body.cursor.length) ref = ref.startAfter(...body.cursor.map(decodeValue));
  if (body.limit !== undefined && body.limit !== null && body.limit !== "") {
    ref = ref.limit(Math.min(Math.max(Number(body.limit) || 1, 1), 5000));
  }
  return ref;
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
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const body: any = await parseBody(request);
    const action = String(body.action || "");
    // Fixed, release-only initialization. Never returns report IDs or report values.
    if(action==="market_reality_release_initialize"){
      if(!marketRealityRelease.verifyProof(body.proof,env))return json({error:"MARKET_REALITY_RELEASE_FORBIDDEN"},403);
      try{
        const uid=await selfModel.owner(getAuth(ensureFirebaseAdmin()));
        const r=await marketReality.initialize(uid,{confirm:true});
        return json({verified:r.verified,created:r.created,reused:r.reused,rows:r.rows,contextRevision:r.contextRevision});
      }catch{
        return json({error:"MARKET_REALITY_RELEASE_UNVERIFIED"},500);
      }
    }
    const user = await requireFirebaseUser(request);
    if (action === "chrome_extension_issue" || action === "chrome_extension_revoke") {
      if (!chromeCredential.isOwner(user, env)) return json({error:"Chrome extension credentials are restricted to the verified owner"},403);
      if (body.confirm !== true) return json({error:"Explicit confirmation required"},400);
      return json(await (action === "chrome_extension_issue" ? chromeCredential.issue() : chromeCredential.revoke()));
    }
    if (["market_reality_list","market_reality_get","market_reality_import","market_reality_initialize"].includes(action)) {
      const uid=await selfModel.webOwner(getAuth(ensureFirebaseAdmin()),user);
      const actions:Record<string,string>={market_reality_list:"list",market_reality_get:"get",market_reality_import:"importReports",market_reality_initialize:"initialize"};
      return json(await marketReality[actions[action]](uid,body.args||{}));
    }
    if (Object.prototype.hasOwnProperty.call(promptStore.actions, action)) return json(await promptStore.dispatch(action, body.args || {}));
    const database = documentDb.getDocumentDb("(default)");

    if (action === "status") {
      return json({
        ...(await documentDb.healthCheck("(default)")),
        user: { uid: user.uid },
      });
    }

    if (action === "get") {
      const ref = database.collection(collectionPath(body.collection)).doc(documentId(body.id));
      const snapshot = await ref.get();
      return json({
        exists: Boolean(snapshot.exists),
        id: ref.id,
        data: snapshot.exists ? serialize(snapshot.data()) : null,
      });
    }

    if (action === "query") {
      const snapshot = await queryFrom(body).get();
      return json({
        docs: snapshot.docs.map((item: any) => ({
          id: item.id,
          data: serialize(item.data()),
        })),
        size: snapshot.size,
      });
    }

    if (action === "add") {
      const path=writableCollection(body.collection);
      if(path===WORK_ITEMS){const item=await contextStore.workItemCreate(decodeValue(body.data||{}),{agent:'portal-ui',model:'my-portal-ui'});return json({id:item.id});}
      const ref = database.collection(path).doc();
      await ref.set(decodeValue(body.data || {}));
      return json({ id: ref.id });
    }

    if (action === "set") {
      const path=writableCollection(body.collection);
      if(path===WORK_ITEMS)throw Object.assign(Error('Use canonical Work Item create/update API'),{status:403});
      const ref = database.collection(path).doc(documentId(body.id));
      await ref.set(decodeValue(body.data || {}), { merge: body.merge === true });
      return json({ id: ref.id });
    }

    if (action === "update") {
      const path=writableCollection(body.collection),ref=database.collection(path).doc(documentId(body.id));
      const patch=decodeValue(body.data||{});
      if(path===WORK_ITEMS){
        if(Object.keys(patch).some(k=>/^(projectId|scopeRefs|scopeBinding|metadata)(\.|$)/.test(k)))throw Object.assign(Error('Use canonical Work Item update for assignment and scope'),{status:403});
        await database.runTransaction(async(tx:any)=>{
          const snap=await tx.get(ref);if(!snap.exists)throw Object.assign(Error('Work Item not found'),{status:404});
          const current=snap.data();
          if(patch.revision!==undefined&&Number(patch.revision)!==Number(current.revision||1)+1)throw Object.assign(Error('Work Item revision conflict'),{status:409});
          if(patch.status&&!['archived','done','cancelled'].includes(patch.status)&&!Array.isArray(current.metadata?.queueManagerIds))patch.metadata=await managerQueue.createMetadata(current,database,tx);
          tx.update(ref,patch);
        });
      }else await ref.update(patch);
      return json({ id: ref.id });
    }

    if (action === "delete") {
      const ref = database.collection(writableCollection(body.collection)).doc(documentId(body.id));
      await ref.delete();
      return json({ id: ref.id, deleted: true });
    }

    if (action === "batch") {
      const writes = Array.isArray(body.writes) ? body.writes.slice(0, 500) : [];
      const batch = database.batch();
      for (const write of writes) {
        const path=writableCollection(write.collection);
        if(path===WORK_ITEMS)throw Object.assign(Error('Use canonical Work Item operations instead of batch writes'),{status:403});
        const ref = database.collection(path).doc(documentId(write.id));
        if (write.type === "set") batch.set(ref, decodeValue(write.data || {}), { merge: write.merge === true });
        else if (write.type === "update") batch.update(ref, decodeValue(write.data || {}));
        else if (write.type === "delete") batch.delete(ref);
        else throw new Error("Invalid batch write");
      }
      await batch.commit();
      return json({ writes: writes.length });
    }

    return json({ error: "Unknown action" }, 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message === "UNAUTHORIZED") return json({ error: "Unauthorized" }, 401);
    const status = Number((error as any)?.status);
    return json({ error: message }, [400,403,404,409].includes(status) ? status : 500);
  }
};

export const config = {
  path: ["/api/document-db", "/api/document-db/*"],
};
