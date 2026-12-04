# 自己モデル（Self Model）実装設計
- 状態: 実装済みの設計契約（2026-12-04 認証方針改訂）
- 対象: My Portal
- 日付: 2026-12-04
- 本書は汎用の設計のみ。実ユーザーの記録、思想、人物リスト、評価、個人識別子、認証情報は公開リポジトリに含めない。例とテストは合成データのみ。

## 1. 目的・非目的

本人の活動・生き方・価値観・世界観・美意識・憧れ・葛藤の多次元的なモデルを、本人の言葉、選択、経験、反例から可逆的に更新する。未知の活動の発見、比較、共同制作・実践への移行、自己理解の深化が成果である。既知の嗜好に閉じず、異質な選択肢を含める。

非目的: 性格診断、政治的/宗教的類型化、心理診断、単一の人生適合点、政治的説得・操作・第三者へのプロファイリング、他者の思想推定、自動申込・公開・決済。本人が指定していない優先順位や数値を確定しない。本人の自己記述も時期・文脈によって変わりうる。

## 2. 現状調査とADR

2026-12-04 main の以下のファイルを確認。記載はコードの観察であり、本番設定・認可の実動作の証明ではない。

| 既存機構 | 確認した実装 | 判断 |
|---|---|---|
| Context | functions/contextRegistry.js, contextRegistryToolSchemas.js | currentState/decisions は6500文字で切り詰め。revision付きsaveと別のイベント追記がある。専用データの長期正本には不適。短い索引/探索状態に留める。 |
| 嗜好 | functions/personalTasteStore.js, scripts/personal-taste-smoke.js | explicit_user等の区別、根拠、監査履歴、読み取り集計が既存。作品評価はそのまま維持。 |
| 旧User Model | functions/contextStore.js の profileFacts / profileGetContext / profileFactUpsert / profileFactUpdate | 既存の事実と推論がある。意味の重複は参照・段階的整理。無条件移行禁止。 |
| DB | functions/documentDb.js, scripts/turso-transaction-smoke.js | Firestore/Tursoを切り替えるアダプタ、runTransaction。使用中のbackendを実行時確認し、現在のDBを唯一の書込先とする。 |
| MCP | netlify/functions/mcp.mts, functions/mcpAuthConfig.js | Context・Tasteの登録とdispatch、既存のaccess key/OAuth。既存の本人用access key/OAuthと署名・リソース検証を共用。自己モデル固有の接続許可は設けない。 |
| Web API | netlify/functions/agent-ideas-api.mts | Firebase ID tokenのverifyがある。モデル所有者の認可は別途必要。ログイン済みというだけで本人とみなさない。 |
| UI | src/App.js, src/components/PersonalTaste.js | React/MUI、/taste、/thinking、/imakoko。本人向けナビを再利用。 |
| 全体イマココ | functions/globalOverview.js, functions/worldMap.js | Context全体を読む投影がありstateBrief/decisionBrief等を返す。機微情報を含むContextをそのまま流さない対策が必要。 |
| 改善・探索 | package.json の test:exploration-base 等、既存Context/研究管理 | 仮説/反証の考え方と必要な実行キューは使うが、自己モデルの真偽をAI自己評価・道場合格率で決めない。 |

### ADR-001: 専用のドメインストアを追加し、共通基盤を再利用
採用: functions/selfModelStore.js（名称案）で型付きの小さなドメインAPIを提供。DocumentDBの既存トランザクション・認証・React/MUI・MCP配送・World Mapを再利用する。Contextには内容の複製を置かず、正本への参照と安全な目的/探索状況だけを保存する。

棄却: (A) 巨大なContext JSON: 既存文字制限、全文競合、参照整合性、粒度・秘匿性に難。 (B) Context全体の汎用グラフ化: 今回に無関係な運用を壊す、移行負担が過大。 (C) /tasteへの全統合: 見たい・好きと、なりたい・望む・現にそうしているを混同。 (D) 外部ベクトルDBを先に作る: 数値定義・利用実証・機微性・費用の問題が先。

### ADR-002: 正本の責務
- Self Model: 本人の自己記述、価値/欲求、軸定義・観測・変遷・葛藤・仮説、役割モデルとの関係、探索の学習。
- Taste: 作品/表現等への好き嫌い・境界・根拠。既存IDを参照する。本人が作品を評価しただけでは、活動したい/思想が一致するという事実にしない。
- profileFacts: 当面は既存データ/既存呼び出し元の正本。自己モデルと重なるものだけ所有権表を作り、参照または本人承認済みの移管。既存の全事実を再収集しない。新規の自己モデル専用記録をprofileFactsにも二重書込しない。
- Context/全体イマココ: 目標、次の探索、参照ID/安全な概要。モデルや履歴を複製しない。
- Curio/外部コンテンツ/プロジェクト/Work Item: 実物、成果、実行の正本は各担当。自己モデルには参照と本人の反応のみ。本人のモデルを公開コンテンツ・広告配信・外部向けペルソナへ混ぜない。
- チゲを含むエージェントは認可済みの利用者であって、正本や必須経由点ではない。

## 3. 論理アーキテクチャ

```mermaid
flowchart TD
 U[本人: 会話・評価・経験・訂正] --> A[認可付き観測受付]
 A --> S[Self Model / revision・根拠付き]
 S --> R[用途別の最小投影]
 R --> C[本人向け対話・活動探索・比較]
 C --> U
 T[既存 Taste / profileFacts] -. 根拠ID参照 .-> S
 X[Curio・活動事例・成果物] -. 対象ID参照 .-> C
 S --> P[安全なContext索引・全体イマココ]
```

読み取りは必要なsliceだけ。外部公開側はSelf Modelを読まない。別エージェントに調査を委任する場合は「何を探すか」という非機微の探索ブリーフだけを必要に応じ渡し、個人モデル本体は渡さない。

## 4. データ契約

実装の物理配置は既存DocumentDBで扱えるドキュメント集合を使用し、所有者ID+modelIdでスコープ。下記は論理名（命名規則とquery対応は実装時確認）。MVPは3集合とする。
- selfModels: メタデータ、schemaVersion、revision、ownerId、状態、探索ブリーフ参照、作成/更新日時。全文や履歴は持たない。
- selfModelRecords: 型付きのレコード。共通: id, modelId, ownerId, kind, schemaVersion, revision, status, createdAt, updatedAt。型ごとに上限・必須項目・許容値。大きい履歴は別レコードに分ける。
- selfModelEvents: entityId, modelId, ownerId, revisionBefore/After, eventKind, actor（認可から導出）, idempotencyKey, changedFields, before/afterまたは差分, reason, evidenceRefs, at。履歴は通常操作で変更不可。ただし本人による削除には対応。保存・イベントを同一トランザクションで行う。
- 読み取り投影は派生物。必要性が実証されるまでは別コレクション・キャッシュ・ベクトルDBを作らない。

レコード種別:

| kind | 主な項目と制約 |
|---|---|
| evidence | sourceType (self_report, explicit_feedback, experience_report, referenced_taste, referenced_profile, public_case, agent_hypothesis), sourceRef, quote/summary, observedAt, effectiveTime, scope, provenance, privacyClass。本人の明示内容と推測を区別。会話全文の保存は禁止、必要最小限。 |
| axis | axisId, definitionVersion, label, domain, description, axisType, anchors/options, scale, unit, scope, activeFrom/To。定義版は変更不可、新版を作り旧版へリンク。 |
| observation | axisId/definitionVersion, aspect (position, aspiration, importance), value, valueState (unknown, qualitative, numeric, categorical, mixed), effectiveTime, recordedAt, scope, evidenceRefs, provenance, supersedes。推測を本人観測に昇格しない。 |
| hypothesis | statement, scope, evidenceRefs, counterEvidenceRefs, alternatives, confidenceLabel (unknown/tentative/supported/contradicted), status, proposedTest。仮説は自己申告の事実ではない。 |
| tension | linkedAxes, question, alternatives, situations, evidenceRefs, status。単純な矛盾と断定しない。 |
| trajectory | domain, orderedStages, timePrecision, linkedObservations/evidence, turningPointRefs, interpretationStatus。時期不明は不明、前後だけ判明なら相対順序。 |
| role_model | subjectRef, label, identityStatus, relation (aspirational/anti_reference/mixed/undetermined), aspectLinks, namedBy, evidenceRefs, status。人物全体への賛同としない。 |
| role_aspect | roleModelId, quality/action, stance (learn/avoid/ambivalent/unknown), sourceRefs, desiredApplication, evidenceRefs, trialRefs, status。人物の公的事実と本人の受け止めを分離。 |
| unknown | question, linkedAxes/hypotheses, whyMatters, discriminatingCases, status。欠測を欠点にしない。 |
| exploration | questionRefs, contrastCases[], expectedInformation, feasibility, outcomeRefs, userDecisionRef, nextActionRef, status (proposed/considered/tried/reflected/closed)。探索が完了しても人生の方向確定とはしない。 |

### 4.1 軸の表現
- bipolar: 両極が同一尺度を形成する場合に限定。両端の定義と中間の意味を明示。概念が直交する場合は別軸にする。
- independent: 単一の性質の強度・優先度。別の独立軸との同時高値を許す。
- categorical: 名義/順序カテゴリを区別。名義値を数字の大小に読み替えない。
- open: 言語化途上の自由記述・複数視点。無理に尺度にしない。
- 多次元は任意数の軸・領域で構成。軸は合成・分割・廃止できるが、過去の観測を書き換えない。
- position / aspiration / importance / confidence は別。本人が現在そうあるか、そうなりたいか、重要か、観測が確かかを分離。状況、過去、現在、理想も分離。
- 定量値はアンカー・尺度・対象時点・本人の直接評価が揃った時だけ。未観測はnull、値0と別。競合する観測は両方保持し、平均で消さない。政治・宗教など機微な自己記述は本人の明示内容/本人の訂正に限定し、閲覧履歴・人物の好み・文体等から推定しない。
- 過去の発言を現在の意思とみなさない。有効期間・記録時刻・出典の区別。訂正はsupersedesで参照し、現行ビューから退ける。

### 4.2 合成例（実ユーザーを表さない）
```json
{
  "axis": {
    "id": "a-community-scale", "definitionVersion": 1,
    "axisType": "bipolar",
    "anchors": [{"value": -1, "label": "少人数で深く"}, {"value": 1, "label": "広く浅く"}],
    "scope": "週末の創作活動に限る"
  },
  "observation": {
    "axisId": "a-community-scale", "definitionVersion": 1,
    "aspect": "aspiration", "value": null, "valueState": "qualitative",
    "description": "両方を試して決めたい", "effectiveTime": null,
    "evidenceRefs": ["synthetic-e1"]
  },
  "roleModel": {
    "label": "架空の作家A", "relation": "aspirational",
    "identityStatus": "synthetic", "aspectLinks": ["synthetic-ra1"]
  }
}
```

## 5. ベクトル化と利用（MVP後・利用価値確認後）

軸を固定した特徴量投影と、文章embeddingは異なる。前者から先に検証する。どちらも正本にしない。機微な個人情報を外部埋め込み/分析サービスへ送らない。政治・宗教などの自己記述は本人が明示的に求めた自己理解の用途に限定し、政治的な説得、働きかけ、広告や推薦ターゲティングに使用しない。

### 特徴ベクトル
- axisRegistryVersion + orderedDimensionIds + normalizationVersion + asOf + modelRevision + purpose + mask を必須とする。
- position / aspiration / importance は別配列（必要なものだけ）。未知・競合・非数値はmask=false、値はnull。数値は定義済みアンカーから[-1,1]等に正規化。名義尺度のone-hotは別スキーマにする。重みは本人が定義した場合だけ、無指定は単純な探索上の比較として区別する。
- 異なる軸版の比較は拒否、明示変換が存在する場合のみ変換。比較可能な重なりが少ない場合は距離を返さない。例えば共有観測次元における正規化距離とcoverageを併記。異なる関心や欠測を中立に補完しない。
- 候補のパラメータは活動の観測事実から別途構成し、人物の政治的信条の推測をしない。自己モデルの特徴との非機微な軸での比較は任意の探索補助。総合点で人生を決めない。説明・反例・未知の活動を優先し、近いものだけを推薦しない。
- Embeddingが必要なら、用途・データ・モデル版・削除・実行場所・費用・安全を設計し直し、本人の承認を得る。MVPでは依存も保存先も作らない。

## 6. 継続学習と運用

1. 本人の発言・評価・経験を必要な範囲で観測化。根拠参照を再利用、idempotencyKeyで二重記録防止。
2. 本人の明示的な判断は観測、AIの解釈は仮説として追加。新旧の矛盾は訂正か時期/状況差かを確認。
3. 未知/葛藤から情報が増える対照事例を選ぶ。似た事例だけでなく異なる規模、役割、経済的関与、生活様式を含める。抽象分類より現場の実物。調査員には必要最小限の非機微な課題を渡す。
4. 反応は「見るだけで面白い」「学びたい」「自分が担いたい」「実際に試したい」「望まない」等を区別し、未回答を拒否と扱わない。
5. 小さく可逆的な活動の候補を提示し、費用・時間・参加条件などを別に確認。申込や外部送信は別途承認。実体験を根拠に仮説を見直す。
6. 意味のある新証拠がある時だけ更新。既知情報の書き直しや毎回の自己モデル全文読込をしない。必要に応じ通常のContext/Work Itemへ行動を渡す。新規常駐ジョブは設けない。

成果は、本人にとって未知で魅力的な実在事例が増えたか、予測と実反応の差から仮説が改善されたか、実行したい活動をより具体化できたか。記録数・ベクトル次元数・推論自信度は成果ではない。事例単位の本人評価/実行/体験を記録し、実際に確認できたことのみ報告する。

## 7. API / MCP

既存認証・配送を再利用し、型付きの薄い層で共通serviceを呼ぶ。既存の汎用Context/プロフィール操作の挙動は他領域では維持。自己モデルに関しては汎用書込を禁止。原文ログ、全履歴、機微値の一括返却をデフォルトにしない。

| ツール（案） | 契約 |
|---|---|
| self_model_get | purpose, slice, asOf?, cursor?, limit?。目的別の最小read view、axis version/根拠ID/欠測、revision、coverage。機微データは既存My Portal認証を通過した本人向け読み取りのみ。 |
| self_model_observe | evidence + observations または既存の根拠参照、expectedRevision, idempotencyKey, reason。所有者/型/参照/根拠検証、原子的に追記。本人の明示内容を越える観測を拒否。 |
| self_model_revise | discriminated typed operations (axis.newVersion, hypothesis.upsert, tension.update, trajectory.append, role_model.upsert, role_aspect.upsert, unknown.update, exploration.record, observation.correct 等), expectedRevision, idempotencyKey, reason。全JSON上書きを禁止。 |
| self_model_exploration_plan | read-onlyの未解明/葛藤/検証履歴から候補となる問い・比較要件・参照を返す。LLMに未観測を確定させない。探索結果を保存するのは別のrevise。 |

本人の画面からの訂正・削除・履歴閲覧を実装対象とする。MCPの接続管理はMy Portal共通認証に従う。削除・エクスポートは本人認可の専用Web APIとし、汎用エージェントの書き込み権限に含めない。履歴はカーソルで必要時のみ。エラー: unauthorized/forbidden, validation, revision_conflict (HTTP 409), missing_source, idempotency_conflict, migration_pending。エラー本文に機微の値を含めない。

ファイル単位の実装入口（案）:
- functions/selfModelStore.js, selfModelSchema.js, selfModelAccess.js
- functions/selfModelToolSchemas.js と netlify/functions/mcp.mts の登録・認可・dispatch
- netlify/functions/agent-ideas-api.mts に本人認可済みresource/action（または既存規約に沿う専用API）
- functions/contextRegistry.js, globalOverview.js, worldMap.js および関連する検索/export/AI入力の投影。移行前後を通じて個人モデル原文の露出を防ぐ。
- src/components/SelfModel.js, src/App.js の本人向けナビ
- scripts/self-model-smoke.js、認可・移行・投影テストを既存のprebuildへ統合。新しい依存は不要なら追加しない。

## 8. 画面 /self-model（旧案 /direction は必要ならredirect）

既存の本人向けナビに一項目。/tasteは別画面、関連リンクのみ。スマホ優先、視覚的に構造を把握できるようにする。
- 概要: 重要な新変化・開いている問い・最近の本人評価・次に比較する実例。安全なサマリーのみ全体イマココへ。
- 多次元: 領域別の軸カード。位置/理想/重要度/根拠を分け、未知は空欄。定量データが存在する場合だけ棒・範囲・比較図。未観測で埋めたレーダーは表示しない。
- 思想/価値の変遷: 時系列・相対順序・転機・引用/根拠。過去と現在を並べて閲覧。本人の機微情報はアクセス制御後に表示。
- 葛藤/未知: 対照する軸、例外、異なる仮説、次に調べる具体例。無理に解消しない。
- ロールモデル: 人物名・参考にしたい具体的側面・反面教師としての側面・参考作品/行動・自分で試したこと。実在人物の画像は権利と表示元を確認できる時だけ。人物ID未解決は表示で明記し、同名を勝手に統合しない。
- 探索: 事例カード/原典/活動条件、本人の反応入力、比較、実践の結果。手入力とチャット由来を同一正本に。履歴と訂正は必要時に開く。
- 設定: データ参照/訂正/削除/エクスポート。第三者には非公開。通知・スケジュールはデフォルトで増やさない。

## 9. 認可・プライバシー・データ最小化（リリース前必須）

現状の汎用Contextはlist/get/full world map等で本文を取得できる。既存モデル試作が含む本人情報に対しても対応が必要。認証済みであっても誰でも本人情報を読める設計は不可。

- Web: 実際のFirebase UIDとモデル所有者をサーバーで照合する。所有者は信頼できる既存の本人設定/明示承認済みの設定から取得。リクエストownerIdや自由入力actorを信用しない。
- MCP: 本人専用My Portalの既存access key/OAuth認証、署名・リソース検証と設定済み本人UIDの照合を共用する。既存のX研究等と同じsecure-access境界を使い、自己モデル専用の指紋・接続許可・read/write grantを廃止する（本人指示）。認証・本人の確認に失敗した場合は拒否する。通常のWeb画面はFirebase本人UID照合を維持する。自己モデルの取得結果を第三者へ公開しない。
- 非機微な探索ブリーフと明示許可された本人向けの詳細を分ける。一般の起動・一覧・検索・全体イマココ・ログ・実行キュー・通知・Git・CI fixtureには機微の値を含めない。対象Contextの旧イベント/履歴、旧移行元も含め全経路を確認。公開コンテンツ/third-party向け検索に本人の政治・宗教等を入力しない。
- API no-store、適切なCORS/CSRF・認証境界、エラー/監査ログの最小化、ブラウザの永続キャッシュと外部解析から除外。外部embeddingなし。
- 保存時に機微区分・出典・利用範囲。AIが機微な属性を推定しない。本人の明示発言であるという主張と暗号学的本人認証を混同しない。根拠の信頼性が未確認なら明示。
- 訂正・削除: 現行ビュー、履歴、投影、キャッシュ、旧Contextの原文/移行スナップショット、バックアップの削除可能範囲と保存期間を考慮。論理削除だけで完全削除と称さない。監査ログは削除後に機微本文を残さず、削除事実と非機微IDのみ。外部ログ/バックアップが制御不能ならその限界を明示。本人の履歴保存意思を尊重し、勝手な削除はしない。
- この機能が未承認の外部接続・追加課金を要求しない。新しい秘密値が必要なら既存の安全な設定経路と本人承認を用いる。

## 10. 移行・切り替え・ロールバック

1. 事前調査: 実際のContext試作を非公開に取得、schema/revision/内容長と全eventを確認。profileFactsとの重複候補は一覧化し、未承認の事実は移さない。DB backendを確認する。公開資料に原文を出さない。
2. 安全な入口: 機微データの旧Contextの汎用read/list/履歴・全体投影を制限するテストを先に作る。旧データの閲覧は所有者認可の移行経路で維持。既存の一般Contextへの回帰なし。
3. ドライラン: 純粋な変換関数でレコード・参照・時系列・未観測・人物ラベル・反例・根拠を保存可能か検証。型が不明なフィールドは保留または非公開の原文参照を残す。件数/ID/参照/ダイジェストの差を記録し、欠落・切り捨てがあれば切替停止。
4. 移行実行: 旧revisionとdigestを固定、idempotent IDs、staging model、再試行可能。旧データと新データの書込先を同時に有効化しない。大きいデータはbatchでstageし、完了マーカーまで不可視。移行の進捗と旧版はアクセス制御下のみ。
5. 読み戻し: 実DBで全レコード/参照/未観測・履歴を照合し、所有者認可、別ユーザー拒否、MCP範囲を確認。差分がなければ条件付きで正本のポインタを切替。旧Contextは既存IDを維持した安全な短い索引にする。旧本文は非公開の履歴として保全し、汎用get/save/historyからは取得不可。全体イマココの参照先は維持。
6. ロールバック: 切替前はstageを破棄/隔離し、旧正本の所有者アクセスを維持。切替後は新規書込を停止して新データを保全。差分未移管のまま旧版へ巻き戻さない。必要な差分を明示的に確認した場合にのみ旧形式へ戻す（旧容量に収まらない場合は読み取り互換を利用）。認可緩和による復旧禁止。
7. 旧User Model/嗜好モデルの移管は別フェーズ。二重正本化を避け、意味が異なる記録は統合しない。削除は別途本人承認。

## 11. 実装順序と完了条件

| 段階 | 成果物 | 次へ進む条件 |
|---|---|---|
| P0 | 影響範囲・正本・所有者認可・旧データ露出経路の監査、移行dry run設計 | 既存APIの利用者と認可のテスト、保存/削除契約が確定 |
| P1 | ドメインstore、型検証、revision・イベント・dedupe、移行変換、owner access | 失敗系含む実テスト、トランザクション・再試行・欠損保持・秘密情報非露出 |
| P2 | MVP API/MCPと画面（軸、観測、変遷、葛藤、ロールモデル、未知・探索、履歴訂正） | 実ログイン後のPC/スマホ、許可されたMCP read/write、拒否ケース、旧機能回帰なし |
| P3 | 非破壊移行・切替、全体イマココと関連エージェントの目的別参照 | 実DB読戻しと旧履歴保全、本人の閲覧・訂正、正本が一つ、公開面に内容なし |
| P4 | 実例比較→反応→仮説修正→次の具体提案という利用実証 | 本人の反応に基づいた改訂と次回の探索に反映。AIの自己評価で実証完了にしない |
| P5 (任意) | 数値特徴投影や可視化 | 定義済み数値評価・利用上の便益・欠測/版整合・機微性の安全確認が揃う場合のみ |

### 失敗を検出する受入テスト
- 6500文字を超える観測群を逐次保存し、欠落なくページング/読戻し。旧Contextの上限を単に引き上げない。
- 0とunknown/null、positionとaspiration、複数時点と相反する観測、軸版変更を区別。無効値・無根拠・参照切れ・別model/owner参照を拒否。
- ロールモデルへの明示登録→特定側面の学習目標、単なる嗜好や第三者の政治的思想の推定に変換されない。人物同定未解決でも登録ラベル維持。複数対象と反面教師の混在。
- 軸分割・意味変更後に旧観測と履歴が読める。数値投影は異版・低coverage・未観測で誤った距離を返さない。
- 観測とイベントの途中失敗で両方rollback、並行expectedRevisionで一方のみ成功、同一idempotencyKey再送で増殖なし、異なる内容の再使用を拒否。
- 認証なし、不正な署名・無効なトークン、別Web UID、旧Contextのget/list/history、世界地図full/compact/tree、検索/export/エラー/ログ等から機微本文が漏れない。既存の有効なMCP認証（OAuthまたはaccess key）では別の許可なしにアクセスできる。Webの本人専用操作は引き続きMCPに公開しない。
- 旧形式→dry run→移行→再試行→実DB読戻し。参照欠落やrevision変更時に切替拒否。移行中断・切替後の差分付きrollbackで観測を失わない。一般Contextと既存taste/profileFactsを壊さない。
- UI: PC/mobile、欠測の可視化、軸/時系列/人物の根拠閲覧、競合編集、本人訂正・削除。表示だけでなく保存と読戻し。一般のログイン済み別ユーザーも拒否。
- 用途テスト: 異なる2事例を比較し、本人の反応（テストでは合成）を追記→正しい仮説だけを改訂→探索ブリーフが変化。単にテキストを生成しただけでモデル改善済みとしない。

既存の test:personal-taste, test:world-home, test:turso-transaction と追加テスト、通常CI/build、実環境の権限・データ照合を行う。変更した経路に意味のあるテストを置く。CIのみで本番や本人の価値判断を成功扱いしない。

## 12. 未決定事項・制約
- 本番のDB設定・本人UID/既存認可の最終的な許可範囲・旧Contextの露出範囲は実装前に実測。現コードを読んだだけでは保証しない。
- どのprofileFactsが自己モデルと同じ意味か、外部公開や第三者利用への権限拡張は対象外。本人専用My Portalの共通認証を利用する。
- 軸・アンカー・ロールモデルの参考側面は本人が今後定義・修正する。例の軸を初期必須スキーマにしない。
- UI名称と物理ファイル名は設計上の提案。実装段階で現行規約に合わせて調整可能。新規cron、DBサービス、外部LLM/embedding、追加課金は前提にしない。
- 実装・初期37件の移行はPR #298〜#300で完了。認証簡素化は本改訂で反映。専用接続許可の旧レコードが残る場合も認可判断には一切使用せず、モデル全消去時の対象に含める。
