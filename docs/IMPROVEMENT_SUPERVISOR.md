# 改善システムの外部終了判定 (opt-in)

目的: 「作業した」「最終回答した」「一つの試行を終えた」を、親課題の完了と取り違えない。既存の構造化改善Contextを正本とし、別DB・別研究台帳・定期ジョブは追加しない。

## 契約
- 起動時にContext IDと現在の親セクションIDを明示し、目的と終了条件（ID・本文・本人評価要求）を固定する。
- 外部ホストが1ターンずつ許可済みWorkerを呼び出し、Workerの完了宣言・正常終了を成功と解釈せず、毎回My Portalの正本を読み戻す。
- 親課題が未達なら、完了宣言後も、設定した予算内で次の有益な操作へ進む。既存のGuide、Profile、Skill、仮説、実験、本人評価、承認条件と権限を維持する。
- 親課題のresolved状態、全固定条件への証拠、既存のresolution_checkの正常確認が揃って初めてcompleted:trueを返す。証拠の内容・因果・品質の妥当性まで判定する機構ではない。
- 未達のままセクションを変更した場合、終了条件変更、未終了の試行、並行更新、認証・通信・モデル・quota・安全・本人判断の阻害、明示予算消費、進展なしではcompleted:false。プロバイダ失敗や安全停止を自動再試行しない。既存の問題を解決扱いにせず、正本を保持する。
- 進展なしの監視は、新たに完了した証拠付き試行と解決された課題を根拠とする。単なる更新revision、次アクションの書き換え、未解決状態の付け替えは進展と扱わない。証拠の真偽は既存研究契約で審査する。

## 手動実行
Node.js 22のUnix環境で、既存の認可されたMy Portal Firebase ID tokenを環境変数MY_PORTAL_ID_TOKEN、信頼済みMy Portalの完全なHTTPS /api/agent-ideas URLをMY_PORTAL_API_URLへ設定する。認証情報はコマンド引数・ログ・Worker入力へ入れない。Workerは既存の自身の認証・モデル・ツール権限を利用し、予算とガードを尊重する。

読み取り専用で確認:
```sh
node scripts/run-supervised-improvement.js --context CONTEXT_ID --section SECTION_ID --check
```

明示した予算内で、認可済みの実行アダプターを使用:
```sh
node scripts/run-supervised-improvement.js --context CONTEXT_ID --section SECTION_ID \
  --max-turns 8 --timeout-ms 300000 --max-no-progress 2 -- /path/to/authorized-worker
```

上記の数値とWorkerは例示であり、実行予算・Worker・モデルを設定する人が承認する。これらの値を運用の強制閾値として扱わない。モデルの変更・課金・新規定期ジョブは自動化しない。

Workerアダプターの入出力:
- stdinに単一JSONリクエスト。protocol, contextId, sectionId, contract, decision, turn, previousNoProgress, instruction。実行前に最新のGuide/Profile/計画と担当の必要なSkillを読み、実行可能な研究操作を行い正本へ証拠を保存する。
- stdoutに単一JSON。通常は `{"status":"yield"}`、Workerが完了と判断した場合は `{"status":"complete"}`（いずれも外部ホストで再判定）。許可・安全・提供側制限・人間評価・実行不能時は `{"status":"stop","reason":"具体的で秘密を含まない阻害条件"}`。非ゼロ終了、異常出力、タイムアウトも自動再試行しない。Workerは全ての子プロセスを終了させてから戻る。ログはstderr側に出す。
- ホストはモデルを呼び出さず、ユーザー選択の実行コマンドだけを実行する。stdoutをモデルの成功判定としては利用しない。コードはローカル相互排他と既存正本のrevision/試行状態確認を利用する。分散リースではないため、同一Contextを複数ホストや別チャットで同時実行しない。異常停止で残ったロックはWorker停止と正本の試行状態を確認してから手動解除する。
- ホストの終了コード0は実際の親課題の完了、2は未完了・障害（checkモードの0は読み取り判定成功のみ）。実行中のWorkerの権限・停止条件は変更しない。

## 適用範囲と未達
これは外部ホストで任意の認可済みWorkerを実行するための制御層。現行ChatGPTチャットの最終応答を外部から阻止したり、本人のメッセージを自動送信したり、標準ハーネスを変更したりはできない。GPT-6.2独立実行の認可済みアダプターと実際の生成・研究を伴うE2Eは別途検証が必要。SS-05の既存SIWCは別契約であり、モデル変更や任務変更をしていない。既存ジョブにも自動接続しない。導入により既存制約を回避してはいけない。

## 検証
```sh
node --test scripts/improvement-supervisor-smoke.js scripts/improvement-supervisor-adapter-smoke.js
```
