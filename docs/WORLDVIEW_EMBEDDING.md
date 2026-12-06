# 世界観 Embedding — 無料・非公開

## 現行の採用方針

日本語テキストには Ruri v3 310m（768次元、Apache-2.0）を暫定採用。2026-12-07 JSTの合成データ12問の実測では Ruri 9/12、Google EmbeddingGemma 2 8/12、multilingual-e5-small 6/12 が1位正解、全モデル12/12が3位以内。MRRは0.875、0.833、0.736。この小規模な比較は本人の価値観再現能力や一般的なモデル優劣を証明しない。画像・音声については別途評価し、テキスト専用のRuri空間と混合しない。

検証: https://github.com/nomuonji/my-portal/actions/runs/47681349389

## My Portalで使う（推奨）

1. GitHub Actionsの [Worldview embedding sync (owner-authorized)](https://github.com/nomuonji/my-portal/actions/workflows/worldview-embedding-sync.yml) を開き、mainで Run workflow を押す。
2. 成功後、My Portalの自己モデル → 世界観マップを開く。更新した思想の根拠を確認し、点を選択して全次元のコサイン類似度で近い根拠を探索する。
3. 自己モデルが更新されたらActionsを再実行する。同じモデル・版・原文ハッシュのベクトルは再利用する。

2026-12-07 JSTの本人明示指示により、公開リポジトリのGitHub-hosted runnerへの本人データ投入を許可した。ただし、公開ログ、Artifacts、Git履歴、外部推論APIへの送信は行わない。初回はこの専用workflowのmain追加で起動し、その後はworkflow_dispatchによる任意実行。定期ジョブは新設しない。

- Actionsは既存のNetlify production署名鍵で、操作・本文ハッシュ・期限を束縛した専用HTTPS経路を認証する。TursoとFirebaseのDB認証は本番側に残し、サーバーが固定本人UIDを検証し、自己モデルの現在の自己モデル全10種の記録を取得。履歴・他の個人情報は入力しない。子プロセスにはDB/Netlify認証情報を環境変数で引き継がず、入出力は非公開のプロセス間パイプを用いる。
- 派生インデックスは既存DBの非公開所有者別シャードに保存し、モデル文書には原子的にmanifestを保存する。原文は複製しない。保存前にrevision・全記録ID・断片範囲・SHA-256・モデル版・768次元単位ベクトル・PCA座標を照合する。古い版は閲覧不可。削除時はインデックスも消去する。記録削除・モデル全消去は派生シャードも同一トランザクションで消去する。
- 80断片単位で分割し、同期・DBトランザクションの安全上限として1500断片を設定する。超過時は部分結果を保存せず停止する。公開runnerの利用には本人データが処理中にGitHubのインフラ上に存在するという残余リスクがある。
- ローカル実行は引き続き利用できる。以下は任意の代替手段。

## Windowsで使う（ローカル代替）

1. My Portal → 自己モデル → データ管理 → JSONを保存。原文入りのため非公開のローカルフォルダに保存する。
2. Python 3.12をPCに導入し、my-portalリポジトリを更新する（初回はclone）。
3. リポジトリ内で `powershell -NoProfile -File scripts/start-worldview-embedding.ps1` を実行する。最初だけCPU用の依存ライブラリと公開モデルの重みをダウンロードする。追加APIキーは不要。PowerShellの実行が許可されていない環境では、ポリシーを無効化せず下記CLIを使う。
4. ファイル選択画面で自己モデルのJSONを選び、Git管理・同期フォルダではない出力先を選ぶ。
5. ブラウザで思想マップが開く。点を選択して根拠と類似根拠を確認する。

2回目以降は同じ出力先を選ぶと、モデル・設定が同じで変更されていない断片の計算を省略する。自己モデルが更新されたらJSONを再エクスポートする。

## CLI（Windows / Linux）

初回セットアップ: Python 3.12の専用仮想環境で次を実行する。

```sh
python -m pip install --index-url https://download.pytorch.org/whl/cpu 'torch==2.15.0'
python -m pip install 'sentence-transformers==6.3.0' 'transformers==5.24.0'
python -m pip check
```

GUI: `python scripts/worldview_embedding.py gui`（Tkinterが必要）。

CLIの例（パスは自分の非公開ローカルフォルダに置き換える）。

```sh
python scripts/worldview_embedding.py embed --input /private/self-model.json --output /private/worldview-embeddings.json
python scripts/worldview_embedding.py view --input /private/self-model.json --index /private/worldview-embeddings.json --output /private/worldview-map.html --open
python scripts/worldview_embedding.py search --input /private/self-model.json --index /private/worldview-embeddings.json --query "検索したい自然文"
```

EmbeddingGemma 2を比較する場合のみ、対応するCPU torchvisionとPillowを追加し、`--model gemma2`を指定する。異なるモデルは別の出力先に保存する。公開モデルの取得は通信を伴うが、推論を外部APIに委託しない。

## 設計と限界

- 原典のレコードID・断片の開始/終了位置・SHA-256・モデル/版/次元を保持。全10種の記録を型付きで索引化し、本人根拠・参照資料・AI仮説・モデル記録・問いを明示区分する。リンクIDは意味テキストに混ぜず正本に保持し、観測と参考側面には関連概念名を付与する。未観測の数値はnullのまま。AI仮説を本人発言として使わない。根拠記述が要約の場合は原文と見なさない。
- ベクトルJSONには本文を複製しない。オフラインHTMLには表示用の根拠本文を含む。両方とも私的データであり、共有・クラウド同期・リポジトリ投入を避ける。ローカルファイルの暗号化はOS側の責務。
- 検索はモデル指定の非対称プレフィックスと全次元コサイン類似度。PCAマップは2次元の可視化で、距離が原空間を完全に保存するわけではない。
- 出力元と自己モデルの版、断片ID、テキストのハッシュが一致しない場合は検索・可視化を拒否する。
- 意味が近いことと思想への賛否、価値の重要性は別。既存の自己モデルの明示評価・葛藤・観測を上書きしない。本人固有の再現精度は評価ラベルを使い別途測る。
- 比較用Actionsは合成データ専用。本人データはmain限定の専用同期workflowでのみ処理する。GitHubへのログ・Artifact・Git保存を避け、計算結果は本人認可のMy Portalの既存データストアに戻す。定期起動は追加しない。

## 全件索引 v2

現行レコードは全種類を対象とし、過去の監査イベントは重複と旧判断の混入を避けて対象外。履歴は正本で参照する。検索空間・明示数値軸・正本の参照関係を混同しない。旧v1索引はstale扱いにし、v2を全件再計算する。モデル・表現方式・チャンクハッシュが一致する場合だけ再利用する。可視化で種別フィルタと別記録単位の近傍を提供する。1500断片を超える場合は成功扱いせず、次段階でページ分割された検索・同期に移行する。

同期経路は既存の本番APIに限定した署名付き input/save/verify であり、未署名リクエストは拒否する。HTTP単体の上限は4.5 MB（保存・取得の実効上限は1500断片より小さい場合がある）。上限超過は失敗として扱い、将来はページ分割へ移行する。第三者への公開、ログ出力、外部推論APIは引き続き行わない。
