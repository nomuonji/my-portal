# SIWC direct Actions feasibility test (not production)
Dedicated public-repository branch. No Codespace or SSH. No paid API fallback.
The push of a request file runs an unauthenticated preflight. Only a first-attempt push by
nomuonji containing [SIWC-ONE-SHOT] may run the smoke job, which additionally requires a
protected environment named siwc-direct-test. Restrict deployments to this exact branch.
Use a separate locally authorized short-lived access token, no refresh token, ID token,
My Portal access key or other credentials in Actions. Never print or commit credentials.
Delete the environment secret immediately after the job and revoke the separate local session.
Public logs show only static markers, HTTP status and aggregate usage.
Do not use if extra ChatGPT credits are enabled. The experiment is not a quota bypass.

OpenAI documents SIWC for open-source/local apps and self-hosted VMs; GitHub-hosted
Actions is not explicitly covered. Do not treat this test as official approval or a
long-term deployment. No persistent token refresh is implemented, and existing Codespace
credentials are not migrated. Do not run the authenticated step until the owner has
reviewed the official usage scope and explicitly authorized the separate test.
Refs: https://developers.openai.com/siwc/token-sharing-open-source
https://developers.openai.com/siwc/token-sharing-open-source/profiles-and-sessions
https://developers.openai.com/siwc/token-sharing-open-source/self-hosted-vms
