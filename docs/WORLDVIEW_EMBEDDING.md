# 世界観 Embedding / Cloudflare Workers AI
## 本番運用
Cloudflare Workers Free の EmbeddingGemma 2（@cf/google/embeddinggemma-2、768次元）で現在の全10種の自己モデル記録を索引化する。Tursoを引き続き使用し、Vectorizeや有料サーバーは追加しない。検索クエリも同じ提供元・モデル・次元・タスクプレフィックスで生成する。クラウドモデルの内部版は固定できないため提供元変更を検知した場合は再索引すること。
### 必須設定（Netlify production の Functions/Runtime）
- WORLDVIEW_CF_ACCOUNT_ID: Cloudflare account ID
- WORLDVIEW_CF_AI_TOKEN: 対象accountのみの Workers AI Read権限を持つAPIトークン（推論エンドポイントの必要権限をDashboardで確認）。Secretに設定しGitやチャットに貼らない。
- WORLDVIEW_CF_FREE_ONLY: Workers Freeプランであることを本人が確認した場合のみ confirmed-free と設定。Paidなら設定しない。Paidへ変更する前にこのフラグを解除する。
設定後に本番を再デプロイし、自己モデルの世界観マップ「ベクトルを更新」を押す、またはMCP self_model_embedding_sync を実行する。初回135断片程度、32断片/リクエスト・最大3並列。GitHub Actionsは本番同期を起動するだけで、私的本文/ベクトルは受け取らない。以後の検索はActions不要。
無料枠は10,000 Neurons/日。公式価格154 Neurons/100万入力token。Freeでは上限超過がエラーになる。Paidでは課金されるため、フラグだけでは契約状態を機械的に保証しない。確認できない場合はAPIを呼ばない。自動アップグレード・有料fallback・リトライなし。
## 検索
self_model_search は依頼目的の自然文を入力し、最大20件のレコードと参照根拠を返す。索引が古い時だけ差分同期を試み、認証・上限・通信エラーでは字句検索と理由を明示する。近さは賛否ではない。本人根拠、AI仮説、参照資料、問いを区別。削除/全消去時に派生索引を消去。現行全レコードが対象で監査履歴は別管理。
## 保存
元のデータは selfModelRecords、manifestは selfModels、80断片ずつのベクトルは selfModelEmbeddingShards。正本revision・全ID・断片・SHA-256・次元・正規化をトランザクションで検証する。初回/変更量200断片超は安全停止（現在の規模では問題なし）。検索は既存ベクトルと全768次元の内積、UIはPCA投影。旧Ruriベクトルを混ぜない。
## プライバシー
本人承認のCloudflare Workers AIへの推論送信のみ。モデル公式ページはZero data retentionと明記。APIキー・本文・ベクトルを公開ログやGitに出さない。ローカルPython CLIは別の代替経路で、クラウド索引に混ぜない。
公式: https://developers.cloudflare.com/workers-ai/models/embeddinggemma-2/ と https://developers.cloudflare.com/workers-ai/platform/pricing/
