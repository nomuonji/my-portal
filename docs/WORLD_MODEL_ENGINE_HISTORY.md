# World Model — 進捗・実装仕様書
Status: ACTIVE / 当面はチャット内半ポリフォニー・モデル拡充を優先 / エンジン稼働・追加実装は保留（2026-12-05 本人指示）
Updated: 2026-12-05 JST
正本: 本書（設計・受入条件・実装進捗）。実際のモデル内容は既存Consumer Models、実験証拠は担当データ/実験記録が正本。本書に私的な本人情報・実際の嗜好本文・認証情報を転載しない。

## 現行の実行方針（2026-12-05 本人指示・以下の旧次手より優先）
当面の成果は、チャットエージェントが既存のモデルを必要に応じて参照し、複数の主体の視点・利害・知識・言語・反応の連鎖を模擬できる半ポリフォニー。マーケティングや創作の実際の課題で役立つモデルの中身を蓄積し、観測・反例・本人評価で改善する。
実行手順の正本は既存Chat Skill `consumer-model-context` rev3以降。Agent Guideから必要時のみ呼び出す。モデルは既存Consumer Modelsを取得し、複製しない。未登録の立場・関係・制度は仮説として扱い、実測と混同しない。本人の私的モデルは分離する。
現段階では独立LLMの起動、実行エンジンの稼働、CLI・外部adapter・追加API/UI・新たな実行基盤の整備は不要。PR309/310までの既存コード、実験・失敗履歴は保持するが、稼働を終了条件にしない。下記P3〜P6の旧エンジン向けの終了条件・次手は将来の参考として凍結し、本人から明示的な再開指示があるまで実装しない。
当面の評価は、参照したモデルの版・根拠が明確で、実際の市場分析や創作に非自明な異なる視点・相互作用が生じるか、単なる一般論や同じ作者の声に収束しないか。合成は実測や独立推論ではない。品質の改善は実作と本人評価で行い、モデル内容の改訂は既存changeGateを維持する。

## 0. 原点と最終目的（変更時は理由と本人の承認を記録）
消費者モデルを蓄積して、まず市場の主体間相互作用をモデル化し、マーケティングのシミュレーションに用いる。その後、社会・文化・制度・人間関係に広げ、コンテンツ制作に活用できる多声的な世界モデルへ発展させる。
ポリフォニーの設計上の意味：複数の登場人物を一つの作者の思想・結論に従属させず、独立した関心・語彙・知識・利害・信念・美意識・矛盾から判断させる。全員が同じ説明口調、同じ価値判断、同じ情報を持つ状態は退行。対立や誤解を安易に解決しない。単なるペルソナ数・長文生成量を進捗と数えない。
本書の world model は社会・市場の作業モデルを意味し、物理世界の予測モデルや実在個人のデジタルツインではない。

## 1. 既存資産と設計判断
- functions/consumerModelStore.js: DocumentDB上のconsumerModels、immutable versions、alias、revision、承認付きsave。これを主体の消費・認識・嗜好の既存正本として利用し、改名・全移行・コピーをしない。
- functions/selfModelStore.js / personalTasteStore.js: 本人の自己理解・評価の別正本。世界モデルへ本人の機微値を混ぜない。私的な正負例は本人向けの創作評価時に限定参照し、公開データや市場実測に転記しない。
- Keywords/Tweets/Sites/Affiliate Operator: 実測・収益・投稿・承認の正本。シミュレーションは操作権限を得ない。
- Context/Work Item: 復元索引・実行管理。進捗の詳細を二重保存しない。
ADR-001: 既存consumer modelを版固定参照する薄い主体アダプタから開始する。一般的なグラフDB、embedding、別の永続DBを先に追加しない。
ADR-002: 数量・金額・在庫・時間・取引の制約は決定論的コード、解釈・発話・判断仮説は将来LLMで生成し、コードで許容性を検査。LLM出力を実測や独立した人間サンプルと数えない。
ADR-003: 校正済み市場推定と創作モードを分離する。未測定のパラメータはunknownまたは明示的シナリオ仮定。生成した人物・出来事は合成データ。予測・創作の評価指標は別。
ADR-004: まずローカルで実行可能な純粋関数とCLI。利用価値が確認できてから既存認証を用いるMCP/UI/永続化。新定期ジョブ・有料API・外部送信を初期実装に含めない。

## 2. 論理モデル（段階的に実装する）
| entity | 主な要素 |
|---|---|
| ActorModel | id/version、根拠・適用範囲・反例、資源、欲望、認識、美意識、言語、倫理、葛藤、行動仮説。既存Consumer Modelへの版付き参照。人間は複数モデルの性質を持ち、固定属性で分類しない。 |
| ActorInstance | 合成主体ID、model refs、状況ごとの資源・知識・役割・状態・履歴。未観測を数値に自動変換しない。 |
| Relationship | from/to、関係種別、方向、条件、時間、観測/仮説、根拠。売買、依存、承認、対立、所属等。 |
| Environment | 市場、商品、価格、在庫、制度、情報経路、時間、外生イベント。 |
| Mechanism | 適用条件、入力、行動候補、状態遷移、制約、反証、版。 |
| Scenario / Run | 入力・固定モデル版・seed/engine版・介入・初期状態・trace・結果・証拠区分。 |
| Observation / Calibration | 実測の出典・時期・母集団・分母・限界、対応する予測、誤差、未観測、反証。 |
| Creative Projection | 主体ごとの知識・独立した目的・語彙・行動ログと矛盾。作者の意図を全員へ強制しない。創作であり予測ではない。 |

出典ラベル: OBSERVED, REPORTED, INFERRED, HYPOTHESIS, COUNTEREVIDENCE, UNKNOWN, SYNTHETIC。本文・状態・行動ルール・数値の由来を別々に扱う。モデル改訂は既存changeGateと本人承認。対照モデルの好みは市場需要の実証ではない。
モデル間の関係は観測可能な仮説として保存する。主体の属性や動機を機微情報から推定しない。実在の個人をターゲティングした政治的説得、差別的選別、詐欺・不安増幅、個人監視に使わない。

## 3. 市場シミュレーションMVP契約
初期実装: functions/worldMarketEngine.js。合成の売り手1、商品1、買い手コホート複数。各コホートは人口・予算・最大支払意思・認知率（全て明示的な仮定）と、任意の版固定Consumer Model参照を持つ。モデル本文から数値を捏造しない。
同一seed・同一入力で同一結果。整数の最小通貨単位で計算、1人最大1個/回、在庫・予算制約、認知と購入を分離。価格/認知/在庫の介入比較を同じseedで行い、取引ログとコホート別結果を返す。売り手の売上≠利益。費用が未入力なら利益はunknown。売上、販売数、残在庫、認知数、購入者数、予算残高を検証。コホート順による割当偏りを避けるためseed付き順序を使用。初期版は単一期間、単一商品、競合・広告費・口コミ・価格弾力性の実測は未対応。
モデル参照アダプタは既存consumerModelStore.getで指定版を解決し、参照不能・版不一致・対照類型の数値化を黙認しない。CLIの合成試験に本番データを要求しない。モデル参照は市場挙動の仮定を自動で真にしない。
受入: ①在庫・金の保存 ②購入不能条件の拒否 ③seed再現 ④価格介入の既知方向（在庫無制約の同一仮定）⑤未知/不正入力を拒否 ⑥モデル版固定と欠落の拒否 ⑦既存テストを壊さない。テストは実際の誤実装を検出すること。
出力は「SYNTHETIC / uncalibrated」であり、市場予測値として利用しない。

## 4. 段階別進捗・終了条件（旧エンジン計画・現行方針の下で凍結）
| ID | 状態 | 終了条件 |
|---|---|---|
| P0 | 完了 | 仕様書先行コミット、正本索引、初期実装の根拠を記録 |
| P1 | 完了（本番ランタイム実DB・固定版・拒否系検証済） | 既存モデルを版固定参照できる市場MVP、合成反実仮想、制約テスト、再現可能なCLI |
| P2 | 合成機構の終了条件達成（実測未校正） | 複数売り手/商品/媒体、競合・供給・注意・関係の変化、複数期。状態遷移と制約の退行試験 |
| P3 | 条件付き競合選択の実測改善／全市場・介入前予測能力未実証 | 実案件の観測・介入前予測・結果照合。単純baseline（実測率・前回値等）とheld-out評価、誤差・限界、適用範囲。市場予測能力はbaselineを実証的に上回るまで未達 |
| P4 | 主体状態・知識境界・制度・交渉・個別command実行を実装／独立LLM生成・一般的実例評価は未達 | 社会・文化・制度・関係の主体モデル。複数の独立した解釈・知識制約・二次帰結を保存し、実例と反例で評価 |
| P5 | 未着手 | 多声的創作の試作（投稿、場面、キャラクター等）。単一プロンプト対照と本文の独立blind評価・本人評価、異題材への転移。登場人物の声が作者の説明へ収束しないか検証 |
| P6 | 未着手 | 価値を実証した利用面だけをMCP/UIに統合。費用、認証、履歴、再現性、公開安全、既存システム回帰を検証 |

P0/P1は初期セッションの実装着手範囲。P2以降は削除・終了扱いしない。順番は実証上の必要性に応じ理由を記録して調整可。既存モデルの内容蓄積は並行できるが一般則の改訂ゲートを維持する。
定量評価: P3では購入数/率、売上、需要変化、校正誤差・不確実性を実測と照合。P5では声・利害・知識の独立性、会話の自然さ、予想外だが必然性のある帰結、本文の品質を対照評価。両者を共通の総合スコアにしない。

## 4a. P2 市場ネットワーク（合成・未校正）
functions/worldMarketNetwork.js (0.2.0)、worldMarketService.runNetwork、既存CLIの {network} 形式。複数売り手・商品・媒体・コホート、個別の合成買い手ID、予算・在庫・認知状態を持つ。期間内は媒体・前期の購入に起因する有向口コミ→有限の新規認知枠→一人一購入（明示支払意思と価格差による合成選択、在庫切れは代替可）→関係率の任意の更新→次期状態の順。認知は持続、予算は補充しない、供給は明示のrestockのみ。未知の支払意思は対象外でゼロとしない。口コミは前期に発信コホートの購入があった場合のみ、受信者単位で抽選。関係feedbackは実際の合成口コミ認知が生じた期にのみ、同一期の当該買い手・商品購入の有無で次期の率を更新するオプション（信頼や現実因果の実測ではない）。明示の数値、seed付きの買い手別ストリーム、入力順不変、全取引・認知・関係変化のtraceを維持。利益は費用モデル未定義のためunknown。P1と同じ版参照ゲートを再利用し、本文から数値を生成しない。
再現: `node scripts/world-market.js scripts/fixtures/world-market-network-synthetic.json`。基準合成例は3期で初期買い手→口コミ→さらに口コミの2段階伝播、3件購入/売上300。関係を除去すると1件のみ。競合・有限注意・在庫・関係の仮説的状態変化の試験は scripts/world-market-network-smoke.js。現実の予測力、人口分布、価格弾力性、口コミ率、LLM主体の独立した解釈は未実証。

## 4b. P3 事前固定・実測照合契約
functions/worldMarketEvaluation.js、scripts/world-market-eval.js。購入・クリック・到達を分け、分母/母集団/商品/媒体の同一scope、非重複期間、観測時刻、出典、成功数/分母を要求。候補確率、固定モデル参照、run参照、holdout期間、必要サンプル・窓数・Brier改善幅を観測前に固定。単純対照は事前の同scope観測をpoolした実測率。freezeはplanHashを付け、evaluateは計画変更・訓練/holdoutの混入・期間欠落・異scope・合成/実測の混在を拒否し、Brier、絶対率誤差、平均絶対件数誤差を比較する。
再現: `node scripts/world-market-eval.js freeze plan-input.json > frozen-plan.json`、`node scripts/world-market-eval.js evaluate frozen-plan.json holdout.json`。実際の事前登録は既存の実験正本または観測前の不変commitを用い、実測原典と取得時刻を別途独立に検証する。自己申告のOBSERVEDやハッシュだけでは実測の真正性・事前登録時刻・因果・統計的有意差を証明しないため、engineはmarketCapabilityVerifiedをtrueにしない。テスト例はSYNTHETICのみ。
P3実証対象候補: 商品と実投稿の明示リンク→同一媒体のユニークな有効購入機会/購入数を実測し、事前固定したworld-model予測と過去率を比較。実測を持たない検索数・閲覧数・いいね・売上ゼロだけを購入率の代理にしない。2026-12-05 Tweets Operator get_product_performance_work: trackedProducts=0, trackedPosts=0; Sites Operator distribution_experiment_list(state=observed): 0件。確認した2経路では実証用の訓練・holdoutデータがまだない。A8成果データはこの操作で未取得。勝手な投稿・取引・データ捏造をしない。モデルの内容改訂は既存changeGateを維持。8件を確認したうちculture/comedy-nerdの対照類型を購買母集団にしない。既存daishu/otaku等の検索証拠と購買実測は区別する。

## 5. 再開・風化防止
新セッションでは本書の原点・進捗表・最終ログ・関連ファイルを読む。直近commit/PR/CIの実状態を照合し、旧ログを現状と混同しない。実装前に次の終了条件と検証方法を固定。施策の成功/失敗・根拠・残作業が変化したときだけ本書の進捗を更新する。検証していないことをDONEにしない。既往の失敗は削除せず、棄却理由と置換先を記録する。全モデル全文を毎回ロードしない。Contextは本書への索引のみ。
## 6. 進捗ログ
- 2026-12-05: 既存consumerModelStore、package.jsonのprebuild、Self Model設計契約を確認。既存保存方式を保つ設計を採用。仕様書をコードより先にコミットする。
- 未解決: 実市場の校正対象、LLM主体の実行契約・費用、関係の永続化、UI。初期の合成実験の成功を解消とみなさない。

- 2026-12-05: 仕様書先行 commit 066866c325a752c113f77db7f8097ec5406bb760。市場基盤 functions/worldMarketEngine.js、functions/worldMarketService.js、scripts/world-market.js、scripts/fixtures/world-market-synthetic.json、scripts/world-market-smoke.js を実装。既存prebuildへ test:world-market を接続（d50e2b7383f8f9af68e10d5d7196c65aaeb32408）。
- 再現: `npm run test:world-market` と `node scripts/world-market.js scripts/fixtures/world-market-synthetic.json`。本番参照を含むシナリオは明示的に --live-models を指定する。既存認証済みDB接続環境が必要。モデル本文は数値に変換せず、版固定参照だけを検査する。通常の合成実行はDB無接続。
- P1残: CIと独立した実行確認。P2以降、実測校正、LLMによる主体反応、UI/MCPは未実装。現在のモデル参照は数値挙動を変えないため、これを消費者モデルによる予測能力と称さない。

- 2026-12-05: P0完了。My Portal Context `world-model-development` revision1 を正本索引として登録し読み戻し確認。Agent Guide metadataRevision148 に条件付きの再開経路を追加。仕様書の目的・段階条件を再開時に読む。
- 2026-12-05: PR #303、head 49b20a87290674ab1e05233e3ee250e60c4b9121 の CI [47493867012](https://github.com/nomuonji/my-portal/actions/runs/47493867012) 成功。実ログで新規テスト9/9成功、既存build成功を確認。既知期待値（価格100円・在庫30、認知35人、適格20人、購入20人、売上2000円、費用仮定下の利益1150円）と、在庫不足・予算保存・seed再現・価格/認知介入・不正入力・版不一致拒否・CLIを検証。消費者モデル参照の試験は注入resolverを用いた合成試験であり、実DBでのCLI実行は未検証。P1を完了扱いにしない。次の操作は PR/CI状態の確認、既存認証済み実行環境で版固定参照を1件検証し、その後P2に進む。市場予測能力と創作能力は未達。

- 2026-12-05 継続実装: PR303未統合、mainに仕様書なし、開始head 1b56d304ebccb8d71e02a5d4f9b142b1dedbfc80 のCI 47494110228成功を確認。HQ既存Work Item lv5esGBhCYCgsoaZCmhb をclaim。Contextは既存索引を利用。
- 2026-12-05 P1実MCP検証: consumer_model_listで8件。リポジトリの実コード worldMarketService.resolveModelRefs（head 44599d099c3683ac0064c4060185839c03957c94）を実際のMCP consumer_model_get応答を返すresolverで実行。daishu 1.7/rev8, 1.6/rev7, otaku 0.5/rev5受入、誤revision拒否、culture-nerd 0.1/rev1のnegative_comparison拒否。存在しない版の初回試行はMCP maxLength超過で無効、12字以内の99999.99999でVersion not foundを確認。実StoreのMCPルートはmain netlify/functions/mcp.mtsのconsumerModels.getを参照。これはMCP経由での実DB参照契約試験であり、CLI既定resolverの直接認証環境試験とは区別する。sandboxはGitHub DNS/認証なし、GitHub MCPにworkflow_dispatch機能なし。既存main deploy workflowの明示的なcommit markerとnetlify dev:exec既存認証経路を再利用する読み取り専用テスト `npm run test:world-market:live` を追加（703d9a1d242741512c38cec232c3d02dcb9a12ff、07bb48166a914ebfed0163154c0cf0c5ee35d59e）。通常CIでは実行せず、mainの明示marker [world-model-live-smoke] のみ、既存の本番検証後に実施。次にCI成功を確認し、統合可能ならmarker付merge、本番workflowの該当stepログで直接試験を確認する。個人情報本文・認証情報は保存/出力しない。
- 2026-12-05 P2初期合成実装: head 703d9a1d242741512c38cec232c3d02dcb9a12ff の [CI 47495626271](https://github.com/nomuonji/my-portal/actions/runs/47495626271) 成功。ログでP1 9/9・P2 7/7（計16/16）、既存build成功。2段階口コミ、競合代替、注意競合、seed/order不変、予算・在庫保存、版参照、CLIを検証。続いて静的edgeだけではP2の関係変化に不足と判断し、明示的な合成関係feedbackと静的対照を実装（ef786d07edf9d3f406cb5233a962d117103533be、d4ef4e69cc71a64f4304c2b889fd8b07233a6e39）。この拡張のCIは本記録時未確認。
- 2026-12-05 P3評価基盤を実装（d546ce7de6fa8df34d111669b586655b239ed2e1）。候補を予測前に固定し、過去率とのheld-out比較を機械化。実測無しのため合成試験のみ、性能未達。次は上記headのCI確認、直接DB試験の結果記録、実案件の観測パイプラインと事前登録。P4/P5の独立主体・多声的創作はまだ未実装。
- 2026-12-05: [CI 47496274632](https://github.com/nomuonji/my-portal/actions/runs/47496274632) head d137f6a8262108d438b084034259d3669dc4c7fa 成功。実ログでP1 9/9、P2 9/9、P3 4/4（計22/22）と既存build成功（警告あり）を確認。[PR303](https://github.com/nomuonji/my-portal/pull/303) merge 19c2fb94176be23f746989ab21bed4671c5f459b。P2の合成機構の終了条件を達成、P3性能は未達。
- 2026-12-05: [本番run 47496439946](https://github.com/nomuonji/my-portal/actions/runs/47496439946) build/publish及び既存公開検証成功。しかし netlify dev:exec の直接DB接続試験で HTTP 400。原因をDB内容や版不一致とは断定しない。既存scripts/migrate-self-model.jsにCIランナーから直接Tursoへ接続せず本番ランタイムで認証済み固定処理を実行する先例を確認。別用途の署名領域を利用し、固定の読み取り専用runMarket試験（5チェック）、本文・任意パラメータ・書込不可、未署名403の確認、詳細エラー非公開へ修正。新しいキーやDB権限、定期ジョブを作らない。直接CLIは明示した既存DB認証環境でのみ実行可能。修正PRのCI、本番runnerの署名付き試験のログが次の終了判定。
- 2026-12-05 消費者モデル改善候補（未承認、数値パラメータに転用しない）: 既存の大衆モデルの低摩擦・価格判断、オタクモデルの関与/同一性等を比較し、単一の固定支払意思では購買反応の異質性・時系列変化を表しきれないと判断。独立研究: NRI 2026年7月関東調査（n=2,988、自己申告、値上げ時の代替・継続と理由説明への反応） https://www.nri.com/jp/knowledge/report/20260820_1.html ; 2026 EC利用実態アンケート（全国20–69歳、自己申告のレビュー・リピート利用） https://ec.kwlg-box.jp/ec-usage-survey-2026/ ; 日替わり取引の観測・実験で極端な割引が品質不安を通じ販売を抑える可能性 https://pubsonline.informs.org/doi/10.1287/isre.2017.0772 ; Alibaba大規模ランダム化実験の価格プロモーション後の行動・他売り手波及 https://pubsonline.informs.org/doi/10.1287/mnsc.2019.3316 。仮説: 情報・参照価格・品質信念・信頼・過去購入の状態が価格反応を変える。反例: 割引で販売が増える通常の状況もあり、極端割引による減少を一般化しない。次の実証では価格のみ対照と、同じ対象・事前固定された信頼/情報介入と時間差の比較を検討。既存モデル版はchangeGateと本人承認が必要なので無断更新しない。
- 次のP3具体作業: runNetworkの取引ログから事前固定の対象コホート/商品/期間のユニーク購入者率を算出し、複数固定seed・run digestを評価planと結ぶ。手入力版評価器は汎用対照試験用に保持。P2由来の候補は別のnetwork forecast binding経路を使う。scopeの分母（割付人数、露出人数、取引機会）とチャネル帰属を混同しない。実測取得後に対象を選び、訓練/holdoutの独立性と事前登録時刻を確認する。P4/P5は市場性能とは別の評価を維持。

- 2026-12-05 [PR304](https://github.com/nomuonji/my-portal/pull/304) CI 47496929500、Self Model regression 47496929343、Native submarine execution 47496929403 成功、merge 3eacbbda32a531d7ce515dece0bd4676d8141ea6。署名の不一致・期限切れ・余分なパラメータ・別用途の証明を拒否する回帰試験を追加。本番試験の結果は次のログを確認。
- P3候補生成の実装: functions/worldMarketForecast.js、scripts/world-market-forecast-smoke.js、CLI `node scripts/world-market-eval.js freeze-network <network-input.json> [--live-models]` → bundleを事前保存し `node scripts/world-market-eval.js evaluate <bundle.json> <holdout.json>`。1対象コホート・1商品・全チャネル、全設定期間のユニーク割付買い手を分母として、最大16の固定seedによる取引traceからユニーク購入者数を算出する。複数購入を人数として重複カウントしない。シナリオ/engine版/seed別trace hash/固定モデル参照/予測率を束ね、評価計画へreceiptHashを紐付ける。receipt改変・seed重複・分母不一致・手入力候補・版不一致を拒否。合成の計算標本は実測人数・統計的信頼区間ではない。実測との比較は同じ割付定義・期間・全チャネルであることを独立に確認し、実際の事前登録時刻と出典の確認を要する。市場予測能力は未達。次はCI、実測を取得できる案件の決定、適合分母で事前登録。 

- 2026-12-05 [本番run 47497184034](https://github.com/nomuonji/my-portal/actions/runs/47497184034) build/publish・公開検証成功、署名付き本番試験は Netlify CLI が --release を自身のoptionと解釈し "unknown option '--release'" で試験開始前に終了。DB/署名照合は未実行。npm script test:world-market:release に引数を内包し、既存の実績がある netlify dev:exec --context production npm run ... を利用する修正 125c694b488aaa0f75f87bf6e958e82d3386aa44 / 9ed9e47b7a2a3fd705241b5237f30554c5ce3bc8。PR305のCI後、明示marker付きmergeで再試験。
- P3公開実測の強い対照（2026-12-05、retrospectiveのみ）: Hillstrom MineThatData E-Mail Analytics Challenge 2008、実際のランダム割付3群、64,000件。原典のダウンロード不能、公開mirror https://github.com/AdityaDabrase/ab-testing-email-marketing/blob/main/data/raw/hillstrom.csv から全64001行を取得（Git blob 083522a43100d6c8a15ae960877a5520a1860bd7、公式原本とbyte同一の検証は未実施）。scripts/world-market-hillstrom-baseline.js の手順をcommit b3d00cc41314e91a587343271bd3a50d15d00d0cで採点前固定。最初の失敗は群の表記不一致、次は引用符付きhistory bucketのカンマ。パーサーのみ修正、予測規則・分割は変更なし（4ea0b7be1eb5bb821edf4f4d19f91e2e513bc578）。最終実コードをV8で全行実行し、訓練51,200件、holdout12,800件、購入121件。分割は行番号mod5=0、割付別訓練購入率がbaseline、recency<=3月/過去支出>=200ドルの層別、20擬似件を群平均に縮約する対照。施策別 Brier=0.009356543616、log loss=0.053116591055、層別 Brier=0.009341934003、log loss=0.052363770372（Brier相対改善約0.156%、log loss約1.417%）。層別の小幅改善は統計的有意差を未検証、世界モデルの性能ではない。全体の実購入率0.9453125%、予測0.8894961%/0.8849144%。No E-Mail 29/4313、Mens E-Mail 57/4221、Womens E-Mail 35/4266。後処置変数visit/spendを使用せず、過去情報と割付のみ。単一キャンペーン・過去の海外小売・行分割のため時間外検証/将来予測/現代日本市場の校正ではない。今後の世界モデル候補は少なくともこのような層別対照を超える必要がある。データは関係・価格・供給の時系列や商品別支払意思を含まないため、P2の相互作用校正に無理に当てはめない。実データ原本はリポジトリに保存しない。再現: CSVを取得し上記blob確認後 `node scripts/world-market-hillstrom-baseline.js <data.csv>`。

- 2026-12-05: [PR305](https://github.com/nomuonji/my-portal/pull/305) CI [47497628281](https://github.com/nomuonji/my-portal/actions/runs/47497628281) 26/26成功、main merge 30e4407a40fad8be494489cab4123c608c83bcf3。本番 [47499829381](https://github.com/nomuonji/my-portal/actions/runs/47499829381) デプロイ・公開検証成功。job145611110324 の2026-12-05T08:37:35.1235938Zに `PASS: live pinned current/historical versions, wrong revision, contrast and missing version; no writes` を確認。未署名拒否後に本番固定試験5件成功。P1終了条件達成。CIランナー直接DBアクセスは採用しない。
- P3機構比較（仮説棄却）: functions/worldMarketFunnel.js、scripts/world-market-hillstrom-funnel.js、同じ公開mirror blob 083522a43100d6c8a15ae960877a5520a1860bd7、同一split。事前固定 commit 6713eede535437fb68f56d578ad2c91e3ad4121b。割付×履歴層→来訪確率、履歴層→来訪後購入確率（割付間で共有）、各20擬似件で縮約、積で購入確率。holdoutのvisit/purchaseを予測入力に使わない。51,200学習、12,800検証。候補Brier 0.009343082753433141、log loss 0.05238245491175124、予測来訪14.5659%/実来訪14.7891%、予測購入0.886787%/実購入0.945313%。施策別率には勝つが履歴層別（Brier 0.009341934002997144、log loss 0.052363770371989526）には負ける。予測精度の採用仮説として棄却。来訪・購買分離は診断用機構、因果媒介を証明しない。既に対照に使ったholdoutの再使用であり独立検証ではない。次は新しい事前固定案件と独立データを用い、価格・供給・関係の機構を含む対象を選ぶ。実測条件に適合しないデータへP2を無理に当てはめない。
- P4並行着手（P3実測待ちを理由にP3完了とはしない）: functions/worldSocialEngine.js、worldSocialReplay.js、scripts/world-social.js、scripts/world-social-smoke.js、scripts/fixtures/world-social-exhibition.json。主体ごとのgoal/voice/資源/知識/信念/過去の観測可能イベント/有向関係/参加制度。モデル参照はworldMarketService.resolvePinnedModelを共用し、主体別に固定版の要約、根拠ラベル付き思考、嗜好、合成人物例の語彙を投影。生のvoice引用、個人Taste、provenance等をコピーしない。各期の最初に全主体のviewを分離、providerは個別viewからaction提案のみ、決定論的kernelが証拠・宛先・制度資格・資源制約を確認してseed順に処理。伝聞はREPORTED_CLAIM、信念はSUBJECTIVE_BELIEF、世界内の事実はWORLD_FACT（全て合成）。受信は翌期から利用可、制度は許可された主体に限りgrantし、移転は期首資源のみ使用。全体traceは内部評価用でactorには渡さない。複数主体で同じprovider内部状態を共有すれば独立性は保証できない。意味的な捏造・秘密の推測は検出不能、引用可能IDの境界と実世界の事実の区別を担保するのみ。
  - CLI: `node scripts/world-social.js <scenario-and-actions.json> [--live-models]` で完全な手動action replay、`node scripts/world-social.js <prefix.json> [--live-models] --view <actor> <round>` で当該主体のviewだけ出力。過去全主体の明示提案（pass含む）を要求、未来の提案を混入させない。未接続のLLM APIを作らず、個別生成を後から接続できる。展覧会fixtureは合成・手動提案であって創作品質・人間行動の実証ではない。
  - 次の条件: P4実装CI、実MCPデータを個別投影へ通した試験、独立コンテキストのproviderで複数題材の行動実験、実例・反例で機構を検証する。P5は単一プロンプト対照とのblind評価が必要。P3に戻る条件は購入・割付・時間・価格等の適合観測入手。未達の終了条件は維持。

- 2026-12-05 [PR306](https://github.com/nomuonji/my-portal/pull/306) merge 504311b8c89b3b5bfd0b63c093ddb80370ee4240、[CI47500499277](https://github.com/nomuonji/my-portal/actions/runs/47500499277) の実ログで市場+社会関連34/34成功。P4固定版投影は実MCP応答を実コード resolvePinnedModel/projectModel に投入して daishu 1.7/rev8（思考10、合成例2、OBSERVED/HYPOTHESIS/COUNTEREVIDENCE）と otaku 0.5/rev5（思考9、合成例4、INFERRED等も保持）を確認。raw voices/provenanceなし、合成例は明示ラベル付き。これは投影と境界の試験で、独立LLMによる行動生成や人間との比較は未実施。
- 2026-12-05 P3競合選択の独立した公開実測比較: ISLR Orange Juice、実購買1,070件（2ブランドのどちらかを購入した場合のみ）。原典説明 https://intro-stat-learning.github.io/ISLP/datasets/OJ.html 、取得CSV https://github.com/vincentarelbundock/Rdatasets/blob/master/csv/ISLR/OJ.csv 、blob cf2fc1f453fcef121b712b19ddbcf3def2e06a39。事前固定コード d7b8f4294ba1ecb773d1bc02c68e6a74c9463303、functions/worldChoiceModel.js の相対効用logit（切片+2*loyalty-1+競合実売価格差、固定L2=.001、2000回勾配降下、調整なし）、scripts/world-market-oj-choice.js。時系列split: 週227–267で学習793件、268–278で検証277件。単純な学習時ブランドシェアBrier=.23097305280790578、loyaltyのみ=.15038639983412994、価格のみ=.20229115795096378、両者=.11918516352066098。両者のlog loss=.3803354335550921（loyaltyのみ=.4601880992138082）、正答率=.8231046931407943（loyaltyのみ=.7870036101083032）。loyaltyのみからBrier約20.75%改善。観測CHシェア64.62%、joint予測62.94%。係数 [0.018476465563205705,3.115845978097203,1.958106643644682]。実際のコードをV8で全行実行。候補の限定採用: 同じ購買カテゴリでの二者択一、既知の過去選好と当日の競合価格が入力可能な場面の行動機構としてのみ。非購入、在庫・媒体・全市場の需要、価格介入の因果効果、他カテゴリへの係数移植、個人や時間外の再現性は未証明。顧客IDなしのため同一顧客の訓練/検証分離はできない。P3全体は未完了。再現: `node scripts/world-market-oj-choice.js <OJ.csv>`。次: カテゴリ・機会・選好の観測可能性に適合する独立した実案件で予測を事前登録し、強い対照を比較する。P2の任意シナリオの数値に直接流用しない。

- 2026-12-05 P4実行経路: 前段PR306/308のmainを再開点とし、worldSocialEngine 0.2.0は全主体×全期のactionJournalを出力（正常提案は正規化action、拒否はnull）。従来のproposalsだけでは拒否を含む完全な再生が不可能だったため修正。worldSocialReplayはnullを明示的拒否として再現し、欠落は拒否する。functions/worldSocialCommand.js / scripts/world-social-run.js は信頼済みローカル実行ファイルを明示設定し、主体viewと共通の行動契約だけをstdinに渡し、別プロセス/空のcwd・HOME、shellなし、明示的な呼出上限40・128KB入力/16KB出力・タイムアウト、直列実行、入出力SHA256と成否を記録。失敗はpassに置換せず、拒否として保存する。providerLabelは自己申告でありモデル本人性・リモートセッション分離の証明ではない。OSサンドボックスではなく、任意の外部プログラムの共有状態/ネットワーク利用を防止できないため信頼済みstateless adapterのみ。認証情報を自動継承しない、新API・課金・定期ジョブなし。
  - 実行: node scripts/world-social-run.js <scenario.json> <trusted-local-provider.json> [--live-models]。provider設定はcommand（絶対パス）, args（固定引数配列）, providerLabel, timeoutMs。シナリオ自体に任意コマンドを埋め込まない。LLMが使えるローカル環境のadapterはJSON受取/単一action返却を契約とする。現在のChatGPT connectorには任意の独立モデル推論/remote shellがなく、sandboxにはNodeのみでCodex/ollama/ghがないため、実LLMを呼んだとは扱わない。
  - 受入試験 scripts/world-social-command-smoke.js: 実際のNode子プロセスで秘密canaryが他主体へ渡らないこと、空workspace、翌期伝聞、hash、完全replay、無効JSON・捏造証拠・終了失敗・timeout・出力上限、失敗の可視化。CI成功前は未検証とする。次は実LLM adapterで複数題材、同一初期条件の単一プロンプト対照、独立blind評価。P3実案件の事前登録とP4実例・反例の検証は別途必要。

- P4実例・反例の次の試験（結果算出前に固定）: 最後通牒ゲームを制度的な交渉の反例とする。CRAN games の student_offers は大学院生による実試行（出典 https://rdrr.io/cran/games/man/student_offers.html 、https://github.com/cran/games/blob/master/data/student_offers.rda 、blob d5c663003983e9a6e8f22d650a5fbe026a0d46de）。使う列はoffer（最大100）とacceptのみ。性別等は使用しない。金銭最大化の正の提案を常に受諾する対照（ゼロは無差別として0.5）と、leave-one-row-outの訓練全体受諾率、訓練時のoffer/100だけの正則化logitをBrierで比較する。取得・スキーマ確認後の探索的試験で、独立した事前登録実験ではない。少数標本・個人IDなし、規範や公平性の因果効果の識別は不可。拒否が生じれば金銭のみの決定論的モデルの反例となるが、LLMの実人間再現能力とは別。
  - kernelの追加契約: 明示的なultimatum規則を選ぶシナリオでのみ、当事者間のoffer（potを期首資源からescrowへ、shareを提案）とrespond（受諾/拒否）を許可。受諾はpotを分割、拒否・期限切れはpotを失効台帳へ。提案は次期から受諾可能、当事者にだけ通知、他人や同期期首に未知のoffer IDは拒否。期限は次期末、最終期には新規提案不可。actor balances+institution pools+pending escrow+forfeitedの保存を検査。これは選好の数値仮定ではなく、明示された合成の交渉制度。非ultimatumシナリオの従来挙動を維持する。実測ベンチマークは独立LLM評価の代替にしない。

- 2026-12-05 PR309 [CI 47501596315](https://github.com/nomuonji/my-portal/actions/runs/47501596315) 市場・社会試験38/38、build成功。merge 3054f8ac2900a6dd8f7e22ba98acf0d019bbc461。実子プロセスの個別view/拒否replay検証成功。PR308本番run47501082747 deploy成功。
- P4最後通牒ゲーム観測の検証: 事前固定 e18e8cadd08b7bb8d9c57bf088f3efb0bbdc4d09。CRAN games student_offers.rda のgzip/XDR REALSXP 4列、32行からoffer/acceptだけ抽出し、元ファイルのGit blob SHA d5c663003983e9a6e8f22d650a5fbe026a0d46deを再計算一致確認。正の提示30件のうち拒否7件、全体受諾25/32、ゼロ提示2件（両方受諾）。金銭のみの決定論的受諾規則は実例の反例により棄却。leave-one-row-outのBrierは material=.234375、pooled=.1821019771071801、offerLogit=.18374705136962982。offerだけのlogitはpooledに負けたため予測機構として棄却。拒否可能な制度は採用するが、公平性動機を実測に帰属させず、受諾確率の係数も本番主体へ移植しない。32行の探索的再解析で独立個人/時間/実験間の検証ではない。再現用スクリプト scripts/world-social-ultimatum-benchmark.js は元データのoffer/acceptだけのJSON配列を入力とする。R環境では games::student_offers の当該2列をJSON出力し node で実行。元データや他の属性を本repoに再収録しない。
- P4交渉機構実装（worldSocialEngine 0.3.0）: bargaining:'ultimatum' を明示した場合のみ offer/respond。資源をescrowへ、recipientに次期の選択権、拒否/失効はforfeitedへ、受諾は配分。関係がないoffer・他人のoffer・同期期首に未知のoffer・最終期の新規offer拒否、資源保存。worldSocialCommandのpacketにも当該シナリオの制度のみ追加。scripts/world-social-bargaining-smoke.js の対照・反例・replay試験を追加。既存worldChoiceModelのlogit optimizerを共有化し、ISLR OJ元CSV全1070件で旧/新版の全予測集計・係数がJSON完全一致した。CI確認は次のログ。独立LLM実行・P5創作品質は未達。次は既存の実行可能なモデルadapterを接続して異題材で対照比較、P3実案件のデータ取得と事前登録。

- 2026-12-05 交渉レビューで発見: 旧prefix viewは実行roundsをuntil+1に変更しており、期限依存の行動には本来の残り期間が必要だった。runSocialのstopBeforeRoundで元シナリオを維持し、actor viewにroundsRemainingを追加。過去全主体の提案だけを実行し、指定期首のviewを返す。全期・全主体でlive viewとprefix viewの完全一致を検査（bbdaf4e4c92f484c219fe21460b4fd992f5b1ada、1c28e5a0d3c5c84a4fe73414b1364eba1af8da43）。この変更後の最新CIを確認して統合する。

## 7. 現行方針の初期実用確認（2026-12-05）
本人指示による方針変更はPR312、merge 6363a7b470fbb527ad1ecaf6c38e227648be3714、CI47503290098成功。Agent Guide rev150、consumer-model-context rev3、担当Context rev6が同じ方針を指すことを読み戻し確認。独立LLM・エンジン・新規APIなしで次の二つの模擬試作を現チャットで実施した。既存モデルは現行getを実行し、モデル内容を変更しない。
- 市場（合成）：鉄道座席生地を再利用した仮想座椅子。daishu-consumer 1.7/rev8（安さの説明・生活場面・口コミ不信の反証）、otaku-consumer 0.5/rev5（来歴・正規性・物への支払い）、reply-crowd-consumer 0.3/rev3（経験談・解説・他の読者への発言）。通常の「珍しさ＋鉄道ファン向け」企画と異なり、来歴への確認・経験談が生活用途側の信頼に影響する可能性を見出した。来歴と実用性を別々に確認し、コメントの増加を売上に読み替えない。コピー案「誰かの通勤時間だった布が、別の誰かの休日になる」。元の商品・来歴・反応・売上を実測したとは扱わない。反例：来歴の詳細化が一般層の購入に無関係、あるいは古い生地への衛生不安を強める可能性。
- 創作（合成）：閉館する郷土資料館。otaku-consumer 0.5/rev5（対象の来歴への関与）、gomi-consumer 0.17/rev16（選択に伴う他者への費用転嫁の作業モデル。人格判定ではない）、館長は未登録の仮想主体（閉館期限・搬出条件）。引取り希望者が搬出を来週へ延ばそうとするが閉館日で不可能、鉄道好きが展示看板の裏面を撮影して道路側だったと指摘、館長が展示の向きに気付く短い場面。別の関心の衝突と知識差から帰結を作る。人物の口調・反応は新規の合成で、実在の発言ではない。単一作者内の試作であり、独立推論やblind比較の成功とは言わない。
- 初期受入判定: 正本の必要な4モデルを参照、異なる利害・知識の相互作用を二題材へ使用、合成と観測の区別、既存Skillによる新規チャットのルーティングを確認。初期のチャット利用可能化は完了。市場予測力・創作品質の優位性は本人評価・観測が必要。次に取り組むべきはエンジンではなく、実案件の中でモデルの不足を見つけること。とくに提供者側（商人・管理者・労働者）、関係と制度、同じ人物の状況変化の理解は既存消費者モデルで不足しており、観測から候補を育てる。無根拠な新モデルや承認なしの版変更は行わない。現行Skillに長い定型フローを追加しない。
