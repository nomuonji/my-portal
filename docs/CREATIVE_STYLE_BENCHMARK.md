# 文体・センスベクトルの診断（未採用）
目的は投稿の最終品質。過去本人採否を予測できるだけでは創作改善・文体の純粋性・市場反応の証拠としない。
- 初期診断：2026-12-07、既存の直近111件（二値評価のみ、合格15、不合格96）。同run・同materialKey・共通source IDを近傍から除外。文字bigram AUROC .455、長さ .557、機能語/語尾/句読点/文字種/長さ .718、等重み混合 .579。文体上位23件のうち7件合格（全体15/111）。ID順後半34件では合格4件、文体AUROC .725。小標本・観測的で原因を特定しない。固定閾値の再現率が低いので判定ゲートに採用しない。
- 次の比較：全既存本人ratedのpass/fail完成原稿を対象。同一本文の重複は全件除外、モデルの入力限度超も共通除外。ラベル・理由・題材IDはencoder入力に入れない。文字bigram、軽量文体特徴、EmbeddingGemma 2、mStyleDistance（日本語含む多言語文体embedding）、等重み混合。固定3近傍/クラスの平均類似度差。各run/source/material共有を除外し、ID順末尾30%も評価。ID順は実際の評価日時と同じとは限らない。真の異題材・独立性は保証されず、反復研究の選択バイアスもある。
- 取得は固定dojoの署名付きread-only API。本文・ラベルはActions内pipeのみ。モデル重みを先に取得し、推論はoffline、非公開入力・ベクトル・個別結果のログ/Artifacts/コミット/モデル保存なし。GitHub標準public runner、Cloudflareその他有料推論なし。既存worldview索引は変更しない。APIは期限付き署名・固定source・容量制限・owner解決・no-store。
- 有用性の判定：AUC/AP、上位候補の合格率、同run/同source/同materialの正負順位、ID順holdout、母数・欠損。良ければ候補原文選択と生成後の比較に限定し、実生成を現行方式と比較する。低ければ採用しない。承認版・本人判定・公開を変更しない。
参考: https://aclanthology.org/2025.findings-acl.869/ / https://huggingface.co/StyleDistance/mstyledistance

## 試験用の文体近傍原文取得
referenceMode=style を self_model_creative_references に明示指定すると、従来casebookの合格稿（または指定済みstyleAnchorId）を起点に、mStyleDistanceの事前計算近傍から合格・不合格原文を選ぶ。同run・material・source・同本文を除外。文字予算は共通。既存原稿を検索seedとする方式であり、未知の文章をリアルタイムに文体embeddingする方式ではない。ベクトル推論は既存Actions CPUだけ、保持する派生データは参照ID・本文ハッシュ・採否・近傍スコアのみ。検索時は現行本文と採否、同グループ除外を再確認。取得不能時は理由付き字句casebook。正式な制作Pack・合否ゲートには未採用。最終成果は同条件の実制作と本人評価で判定する。

## 嗜好方向の比較（実験）
全体重心差、共通run/material/sourceの正負差分（連結成分を等重み）、固定正則化の差分ridgeを、従来3近傍差と比較。学習と評価を連結成分単位で分離、ID順70/30では境界にまたがる全訓練成分を除外。mStyleDistance、意味、軽量文体特徴を別々に測る。未知題材への完全独立は保証しない。回顧的な順位改善と、生成制御効果は異なる。演算 v+αd は幾何学的な目標で、GPT内部注入や文章復号ではない。方向そのものや原文、個別スコアはログに出さず、既存公開runnerでCPU計算。採用なし。近傍索引の既存挙動維持。
