# Exact Git preview proof writer (unwired)
This additive patch applies after My Portal draft PR #439, head
196cbcfe762bc646ab69a6638ed01a93608674f6. It leaves the PR and provisioned
infrastructure unchanged. It creates no endpoint or authorization. Actual writes
require a registered, server-owned transactional authority adapter.

The internal input identifies task ID, exact revision and canonical target URL only.
The adapter independently obtains the active Sites Operator task and expected
repository/head/base/target, the protected exact-render capture (render-tree ID,
HTML SHA, normalized full-body SHA/length), currently approved policy, and a bound
approval from an entrusted editorial/privacy reviewer separate from build capture.
The approval must attest actual completed privacy review of this exact Git-rendered
artifact, non-sensitive public-intended text, and authorization for existing Clef
processing. Ordinary low-risk work need not ask the user for repeat per-article
approval when an authorized editorial signer can make that attestation; existing
special holds continue to apply. Request booleans, old excerpt checks, a PR artifact,
and the unrelated Public CMS draft/Method approval cannot substitute.

The adapter must validate each source's authenticated identity and put all reads
and the conditional write against the same current authoritative snapshot; interface
issuer IDs are checks on trusted service records, not bearer authorization. A
cross-service eventual-consistency lookup alone is insufficient: implement an
authoritative CAS/version handshake or leave issuance denied. The write target is
my46FulltextPreviewProof/{SHA256 of the ordered identity values}. No article text,
tokens, credential material or PR-provided code are read/forwarded by this module.
The result is a proof of approved score input, not a Clef score or publication approval.
The scoring path must recheck against fresh canonical authority before any live
provider call; v5's unregistered preview lookup alone does not implement revocation
and current canonical revision checks. The combined patch applies the v2-only check at resolve, reservation, dispatch,
receipt write and authenticated readback. A refresh of the task, capture or approval
cannot inherit an existing reservation even when the article bytes have not changed.
Current trusted policy is part of the same reservation proof pin. Authenticated
score and readback wire shapes are unchanged; the proof digest stays internal.
The production HTTP composition intentionally passes no reader before a genuine
registered adapter is available. It denies all provider calls even if enabled in
error without that adapter. Deploying this code alone cannot activate fulltext scoring.

Missing approved registrations: canonical Sites Operator revision reader/CAS contract,
protected full-render capture issuer, entrusted exact-revision full-draft editorial approval issuer,
and their trusted combining adapter. None were invented or provisioned in this patch.
Run: node scripts/fulltext-editorial-proof-writer-smoke.js.
