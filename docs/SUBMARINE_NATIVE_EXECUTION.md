# Native experimental submarine execution

The registry stores immutable experimental versions separately from production Skill/Pack releases. Codespace, native API and external API adapters share the same server-side input compiler. Research remains unpublished; no automatic release, trial approval or distribution.

## Registration modes — never confuse their evidence

| Mode | Use | Frozen inputs |
|---|---|---|
| `packSnapshot` | Baseline for production-context comparisons | Approved root Pack version, required and selected optional members, related Skills resolved by Pack registry, supporting Pack versions, exact Skill bodies, resolved consumer model, historical casebook policy and examples |
| `packSnapshot.researchCandidate` | Isolated integration of an unreleased canonical Pack topology and exact Skill revisions | Exact candidate definition, selected approved closure and explicitly requested immutable body overrides; no release |
| `comparison` | Change exactly one Skill against a frozen baseline | Same snapshot, replace one body by exact registry revision or explicitly omit one non-entry Skill. No re-resolving other dependencies or examples. |
| `body` + `modules` | Isolated operation probe / legacy research | Caller-authored text and supplied bodies. Never evidence of full Pack or individual Skill performance by itself. |

Use an actual Pack baseline for ordinary capability comparisons; raw short-prompt tests are only exploratory. The server refuses unapproved root Pack versions, missing required resources/members/relations, conflicting dependencies, invalid stage selections and over-budget snapshots. The original body and metadata are retained, not silently truncated. Existing body/modules versions remain valid isolated probes; historical data is not rewritten. A candidate Skill body change is a research ablation, not a released version or a change to the baseline resource contract. Omission may legitimately make a task impossible.

Registration through `submarine_variant_register` (MCP or authenticated REST action, all other existing identity/revision/confirm arguments still required):

```json
{
  "submarineId": "viral-post",
  "baseId": "viral-post-method-discovery",
  "variantKey": "pack-baseline-example",
  "expectedRevision": 0,
  "packSnapshot": {
    "id": "viral-post-pack",
    "versionNumber": 1,
    "stages": ["audience"],
    "intent": "serious_creation",
    "consumerModelId": "daishu-consumer",
    "supportingStages": [
      {"id": "marketing-creative-cognition", "stages": ["audience-situation-behavior"]}
    ],
    "examples": "include"
  },
  "confirm": true
}
```

The IDs and versions above illustrate the registry as of 2026-12-01; resolve the actual release and explicit task intent before registering. Select no optional stages with an empty array. Supporting Pack stages are chosen independently; their required members are always resolved. For held-out or blinded comparisons explicitly use examples=exclude; do not include target answer/rating in the source packet.

Derive a candidate with a **different variantKey** and `comparison: {baselineVersionId: "<exact returned ID>", skillId: "creative-thinking", versionNumber: 13}`, or omit:true instead of versionNumber. Do not send body/modules in either mode. In actual research only compare with identical source/task, model settings and other context. Archive prior snapshots as historical records, not active release truth.

## Test a candidate composition without releasing it

Add `researchCandidate: {skillVersions:[{skillId:"buzz-content-ideation",versionNumber:98},{skillId:"human-web-voice",versionNumber:13}]}` to a normal `packSnapshot` request with the exact candidate root Pack version and selected stages. An empty override list tests the topology alone. The numbers are illustrative; inspect the actual registry before freezing. The private research resolver reads the requested immutable canonical Pack definition; ordinary `skill_pack_get(resolve:true)` still refuses unreleased versions. Supporting Packs remain on their existing approved resolution policy. Only selected Skills (including the entry and resolved relations) may be overridden; duplicates, missing versions and unknown members fail. The resolved relation/resource graph and historical examples remain frozen; a changed body is not authorization for new tools. Skills with no executable resolution or unresolved required resources still fail closed. Do not treat this research path as production readiness.

Run receipts mark `researchCandidate`, the exact Pack version, overrides and no release; single-stage runs remain partial. Use `comparison` from the same frozen candidate to isolate a subsequent single Skill change; the candidate lineage stays visible in receipts. Do not present a multi-Skill comparison as a single-variable effect. Do not release a candidate based on successful compilation. No release, publishing, schedule or credentials change.

### Stage-local reference policy (research candidates only)
New research candidate snapshots default to `creative_core_v1`, except new `viral-post-pack` research candidates default to `creative_core_v2`. Specify `researchCandidate.referencePolicy: "full_frozen"` for an exact full-reference control, or `"creative_core_v1"` for the prior projection. `creative_core_v2` additionally defers the general instruction bodies of supporting Packs with zero explicitly selected stages from the isolated root viral-post compose input; it retains the root Pack instructions, all selected Skill bodies, explicit supporting stages and full frozen context. Deferred portable instructions are returned in hostInstructions and hashed in the manifest (`kind: supporting_pack_stage_reference`, section 0). Non-compose calls and old snapshots are not changed by this support projection. This is a research-only stage operation, not a release or an authorization to skip evidence or gates. The complete immutable consumer model remains in the snapshot. In creative stages (compose, invent, expression, edit, voice, transform), when no audience-model Skill or entry is active, the compiler selects the core definition, objectives, variables, evidence policy and anti-patterns without rewriting them. It omits unrelated shopping keyword observations, personas, voices, research procedures and provenance from the generator input only. Source, audience, selection, gate, unknown stages and unscoped runs retain the complete data. The receipt records the effective policy and projected hash. Old frozen variants are unchanged. This tests context interference and is not evidence that creative quality has improved; compare actual artifacts, preserve material source evidence in the supplied task and predecessor artifacts.

## Portable Skill authoring and examples

Keep one authoritative Skill body. Mark an explicitly host-only operation section with a standalone `<!-- execution:host -->` opening line and `<!-- /execution:host -->` closing line. The immutable body is preserved, model receives only the remaining instructions, and preview/prepare returns the exact host sections separately. Unmarked legacy Skills are not automatically rewritten. Never mark actual creative judgment or quality criteria host-only just to reduce tokens. All required research, evaluation, rights and persistence operations still belong to the authorized host; the compiler does not certify their completion. A malformed/empty block fails registration.

An explicit consumerModelId is always frozen even when a selected intent does not activate a relation; exact version mismatches fail. For historical examples choose topic and optional `exampleTargets:[{baseId:"...",hypothesisIds:["H-..."]}]` to prefer actual cases in the requested dojo/branch. Inspect original verdicts, retrieval.targetCoverage (ratedMatches / selectedMatches) and relevance; zero coverage is not a successful match. Fallback examples remain contrast evidence, not proof of the requested mechanism. Identical casebook payloads are deduplicated without losing owner association. `examples:"exclude"` skips casebook reads and injection, but examples already embedded in the canonical Skill remain — do not claim perfect blindness.

## Execution contract

- `submarine_execution_prepare` returns exact system/user messages, inputHash, executionManifest, lease token and optional requested model/output budget. Send these messages without paraphrasing or adding hidden research hints. `submarine_execution_record` records original text and reported actual model; echo inputHash if adapter supports it. Server validates the reported hash against the prepared payload, but cannot attest to external inference. A native API call uses the same compiler and records provider receipt/usage when provided.
- Optional `stageScope: {packId, stage}` invokes just that frozen stage (or entry), with related selected Skill bodies and scoped historical examples. Pass up to four completed predecessor execution IDs with `handoffRunIds`. The store loads their exact original text, verifies the same immutable variant and preserved public source packet, and records references and body hashes rather than duplicating the result. Partial, missing, cross-arm and source-mismatched results fail before a new call. The host chooses the next stage explicitly; this is not a new scheduled workflow or permission to skip review. The coordinating body is not loaded unless entry is part of the stage; frozen model/support context remains available. Stage output is explicitly **partial workflow**, not a whole-Pack execution. The host supplies earlier stage artifacts in the task and verified sources, orchestrates research and independent review, and records each stage separately. No tool call or completed gate may be inferred from text instructions.
- Before a direct API Pack-bound call, use `submarine_execution_preview` with the same version, task, sources, stage and predecessor IDs. It returns exact messages, inputHash, stable systemHash, character/UTF-8 byte counts and host instructions; it opens no lease and charges no generation budget. Use the actual target model tokenizer (including message framing) and its documented context window; pass `inputBudget:{model,inputHash,promptTokens,contextWindowTokens,tokenizer}` and maxOutputTokens. Mismatched hash/model, over-limit inputs and missing direct-API Pack budgets fail before inference. No silent truncation. Legacy external Codespace calls remain compatible and are explicitly marked budgetStatus=not_reported unless their adapter measures it. Caller counts are reported, not independently attested. Raw isolated API probes retain their prior behavior.
- Reuse the exact stable system prefix when the provider supports prompt caching; systemHash identifies it. Provider cache semantics/costs depend on the actual endpoint/model. Do not cache generated results as new research or silently change the prompt. Native API usage records cached prompt tokens when returned; external record optionally accepts providerResponseId and usage (promptTokens, completionTokens, cachedPromptTokens). External usage/receipt remain reported, and absent cache metrics remain unknown. No new paid API, cache service or credential is configured.
- Run manifests distinguish isolated_prototype, pack_bound_prototype, pack_candidate_prototype, pack_skill_comparison and pack_stage_prototype. Input hashes describe the prepared text, not model quality or proof of provider use. External adapters remain reported rather than server-attested. A one-shot Pack prototype is not the complete tool-using production workflow.
- Existing limits/locks, opt-in external processing, model allowlist, budget, idempotency and public source boundary remain. Never send credentials or private data without authorization. No new provider or paid fallback is enabled.

MCP:
- submarine_variant_import: migrate an existing Output DB pool by exact output/version ID. Idempotent per unchanged variant; no destructive changes.
- submarine_variant_register / list / get: create/read isolated versions with optimistic revision checks.
- submarine_execute: one AMD text call, original result persisted under submarineExecutions. Identical requestKey does not repeat the call (including failures); use a new key only for an intentional new run.
- submarine_execution_prepare / record: external agent path with lease and actual result, same immutable version.
- submarine_execution_list / harvest: review original results; harvest notes are not user ratings.

Authenticated REST bridge: existing /api/agent-ideas GET resource=submarine_variants or submarine_executions&id=...; GET resource=submarine_variant&id=<exact version ID>; POST action=submarine_variant_register, submarine_execution_preview, submarine_execution_prepare, submarine_execution_record, submarine_execute, submarine_variant_import or submarine_execution_harvest. Uses existing Firebase user authorization. MCP uses existing OAuth.

## AMD setup
Server-side environment variables only: AMD_TOKENLAB_API_KEY, AMD_TOKENLAB_MODEL (actual enabled model ID), SUBMARINE_AMD_ENABLED=1, SUBMARINE_AMD_DAILY_CALL_LIMIT (explicit 1–100 per UTC day, or owner-authorized literal `unlimited` to remove the local daily cap). Default disabled. Do not use a paid fallback. Enable only after confirming account quota/cost and consent to external processing. Endpoint fixed to https://api.tokenlab.amd.com/v1/chat/completions; 22s timeout, 2048 max output tokens, no retries. Every attempt increments the UTC-day accounting counter, including failures. In capped mode it consumes the local allowance. In explicit unlimited mode no local daily cap is enforced; provider quotas, idempotency, exclusive execution lock, unharvested inventory cap, timeout, and no-retry/no-paid-fallback rules remain. No credentials returned/logged. Call must explicitly set confirm and confirmExternalProcessing; do not put secrets/private data in skills, requests or excerpts.

Example tool arguments: { "submarineId":"viral-post", "versionId":"viral-post__V04__v000001", "requestKey":"unique-stable-request-key", "task":"日本語の単独投稿を1本作って", "sources":[{"url":"https://example.org/article","excerpt":"Replace with actually retrieved public text","retrievedAt":"actual ISO timestamp"}], "confirm":true, "confirmExternalProcessing":true }

Limitations: supplied public source excerpts only, no live browsing/tool calling or image/video execution in API mode. Source authenticity is caller responsibility. Pack-bound registrations freeze supporting Pack instructions and resolved consumer model data; raw isolated registrations do not fetch them. Record actual response model and usage; never equate raw results to passed formal trials. Production release and dojo gates remain unchanged. External agent path records reported execution, not proof of prompt isolation. Native and legacy sortie use a common exclusion lock. Do not switch scheduled fleet runner until import, provider configuration and live readback have been verified. Rollback by disabling AMD, keeping existing runner and retaining native receipts.

## Provider diagnostics and broad method exploration

Call `submarine_provider_probe({confirm:true})` to fetch the authenticated global Token Lab model catalog at `https://api.tokenlab.amd.com/v1/models`. It is read-only and does not send prompts, reserve a generation call or retry. The returned `configuredModelPresent` is a catalog check, not an inference test. If the configured display label differs from the API ID, select the exact catalog ID in `AMD_TOKENLAB_MODEL`; re-deploy and verify the running configuration, then use one authorized normal execution within the configured local allowance (if capped) and the provider quota. Do not route credentials to another provider or reset the UTC budget to bypass it. Check the account's actual remaining credits and expiry before bulk execution; owner-authorized `unlimited` removes only the local cap, not provider quotas or permission to spend money. Never output API keys or raw error response bodies.

Broad exploration: register complete isolated method bodies; compare the same fixed public source packet, task, model, candidate count and token budget, record original outputs and finish reasons; evaluate anonymous outputs against the control and human references, including all rejected candidates. Use several independent topic lanes and hold-out tasks for finalists. Single-call role simulation is not independent multi-agent evaluation. Prompt variation is not model-weight training. No release, publication, paid fallback or quota increase follows automatically from an experiment.

## Controlled model and source comparisons

The existing execute call accepts optional `model` (allowlisted authenticated catalog text IDs), `maxOutputTokens` (128–2048, default 2048) and `sourceFree:true` with `sources:[]` for a genuine no-example control. Compare with the same task, variant, corpus and token budget; never silently mix models. The model and nondefault token budget are bound to the immutable execution request, and source-free mode cannot contain source excerpts. The provider endpoint and credentials remain fixed; no paid fallback or auto retry. The synchronous 22s timeout stays in force; use compact outputs (initially 384–512 tokens) and record timeouts/partial results as missing quality observations. A timeout is not evidence of poor creativity. The provider catalog is not a quota/credit check. On 401/402/403/429 stop and investigate, do not switch keys or providers to evade limits.

## Stopped SIWC preparation recovery

The deployed native reservation contract is one active lease per submarine. Prepare and record a complete arm before reserving the next; the Codespace may drain several arms in a single startup. Do not pre-reserve two arms. A failure during preparation can leave a reservation without ever calling the model. The owner may explicitly authorize `submarine_execution_abandon_stopped_preparation` with the exact run, request key, failed queue ID and Actions shutdown receipt, after verifying the actual shutdown log and reviewing that no inference was dispatched. The transaction checks the failed preparation-only queue, time interval, original lease identity and absence of output/usage, marks the old reservation abandoned, and releases only its own lock. A prior request key stays consumed. It never retries a call, changes provider quotas, clears the local SIWC failure guard, or authorizes a new run. Do not use this operation for provider/usage failures or uncertain worker state. Preserve the failed queue and raw receipts; a separate, explicitly authorized new plan is required.
