# On-demand personal Codespace runner

Dedicated branch `ops/siwc-codespace`. No Netlify build, no scheduled wakeups or keep-alives.
The chat queues an existing SS-05 plan through My Portal and writes a unique request to
`.siwc/request.json` on this branch. The workflow wakes exactly the existing
`super-duper-waddle-r6jpx4r676jcx6jx`, checks its owner/repo, runs the already authorized
local ChatGPT-plan runner through GitHub CLI SSH, updates the installed runner if necessary,
drains queued work, and stops the VM. A shutdown readback is required. Existing encrypted
SIWC credentials and My Portal access key stay in the VM; do not place them in Actions secrets.

## One-time setup by owner
- Confirm GitHub Codespaces AND Actions billing settings: stop usage at budget limit,
  no additional paid usage. Free quota is not unlimited. A stopped VM still consumes storage.
- Create a short-lived classic PAT with only `codespace` scope, or a narrower compatible
  token if the full GitHub CLI SSH lifecycle is verified. Never use the full gh login token.
  Save as Actions secret `SIWC_CODESPACE_TOKEN` in nomuonji/my-portal. Do not paste it in chat.
  This token is needed because a repo GITHUB_TOKEN alone cannot control a personal Codespace.
- This workflow is only for the dedicated existing personal execution VM. No unrelated
  development should be running in it. Existing vm-serve is asked to exit gracefully.
- Set Codespaces idle timeout as low as practical as fallback if GitHub Actions is cancelled.
  The workflow has a bounded timeout; a forced cancellation or GitHub outage may prevent
  cleanup. Verify the actual shutdown state, do not infer it from runner exit.
- The automation reads My Portal output_get and submarine_execution_list for actual
  results. The trigger file contains only request metadata, never credentials or works.

Actions uses its own included compute quota. Keep batches reasonably full to amortize
startup and stop overhead. No additional credits or charge authorization. If quotas,
credentials or provider fail, stop and investigate. No auto retry or paid fallback.

The classic PAT has account-wide Codespaces management scope; use minimal expiry,
rotate/revoke when no longer needed, and protect repository write/workflow access.
The fixed workflow targets only the named VM but this does not technically constrain
a stolen token. Fine-grained lifecycle permissions may be suitable for REST start/stop,
but the SSH relay requires separate validation. E2E requires owner setup.
