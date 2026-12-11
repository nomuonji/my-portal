// Dedicated prompt endpoint for the existing My Portal Chrome extension.
// Auth: the same access key as the My Portal MCP (Authorization: Bearer <access key>),
// checked against AGENT_IDEAS_MCP_ACCESS_KEY_HASH exactly like netlify/functions/mcp.mts.
import * as authConfigImport from "../../functions/mcpAuthConfig.js";
import * as extensionAuthImport from "../../functions/extensionBearerAuth.js";
const extensionAuth: any = (extensionAuthImport as any).default ?? extensionAuthImport;
import { cert, getApps, initializeApp } from "firebase-admin/app";
import * as documentDbImport from "../../functions/documentDb.js";
import * as quickLinearImport from "../../functions/quickLinearList.js";
const quickLinear: any = (quickLinearImport as any).default ?? quickLinearImport;
import * as promptStoreImport from "../../functions/promptStore.js";

const documentDb: any = (documentDbImport as any).default ?? documentDbImport;
const promptStore: any = (promptStoreImport as any).default ?? promptStoreImport;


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

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("origin") || "";
  // Only extension pages may call this cross-origin (the key is still required).
  if (!/^chrome-extension:\/\/[a-p]{32}$/.test(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}

function json(request: Request, value: unknown, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...corsHeaders(request) },
  });
}

const authConfig: any = ((authConfigImport as any).default ?? authConfigImport).createAuthConfig(env);
async function authorized(request: Request) {
  return extensionAuth.authorizeExtensionBearer(request.headers.get("authorization"), authConfig, async (token: string) => {
    ensureFirebaseAdmin();
    return chromeCredential.verify(token);
  });
}

function ensureFirebaseAdmin() {
  if (documentDb.useTurso() || getApps().length) return;
  const raw = env("FIREBASE_SERVICE_ACCOUNT_JSON");
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not configured on Netlify");
  const serviceAccount = JSON.parse(raw);
  initializeApp({ credential: cert(serviceAccount), projectId: serviceAccount.project_id || "my-portal-d05fd" });
}

export default async (request: Request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(request) });
  try {
    if (!(await authorized(request))) return json(request, { error: "Unauthorized" }, 401);
    ensureFirebaseAdmin();
    if (request.method === "POST") {
      const body = await request.json();
      const action = String(body.action || "");
      // Explicit read-only action; no client-provided Linear tool, team or arguments.
      if (action === "linear_quick_list") return json(request, await quickLinear.quickLinearList());
      if (!["prompt_list","prompt_get","prompt_create","prompt_update","prompt_version_create"].includes(action)) return json(request,{error:"Unknown action"},400);
      return json(request, await promptStore.dispatch(action, body.args || {}));
    }
    return json(request, { error: "Method not allowed" }, 405);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const status = /^(Unknown board|content is required)/.test(message) ? 400 : 500;
    return json(request, { error: message }, status);
  }
};

export const config = {
  path: ["/api/prompts"],
};
