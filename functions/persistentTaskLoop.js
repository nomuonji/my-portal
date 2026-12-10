'use strict';
// Derived execution contract, not a second task/run/evaluation store.
// No scheduler or approval changes; only native evidence can establish progress.
const protocol=Object.freeze({
 version:2,
 promptRef:{id:'Cqt95AZLzuGt3jhJHPF7',href:'/prompts?prompt=Cqt95AZLzuGt3jhJHPF7',improvementPolicy:'task-local-on-evidence',criteriaRef:{contextId:'prompt-library',problemId:'loop-prompt-effectiveness'},note:'共有資産。担当タスク内でプロンプトが問題と判明した時だけ、既存の改善記録で検証・改訂する。評価軸参照は独立起動しない。'},
 turnBoundary:{continueWhen:'親目標未達かつ有益で許容された操作が残るなら、報告ではなく同じ周回で実行する。局所完了・失敗・保存は終了理由にならない。',yieldWhen:'目標達成、本人の停止、実際の制約で有益な操作が尽きた場合、または実行枠の現実の限界。制約の根拠と再開点を残す。',evidence:'実行済み操作と担当正本の実物・実測、残る有益操作、停止根拠。周回数・経過時間・ツール回数だけでは改善としない。',scope:'ChatSequelによる次周回の起動と、一周内の実行密度は別。自動送信、無限実行、停止回避の権限を付与しない。'},
 stages:['restore','observe','choose','execute','verify','learn'],
 principle:'目的と終了条件→担当正本の実物・実測→最大の阻害要因→最小の有益な操作→結果検証→次操作。内側は成果、外側は方法の改善。通常の可逆操作は簡潔に。',
 adaptation:'停滞・明示反証・同じ障壁の反復では題材替えより原因を識別。既存改善システムの仮説・対照・承認版を使用し、効果が確認できた操作だけ採用、無効な操作を削減。通常の部分進展や欠測を失敗と混同しない。',
 boundary:'専門正本の成果条件、本人評価、権限、既存の起動方式・費用・停止状態を維持。記録・件数・自己採点は成果の代用にしない。新規のrun/DB/ジョブを自動生成しない。'
});
const profiles=Object.freeze({
 exploration:{evidence:'候補原文・実在/条件照合・本人採否・市場/利用実績。AI点は補助。',target:'任務に適合した採用・利用・収益等の実成果',adapt:'仕入れ/選別/発想/変換を切り分け、同じ棄却機序を反復しない。'},
 production:{evidence:'完成物・承認/配送receipt・品質評価・実利用/視聴。未配信は反応ゼロではない。',target:'専門品質基準を満たす完成物と予定された利用・配信',adapt:'原典・企画・制作・品質・配送の詰まりを分離。未消費/未配送を増産で埋めない。'},
 research:{evidence:'原典・正負実例・反証・独立した観測・再現結果。',target:'意思決定を変える知見・実務適用または検証済みの反証',adapt:'同じ情報源・仮説・測定を反復せず、識別可能な対照と未解明の問いを選ぶ。'},
 improvement:{evidence:'現行の親終了条件・直近施策・実物差・独立評価・回帰。',target:'担当終了条件の実証・有効な方法の採用',adapt:'構造化activeならimprovement_planのresearchGuidance/仮説/試行から分岐。診断成功と改善成功を分離。'},
 monitoring:{evidence:'実測時刻・対象範囲・鮮度・欠測・異常・復旧後の読戻し。',target:'信頼できる観測と異常に対する有益な対応',adapt:'正常かつ変化なしは成功観測。欠測と実績ゼロを分離し、異常時だけ担当修復へ。'},
 collection:{evidence:'出典・権利・品質・一意性・対象範囲・受入側での利用。',target:'使用可能な固有資産の蓄積と目的への寄与',adapt:'重複/偏り/未消費を診断し、必要な取得方法・選別を変更。件数だけを増やさない。'}
});
function loopFor(task){
 const base=profiles[task.type];if(!base)throw Error('Unknown persistent task type');
 const profile=task.id==='legacy:viral-post'?{...base,target:'固定版ごとの独立した試作品・既存改善側への収穫と実物比較（公開とは別）',adapt:'SIWC専用契約で試作・比較・収穫の詰まりを診断。一般探索・公開・承認版変更を自動化しない。'}:task.contextId==='ugaUq3kFKfsfqchT5jZi'?{...base,evidence:'実際の解答・失点・復習・未見問題での再現。教材制作件数とは別。',target:'本人の試験合格に必要な学習成果と失点削減',adapt:'学習者の誤答原因を識別し、次の演習・想起・転移で確認。本人の学習をAIの教材生成と混同しない。'}:base;
 const kind=task.execution?.kind,contextId=task.contextId;
 const read=kind==='exploration-adapter'?{tool:'exploration_center_task_get',args:{taskId:task.id}}:
 task.id==='legacy:viral-post'?{tool:'submarine_get',args:{id:'viral-post',view:'brief'}}:
 {tool:'context_get',args:{id:contextId}};
 const state=task.status!=='active'?'hold':task.runStateKnown&&task.openRunId?'resume_open_run':'restore_native';
 return {state,read,profile,...(contextId?{ifStructuredActive:{tool:'improvement_plan',args:{contextId},condition:'担当Contextのimprovement.modeがactiveのときのみ。既読なら再取得不要。'}}:{}),
   note:state==='hold'?'休止・退役・状態未確認を自動起動しない。':state==='resume_open_run'?'開いているnative runの状態を確認。重複開始しない。':'担当正本で現在地・実行権限・最新結果を確認。未確認の稼働・効果を推定しない。'};
}
// Native exploration receipts are already persisted by their adapter.
// These cues never change acceptance or duplicate a native run.
function explorationLoop(taskId,kind,status,openRunId,runStateKnown){
 return loopFor({id:taskId,type:'exploration',status,contextId:kind==='context'?taskId.slice('context:'.length):null,execution:{kind:'exploration-adapter'},openRunId,runStateKnown});
}
const nativeRunCues=Object.freeze({
 started:'既存runの目的・固定条件・実行契約で操作し、実物/実測を検証。重複runを開始しない。',
 finished:'担当正本の結果・本人評価・未達/反証/欠測から次操作を選ぶ。終了receiptを能力改善・親完了とみなさない。有益な許容操作が残るなら同じ周回で実行し、実際の制約・本人停止・目標達成なら根拠と再開点を記録する。'
});
module.exports={protocol,profiles,loopFor,explorationLoop,nativeRunCues};
