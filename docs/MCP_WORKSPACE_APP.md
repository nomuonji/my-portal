# My Portal Workspace — ChatGPT MCP Apps

## 自律運転と表示

TODO 画面の「動いて」は、開始要求を記録してから会話に送ります。受領、担当の取得、最初の実操作の報告を別々に表示します。送信後75秒間受領が確認できない場合、画面を開いている間に同じ開始IDで一度だけ再送します。受領済みで仕事の取得がない場合も、5分の受領期限後に一度だけ再送します。送信結果が不明な場合は自動再送しません。本人の未整理の依頼を先に確認し、採用済みの仕事と未採用の候補を区別します。画面の候補は実行許可を意味しません。会話側で担当、停止条件、実物を照合してから着手します。

既存の継続目標があればその範囲を維持します。目標機能が利用できない場合、会話が終了した後の継続は保証されません。画面を開く操作だけで仕事の採用、公開、定期タスクの作成は行いません。送信結果が不明な場合は自動再送せず、会話で確認できます。

開始要求は My Portal の workspace_autonomy_launch に記録します。会話側は accept で取得した受領証を claim または no_work に渡します。重複した応答は受領できず、既に取得された仕事を再送で奪いません。claim 後は同じ応答で実操作を行い、report に根拠を残します。停止要求は担当の停止完了を保証しません。記録ツールが利用できない場合は既存の work_item_claim を使い、記録不能を伝えます。開始要求は定期実行や外部エージェントの生成を行いません。会話の起動はホストの対応に依存します。

暗色表示を初期値にし、切り替えた設定は対応するブラウザに保存します。従来の表示設定からの更新時は一度暗色に戻ります。

The authenticated sidebar **道場統括 / スキル道場** is an interactive *training workbench*; the original **Projects / Context** tab remains available. Existing OAuth and the `ui://my-portal/workspace.html` entrypoint remain unchanged.

## Dojo Command Center

The default **道場統括** tab is the on-demand front door. Its review queue shows dojo training trials only, up to three cards per page, interleaved across up to three active dojo groups. The existing reserved read-only `portal_workspace_contexts({projectId:"dojo:__queue"})` returns trial entries, their pending count, separate dojo outcome confirmations, and per-base errors. Submarine haul cards, counts and evaluation actions belong on the existing /exploration-center?legacy=1 feedback screen; they are not fetched by the Workspace review queue. Linked fleet status is still checked when selecting dojos for dispatch.

- Images and links: use the actual trial image URL plus safe HTTPS links in the body/ref. Existing origin allowlist and link fallback apply. No external image proxy or guessed thumbnail.
- Batch review: trial verdicts use `exploration_trial_rate`, grouped by base ID, with the composite base ID/trial ID key. Verify saved trials from fresh dojo detail. Ambiguous writes lock the affected card until explicit successful reload; clear the uncertain staged selection instead of silently replaying it. Submarine feedback and canonical data remain unchanged.
- Dispatch: `portal_workspace_contexts({projectId:"dojo:__dispatch"})` checks the actual linked active fleet as well as trial and outcome queues, excluding pending trials, five or more candidate hauls on any linked ship, five or more pending confirmations, active sorties and recent open runs. Canonical indexing is reconciled on the existing 15 minute cadence via a lightweight internal status read (no gear bodies); genuinely unavailable ship state blocks its associated dojo. Read fresh ship and dojo gates at selection, skip invalidated candidates, refill to at most three distinct release targets. Stale open runs (at least two hours without an update) may be offered as **resume** candidates, not claimed or taken over by the UI. The agent must independently verify state and follow existing recovery rules.
- Start or save-and-continue requests use `ui/update-model-context` and explicit user-triggered `ui/message`. The model executes in the conversation; the handoff requires a changed sourcing route after unsuccessful research, closing completed or abandoned runs and continuing until a reviewable registered result or a genuine existing stopping condition. No independent subagent, scheduled job or external LLM is created. A message acknowledgement is not proof of completion. Manual context handoff remains available. No automatic retry of uncertain sends.
- Dojo outcome confirmations remain a separate explicit conversation handoff; no new approval authority. The same canonical storage, thresholds and version gates remain unchanged.

## Skill Dojo workbench

- **道場一覧 / 検索 / フィルタ**: all active dojos, those with pending trial/outcome evaluations, and those showing a sustained failure streak. Summary data comes from the established `portal_workspace_open({})` tool, backed by `exploration_base_list({status:"active"})`. Display counts distinguish **見本の評価待ち** (`loop.awaiting`) from **成果の確認待ち** (`outcome.awaitingConfirmation`).
- **進行状況**: method version, currently released skill, number of runs, ratings, pass rate, current/previous skill performance (with sample sizes), outstanding run / warnings, whether research is required before the next sample, previous run and proposed next action.
- **錬成を進める**: choose research/hypothesis verification, evidence-backed sample generation, or failure/calibration analysis. A selection becomes an explicit `ui/update-model-context` handoff; training starts **only after the user submits the message**. When the canonical dojo gate requires research, sample generation is disabled in the selector.
- **見本を評価**: expands up to five pending trial samples from the compact projection of `exploration_base_get({id,view:"brief"})` served by the existing `portal_workspace_contexts({projectId:"dojo:<id>"})`. Shows the real trial body and a source link when safe. The user explicitly clicks 合格 / 惜しい / ボツ, optionally adds a short note, and then **この評価を保存**. This calls the existing `exploration_trial_rate` with the exact trial ID, a verbatim representation of the user's selected verdict/note, and `failStage:"unknown"`. The app then reads back the same compact projection to verify that the trial has left the awaiting queue before showing success or updating stats. A tool error never counts as a rating. If the write may have committed but readback failed, saving that trial is blocked until the user explicitly refreshes, to avoid accidental duplicate feedback.
- **成果の確認待ち**: distinct from trials; it remains a **conversation handoff** so the existing confirmation flow, provenance, and user-approval gates are preserved. Never call `exploration_trial_rate` to confirm an unrelated outcome.
- **仮説・改善**: display current hypothesis candidates and their historical rating counts without treating self-scoring as success. Pick one hypothesis to include its ID in an investigation handoff.
- **手動更新** refreshes the currently selected dojo. Selection state is ephemeral in the iframe. No scheduled job, background agent, or Work Item is created. The command-center start is an explicit conversation message, not a background worker.

## MCP compatibility

The initial Dojo UI called two new app-only tool names, which existing ChatGPT connections cached as unknown. To prevent recurrence, the global app still uses the **registered** `portal_workspace_open` and `portal_workspace_contexts`. The UI requests selected-dojo details through the already-registered `portal_workspace_contexts` tool, using the reserved `dojo:<id>` scope. The server internally calls canonical `exploration_base_get` and returns only a small read-only projection (pending trial bodies, observed ratings, gates, selected hypotheses, next action), avoiding the 50–210 KB full brief in the iframe. Rating invokes the already-existing `exploration_trial_rate` tool. The original project Context behavior is unchanged for normal project IDs. No additional MCP tool name is introduced. `exploration_trial_rate` is an explicit write, invoked only on the user's confirmation in the UI. All data remains in its canonical dojo store.

The inline vanilla JS app uses standard MCP Apps `ui/initialize`, `tools/call`, and `ui/update-model-context`. It does not contact Netlify or Firestore via browser `fetch`, expose secrets, or add build dependencies. Failed detail calls fall back to a list summary with conversation handoff, rather than silently displaying invented records.

## Verification

1. Parse the embedded HTML JavaScript and check tool call names against the registered MCP actions.
2. Use representative dojo snapshots including a dojo with pending trials, a dojo that requires research before another sample, and one with an outcome awaiting confirmation.
3. Exercise the mock iframe bridge in a DOM harness: choose the keyword dojo, view three real pending trial bodies, select a verdict and note, simulate `exploration_trial_rate`, read back the changed queue, and confirm that only the chosen trial disappears. Separately exercise hypothesis selection/handoff and the original Context tab.
4. Run the production Netlify preview and CI checks; merge only after suitable checks. After deployment, reopen My Portal Workspace in ChatGPT to refresh its HTML resource.
5. For live acceptance, submit **an actual rating intentionally** in the UI, then independently confirm it appears in `exploration_base_get`. Do **not** perform a write to production merely as a smoke test.

## Rules of evidence

All percentages are computed by the canonical server and include their evaluated sample sizes, not invented AI self-assessments. The user selects the verdict. AI may investigate and prepare samples, but may not forge user approval or loosen dojo stopping criteria. Repo branch changes alone do not prove a Netlify deployment or host rendering.


## 自律運転と表示

Workspace の「今日の仕事」は既存の判断台帳を読み、直接依頼、着手可能な採用済み仕事、根拠を確認した候補、再評価の必要な候補を表示する。画面を開くだけではメッセージや承認を送信しない。「動いて」で会話へ継続実行を明示的に指示し、停止も会話へ送る。会話側は最新の依頼、担当、権限と停止条件を再確認する。送信応答が不明な場合は自動再送しない。実行や停止の完了は会話側の実績で確認する。

Workspace 自体はバックグラウンドの実行環境を持たない。利用可能な継続目標機能を会話側で利用し、定期タスクは作成しない。画面が再表示された際は一覧を読み直す。候補の採否や権限は変更しない。

表示は初期状態をダークにする。明るい表示への切替はブラウザ保存が可能な場合に維持し、保存できない環境でも現在の表示は切り替える。
