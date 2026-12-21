# Clef complete-draft preflight
The isolated internal POST endpoint is disabled unless `CLEF_FULLTEXT_PREFLIGHT_MODE`
is explicitly set to `score_only` or `qualified_gate` and approved prerequisites exist.
It accepts only GitHub-hosted, manual, signed OIDC for the exact protected Keywords
main workflow `clef-fulltext-preflight.yml` with audience `my-portal:editorial-fulltext-preflight:v1`.
The existing editorial-triage audience/workflow, excerpt scorer, daily lane and cache are unchanged.
This change does not provision or authorize that workflow, previews, allocations, policy,
credentials, calibration, billing, jobs, merge, release or production enablement.

Send one text-only complete extracted article, with exact normalized UTF-8 digest/length, the
task, canonical URL, build head/base and render tree. Trusted server-side preview proofs must match
and attest publication intent and non-sensitive content; the request flag is insufficient.
No chunk mode. 12,000 article / 16,000 provider-wire byte caps are independent of the conservative
local 16,384-token bound. The local bound counts the normalized JSON-escaped state plus 1,179
for the pinned deterministic wrapper, typed questions/options and special markers using the
[official open encoder](https://huggingface.co/Cloudflare/clef-flash/blob/22b75507981345858dd152fbd9a6f8c0c4068b0a/joint_schema_model.py)
and same-revision byte-level tokenizer (NFC, no automatic prefix, BPE only merges).
Question changes fail closed until that constant and exact questions pin are reverified.
[Cloudflare documentation](https://developers.cloudflare.com/workers-ai/models/clef-flash/)
documents a 24,576 hosted context and clipping; the hosted tokenizer/processed state are not
independently attested. A receipt says what bytes the application sent, not what the provider
actually saw or that the page is accurate. Above-policy result or unknown result is not a pass.

Use an explicitly approved owner allocation plus budget ID (`CLEF_FULLTEXT_ALLOCATION_ID`),
separate from the existing daily lane. The ledger conservatively reserves full approved
maximum per call before a once-only transaction dispatch; no retries/refunds after uncertain
egress. An allocation is valid only with objective evidence its maximum provider billed tokens
are independently bounded and funds are isolated inside already-approved Free capacity.
Do not guess provider ceilings. Multiple allocation IDs require centrally enforced nonoverlapping shares.
The 30-second UTC guard reduces crossover; Firestore cannot atomically coordinate with HTTP or
provider accounting. Firestore concurrency/Free/provisioning have not been verified with live services.

Without configured calibration use score_only; valid scores still emit only hold. A future
qualified_gate requires matching deployment and pinned Firestore policy, calibration reference,
owner-approved risk threshold and explicit `accept_exact_request_with_conservative_bound` policy.
Provisions must be authorized using the owner-controlled server path, never by accepting caller fields.
Authenticated POST `/internal/editorial-fulltext-preflight/receipt` reads exact current evidence
for the supplied identity/policy digest/request digest; mismatches or superseded policy reject.
The endpoint does not write article text to storage and never releases a page by itself.

Run offline: `node scripts/editorial-fulltext-workflow-smoke.js`, `node scripts/cloud-decision-smoke.js`,
and `node scripts/editorial-workflow-auth-smoke.js`. The integration uses in-memory Firestore and a mocked
outbound response; the passing cutoff in fixtures is synthetic, not permission for production.
