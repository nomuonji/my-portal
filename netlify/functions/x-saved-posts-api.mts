import { cert, getApp, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import * as storeImport from "../../functions/xSavedPostStore.js";
import * as dbImport from "../../functions/documentDb.js";
const store: any = (storeImport as any).default ?? storeImport;
const db: any = (dbImport as any).default ?? dbImport;
function env(name: string) { return process.env[name] || (globalThis as any).Netlify?.env?.get(name); }
function app() {
  if (getApps().length) return getApp();
  const raw = env("FIREBASE_SERVICE_ACCOUNT_JSON");
  if (!raw) throw new Error("Firebase configuration unavailable");
  const account = JSON.parse(raw);
  return initializeApp({ credential: cert(account), projectId: account.project_id });
}
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type":"application/json; charset=utf-8", "Cache-Control":"no-store" } });
}
async function bodyOf(request: Request) {
  if (Number(request.headers.get("content-length")) > 384000) throw Object.assign(new Error("Payload too large"), {status:413});
  const raw = await request.text();
  if (new TextEncoder().encode(raw).length > 384000) throw Object.assign(new Error("Payload too large"), {status:413});
  try { return JSON.parse(raw); } catch { throw Object.assign(new Error("Invalid JSON"), {status:400}); }
}
export default async (request: Request) => {
  try {
    const url = new URL(request.url);
    const token = /^Bearer (\S+)$/i.exec(request.headers.get("authorization") || "")?.[1] || "";
    if (request.method === "POST" && ["/api/x-saved-posts/capture","/api/x-saved-posts/capture-batch"].includes(url.pathname)) {
      if (!token.startsWith("xcap.")) return json({error:"Unauthorized"},401);
      if (!db.useTurso()) app();
      const body = await bodyOf(request);
      return json(url.pathname.endsWith("/capture-batch") ? await store.captureBatch(token,body?.posts) : await store.capture(token,body));
    }
    if (!token || token.startsWith("xcap.")) return json({error:"Unauthorized"},401);
    let user;
    try { user = await getAuth(app()).verifyIdToken(token); } catch { return json({error:"Unauthorized"},401); }
    if (request.method === "GET" && url.pathname === "/api/x-saved-posts") return json(await store.list(user.uid,url.searchParams.get("cursor"),url.searchParams.get("dataset")||"saved"));
    if (request.method === "POST" && url.pathname === "/api/x-saved-posts") {
      const body = await bodyOf(request);
      if (body?.action === "importLikes") return json(await store.importLikes(user.uid,body.posts,body.archiveCapturedAt));
      if (body?.action === "issue") return json(await store.issue(user.uid));
      if (body?.action === "revoke") return json(await store.revoke(user.uid));
      if (body?.action === "remove") return json(await store.remove(user.uid,body.postId,body.dataset||'saved'));
      return json({error:"Unknown action"},400);
    }
    return json({error:"Method not allowed"},405);
  } catch (error: any) {
    return json({error: error?.status ? error.message : "Save service unavailable"}, error?.status || 500);
  }
};
export const config = { path:["/api/x-saved-posts","/api/x-saved-posts/capture","/api/x-saved-posts/capture-batch"] };
