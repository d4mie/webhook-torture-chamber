import { createServer } from "node:http";

import {
  adminAuthorized,
  adminToken,
  loadSecrets,
  parseEvent,
  paystackPaidAtSeconds,
  processorProfile,
  providerFromPath,
  readRequestBody,
  sendJson,
  timestampIsStale,
  verifySignature,
} from "@wtc/core";
import type { FinancialKind, ProviderName, VerifySnapshot } from "@wtc/core";

import { rememberEvent, settle } from "./apply.js";
import { insertTransaction, pool, recordRejection, resetState } from "./db.js";
import type { TxRow } from "./db.js";

interface ControlState {
  delayMs: number;
  failNext: number;
}

const control: ControlState = { delayMs: 0, failNext: 0 };
let inFlight = 0;
let inFlightPeak = 0;

function isProvider(value: string): value is ProviderName {
  return providerFromPath(`/webhooks/${value}`) === value;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function rejectionKind(reason: "missing" | "invalid" | "stale"): string {
  if (reason === "stale") return "stale_timestamp";
  if (reason === "missing") return "missing_signature";
  return "invalid_signature";
}

async function snapshot(): Promise<VerifySnapshot> {
  const [sum, balance, ledger, transactions, events, rejections] = await Promise.all([
    pool.query<{ signed_sum_minor: number }>(
      `SELECT COALESCE(SUM(CASE WHEN direction = 'debit' THEN amount_minor ELSE -amount_minor END), 0) AS signed_sum_minor
       FROM ledger_entries`,
    ),
    pool.query<{ balance_minor: number }>(
      `SELECT COALESCE(SUM(CASE
         WHEN account = 'merchant_payable' AND direction = 'credit' THEN amount_minor
         WHEN account = 'merchant_payable' AND direction = 'debit' THEN -amount_minor
         ELSE 0 END), 0) AS balance_minor
       FROM ledger_entries`,
    ),
    pool.query(
      `SELECT id, transaction_reference, event_id, account, direction, amount_minor, currency
       FROM ledger_entries ORDER BY created_at, id`,
    ),
    pool.query<TxRow>(
      `SELECT reference, provider, expected_amount_minor, currency, status,
              refund_requested, refund_event_id, charge_posted, refund_posted
       FROM transactions ORDER BY reference`,
    ),
    pool.query<{ id: string }>(`SELECT id FROM processed_events ORDER BY received_at, id`),
    pool.query<{ kind: string; detail: string }>(`SELECT kind, detail FROM handler_rejections ORDER BY created_at, id`),
  ]);

  return {
    handler: "reference",
    balanceMinor: Number(balance.rows[0]?.balance_minor ?? 0),
    currency: "NGN",
    ledgerSumMinor: Number(sum.rows[0]?.signed_sum_minor ?? 0),
    ledger: ledger.rows.map((row) => ({
      id: String(row.id),
      reference: String(row.transaction_reference),
      eventId: String(row.event_id),
      account: String(row.account),
      direction: row.direction === "debit" ? "debit" : "credit",
      amountMinor: Number(row.amount_minor),
      currency: String(row.currency),
    })),
    transactions: transactions.rows.map((row) => ({
      reference: row.reference,
      provider: row.provider,
      expectedAmountMinor: row.expected_amount_minor,
      currency: row.currency,
      status: row.status,
      refundRequested: row.refund_requested,
      chargePosted: row.charge_posted,
      refundPosted: row.refund_posted,
    })),
    processedEventIds: events.rows.map((row) => row.id),
    rejections: rejections.rows.map((row) => ({ kind: row.kind, detail: row.detail })),
    inFlightPeak,
  };
}

async function onWebhook(provider: ProviderName, rawBody: string, headers: NodeJS.Dict<string | string[]>): Promise<{ status: number; body: unknown }> {
  inFlight += 1;
  inFlightPeak = Math.max(inFlightPeak, inFlight);
  try {
    return await handleWebhook(provider, rawBody, headers);
  } finally {
    inFlight -= 1;
  }
}

async function handleWebhook(provider: ProviderName, rawBody: string, headers: NodeJS.Dict<string | string[]>): Promise<{ status: number; body: unknown }> {
  if (control.delayMs > 0) await sleep(control.delayMs);

  const profile = processorProfile(provider);
  if (!profile.signsWithCandidate) {
    const detail = profile.unverifiedReason ?? `${profile.displayName} is unverified`;
    await recordRejection("unverified_processor", detail);
    return { status: 501, body: { error: "unverified_processor", detail } };
  }

  const secrets = loadSecrets();
  const nowSeconds = Math.floor(Date.now() / 1000);
  const verdict = verifySignature(provider, rawBody, headers, secrets, nowSeconds);
  if (!verdict.ok) {
    await recordRejection(rejectionKind(verdict.reason), verdict.reason);
    // Same 401 either way. The verify snapshot keeps the specific reason for the chamber.
    return { status: 401, body: { error: "invalid_signature" } };
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    await recordRejection("malformed", "invalid json");
    return { status: 400, body: { error: "malformed_body" } };
  }

  // x-paystack-signature has no clock. A fresh Paystack-Signature is a re-signed retry and does not reach here.
  // https://paystack.com/docs/payments/webhooks/
  if (provider === "paystack" && verdict.scheme === "x-paystack-signature") {
    const paidAt = paystackPaidAtSeconds(payload);
    if (paidAt !== null && timestampIsStale(paidAt, nowSeconds, secrets.toleranceSeconds)) {
      await recordRejection("stale_timestamp", "legacy signature has no clock and paid_at is outside the tolerance window");
      return { status: 401, body: { error: "invalid_signature" } };
    }
  }

  const event = parseEvent(provider, payload);
  if (!event.ok) {
    await recordRejection("malformed", event.detail);
    return { status: 400, body: { error: "malformed_body" } };
  }

  if (event.kind === "unknown") {
    const remembered = await rememberEvent(provider, event, rawBody);
    return { status: 200, body: { ok: true, duplicate: remembered.duplicate } };
  }

  if (event.currency !== "NGN") {
    await recordRejection("unsupported_currency", event.currency ?? "missing");
    return { status: 422, body: { error: "unsupported_currency" } };
  }

  const found = await pool.query<TxRow>(
    `SELECT reference, provider, expected_amount_minor, currency, status,
            refund_requested, refund_event_id, charge_posted, refund_posted
     FROM transactions WHERE reference = $1`,
    [event.reference],
  );
  const transaction = found.rows[0];
  if (!transaction) {
    await recordRejection("unknown_reference", event.reference ?? "missing");
    return { status: 422, body: { error: "unknown_reference" } };
  }
  if (transaction.provider !== provider) {
    await recordRejection("provider_mismatch", provider);
    return { status: 409, body: { error: "provider_mismatch" } };
  }
  if (event.amountMinor !== transaction.expected_amount_minor) {
    await recordRejection(
      "amount_mismatch",
      `webhook ${event.amountMinor} initialized ${transaction.expected_amount_minor}`,
    );
    return { status: 409, body: { error: "amount_mismatch" } };
  }

  const outcome = await settle(provider, event, rawBody);
  if (!outcome.duplicate && control.failNext > 0) {
    control.failNext -= 1;
    return { status: 500, body: { error: "injected_failure" } };
  }
  return { status: 200, body: { ok: true, duplicate: outcome.duplicate, kind: event.kind satisfies FinancialKind } };
}

export function startReferenceHandler(port: number): Promise<void> {
  const token = adminToken();
  const server = createServer(async (req, res) => {
    const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    try {
      if (req.method === "GET" && path === "/health") {
        await pool.query("SELECT 1 FROM transactions LIMIT 1");
        sendJson(res, 200, { ok: true, handler: "reference" });
        return;
      }

      const admin = path.startsWith("/wtc/");
      if (admin && !adminAuthorized(req.headers["x-wtc-admin"], token)) {
        sendJson(res, 401, { error: "admin_unauthorized" });
        return;
      }

      if (req.method === "GET" && path === "/wtc/verify") {
        sendJson(res, 200, await snapshot());
        return;
      }
      if (req.method === "POST" && path === "/wtc/reset") {
        await resetState();
        control.delayMs = 0;
        control.failNext = 0;
        inFlightPeak = 0;
        sendJson(res, 200, { ok: true });
        return;
      }
      if (req.method === "POST" && path === "/wtc/control") {
        const body = JSON.parse(await readRequestBody(req)) as { delayMs?: number; failNext?: number };
        if (body.delayMs !== undefined) control.delayMs = body.delayMs;
        if (body.failNext !== undefined) control.failNext = body.failNext;
        sendJson(res, 200, { ok: true, ...control });
        return;
      }
      if (req.method === "POST" && path === "/wtc/transactions") {
        const body = JSON.parse(await readRequestBody(req)) as {
          reference?: string;
          amountMinor?: number;
          currency?: string;
          provider?: string;
        };
        if (!body.reference || !body.provider || !isProvider(body.provider) || !Number.isInteger(body.amountMinor)) {
          sendJson(res, 400, { error: "bad_transaction" });
          return;
        }
        await insertTransaction({
          reference: body.reference,
          provider: body.provider,
          amountMinor: body.amountMinor ?? 0,
          currency: body.currency ?? "NGN",
        });
        sendJson(res, 201, { ok: true });
        return;
      }

      const webhookProvider = providerFromPath(path);
      if (req.method === "POST" && webhookProvider) {
        const rawBody = await readRequestBody(req);
        const result = await onWebhook(webhookProvider, rawBody, req.headers);
        sendJson(res, result.status, result.body);
        return;
      }

      sendJson(res, 404, { error: "not_found" });
    } catch (error) {
      console.error("[reference]", error);
      sendJson(res, 500, { error: "internal" });
    }
  });

  return new Promise((resolve) => {
    server.listen(port, "0.0.0.0", () => {
      console.log(`[reference] listening on ${port}`);
      resolve();
    });
  });
}
