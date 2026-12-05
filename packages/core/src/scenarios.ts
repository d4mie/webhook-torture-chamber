import type { Assertion, DeliveryRequest, ProviderName, ScenarioResult, VerifySnapshot } from "./types.js";
import { CHARGE_AMOUNT_MINOR, MISMATCH_AMOUNT_MINOR } from "./types.js";
import type { HandlerClient } from "./http.js";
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
  /** Providers this scenario can score. Others are skipped, not failed. */
  applies?: (provider: ProviderName) => boolean;
  skipReason?: string;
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
    summary: "Stripe-Signature and Paystack-Signature include t=. A valid HMAC signed six hours ago is a replay, not a new payment. Flutterwave's verif-hash has no clock.",
    applies: (provider) => provider === "paystack" || provider === "stripe",
    skipReason: "Flutterwave verif-hash has no timestamp, so there is no tolerance window to enforce.",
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
    async run(ctx) {
      await ctx.reset();
      const result = await ctx.deliver(charge(ctx, "malformed", "8001", "ref_unused"));
      const snapshot = await ctx.verify();
      ctx.check("rejected as a bad request", result.status === 400, "400", String(result.status));
      ctx.check("no credit", snapshot.balanceMinor === 0, "0", String(snapshot.balanceMinor));
    },
  },
];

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
    status,
    durationMs: 0,
    assertions: [],
  };
}
