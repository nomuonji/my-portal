# 継続探索：候補・評価DB

Contextは目的・現在地・条件の正本。候補と採点履歴は同じDocumentDBの独立したコレクション
`explorationCandidatePools/{contextId}/candidates/{candidateId}/evaluations/{evaluationId}`
に記録する。別DBサービスや定期ジョブを追加しない。

- 候補一覧は候補名、最新提出点、評価件数などの小さな投影。必要な候補だけ詳細を取得する。
- 評価は追記式。初回、再評価、条件別採点、根拠照合、障害を上書きしない。
- 既存の条件一覧をIDとrevisionで参照。評価時のスナップショットを保持し、後日の条件改訂で過去の意味を変えない。
- Clefの未校正値は正式合格・採用・公開権限ではない。既存閾値や必須条件は変更しない。
- 旧記録のモデル、日時、条件版、スコア等が不明ならnull。対照実験は既定一覧から除外する。

## MCPの手順
1. `exploration_conditions_get` に contextId を渡して現行条件を読む。
2. `exploration_candidate_list` で必要な候補だけ検索する（query、sort、cursor、limit）。
3. 新しい候補または再評価は `exploration_candidate_rank`。candidateIdは同じ候補で維持し、evaluationIdは評価ごとに一意。expectedRevisionは取得した条件版、conditionIdは評価する条件のID。総合判定ではconditionIdを省略する。rankには公開・非機密の抽象化した入力だけを明示し、evidenceには内部で保持する根拠を記す。条件本文・内部根拠・候補名は自動で外部送信されない。
4. `exploration_candidate_record` は既に得た実測値、失敗、根拠照合（assessment:true、judgments）、9軸診断の追記に利用する。架空の値を作らない。
5. `exploration_candidate_get` で個別評価の読み戻し。ページング対応。

同じevaluationIdでの再送は同一記録を保持し、異なる内容の上書きを拒否する。
条件の変更時は再取得して新しい評価IDで実行する。
実測値はprovider-result、手動転記はcaller-reported、旧記録はlegacy-event等で区別する。

## 旧錬金ログ移行の完了証跡
2026-12-10の本番[リリース検証](https://github.com/nomuonji/my-portal/actions/runs/48397827038)で110候補・3対照・125評価・384条件比較を全項目照合し、原典不変を確認。退役前の現行DB読取り（3ページ）でも同一113レコード・125評価・384条件比較を確認した。移行用のMCP/HTTP/UI/リリース操作・専用スクリプトは退役し、過去の実行コードはGit commit `758b572340d305e25f50956a945f3cef230b2091` に保存。原イベント・候補・評価・出典・不明値は変更しない。通常list/getで履歴閲覧でき、復旧が必要なら過去版・原典・実DBを照合した別途承認の修復で対応する。

## 探索センターへの段階移行（EC-01〜05）

- `/exploration-center` は新しい一覧。旧艦・既存Contextから読み取り専用のタスク投影を作る。新規登録は既存Contextに domain `exploration-task`（分類は `exploration-group:revenue|taste|asset`）を付与する。新規DBサービスを作らない。
- 候補・評価は上記と同じDocumentDB。各Contextに採否条件が整備されている場合のみ既存候補画面を再利用。未整備のタスクを0点/不合格にしない。
- SS-05は能力改善・制作に接続する。旧URL・実行契約・履歴・本人評価・スケジュールは変更しない。既存艦候補は元の専門正本・本人評価と同じ実装を参照し、重複移行しない。共通候補IDはContext候補の現行APIで利用可能。#387で統一実行APIを公開し、旧経路は互換に限定した。

エージェントは owner-authorized `exploration_center_list` で一覧を取得し、選択したContextの条件や旧実行契約のみ読む。一覧は出航・新規艦作成・候補移行を実行しない。

### 新しいContext探索実行
条件を取得後、`exploration_center_run_start` でrunId、条件版、今回の目的・実際に使うSkill/Pack参照を登録する。候補record/rankに同じrunIdを付与すると評価件数が原子的に増える。終了は`exploration_center_run_finish`で実際の結果・次の操作を記録する。不合格候補のみなら no_qualifying_candidate、障害はblocked、中断はinterrupted。candidate_reviewは評価があることを必要とするが合格を意味しない。run終了は親探索の終了ではない。1 Contextにつき同時openは1件。旧艦とは二重起動しない。通常の入口は統一task API。

### 共通候補ID
候補の原典・専門Operator上のIDが同一だと確認できたときは `exploration_candidate_identity_link` で安定したcanonicalRefを登録する。候補の同一性を曖昧なタイトルで推定しない。同じDBの共通identityとContext別の候補参照を結び、条件版・評価結果はContextごとに維持する。`exploration_candidate_identity_get` で評価先のみ検索できる。既存候補は後から明示的にリンク可能で、旧評価は書き換えない。同じ条件Context内で別候補が同一refにリンク済みなら拒否し既存candidateIdを返す。旧候補の自動統合は行わない。

旧UIへの入口も新URLに統合。/submarines は旧 id/sub/view を保った /exploration-center?legacy=1 へのリダイレクト。旧成果評価コンポーネントは移行互換として内部で再利用し、本人の評価操作・専門正本をそのまま保持する。海図・装備・本人評価・履歴は現役の専門機能であり、旧名称を理由に削除しない。

新規rank/recordに canonicalRef を指定すると、共通IDとContext内候補参照を評価と同一トランザクションで登録する。既存の参照は identity_get の canonicalRef で先に解決し、同一Contextでは既存candidateIdを再利用する。条件版/評価の履歴は保持。

### 再送・実行終了・履歴閲覧
rank は provider 実行前に `rankRequests/{evaluationId}` を原子的に確保する。同じIDと同じ入力の並行再送は pending、完了後は同じ保存済み結果を返す。異なる入力は拒否。実行途中で終了したrunへの遅着結果は `lateResult` を付けて評価履歴に残し、終了済みrunの集計と次runを変更しない。終了時の未完了件数は pendingRankCountAtFinish。プロセス喪失など結果不明の予約は自動再送しない（重複課金防止）。履歴list/getは条件の削除・変更・archived化に依存しない。新評価には現行の有効条件が引き続き必要。

### 統一実行契約
`exploration_center_task_get/start/finish/candidates` は一覧の taskId (`legacy:<id>` / `context:<id>`) を受け、既存の唯一の正本・実行ロックへ振り分ける。旧艦の契約・装備・本人評価は内部アダプターに残し、旧APIは互換のみ。新旧開始の競合で勝者を中断しない。SS-05制作・private scopeは対象外。既存専門候補は原典参照を維持し、未採点とAIスコアを区別する。Contextの採否条件は現行の条件正本を使用する。

## ループタスク
`/loop-tasks`（旧 `/persistent-tasks` は同一画面への query/hash 保持リダイレクト）は探索・制作・研究・改善・監視・収集の上位索引。探索は `/exploration-center` の既存実行・候補評価機能をそのまま利用する。SS-05は制作であり汎用探索APIから起動しない。その他の活動は明示的なContext参照と担当正本へ接続する。`persistent_task_list/get` は読取専用で、定期化や新しい実行台帳を作らない。活動の分類は主分類＋関連分類、重複集計なし。登録状態、起動方式、実行状態を区別し、未確認は未確認のまま表示する。共通 `loopProtocol` は成果ループと方法改善ループ、1周内の続行/区切りの根拠、単一のループプロンプトへの参照を持つ。既存の実行・評価DBを再利用し、ChatSequelの外部起動と実際の一周内成果を区別する。プロンプト本文・版はPrompt DB。実際の担当タスク内でプロンプトが問題と判明した場合だけ、そのタスクの既存改善記録で原因識別・比較・検証を行い、必要な改訂を単一カードへ反映する。`prompt-library` の `loop-prompt-effectiveness` は保留中の評価軸参照であり、独立タスク・独立起動先ではない。起動や終了の強制・新規台帳・スケジュールは追加しない。

追加登録は既存Contextに `persistent-task` と一つの `persistent-type:production|research|improvement|monitoring|collection` を付ける。探索の追加は従来の exploration-task。既存探索と重複するContextは一件として保持し、曖昧な複数主分類や非公開領域は表示しない。タグは実行・定期化の承認ではない。

### 互換経路の退役条件（2026-12-10）
通常の導線は上位一覧 /persistent-tasks と探索の成果画面 /exploration-center?legacy=1。旧URLは外部ブックマーク互換のリダイレクトだけとし、新規リンクに使用しない。旧 submarine_list/get/sortie_start/sortie_finish/haul_list は旧接続・専門契約・横断評価の実依存に限定。旧名称の内部storeは新APIも呼ぶ唯一の現役実装であり、別エンジンではない。
- 旧ルート削除：外部/既存クライアントの参照、query/hash保存、本人評価の導線を確認。内部リンク移行後も必要なブックマーク互換だけを残す。
- 旧探索API削除：既存runner/Skill/Pack/外部クライアントの通常探索呼出元を後継へ移し、開runなし・新旧結果/評価・権限・回帰・本番実行の一致を確認する。SS-05、本人評価、艦の変更契約、全体稼働投影などに必要なAPIは独立移行まで現役。互換名称だけを理由に削除しない。
- 旧画面の実装削除：候補表示だけでなく本人評価の全action、確定/保留/棄却、専門正本への反映、装備/版/実行履歴、SS-05専門操作を後継で実装・本番検証し、元データを保持する。現状の共有コンポーネントは現役なので、単純削除しない。
- 旧移行処理は完了証跡と現行DB照合後に退役済み。原典と履歴は保存し、再移行の操作を常設しない。
依存が残る理由と次の解消操作は既存 exploration-center Context に保持。当該機能の開発・保守担当が改修時に条件成立の実証を確認する。Dreamingは記憶・知識整理を主務とし、退役棚卸し・依存調査・実装削除・回帰試験を担当しない。偶然発見した問題のみ必要時に担当正本へ引き継ぐ。追加の管理DB、定期監視、全件毎回監査は作らない。

## 本人評価（AI評価とは独立）
本人の明示評価だけを `candidates/{candidateId}/humanFeedback/{feedbackId}` に追記。個別／明示ID集合への一括評価、原文・実際の評価日時・記録日時・根拠イベント・評価時AIスコアを保持し、最新本人評価を候補一覧に投影する。合格・ボツ・惜しい・取消は採用・公開権限とは異なる。AI評価・候補の更新は本人評価を消去しない。対照や新規候補に旧一括評価を広げない。MCP `exploration_candidate_feedback_record` は明示候補ID最大50件、同一feedbackIdの同一内容再送は冪等、異内容は拒否。既存Context履歴に保存済みの本人評価を移す際は固定ID・原文・元イベント・observedAtを使い、個別の後続評価を上書きしない。`exploration_candidate_feedback_list` で履歴をページングし、候補list/getのlatestHumanFeedbackで最新を参照する。UIは本人認証済み操作に限定。
錬金の審査改善ではAL-09の現行基準と本人評価を確認し、高いAI提出点で本人ボツの候補を負対照に用いる。AI点の書換えや本人の評価推測をしない。Clefには非機密に抽象化した失敗機序のみを渡し、本人原文・ID・私的情報を送らない。モデルの重み学習ではない。

## 完成事業案と研究対照の区別（2026-12-11）
錬金のAL-10（Context rev.182）に従い、事業候補は支払者・購買理由・集客・収益出口・競合差・最小実証が一体となった完成案のみ登録。途中稿や比較腕は研究記録または同一完成案の評価履歴へ。2026-12-11の[本番修復](https://github.com/nomuonji/my-portal/actions/runs/48596015624)で49研究記録を候補一覧から除外、57評価履歴と142本人ボツ判定を保持し、通常候補143件を確認。修復専用経路は退役し、実行コードはcommit 90a6df5f3160f66b27cb44ab59b678342317ff50 に保持。研究対照への再評価書込による通常候補への復帰は拒否する。実事業案としての正式採用・合否閾値は変更しない。
