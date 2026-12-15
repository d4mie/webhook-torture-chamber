import type { Decision, FinancialKind, LedgerLeg, Posting, TxState } from "./types.js";

export const INITIAL_TX_STATE: TxState = {
  status: "initialized",
  refundRequested: false,
  refundEventId: null,
  chargePosted: false,
  refundPosted: false,
};

function pair(
  eventId: string,
  first: LedgerLeg,
  second: LedgerLeg,
): Posting {
  return { eventId, legs: [first, second] };
}

/** Money arrived from the PSP. Asset up, liability to the merchant up. */
export function chargePosting(eventId: string, amountMinor: number): Posting {
  return pair(
    eventId,
    { account: "psp_clearing", direction: "debit", amountMinor },
    { account: "merchant_payable", direction: "credit", amountMinor },
  );
}

/** Money went back. Liability down, clearing asset down. */
export function refundPosting(eventId: string, amountMinor: number): Posting {
  return pair(
    eventId,
    { account: "merchant_payable", direction: "debit", amountMinor },
    { account: "psp_clearing", direction: "credit", amountMinor },
  );
}

/**
 * Pure settlement rules. The database transaction around this is what makes
 * them safe under concurrency; this function only decides the next state.
 *
 * Status never moves backwards. A refund that arrives before the charge is
 * remembered and posted together with the charge, so the books still balance
 * and the merchant balance does not flicker up.
 */
export function decide(
  state: TxState,
  event: { kind: FinancialKind; eventId: string; amountMinor: number },
): Decision {
  const next: TxState = { ...state };

  if (event.kind === "charge.pending") {
    if (next.status === "initialized") {
      next.status = "pending";
      return { state: next, postings: [], note: "marked pending" };
    }
    return { state: next, postings: [], note: "ignored stale pending" };
  }

  if (event.kind === "charge.failed") {
    if (next.status === "initialized" || next.status === "pending") {
      next.status = "failed";
      return { state: next, postings: [], note: "marked failed" };
    }
    return { state: next, postings: [], note: "ignored failure after settlement" };
  }

  if (event.kind === "charge.success") {
    const postings: Posting[] = [];
    if (!next.chargePosted) {
      postings.push(chargePosting(event.eventId, event.amountMinor));
      next.chargePosted = true;
    }
    if (next.refundRequested && !next.refundPosted && next.refundEventId) {
      postings.push(refundPosting(next.refundEventId, event.amountMinor));
      next.refundPosted = true;
      next.status = "refunded";
      return { state: next, postings, note: "charge settled a refund that arrived first" };
    }
    if (next.status !== "refunded") next.status = "success";
    return { state: next, postings, note: next.chargePosted && postings.length === 0 ? "duplicate charge ignored" : "charge posted" };
  }

  if (event.kind === "transfer.failed") {
    if (next.status === "initialized" || next.status === "pending") {
      next.status = "failed";
      return { state: next, postings: [], note: "transfer marked failed" };
    }
    return { state: next, postings: [], note: "ignored transfer failure after settlement" };
  }

  if (event.kind === "transfer.success") {
    const postings: Posting[] = [];
    if (!next.chargePosted) {
      postings.push(refundPosting(event.eventId, event.amountMinor));
      next.chargePosted = true;
    }
    if (next.refundRequested && !next.refundPosted && next.refundEventId) {
      postings.push(chargePosting(next.refundEventId, event.amountMinor));
      next.refundPosted = true;
      next.status = "reversed";
      return { state: next, postings, note: "transfer settled a reversal that arrived first" };
    }
    if (next.status !== "reversed") next.status = "success";
    return { state: next, postings, note: postings.length === 0 ? "duplicate transfer ignored" : "transfer posted" };
  }

  if (event.kind === "transfer.reversed") {
    next.refundRequested = true;
    if (!next.refundEventId) next.refundEventId = event.eventId;
    if (!next.chargePosted) {
      return { state: next, postings: [], note: "transfer reversal recorded before the payout" };
    }
    if (!next.refundPosted) {
      next.refundPosted = true;
      next.status = "reversed";
      return {
        state: next,
        postings: [chargePosting(event.eventId, event.amountMinor)],
        note: "transfer reversal posted",
      };
    }
    return { state: next, postings: [], note: "duplicate transfer reversal ignored" };
  }

  next.refundRequested = true;
  if (!next.refundEventId) next.refundEventId = event.eventId;
  if (!next.chargePosted) {
    return { state: next, postings: [], note: "refund recorded before the charge" };
  }
  if (!next.refundPosted) {
    next.refundPosted = true;
    next.status = "refunded";
    return {
      state: next,
      postings: [refundPosting(event.eventId, event.amountMinor)],
      note: "refund posted",
    };
  }
  return { state: next, postings: [], note: "duplicate refund ignored" };
}
