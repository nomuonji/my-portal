#!/usr/bin/env node
"use strict";
// Pure decision gate. Evidence references must be independently verified by the caller.
// No network, payment, credential, publication or submission side effects.
function assessAlchemy(x, now) {
  const bad = [], need = [];
  const evidence = e => !!e && e.verified === true && typeof e.ref === "string" && e.ref.trim().length > 0;
  const money = n => Number.isSafeInteger(n) && n >= 0;
  if (!x || typeof x !== "object" || !x.id || !Number.isFinite(now)) throw new Error("invalid input");
  if (x.kind === "credit") return {id:x.id,stage:"resource_only",action:"verify_usable_cost_savings",blockers:["non_cash_reward"],netMinor:null};
  if (x.kind !== "cash" && x.kind !== "token") throw new Error("unknown reward kind");
  if (x.deadline && (!Number.isFinite(Date.parse(x.deadline)) || Date.parse(x.deadline) <= now) && !evidence(x.submission)) bad.push("deadline_invalid_or_expired");
  if (!evidence(x.terms)) need.push("verify_terms");
  if (!evidence(x.demand)) need.push("verify_buyer_or_funded_reward");
  if (!evidence(x.asset)) need.push("verify_production_asset");
  if (!evidence(x.route)) need.push("verify_delivery_and_payment_route");
  if (!evidence(x.recipient)) need.push("verify_owner_controlled_recipient");
  if (!evidence(x.permission)) need.push("verify_action_permission");
  if (!money(x.costCapMinor) || !money(x.conservativeRewardMinor) || !x.currency) need.push("bound_cost_and_reward_in_same_currency");
  else if (x.conservativeRewardMinor <= x.costCapMinor) bad.push("no_positive_conservative_margin");
  if (x.confirmation || x.receipt || x.settledBalance) {
    // Reconcile actual receipts even when the original estimate was unprofitable.
    const preflightBad = bad.filter(v => v !== "no_positive_conservative_margin");
    bad.length = 0; bad.push(...preflightBad);
    const preflightNeed = need.filter(v => !["verify_terms","verify_buyer_or_funded_reward","verify_production_asset","verify_delivery_and_payment_route","bound_cost_and_reward_in_same_currency"].includes(v));
    need.length = 0; need.push(...preflightNeed);
    if (!evidence(x.confirmation) || !evidence(x.submission)) bad.push("missing_confirmation_or_submission_evidence");
    if (!evidence(x.recipient) || !evidence(x.permission)) bad.push("missing_authorized_recipient_or_permission");
    // Confirmed cash balance is distinct from a bank receipt. Only a final, independently
    // verified new third-party trade executed by the AI qualifies for the first-yen goal.
    if (x.settledBalance) {
      const r=x.settledBalance;
      if (x.receipt) bad.push("ambiguous_balance_and_receipt");
      if (x.kind !== "cash" || x.currency !== "JPY" || r.currency !== "JPY" || !evidence(r) || r.final !== true || r.ownerMatched !== true || r.cashRedeemable !== true || typeof r.payoutThresholdMet !== "boolean") bad.push("unreconciled_cash_balance");
      if (!evidence(r.originEvidence) || r.newTrade !== true || r.thirdPartyPaid !== true || r.aiExecuted !== true) bad.push("first_yen_origin_unverified");
      if (!evidence(r.costEvidence) || !evidence(r.feeEvidence) || !money(r.grossMinor) || !money(r.costMinor) || !money(r.feeMinor) || !money(r.costMinor+r.feeMinor)) bad.push("unreconciled_balance_costs");
      // The caller must use the same underlying trade ID for balance and later payout.
      if (typeof r.transactionId !== "string" || !r.transactionId.trim() || !evidence(x.receiptLedger) || !Array.isArray(x.otherTransactionIds) || x.otherTransactionIds.some(v => typeof v !== "string")) bad.push("receipt_ledger_unverified");
      else if (x.otherTransactionIds.includes(r.transactionId)) bad.push("duplicate_transaction");
      if (bad.length || need.length) return {id:x.id,stage:"reconciliation_blocked",action:"resolve_evidence",blockers:[...bad,...need],netMinor:null,firstYenAchieved:false};
      const net=r.grossMinor-r.costMinor-r.feeMinor;
      return {id:x.id,stage:net>0?"profit_confirmed_balance":"nonpositive_confirmed_balance",action:"record_verified_balance",blockers:[],netMinor:net,currency:"JPY",firstYenAchieved:net>=1,payoutThresholdMet:r.payoutThresholdMet,bankReceiptVerified:false};
    }
    if (x.receipt) {
      const r=x.receipt;
      if (!evidence(r) || !evidence(r.costEvidence) || typeof r.transactionId !== "string" || !r.transactionId.trim() || r.final !== true || r.ownerMatched !== true || typeof x.currency !== "string" || !x.currency.trim() || r.currency !== x.currency || !money(r.receivedMinor) || !money(r.costMinor) || !money(r.feeMinor) || !money(r.costMinor+r.feeMinor)) bad.push("unreconciled_receipt");
      if (!evidence(x.receiptLedger) || !Array.isArray(x.otherTransactionIds) || x.otherTransactionIds.some(v => typeof v !== "string")) bad.push("receipt_ledger_unverified");
      else if (x.otherTransactionIds.includes(r.transactionId)) bad.push("duplicate_transaction");
      if (bad.length || need.length) return {id:x.id,stage:"reconciliation_blocked",action:"resolve_evidence",blockers:[...bad,...need],netMinor:null};
      const net=r.receivedMinor-r.costMinor-r.feeMinor;
      return {id:x.id,stage:net>0?(x.kind==="token"?"token_received":"profit_received"):"nonpositive_received",action:"record_verified_receipt",blockers:[],netMinor:net,currency:r.currency};
    }
    if (!bad.length && !need.length) return {id:x.id,stage:"reward_confirmed",action:"reconcile_receipt",blockers:[],netMinor:null};
  }
  if (bad.length) return {id:x.id,stage:"blocked",action:"reject_or_research",blockers:[...bad,...need],netMinor:null};
  if (need.length) return {id:x.id,stage:"research_or_approval",action:need[0],blockers:need,netMinor:null};
  if (evidence(x.submission)) return {id:x.id,stage:"submitted",action:"check_reward_confirmation",blockers:[],netMinor:null};
  if (evidence(x.artifact)) return {id:x.id,stage:"ready_for_authorized_submission",action:"recheck_target_and_submit_with_existing_permission",blockers:[],netMinor:null};
  return {id:x.id,stage:"ready_for_preparation",action:"prepare_and_test_artifact",blockers:[],netMinor:null};
}
function tests() {
 const e={verified:true,ref:"test:fixture"}, now=Date.parse("2026-12-02T00:00:00Z");
 const x={id:"fixture",kind:"cash",receiptLedger:e,otherTransactionIds:[],terms:e,demand:e,asset:e,route:e,recipient:e,permission:e,currency:"JPY",costCapMinor:100,conservativeRewardMinor:300,deadline:"2026-12-03T00:00:00Z"};
 const receipt={...e,transactionId:"fixture-tx",final:true,ownerMatched:true,currency:"JPY",receivedMinor:300,costMinor:100,feeMinor:20,costEvidence:e};
 const balance={...e,transactionId:"fixture-balance",final:true,ownerMatched:true,cashRedeemable:true,payoutThresholdMet:false,currency:"JPY",grossMinor:100,costMinor:20,feeMinor:79,costEvidence:e,feeEvidence:e,originEvidence:e,newTrade:true,thirdPartyPaid:true,aiExecuted:true};
 const b={...x,submission:e,confirmation:e,settledBalance:balance};
 const cases=[
 ["first yen without payout",b,"profit_confirmed_balance",1,true],
 ["threshold reached",{...b,settledBalance:{...balance,payoutThresholdMet:true}},"profit_confirmed_balance",1,true],
 ["zero profit",{...b,settledBalance:{...balance,feeMinor:80}},"nonpositive_confirmed_balance",0,false],
 ["negative balance",{...b,settledBalance:{...balance,feeMinor:81}},"nonpositive_confirmed_balance",-1,false],
 ["pending balance",{...b,settledBalance:{...balance,final:false}},"reconciliation_blocked",null,false],
 ["not cash redeemable",{...b,settledBalance:{...balance,cashRedeemable:false}},"reconciliation_blocked",null,false],
 ["self payment",{...b,settledBalance:{...balance,thirdPartyPaid:false}},"reconciliation_blocked",null,false],
 ["existing trade",{...b,settledBalance:{...balance,newTrade:false}},"reconciliation_blocked",null,false],
 ["human executed",{...b,settledBalance:{...balance,aiExecuted:false}},"reconciliation_blocked",null,false],
 ["unknown costs",{...b,settledBalance:{...balance,costEvidence:null}},"reconciliation_blocked",null,false],
 ["unknown fees",{...b,settledBalance:{...balance,feeEvidence:null}},"reconciliation_blocked",null,false],
 ["missing origin",{...b,settledBalance:{...balance,originEvidence:null}},"reconciliation_blocked",null,false],
 ["balance duplicate",{...b,otherTransactionIds:[balance.transactionId]},"reconciliation_blocked",null,false],
 ["balance and bank receipt",{...b,receipt},"reconciliation_blocked",null,false],
 ["foreign currency no conversion",{...b,currency:"USD",settledBalance:{...balance,currency:"USD"}},"reconciliation_blocked",null,false],
 ["token balance",{...b,kind:"token"},"reconciliation_blocked",null,false],
 ["unauthorized balance",{...b,permission:null},"reconciliation_blocked",null,false],
 ["wrong owner",{...b,settledBalance:{...balance,ownerMatched:false}},"reconciliation_blocked",null,false],
 ["unknown threshold",{...b,settledBalance:{...balance,payoutThresholdMet:undefined}},"reconciliation_blocked",null,false],
 ["missing balance ledger",{...b,receiptLedger:null},"reconciliation_blocked",null,false],
 ["unverified balance",{...b,settledBalance:{...balance,verified:false}},"reconciliation_blocked",null,false],
 ["ready",x,"ready_for_preparation",null],
 ["unverified permission",{...x,permission:{verified:false,ref:"fake"}},"research_or_approval",null],
 ["approval missing",{...x,recipient:undefined},"research_or_approval",null],
 ["unknown cost",{...x,costCapMinor:null},"research_or_approval",null],
 ["negative margin",{...x,costCapMinor:301},"blocked",null],
 ["expiry",{...x,deadline:"2026-12-01T00:00:00Z"},"blocked",null],
 ["invalid expiry",{...x,deadline:"unknown"},"blocked",null],
 ["noncash",{...x,kind:"credit"},"resource_only",null],
 ["artifact",{...x,artifact:e},"ready_for_authorized_submission",null],
 ["submitted",{...x,submission:e},"submitted",null],
 ["confirmed not received",{...x,submission:e,confirmation:e},"reward_confirmed",null],
 ["cash",{...x,submission:e,confirmation:e,receipt},"profit_received",180],
 ["unverified receipt",{...x,submission:e,confirmation:e,receipt:{...receipt,verified:false}},"reconciliation_blocked",null],
 ["wrong currency",{...x,submission:e,confirmation:e,receipt:{...receipt,currency:"USD"}},"reconciliation_blocked",null],
 ["duplicate",{...x,submission:e,confirmation:e,receipt,otherTransactionIds:["fixture-tx"]},"reconciliation_blocked",null],
 ["negative actual",{...x,submission:e,confirmation:e,receipt:{...receipt,costMinor:500}},"nonpositive_received",-220],
 ["reconcile loss despite negative estimate",{...x,costCapMinor:500,submission:e,confirmation:e,receipt:{...receipt,costMinor:500}},"nonpositive_received",-220],
 ["partial receipt",{...x,submission:e,confirmation:e,receipt:{...receipt,final:false}},"reconciliation_blocked",null],
 ["token not fiat",{...x,kind:"token",currency:"USDC",submission:e,confirmation:e,receipt:{...receipt,currency:"USDC"}},"token_received",180],
 ["missing currency",{...x,currency:undefined,submission:e,confirmation:e,receipt:{...receipt,currency:undefined}},"reconciliation_blocked",null],
 ["missing ledger",{...x,receiptLedger:undefined,submission:e,confirmation:e,receipt},"reconciliation_blocked",null],
 ["missing cost proof",{...x,submission:e,confirmation:e,receipt:{...receipt,costEvidence:null}},"reconciliation_blocked",null],
 ["fake received before submission",{...x,confirmation:e,receipt},"reconciliation_blocked",null]
 ];
 for(const [name,input,stage,net,firstYen] of cases){const r=assessAlchemy(input,now);if(r.stage!==stage||r.netMinor!==net||(firstYen!==undefined && r.firstYenAchieved!==firstYen))throw new Error(name+": "+JSON.stringify(r))}
 return cases.length;
}
module.exports={assessAlchemy};
if(require.main===module){if(process.argv.includes("--self-test")){console.log(JSON.stringify({passed:tests()}));}else{const fs=require("node:fs");const input=JSON.parse(fs.readFileSync(0,"utf8"));const now=Date.now();console.log(JSON.stringify(Array.isArray(input)?input.map(x=>assessAlchemy(x,now)):assessAlchemy(input,now),null,2));}}
