# Netlify direct deployment — staged migration

The existing Git-linked production deployment stays enabled until an actual direct draft passes verification. The manual workflow is not a scheduled job.

1. Confirm the existing project and the last published commit. Check Netlify project build status and GitHub Actions settings if no deploy appears after a main push.
2. Configure a Netlify token as the GitHub repository secret NETLIFY_AUTH_TOKEN (never paste it in chat, logs, repository files or workflow inputs). The site ID is fixed to My Portal. Verify that deploy-preview environment variables provide the required frontend configuration and permitted backend access. Do not copy secret values into the build output.
3. Run "Netlify direct deployment (manual)" on main with mode=draft. The CLI runs the existing build script and packages Functions/redirects. Draft mode refuses production migration or an enabled Turso migration. No automatic production switch.
4. Verify the draft: UI login, /imakoko, /self-improvement, authenticated read-only agent-ideas API and MCP bootstrap, functions/redirects, runtime environment, and deploy log. Confirm no production data mutations. If any check fails, keep the Git-linked deployment unchanged.
5. After all checks pass, stop Netlify's Git-triggered builds to prevent duplicate builds. Set repository variable NETLIFY_DIRECT_PRODUCTION_READY=1 only after this verification. Manually run mode=production on main. The same existing build script preserves production-only migrations and all tests; a single netlify deploy --build --context production invocation builds and publishes locally without a second frontend build. Confirm published deploy ID and SHA.
6. Rollback: remove/disable the readiness variable, restore Netlify build status to active, and retry the known good commit if needed. Do not disable normal CI or delete previous deployments.

No production credential or automatic publishing settings have been changed by this migration preparation. The legacy billing plan may save build minutes; actual savings must be measured after cutover.
