# Full-article editorial quality transport (V3)

The existing owner `editorial_quality_check` operation and existing trusted Keywords workflow `/internal/editorial-triage` accept one opt-in request field:

```json
{"nonSensitive":true,"excerpts":["Complete normalized public article body."],"samplePolicyVersion":"full-article-if-fits-v3"}
```

This policy is for genuinely new assessments of one complete normalized selected public article body, not retrying an already assessed revision with a different sample. The caller verifies body completeness, public-source/privacy and version/owner/queue eligibility; the transport cannot attest article identity or approval. It rejects unknown markers, non-singleton arrays, non-normalized or malformed Unicode text, and any content that fails the unchanged full editorial privacy checks. The legacy unmarked request remains up to four excerpts of at most 1800 code points each. The legacy decision_rank compatibility request remains excerpt-only.

- The existing model, reader-value-v3 rubric, two questions per item, provider JSON and byte fingerprints in clef-editorial-payload-contract-v1.json remain byte identical. Singleton provider overhead is 1271 bytes; the exact expanded JSON must fit 16000 UTF-8 bytes. Full policy wire overhead is 85 bytes (includes the marker), with the existing 16000 byte workflow cap. Both caps are checked; there is no truncation, chunking, or fallback at the Portal. The 14729 code point upper bound does not replace the escaped UTF-8 byte check.
- Success retains the existing advisory fields and adds exactly `samplePolicyVersion: "full-article-if-fits-v3"`. Legacy success and all unavailable responses are unchanged. Missing or unknown marker on a required full-body receipt is not validation of that sample.
- Cache identity remains account + model + exact provider JSON, independent of the marker. An identical payload can produce a cached response with zero input tokens/neurons; never treat it as a fresh assessment. Actual input token and neuron values reflect the returned provider usage, not estimated body length.
- Existing signed workflow identity, 64 requests / 500000 wire bytes per run, free-only configuration and provider 402/429 stop are unchanged. The Keywords caller retains its existing daily budget and reserve; no additional request, quota, retry, scheduling, authentication, persistence, or paid fallback is introduced.

Deploy compatible Portal support first, then the corresponding caller. Old clients continue using unmarked bounded excerpts throughout. New clients must require the explicit successful policy marker before recording the expected full sample; if unavailable/mismatched, stop without automatic regrading or sending fallback content. Existing stored grades do not acquire a new sample identity, and no prior pass, fail or refusal is automatically replayed.
