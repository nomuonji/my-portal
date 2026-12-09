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

## 旧錬金ログの移行
`exploration_candidate_migrate_legacy` を contextId=alchemy-system、confirm=false でプレビューする。
確認後、confirm=true、offset=0からnextOffsetがnullになるまで実行する（1バッチ10件）。
確認済みインベントリは候補110・審査器対照3・評価/診断125・条件別384。
原イベントは削除しない。再採点せず、欠損は欠損のまま。件数の異常や解析問題があれば停止する。
フロントのContext詳細「探索候補・評価DB」からも移行・検索・詳細取得が可能。
通常のContext取得に候補一覧や採点履歴を自動結合しない。

旧錬金履歴の移行・全項目読戻しは本番run 48397827038で完了（125評価、110候補、3対照、384条件比較）。通常保存は候補・評価APIへ統一。旧イベントは原典として保存する。移行コマンドは復旧/監査のためだけに保持し、通常実行しない。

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

### 本番移行
#385の本番公開後、明示的なmainリリースマーカー `[exploration-legacy-v1]` の場合のみ、既存Netlify dev:exec production経路で旧錬金履歴を移行する。対象件数・原イベント・評価ID・全項目の読戻しを検証し、集計だけログに出力。新規サービス、権限、定期ジョブ、provider呼び出しなし。再実行は既存IDで冪等。既存固定Contextはタグなしでも正本状態を直接照合する。

### 統一実行契約
`exploration_center_task_get/start/finish/candidates` は一覧の taskId (`legacy:<id>` / `context:<id>`) を受け、既存の唯一の正本・実行ロックへ振り分ける。旧艦の契約・装備・本人評価は内部アダプターに残し、旧APIは互換のみ。新旧開始の競合で勝者を中断しない。SS-05制作・private scopeは対象外。既存専門候補は原典参照を維持し、未採点とAIスコアを区別する。Contextの採否条件は現行の条件正本を使用する。

#386のCLI直DB接続で移行未検証となったため、既存のrelease署名鍵を用いる固定操作へ移行。署名は操作/offset/sourceHash/時刻に限定し、期限120秒、未署名403。対象Context・入力レコードはサーバー固定。実データは外部に返さず、10件ずつ原文由来の行・ハッシュ・候補投影を検証する。既存の正本・権限・費用上限は変更しない。

## 継続タスクセンター
`/persistent-tasks` は探索・制作・研究・改善・監視・収集の上位索引。探索は `/exploration-center` の既存実行・候補評価機能をそのまま利用する。SS-05は制作であり汎用探索APIから起動しない。その他の活動は明示的なContext参照と担当正本へ接続する。`persistent_task_list/get` は読取専用で、定期化や新しい実行台帳を作らない。活動の分類は主分類＋関連分類、重複集計なし。登録状態、起動方式、実行状態を区別し、未確認は未確認のまま表示する。

追加登録は既存Contextに `persistent-task` と一つの `persistent-type:production|research|improvement|monitoring|collection` を付ける。探索の追加は従来の exploration-task。既存探索と重複するContextは一件として保持し、曖昧な複数主分類や非公開領域は表示しない。タグは実行・定期化の承認ではない。

### 互換経路の退役条件（2026-12-10）
通常の導線は上位一覧 /persistent-tasks と探索の成果画面 /exploration-center?legacy=1。旧URLは外部ブックマーク互換のリダイレクトだけとし、新規リンクに使用しない。旧 submarine_list/get/sortie_start/sortie_finish/haul_list は旧接続・専門契約・横断評価の実依存に限定。旧名称の内部storeは新APIも呼ぶ唯一の現役実装であり、別エンジンではない。
- 旧ルート削除：外部/既存クライアントの参照、query/hash保存、本人評価の導線を確認。内部リンク移行後も必要なブックマーク互換だけを残す。
- 旧探索API削除：既存runner/Skill/Pack/外部クライアントの通常探索呼出元を後継へ移し、開runなし・新旧結果/評価・権限・回帰・本番実行の一致を確認する。SS-05、本人評価、艦の変更契約、全体稼働投影などに必要なAPIは独立移行まで現役。互換名称だけを理由に削除しない。
- 旧画面の実装削除：候補表示だけでなく本人評価の全action、確定/保留/棄却、専門正本への反映、装備/版/実行履歴、SS-05専門操作を後継で実装・本番検証し、元データを保持する。現状の共有コンポーネントは現役なので、単純削除しない。
- 旧移行処理削除：復旧・再現に必要な固定原典と照合証跡を保存し、現行DBの移行済み状態・ロールバック・他の呼出元を確認して不要になった一回限りの実行経路を除去する。
依存が残る理由と次の解消操作は既存 exploration-center Context に保持。Dreamingまたは当該機能改修時に条件成立の実証を確認する。追加の管理DB、定期監視、全件毎回監査は作らない。
