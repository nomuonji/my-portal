# On-demand personal Codespace runner

Dedicated operations branch `ops/siwc-codespace`. Public repository, standard Linux GitHub-hosted runner; no scheduled wakeups, keep-alives, Netlify build, or LLM inference in Actions. The existing dedicated Codespace `super-duper-waddle-r6jpx4r676jcx6jx` runs the owner's already-authorized SIWC app. ChatGPT and My Portal credentials remain inside that VM. Do not rebuild or delete it as part of routine execution.

## Owner setup (one time)

1. Confirm Codespaces billing will stop at the included quota (no paid overage), and use the smallest adequate machine and shortest practical idle timeout. Stopped Codespaces still consume storage. No paid fallback.
2. Create a short-lived classic PAT with the `codespace` scope only. Do not paste it into chat or source code. This scope grants broad control over the owner's Codespaces; revoke it when no longer needed.
3. In Settings > Environments of `nomuonji/my-portal`, create environment `siwc-codespace`. Restrict its deployment branches to the exact branch `ops/siwc-codespace` (Selected branches and tags, branch rule). Do not allow PRs or other branches; restrict repository write access to trusted maintainers. Store `SIWC_CODESPACE_TOKEN` as an environment secret there (not a repository-wide secret). If the previous repository-wide secret exists, remove it after setting the environment secret. PowerShell: `gh secret set SIWC_CODESPACE_TOKEN --env siwc-codespace -R nomuonji/my-portal`. Use the interactive secret prompt.
4. Tell the chat that setup is complete. Do not share the PAT or SSH private key. The workflow generates a disposable SSH key pair in the Actions runner and uses the GitHub CLI Codespaces SSH relay. No personal SSH key is uploaded.

## Control protocol

A new unique request committed to `.siwc/request.json` on the operations branch triggers the workflow. Do not commit credentials. First use `{"protocol":"siwc-codespace-v1","action":"probe","freeOnlyConfirmed":true,"requestId":"unique-id"}` only after the owner confirms the billing and secret setup. Probe verifies the target owner/repository, starts the VM if stopped, connects over SSH, applies the compatible runner update, and stops the VM. It does not call the model. Required log markers: CODESPACE AVAILABLE, SSH CONTROLLER READY, PROBE_OK, CODESPACE SHUTDOWN VERIFIED. A successful run alone does not prove that future model calls will work.

After a successful probe, use action `drain` with a new request ID and actual queued SS-05 fixed experiments in My Portal. The bounded runner consumes the queue, omits startup smoke inference, and returns when no queued work remains. Confirm completion via the My Portal queue and native execution ledger, and verify actual VM shutdown through the workflow. Do not re-run a failed attempt automatically. Do not submit extra queue items if a previous drain remains active. Model and inventory limits remain intact.

## Safety and limits

The workflow verifies the existing target, refuses unexpected lifecycle states, and obtains a remote controller lock before modifying the installed runner. It asks only the known old vm-serve process to exit gracefully and refuses conflicting processes or pending recovery journals. Existing session files are not replaced. If an already-running VM cannot be safely acquired, it is not automatically stopped. The stop step runs after errors if the workflow started the VM or acquired ownership, and polls for Shutdown. Forced cancellation, outage or failure before ownership may prevent cleanup: inspect the Codespaces UI if shutdown is not confirmed. The idle timeout is the fallback; never bypass it.

No raw remote logs, access tokens, prompts, or model bodies are published in Actions logs; only stage markers and exit codes are printed. Actual experimental results and provider receipts are in My Portal. The PAT is available only to lifecycle steps and is not intentionally transferred over SSH. SSH key files are removed at step exit; the hosted runner is disposable. GitHub may retain a now-unusable public key in the VM. Never forward an agent or expose an SSH port publicly.

First real Actions lifecycle run still requires the owner's one-time environment/PAT setup. The existing Windows-to-Codespace SSH and SIWC generation path were tested separately, not this hosted workflow.

## Bounded parallel generation (2026-11-30)

The owner requested optimization subject to compliance and no extra charges.
Only existing owner-authorized SS-05 immutable plans on the dedicated personal VM
are eligible. Max two independent inference requests per wave, one shared account,
one existing model; no limit discovery, automatic concurrency increase, account/token
rotation, paid fallback or retry on provider failure. Two is a local conservative
choice, not an OpenAI-certified safe threshold. A single request remains the default
for non-VM/local batch mode. The VM refreshes once per wave and serializes preparation,
journaling and ledger recording. Each wave is awaited completely before another
wave begins. Completed siblings are recorded even when another inference fails.

A private siwc-drain.guard file is created before the drain and removed only on
clean return. Failed/aborted drains block subsequent automatic execution, including
across VM restarts. The owner must inspect the queue, provider limits and any
pending encrypted journals before removing the guard; never remove it just to
repeat a rate-limited request. No automatic reset interval is inferred. See:
https://openai.com/policies/sign-in-with-chatgpt-terms/
https://developers.openai.com/siwc/token-sharing-open-source/errors-and-recovery
Check ChatGPT Settings > Usage for application-specific limits and paid credits.
If a usage limit is reached, pause until the owner confirms that usage is available.
No additional scheduled wakeups are installed. Batch all approved jobs before
one wake-up and stop after queue drain. An eight-minute SSH bound still applies.
Only public source packets and nonconfidential experimental Skills; no external
generic API, distribution of credentials, or automatic posting.

The update runs no-inference mock checks against the patched runner before replacing
it. A successful mock check proves concurrency and refresh control for the helper,
not real provider capacity or account safety.

## Ledger range repair (2026-11-30)

The native list endpoint returns at most 100 rows, but its `count` and `unharvested` aggregates cover all history. The runner now validates those aggregates without requiring the visible window to contain every record. Stable request-key reservation in the server transaction is the duplicate authority: a replay, absent lease, or malformed preparation never reaches model inference. The existing 48-unharvested cap, single active lease, and provider stop rules remain intact. No historical runs are deleted. A one-time no-inference probe may archive only the specifically owner-reviewed local guard from Actions run 46397183447; other guards and the original failed queue remain intact. The probe tests 100, 101 and 10000-row summary counts and rejects replay/malformed receipts before installing the patch. These mock tests do not prove live throughput or provider capacity.
