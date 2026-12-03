# Netlify direct deployment

Main pushes deploy via GitHub Actions, using the existing Netlify site, token secret and single local CLI build. The existing build checks and explicitly enabled Turso migration remain enabled. Completed consumer-model and prompt migrations have been retired from normal builds; their scripts remain for recovery. Production readback on 2026-12-03 verified the consumer snapshot marker, Flappe v0.2 (current history includes v0.3), and all three prompt destinations with archived source pointers.

The first production run checks the previously successful draft, the published baseline and authorization boundaries, records the previous deployment ID, builds and publishes once, checks the public routes, nine Functions, OAuth/database health and denied unauthenticated requests, then stops Netlify cloud builds through its API and reads back the setting. Failures restore the prior deployment when the failed release is still current, and restore cloud build settings if cutover changed them. The workflow never prints credential values. Subsequent main pushes use the same serialized direct deployment workflow; stale queued releases are skipped. No scheduler or paid-plan change.

Manual draft and production releases remain available through workflow_dispatch. Drafts retain the no-production-migration guard. For emergency recovery, restore the previous deploy in Netlify, re-enable cloud builds, and disable the direct workflow if necessary. Authenticated browser interaction must be verified separately using an actual user session. The pipeline verifies authorization rejection, not a fabricated login. Keep independent CI checks.

Measure actual usage after cutover; CLI deployment avoids Netlify build minutes but does not eliminate deploy/runtime quotas.
