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

本番移行の完了と読み戻しを確認するまでは、従来の保存手順を失効させない。
