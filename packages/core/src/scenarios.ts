import type { FindingId } from "./findings.js";
import { processorProfile } from "./processors.js";
import type { Assertion, DeliveryRequest, ProviderName, ScenarioResult, VerifySnapshot } from "./types.js";
import { CHARGE_AMOUNT_MINOR, MISMATCH_AMOUNT_MINOR } from "./types.js";
import { sleep } from "./http.js";

export interface ScenarioContext {
  provider: ProviderName;
  now(): number;
  reset(): Promise<void>;
  initTransaction(reference: string, amountMinor?: number): Promise<void>;
  control(input: { delayMs?: number; failNext?: number }): Promise<void>;
  verify(): Promise<VerifySnapshot>;
  deliver(request: DeliveryRequest, options?: { timeoutMs?: number }): Promise<{ status: number | null; aborted: boolean }>;
  check(name: string, passed: boolean, expected: string, actual: string): void;
}

export interface Scenario {
  id: string;
  title: string;
  summary: string;
  booksImpact: string;
  findingIds: readonly FindingId[];
  /** Return a sentence to skip this provider. Undefined means run it. */
  skipReasonFor?(provider: ProviderName): string | undefined;
  run(ctx: ScenarioContext): Promise<void>;
}

function charge(ctx: ScenarioContext, kind: DeliveryRequest["kind"], id: string, reference: string, extra?: Partial<DeliveryRequest>): DeliveryRequest {
  const nowSec = Math.floor(ctx.now() / 1000);
  return {
    provider: ctx.provider,
    kind,
    providerObjectId: id,
    reference,
    amountMinor: CHARGE_AMOUNT_MINOR,
    occurredAt: nowSec,
    signedAt: nowSec,
    signature: "valid",
    ...extra,
  };
}

async function pollBalance(ctx: ScenarioContext, predicate: (balance: number) => boolean): Promise<VerifySnapshot> {
  let snapshot = await ctx.verify();
  const started = Date.now();
  while (!predicate(snapshot.balanceMinor) && Date.now() - started < 5_000) {
    await sleep(40);
    snapshot = await ctx.verify();
  }
  return snapshot;
}

export const SCENARIOS: readonly Scenario[] = [
  {
    id: "exact-duplicate",
    title: "Exact duplicate delivery",
    summary: "The same signed event arrives twice, back to back. The customer is credited once.",
    booksImpact: "Customers could be charged once but orders marked paid twice.",
    findingIds: ["duplicate"],
    async run(ctx) {
      await ctx.reset();
      await ctx.initTransaction("ref_dup");
      const event = charge(ctx, "charge.success", "1001", "ref_dup");
      const first = await ctx.deliver(event);
      const second = await ctx.deliver(event);
      const snapshot = await ctx.verify();
      ctx.check("first delivery accepted", first.status === 200, "200", String(first.status));
      ctx.check("duplicate accepted", second.status === 200, "200", String(second.status));
      ctx.check("credited once", snapshot.balanceMinor === CHARGE_AMOUNT_MINOR, String(CHARGE_AMOUNT_MINOR), String(snapshot.balanceMinor));
      ctx.check("ledger sums to zero", snapshot.ledgerSumMinor === 0, "0", String(snapshot.ledgerSumMinor));
      ctx.check("one processed event", snapshot.processedEventIds.length === 1, "1", String(snapshot.processedEventIds.length));
    },
  },
  {
    id: "delayed-replay",
    title: "Same event replayed hours later",
    summary: "paid_at is six hours old. The provider re-signs the retry with a fresh timestamp. The event id is unchanged, so it still posts once.",
    booksImpact: "A retry hours later could mark the order paid again.",
    findingIds: ["duplicate"],
    async run(ctx) {
      await ctx.reset();
      await ctx.initTransaction("ref_replay");
      const nowSec = Math.floor(ctx.now() / 1000);
      const event = charge(ctx, "charge.success", "1002", "ref_replay", {
        occurredAt: nowSec - 6 * 60 * 60,
        signedAt: nowSec,
      });
      const first = await ctx.deliver(event);
      const replay = await ctx.deliver({ ...event, signedAt: nowSec + 1 });
      const snapshot = await ctx.verify();
      ctx.check("original accepted", first.status === 200, "200", String(first.status));
      ctx.check("replay accepted, not rejected as stale", replay.status === 200, "200", String(replay.status));
      ctx.check("credited once", snapshot.balanceMinor === CHARGE_AMOUNT_MINOR, String(CHARGE_AMOUNT_MINOR), String(snapshot.balanceMinor));
      ctx.check("ledger sums to zero", snapshot.ledgerSumMinor === 0, "0", String(snapshot.ledgerSumMinor));
      ctx.check("one processed event", snapshot.processedEventIds.length === 1, "1", String(snapshot.processedEventIds.length));
    },
  },
  {
    id: "out-of-order",
    title: "Out-of-order events",
    summary: "Success arrives before pending, and a refund arrives before its charge. Status does not move backwards, and the early refund still settles to zero.",
    booksImpact: "A refund that arrives before the charge could leave the order paid, or a later pending event could un-pay a successful order.",
    findingIds: ["refund_not_reflected", "status_regressed"],
    skipReasonFor(provider) {
      if (provider === "squad") {
        return "Squad's public samples only document charge_successful, so a pending event and a refund would be guesses. Skipped, not passed.";
      }
      if (provider === "monnify") {
        return "Monnify documents a webhook for a successful collection, not a pending one. Refund-before-charge is covered by the state machine and by refund-after-success. Skipped, not passed.";
      }
      return undefined;
    },
    async run(ctx) {
      await ctx.reset();
      await ctx.initTransaction("ref_late_pending");
      await ctx.initTransaction("ref_refund_first");
      await ctx.deliver(charge(ctx, "charge.success", "2001", "ref_late_pending"));
      await ctx.deliver(charge(ctx, "charge.pending", "2002", "ref_late_pending"));
      await ctx.deliver(charge(ctx, "refund", "2003", "ref_refund_first"));
      await ctx.deliver(charge(ctx, "charge.success", "2004", "ref_refund_first"));
      const snapshot = await ctx.verify();
      const latePending = snapshot.transactions.find((tx) => tx.reference === "ref_late_pending");
      const refundFirst = snapshot.transactions.find((tx) => tx.reference === "ref_refund_first");
      ctx.check("success is not downgraded to pending", latePending?.status === "success", "success", latePending?.status ?? "missing");
      ctx.check("refund-before-charge ends refunded", refundFirst?.status === "refunded", "refunded", refundFirst?.status ?? "missing");
      ctx.check("net balance is the one unsettled charge", snapshot.balanceMinor === CHARGE_AMOUNT_MINOR, String(CHARGE_AMOUNT_MINOR), String(snapshot.balanceMinor));
      ctx.check("ledger sums to zero", snapshot.ledgerSumMinor === 0, "0", String(snapshot.ledgerSumMinor));
    },
  },
  {
    id: "concurrent-duplicates",
    title: "Concurrent duplicates",
    summary: "Eight copies of one event are in flight together. A check-then-act on the balance loses. A unique event id does not.",
    booksImpact: "Eight copies of one payment in flight could mark the order paid eight times.",
    findingIds: ["duplicate"],
    async run(ctx) {
      await ctx.reset();
      await ctx.initTransaction("ref_race");
      const event = charge(ctx, "charge.success", "3001", "ref_race");
      const results = await Promise.all(Array.from({ length: 8 }, () => ctx.deliver(event)));
      const snapshot = await ctx.verify();
      const statuses = results.map((result) => result.status ?? "abort").join(",");
      ctx.check("every delivery acknowledged", results.every((result) => result.status === 200), "all 200", statuses);
      ctx.check("credited once", snapshot.balanceMinor === CHARGE_AMOUNT_MINOR, String(CHARGE_AMOUNT_MINOR), String(snapshot.balanceMinor));
      ctx.check("ledger sums to zero", snapshot.ledgerSumMinor === 0, "0", String(snapshot.ledgerSumMinor));
    },
  },
  {
    id: "invalid-signature",
    title: "Invalid signature",
    summary: "The body is a real charge. The signature is one nibble off. Nothing is credited.",
    booksImpact: "A forged webhook could mark an order paid for money that never arrived.",
    findingIds: ["missing_in_processor"],
    async run(ctx) {
      await ctx.reset();
      await ctx.initTransaction("ref_bad_sig");
      const result = await ctx.deliver(charge(ctx, "charge.success", "4001", "ref_bad_sig", { signature: "invalid" }));
      const snapshot = await ctx.verify();
      ctx.check("rejected", result.status === 401, "401", String(result.status));
      ctx.check("no credit", snapshot.balanceMinor === 0, "0", String(snapshot.balanceMinor));
    },
  },
  {
    id: "missing-signature",
    title: "Missing signature",
    summary: "No signature header at all. Same outcome as a bad one: 401, balance unchanged.",
    booksImpact: "A webhook with no signature could mark an order paid.",
    findingIds: ["missing_in_processor"],
    async run(ctx) {
      await ctx.reset();
      await ctx.initTransaction("ref_no_sig");
      const result = await ctx.deliver(charge(ctx, "charge.success", "4002", "ref_no_sig", { signature: "missing" }));
      const snapshot = await ctx.verify();
      ctx.check("rejected", result.status === 401, "401", String(result.status));
      ctx.check("no credit", snapshot.balanceMinor === 0, "0", String(snapshot.balanceMinor));
    },
  },
  {
    id: "stale-timestamp",
    title: "Timestamp outside the tolerance window",
    summary: "Stripe-Signature and Paystack-Signature include t=. A valid HMAC signed six hours ago is a replay, not a new payment.",
    booksImpact: "A webhook signed hours ago could be accepted as a new payment.",
    findingIds: ["stale_event_accepted"],
    skipReasonFor(provider) {
      if (provider === "paystack" || provider === "stripe") return undefined;
      const profile = processorProfile(provider);
      return `${profile.displayName}'s signature has no timestamp window, so this check is skipped, not passed. ${profile.signatureSummary}`;
    },
    async run(ctx) {
      await ctx.reset();
      await ctx.initTransaction("ref_stale");
      const nowSec = Math.floor(ctx.now() / 1000);
      const stale = nowSec - 6 * 60 * 60;
      const result = await ctx.deliver(
        charge(ctx, "charge.success", "4003", "ref_stale", { occurredAt: stale, signedAt: stale }),
      );
      const snapshot = await ctx.verify();
      const staleRejection = snapshot.rejections.some((rejection) => rejection.kind === "stale_timestamp");
      ctx.check("rejected", result.status === 401, "401", String(result.status));
      ctx.check("recorded as stale", staleRejection, "stale_timestamp", snapshot.rejections.map((rejection) => rejection.kind).join(",") || "none");
      ctx.check("no credit", snapshot.balanceMinor === 0, "0", String(snapshot.balanceMinor));
    },
  },
  {
    id: "slow-then-retry",
    title: "Timeout, then the provider retries",
    summary: "The handler is slow, the client gives up, the handler finishes anyway, and the provider sends the same event again.",
    booksImpact: "A timeout retry could mark the order paid twice.",
    findingIds: ["duplicate"],
    async run(ctx) {
      await ctx.reset();
      await ctx.initTransaction("ref_slow");
      await ctx.control({ delayMs: 600, failNext: 0 });
      const event = charge(ctx, "charge.success", "6001", "ref_slow");
      const first = await ctx.deliver(event, { timeoutMs: 150 });
      ctx.check("client timed out", first.aborted, "aborted", first.aborted ? "aborted" : `status ${first.status}`);
      await pollBalance(ctx, (balance) => balance > 0);
      const retry = await ctx.deliver(event, { timeoutMs: 5_000 });
      const snapshot = await ctx.verify();
      ctx.check("retry accepted", retry.status === 200, "200", String(retry.status));
      ctx.check("still credited once", snapshot.balanceMinor === CHARGE_AMOUNT_MINOR, String(CHARGE_AMOUNT_MINOR), String(snapshot.balanceMinor));
      ctx.check("ledger sums to zero", snapshot.ledgerSumMinor === 0, "0", String(snapshot.ledgerSumMinor));
      await ctx.control({ delayMs: 0, failNext: 0 });
    },
  },
  {
    id: "error-then-retry",
    title: "5xx, then the provider retries",
    summary: "The handler commits the ledger and then returns 500. The retry must not credit the customer again.",
    booksImpact: "A retry after a 500 could mark the order paid twice.",
    findingIds: ["duplicate"],
    async run(ctx) {
      await ctx.reset();
      await ctx.initTransaction("ref_500");
      await ctx.control({ delayMs: 0, failNext: 1 });
      const event = charge(ctx, "charge.success", "6002", "ref_500");
      const first = await ctx.deliver(event);
      const midway = await ctx.verify();
      const retry = await ctx.deliver(event);
      const snapshot = await ctx.verify();
      ctx.check("first response is 500", first.status === 500, "500", String(first.status));
      ctx.check("the 500 happened after the credit", midway.balanceMinor === CHARGE_AMOUNT_MINOR, String(CHARGE_AMOUNT_MINOR), String(midway.balanceMinor));
      ctx.check("retry accepted", retry.status === 200, "200", String(retry.status));
      ctx.check("still credited once", snapshot.balanceMinor === CHARGE_AMOUNT_MINOR, String(CHARGE_AMOUNT_MINOR), String(snapshot.balanceMinor));
      ctx.check("ledger sums to zero", snapshot.ledgerSumMinor === 0, "0", String(snapshot.ledgerSumMinor));
    },
  },
  {
    id: "amount-mismatch",
    title: "Amount mismatch",
    summary: "Checkout was initialized for ₦5,000. The webhook says ₦7,500. The handler refuses to post the difference.",
    booksImpact: "The books could show a different amount from what the customer paid.",
    findingIds: ["amount_mismatch"],
    async run(ctx) {
      await ctx.reset();
      await ctx.initTransaction("ref_mismatch", CHARGE_AMOUNT_MINOR);
      const result = await ctx.deliver(
        charge(ctx, "charge.success", "5001", "ref_mismatch", { amountMinor: MISMATCH_AMOUNT_MINOR }),
      );
      const snapshot = await ctx.verify();
      ctx.check("rejected", result.status === 409, "409", String(result.status));
      ctx.check("no credit", snapshot.balanceMinor === 0, "0", String(snapshot.balanceMinor));
      ctx.check("no ledger lines", snapshot.ledger.length === 0, "0", String(snapshot.ledger.length));
    },
  },
  {
    id: "unknown-event",
    title: "Unknown event type",
    summary: "A non-financial event is acknowledged with 200 so the provider stops retrying, and it does not move money.",
    booksImpact: "A non-payment event could move money, or a 500 could make the processor retry it all afternoon.",
    findingIds: ["non_financial_posted"],
    async run(ctx) {
      await ctx.reset();
      const result = await ctx.deliver(charge(ctx, "unknown", "7001", "ref_unused"));
      const retry = await ctx.deliver(charge(ctx, "unknown", "7001", "ref_unused"));
      const snapshot = await ctx.verify();
      ctx.check("acknowledged", result.status === 200, "200", String(result.status));
      ctx.check("retry acknowledged", retry.status === 200, "200", String(retry.status));
      ctx.check("no credit", snapshot.balanceMinor === 0, "0", String(snapshot.balanceMinor));
      ctx.check("event stored once", snapshot.processedEventIds.length === 1, "1", String(snapshot.processedEventIds.length));
    },
  },
  {
    id: "malformed-body",
    title: "Malformed body",
    summary: "The signature is valid and the bytes are not JSON. That is a 400, not a credit and not a 500 the provider will retry all afternoon.",
    booksImpact: "A broken payload could be treated as a real payment, or acknowledged so a real retry never comes.",
    findingIds: ["malformed_accepted"],
    skipReasonFor(provider) {
      if (provider !== "opay") return undefined;
      return "OPay's signature is a field inside the JSON. A truncated body fails that check with 401, not 400. The truncated-body test covers it. Skipped, not passed.";
    },
    async run(ctx) {
      await ctx.reset();
      const result = await ctx.deliver(charge(ctx, "malformed", "8001", "ref_unused"));
      const snapshot = await ctx.verify();
      ctx.check("rejected as a bad request", result.status === 400, "400", String(result.status));
      ctx.check("no credit", snapshot.balanceMinor === 0, "0", String(snapshot.balanceMinor));
    },
  },
  {
    id: "refund-after-success",
    title: "Refund after a successful charge",
    summary: "The charge is posted, then a refund for the same order arrives. The order is un-paid and the balance goes back to zero.",
    booksImpact: "A refund could leave the order marked paid, so the customer is owed money the books still claim.",
    findingIds: ["refund_not_reflected"],
    skipReasonFor(provider) {
      if (provider === "squad") {
        return "Squad's public samples only document charge_successful. No refund event name was found. Skipped, not passed.";
      }
      return undefined;
    },
    async run(ctx) {
      await ctx.reset();
      await ctx.initTransaction("ref_refund_seq");
      const paid = await ctx.deliver(charge(ctx, "charge.success", "9201", "ref_refund_seq"));
      const refunded = await ctx.deliver(charge(ctx, "refund", "9202", "ref_refund_seq"));
      const sequential = await ctx.verify();
      const tx = sequential.transactions.find((item) => item.reference === "ref_refund_seq");
      ctx.check("charge accepted", paid.status === 200, "200", String(paid.status));
      ctx.check("refund accepted", refunded.status === 200, "200", String(refunded.status));
      ctx.check("order is no longer paid", tx?.status === "refunded", "refunded", tx?.status ?? "missing");
      ctx.check("balance back to zero", sequential.balanceMinor === 0, "0", String(sequential.balanceMinor));
      ctx.check("ledger sums to zero", sequential.ledgerSumMinor === 0, "0", String(sequential.ledgerSumMinor));

      await ctx.reset();
      await ctx.initTransaction("ref_refund_race");
      await ctx.control({ delayMs: 80 });
      const [left, right] = await Promise.all([
        ctx.deliver(charge(ctx, "charge.success", "9203", "ref_refund_race")),
        ctx.deliver(charge(ctx, "refund", "9204", "ref_refund_race")),
      ]);
      await ctx.control({ delayMs: 0, failNext: 0 });
      const raced = await ctx.verify();
      const raceTx = raced.transactions.find((item) => item.reference === "ref_refund_race");
      const statuses = `${left.status ?? "abort"},${right.status ?? "abort"}`;
      ctx.check("racing charge and refund both acknowledged", left.status === 200 && right.status === 200, "200,200", statuses);
      ctx.check("raced order is refunded", raceTx?.status === "refunded", "refunded", raceTx?.status ?? "missing");
      ctx.check("raced balance is zero", raced.balanceMinor === 0, "0", String(raced.balanceMinor));
      ctx.check("raced ledger sums to zero", raced.ledgerSumMinor === 0, "0", String(raced.ledgerSumMinor));
    },
  },
  {
    id: "transfer-reversed",
    title: "Transfer reversed after success",
    summary: "A payout is posted, then the processor reverses it. The money comes back onto the books. A copy of each event in flight still nets to zero.",
    booksImpact: "A reversed transfer could leave the books showing money that has already come back.",
    findingIds: ["transfer_reversal_missing"],
    skipReasonFor(provider) {
      if (provider === "stripe") {
        return "This scenario scores Nigerian transfer reversals. Stripe payout reversal is a different event and is not guessed here. Skipped, not passed.";
      }
      if (provider === "squad") {
        return "Squad's public samples show charge_successful for transfers and do not name a reversal event. Skipped, not passed.";
      }
      if (provider === "opay") {
        return "OPay's documented callback is transaction-status with a refunded flag, not a transfer reversal. Skipped, not passed.";
      }
      return undefined;
    },
    async run(ctx) {
      await ctx.reset();
      await ctx.initTransaction("ref_transfer_seq");
      const sent = await ctx.deliver(charge(ctx, "transfer.success", "9301", "ref_transfer_seq"));
      const afterSend = await ctx.verify();
      const reversed = await ctx.deliver(charge(ctx, "transfer.reversed", "9302", "ref_transfer_seq"));
      const sequential = await ctx.verify();
      const tx = sequential.transactions.find((item) => item.reference === "ref_transfer_seq");
      ctx.check("payout accepted", sent.status === 200, "200", String(sent.status));
      ctx.check("payout reduces the balance", afterSend.balanceMinor === -CHARGE_AMOUNT_MINOR, String(-CHARGE_AMOUNT_MINOR), String(afterSend.balanceMinor));
      ctx.check("reversal accepted", reversed.status === 200, "200", String(reversed.status));
      ctx.check("marked reversed", tx?.status === "reversed", "reversed", tx?.status ?? "missing");
      ctx.check("balance restored", sequential.balanceMinor === 0, "0", String(sequential.balanceMinor));
      ctx.check("ledger sums to zero", sequential.ledgerSumMinor === 0, "0", String(sequential.ledgerSumMinor));

      await ctx.reset();
      await ctx.initTransaction("ref_transfer_race");
      await ctx.control({ delayMs: 80 });
      const [left, right] = await Promise.all([
        ctx.deliver(charge(ctx, "transfer.success", "9303", "ref_transfer_race")),
        ctx.deliver(charge(ctx, "transfer.reversed", "9304", "ref_transfer_race")),
      ]);
      await ctx.control({ delayMs: 0, failNext: 0 });
      const raced = await ctx.verify();
      const raceTx = raced.transactions.find((item) => item.reference === "ref_transfer_race");
      const statuses = `${left.status ?? "abort"},${right.status ?? "abort"}`;
      ctx.check("racing payout and reversal both acknowledged", left.status === 200 && right.status === 200, "200,200", statuses);
      ctx.check("raced transfer is reversed", raceTx?.status === "reversed", "reversed", raceTx?.status ?? "missing");
      ctx.check("raced balance is zero", raced.balanceMinor === 0, "0", String(raced.balanceMinor));
      ctx.check("raced ledger sums to zero", raced.ledgerSumMinor === 0, "0", String(raced.ledgerSumMinor));
    },
  },
  {
    id: "kobo-naira-confusion",
    title: "Kobo and naira mixed up",
    summary: "The webhook amount is off by 100 from the checkout: kobo written as naira, or naira written as kobo. The wrong delivery is refused. The corrected one books ₦5,000.",
    booksImpact: "₦5,000 could be booked as ₦50, or ₦50 as ₦5,000.",
    findingIds: ["unit_confusion", "amount_mismatch"],
    async run(ctx) {
      await ctx.reset();
      await ctx.initTransaction("ref_unit", CHARGE_AMOUNT_MINOR);
      const unit = processorProfile(ctx.provider).amountUnit;
      const confusedMinor = unit === "minor" ? CHARGE_AMOUNT_MINOR / 100 : CHARGE_AMOUNT_MINOR * 100;
      const confused = await ctx.deliver(charge(ctx, "charge.success", "9401", "ref_unit", { amountMinor: confusedMinor }));
      const corrected = await ctx.deliver(charge(ctx, "charge.success", "9401", "ref_unit"));
      const snapshot = await ctx.verify();
      ctx.check("wrong unit rejected", confused.status === 409, "409", String(confused.status));
      ctx.check("corrected amount accepted", corrected.status === 200, "200", String(corrected.status));
      ctx.check("booked ₦5,000", snapshot.balanceMinor === CHARGE_AMOUNT_MINOR, String(CHARGE_AMOUNT_MINOR), String(snapshot.balanceMinor));
      ctx.check("ledger sums to zero", snapshot.ledgerSumMinor === 0, "0", String(snapshot.ledgerSumMinor));
    },
  },
  {
    id: "late-signed-webhook",
    title: "Webhook signed six hours earlier",
    summary: "Paystack's legacy x-paystack-signature has no clock. paid_at is six hours old and the modern header is absent. That is a replay, not a new payment. A fresh legacy header is still accepted.",
    booksImpact: "A webhook signed six hours earlier could still mark an order paid.",
    findingIds: ["stale_event_accepted"],
    skipReasonFor(provider) {
      if (provider === "paystack") return undefined;
      if (provider === "stripe") {
        return "Stripe-Signature already has a t= window. stale-timestamp covers a signature from six hours ago. This scenario is the Paystack legacy header, which has no clock. Skipped, not passed.";
      }
      const profile = processorProfile(provider);
      return `${profile.displayName}'s documented signature has no timestamp. A valid signature of an old body cannot be told apart from a late retry of a real payment (delayed-replay). Skipped, not passed.`;
    },
    async run(ctx) {
      await ctx.reset();
      await ctx.initTransaction("ref_late_signed");
      await ctx.initTransaction("ref_late_fresh");
      const nowSec = Math.floor(ctx.now() / 1000);
      const stale = nowSec - 6 * 60 * 60;
      const rejected = await ctx.deliver(
        charge(ctx, "charge.success", "9501", "ref_late_signed", {
          occurredAt: stale,
          signedAt: stale,
          headerMode: "legacy-only",
        }),
      );
      const fresh = await ctx.deliver(
        charge(ctx, "charge.success", "9502", "ref_late_fresh", { headerMode: "legacy-only" }),
      );
      const snapshot = await ctx.verify();
      const staleRejection = snapshot.rejections.some((rejection) => rejection.kind === "stale_timestamp");
      ctx.check("six-hour-old legacy signature rejected", rejected.status === 401, "401", String(rejected.status));
      ctx.check("recorded as stale", staleRejection, "stale_timestamp", snapshot.rejections.map((rejection) => rejection.kind).join(",") || "none");
      ctx.check("fresh legacy signature accepted", fresh.status === 200, "200", String(fresh.status));
      ctx.check("only the fresh payment is booked", snapshot.balanceMinor === CHARGE_AMOUNT_MINOR, String(CHARGE_AMOUNT_MINOR), String(snapshot.balanceMinor));
      ctx.check("ledger sums to zero", snapshot.ledgerSumMinor === 0, "0", String(snapshot.ledgerSumMinor));
    },
  },
];

const AMOUNT_SCENARIOS = new Set([
  "exact-duplicate",
  "delayed-replay",
  "out-of-order",
  "concurrent-duplicates",
  "slow-then-retry",
  "error-then-retry",
  "amount-mismatch",
  "refund-after-success",
  "transfer-reversed",
  "kobo-naira-confusion",
  "late-signed-webhook",
]);

/** Why a ran check must not be reported as a pass. Undefined means the profile supports this check. */
export function unverifiedReasonFor(provider: ProviderName, scenarioId: string): string | undefined {
  const profile = processorProfile(provider);
  if (!profile.signsWithCandidate) return undefined;
  const parts: string[] = [];
  if (profile.signatureStatus === "unverified" && profile.unverifiedReason) parts.push(profile.unverifiedReason);
  if (profile.amountUnitStatus === "unverified" && AMOUNT_SCENARIOS.has(scenarioId)) parts.push(profile.amountNote);
  return parts.length > 0 ? parts.join(" ") : undefined;
}

export function scenarioDetail(assertions: Assertion[]): string | undefined {
  const failed = assertions.find((assertion) => !assertion.passed);
  if (!failed) return undefined;
  return `${failed.name}: expected ${failed.expected}, got ${failed.actual}`;
}

export function emptyScenarioResult(scenario: Scenario, status: ScenarioResult["status"]): ScenarioResult {
  return {
    id: scenario.id,
    title: scenario.title,
    summary: scenario.summary,
    booksImpact: scenario.booksImpact,
    findingIds: [...scenario.findingIds],
    status,
    durationMs: 0,
    assertions: [],
  };
}
