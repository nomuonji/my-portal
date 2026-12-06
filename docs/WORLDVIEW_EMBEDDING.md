# 世界観Embedding：一括生成とリアルタイム検索の分離
- GitHub Actions: 全件・差分生成をCPU推論。Google EmbeddingGemma 2の固定版 f9972ac22e696a105c482202646979e33e4b5a1e、768次元。Cloudflare設定なしで実行可能。
- Turso: 正本selfModelRecords、manifest selfModels、16断片単位selfModelEmbeddingShards。revision、全記録、ハッシュ、正規化、保存後readbackを検証。旧モデルを混ぜない。
- Cloudflare Workers AI: 検索文のみ。本人確認済みWorkers Freeのみ、上限・不一致・未設定では明示した字句検索fallback。毎回の検索で公開の3つのcanaryを同時に変換し、固定ローカル版のqueryベクトルとのcosineが全て0.99以上の場合のみ意味検索を許可。実測前に互換性を断定しない。
- Netlify MCP: self_model_search、self_model_embedding_status。検索から同期ジョブを起動しない。原典・仮説・参照・問いを区別し、関連根拠を返す。
- 初回: main反映で既存同期Actionsを起動。以後は手動workflow_dispatchで差分更新。正本のrevisionが進んで索引が古ければ字句検索を返す。定期ジョブは追加しない。
- Actionsは本番専用署名付きAPIから固定本人のデータを取得し、Pythonにパイプで送る。私的データ・認証・ベクトルをGit/Artifacts/公開ログに出さない。
## 検索設定（初回生成には不要）
Netlify production Functions/Runtime に WORLDVIEW_CF_ACCOUNT_ID、WORLDVIEW_CF_AI_TOKEN（Secret）、WORLDVIEW_CF_FREE_ONLY=confirmed-free を設定。Workers Freeであることを本人確認し、Paidへ変更する前に無効化する。上限10,000 Neurons/日。検索時は検索文と公開canaryのみ送信。
公式: https://developers.cloudflare.com/workers-ai/models/embeddinggemma-2/ と https://developers.cloudflare.com/workers-ai/platform/pricing/

保存通信は署名付きbegin/batch/finalizeに分割（16断片/リクエスト）。全件検証後にmanifestを原子的に公開し、中断した索引は検索に使わない。次回開始時に旧ステージングを清掃し、削除・全消去時にも清掃する。ネットワークエラーは安全な分類だけを出力する。

## 出力品質のための動的コンテキスト
self_model_context: 依頼の非機微な検索文を一度だけ既存の意味検索に渡す。関連記録、根拠、関係するcore軸・観測・未解決の葛藤を、原文を切断せず既定3600文字（1500–12000）の記録配列に収める。件数・根拠種別・省略を明示し、raw embeddingや全件をLLMに渡さない。これは文字予算であり厳密なGPTトークン数ではない。新規DB・定期ジョブなし。文体原典・本人採否・読者モデルは既存の正本から必要分だけ取得し、思想を文体と同一視しない。正式Skill/Packの承認ゲートは変更しない。出力品質への効果は実作品比較で評価する。

self_model_creative_references: バズ投稿の既存casebookを現行承認版に固定して呼び、本人が採否を付けた完成稿の全文・採否原文・版・参照IDだけを独立した文字予算に収める。既存の字句・仮説関連度による選択を再利用（文体専用embeddingは未実装）。思想の参照は本人の世界観が必要な場合だけ別に行う。参考人間投稿の原典と本人採否済みAI稿は混同しない。新規の正本、評価基準、公開経路は設けない。
