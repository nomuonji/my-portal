# 横断知識ベクトル索引 v1（試験導入）
目的は最終出力の改善、特に異なる表現で記録された過去の解決策と反証を発見すること。既存knowledge_resolveの字句結果・承認済みSkill/Pack解決・決定時read pointer・条件チェックを変更しない。
- 対象：既存のSkill/Pack/Context/active problem/researchの検索用メタデータ、Agent Memoryの最新1000件以内（原文の観測・適用・推論・検証・反例の短い抜粋）、active contextごと最新100操作・全体350件以内の完了済み改善操作。未評価native runは除外。自己モデル・秘書部屋などは対象外。完全な全文索引ではない。範囲と上限を応答に明記。
- 保持：正本ID・投影SHA256・モデル版・量子化ベクトルのみ。Tursoの既存document adapter内の専用派生索引。generic APIから遮断。新規サービス・スケジュールなし。全件および差分はGitHub Actions CPU。元記録は公開しない。以前と同じCloudflare無料枠で検索文だけ埋め込む。
- 同じEmbeddingGemma 2と公開canaryを利用。768次元のint8量子化で検索転送量を削減。source projection hashが同一なら差分再利用。署名付き固定範囲API、ステージの完全性検証、atomic publish、旧shard削除。
- knowledge_resolveにsemanticQuery（機密を含まない一般的な問題メカニズム）を指定した場合だけ、認可付き意味検索を別フィールドsemanticに返す。既存字句結果は維持。検索時、返す候補の現行正本投影を再確認。不一致・削除・非activeは返さない。追加記録の索引鮮度はbuiltAtとcoverageを確認。類似度は採用・本人評価・実行許可ではない。同期はmainの関連変更時または手動dispatchのみ。
- 以降：実検索の比較で関連解決策の発見率、余分なコンテキスト量、実作業の回帰を測定してから自律ルーティングを拡大。Taste、世界モデル、視覚、文体専用モデルの本番索引はこのPRの範囲外。

## 構造記憶との接続
既存の同じローカルCPU索引生成に、現役の型付きentity（ラベル・別名・documented隣接関係の短い投影）を追加する。retiredノード、hypothesis関係は投影に利用しない。別DB・別スケジューラー・外部への原文送信なし。semanticQueryを明示してContextを検索する場合、通常の字句・意味結果とは別にsemantic.structuralCandidatesを返す。最大4件、暫定cosine 0.65、現在投影照合済みのみ。2026-12-12実測7クエリでは正対照4件の最高関連候補0.713以上、無関係な負対照3件の最高候補0.631未満。repository/space/tool/referenceは概念候補から除き、正本グラフの厳密な参照先として保持する。閾値は少数対照での暫定設定であって関連確率や汎用精度の証明ではない。候補のreadは正本world_map_getであり、自動的な権限・scope割当・収益帰属・採用はしない。旧索引の場合not_indexedと明示する。実際の類似度・正負対照の検証後に閾値を改訂する。グラフ改訂による新規・変更は既存差分同期で反映。
