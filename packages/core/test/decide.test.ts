import assert from "node:assert/strict";
import { test } from "node:test";

import { INITIAL_TX_STATE, decide } from "../src/decide.js";
import type { FinancialKind } from "../src/types.js";
import { merchantBalance, signedSum } from "../src/money.js";
import type { TxState } from "../src/types.js";

function apply(state: TxState, kind: FinancialKind, eventId: string) {
  return decide(state, { kind, eventId, amountMinor: 500_000 });
}

test("success then pending does not downgrade or post twice", () => {
  const success = apply(INITIAL_TX_STATE, "charge.success", "evt_charge");
  assert.equal(success.state.status, "success");
  assert.equal(success.postings.length, 1);
  const pending = apply(success.state, "charge.pending", "evt_pending");
  assert.equal(pending.state.status, "success");
  assert.equal(pending.postings.length, 0);
  assert.equal(pending.note, "ignored stale pending");
});

test("a refund that arrives first is posted when the charge shows up, and the pair nets to zero", () => {
  const early = apply(INITIAL_TX_STATE, "refund", "evt_refund");
  assert.equal(early.state.refundRequested, true);
  assert.equal(early.postings.length, 0);
  assert.equal(early.state.status, "initialized");

  const charge = apply(early.state, "charge.success", "evt_charge");
  assert.equal(charge.state.status, "refunded");
  assert.equal(charge.postings.length, 2);
  const legs = charge.postings.flatMap((posting) => [...posting.legs]);
  assert.equal(signedSum(legs), 0);
  assert.equal(merchantBalance(legs), 0);
});

test("a refund after a successful charge reverses the merchant balance", () => {
  const charge = apply(INITIAL_TX_STATE, "charge.success", "evt_charge");
  const refund = apply(charge.state, "refund", "evt_refund");
  assert.equal(refund.state.status, "refunded");
  const legs = [...charge.postings, ...refund.postings].flatMap((posting) => [...posting.legs]);
  assert.equal(signedSum(legs), 0);
  assert.equal(merchantBalance(legs), 0);
  const again = apply(refund.state, "refund", "evt_refund_2");
  assert.equal(again.postings.length, 0);
});

test("failure does not unwind a settled charge", () => {
  const charge = apply(INITIAL_TX_STATE, "charge.success", "evt_charge");
  const failed = apply(charge.state, "charge.failed", "evt_failed");
  assert.equal(failed.state.status, "success");
  assert.equal(failed.postings.length, 0);
});

test("a transfer reversal after a payout restores the balance", () => {
  const sent = apply(INITIAL_TX_STATE, "transfer.success", "evt_transfer");
  assert.equal(sent.state.status, "success");
  assert.equal(merchantBalance(sent.postings.flatMap((posting) => [...posting.legs])), -500_000);
  const reversed = apply(sent.state, "transfer.reversed", "evt_reversal");
  assert.equal(reversed.state.status, "reversed");
  const legs = [...sent.postings, ...reversed.postings].flatMap((posting) => [...posting.legs]);
  assert.equal(signedSum(legs), 0);
  assert.equal(merchantBalance(legs), 0);
});

test("a reversal that arrives before the payout still nets to zero", () => {
  const early = apply(INITIAL_TX_STATE, "transfer.reversed", "evt_reversal");
  assert.equal(early.postings.length, 0);
  const sent = apply(early.state, "transfer.success", "evt_transfer");
  assert.equal(sent.state.status, "reversed");
  const legs = sent.postings.flatMap((posting) => [...posting.legs]);
  assert.equal(signedSum(legs), 0);
  assert.equal(merchantBalance(legs), 0);
});

test("every posting is a balanced pair", () => {
  const charge = apply(INITIAL_TX_STATE, "charge.success", "evt_charge");
  for (const posting of charge.postings) {
    assert.equal(signedSum(posting.legs), 0);
    assert.equal(posting.legs[0].amountMinor, posting.legs[1].amountMinor);
  }
});
