import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { Server } from "node:http";

import {
  adminAuthorized,
  adminToken,
  parseEvent,
  processorProfile,
  providerFromPath,
  readRequestBody,
  sendJson,
  signedSum,
} from "@wtc/core";
import type { LedgerLine, ProviderName, TransactionView, VerifySnapshot } from "@wtc/core";

/**
 * A first-draft handler. It does the obvious thing and gets it wrong:
 * every delivery of a successful charge adds the amount, signatures are ignored,
 * and the last event wins the status. The books are a single credit, so they
 * cannot sum to zero.
 */

interface NaiveTx extends TransactionView {}

const transactions = new Map<string, NaiveTx>();
const processedEventIds: string[] = [];
const ledger: LedgerLine[] = [];
let balanceMinor = 0;
const control = { delayMs: 0, failNext: 0 };

let inFlight = 0;
let inFlightPeak = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function reset(): void {
  transactions.clear();
  processedEventIds.length = 0;
  ledger.length = 0;
  balanceMinor = 0;
  control.delayMs = 0;
  control.failNext = 0;
  inFlightPeak = 0;
}

function snapshot(): VerifySnapshot {
  return {
    handler: "naive",
    balanceMinor,
    currency: "NGN",
    ledgerSumMinor: signedSum(ledger),
    ledger: ledger.map((line) => ({ ...line })),
    transactions: [...transactions.values()],
    processedEventIds: [...processedEventIds],
    rejections: [],
    inFlightPeak,
  };
}

function credit(reference: string, eventId: string, amountMinor: number): void {
  balanceMinor += amountMinor;
  ledger.push({
    id: randomUUID(),
    reference,
    eventId,
    account: "merchant_payable",
    direction: "credit",
    amountMinor,
    currency: "NGN",
  });
}

async function onWebhook(provider: ProviderName, rawBody: string): Promise<{ status: number; body: unknown }> {
  inFlight += 1;
  inFlightPeak = Math.max(inFlightPeak, inFlight);
  try {
    return await handleWebhook(provider, rawBody);
  } finally {
    inFlight -= 1;
  }
}

async function handleWebhook(provider: ProviderName, rawBody: string): Promise<{ status: number; body: unknown }> {
  const profile = processorProfile(provider);
  if (!profile.signsWithCandidate) {
    return { status: 501, body: { error: "unverified_processor", detail: profile.unverifiedReason } };
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return { status: 500, body: { error: "boom" } };
  }

  const event = parseEvent(provider, payload);
  if (!event.ok || event.kind === "unknown") {
    return { status: 500, body: { error: "unhandled" } };
  }

  // Yield before the write. Overlapping deliveries each add the full amount.
  await sleep(control.delayMs + 15);

  const tx = event.reference ? transactions.get(event.reference) : undefined;
  if (!tx || event.amountMinor === null) {
    return { status: 422, body: { error: "unknown_reference" } };
  }

  processedEventIds.push(event.eventId);

  if (event.kind === "charge.pending") {
    tx.status = "pending";
  } else if (event.kind === "charge.failed") {
    tx.status = "failed";
  } else if (event.kind === "charge.success") {
    credit(tx.reference, event.eventId, event.amountMinor);
    tx.status = "success";
    tx.chargePosted = true;
  } else if (event.kind === "refund" || event.kind === "transfer.success" || event.kind === "transfer.failed" || event.kind === "transfer.reversed") {
    // Refunds and reversals are acknowledged and ignored. The order stays as it was.
  }

  if (control.failNext > 0) {
    control.failNext -= 1;
    return { status: 500, body: { error: "injected_failure" } };
  }
  return { status: 200, body: { ok: true } };
}

export function startNaiveHandler(port: number): Promise<Server> {
  const token = adminToken();
  const server = createServer(async (req, res) => {
    const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    try {
      if (req.method === "GET" && path === "/health") {
        sendJson(res, 200, { ok: true, handler: "naive" });
        return;
      }
      if (path.startsWith("/wtc/") && !adminAuthorized(req.headers["x-wtc-admin"], token)) {
        sendJson(res, 401, { error: "admin_unauthorized" });
        return;
      }
      if (req.method === "GET" && path === "/wtc/verify") {
        sendJson(res, 200, snapshot());
        return;
      }
      if (req.method === "POST" && path === "/wtc/reset") {
        reset();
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
        if (!body.reference || !body.provider || !Number.isInteger(body.amountMinor)) {
          sendJson(res, 400, { error: "bad_transaction" });
          return;
        }
        transactions.set(body.reference, {
          reference: body.reference,
          provider: body.provider,
          expectedAmountMinor: body.amountMinor ?? 0,
          currency: body.currency ?? "NGN",
          status: "initialized",
          refundRequested: false,
          chargePosted: false,
          refundPosted: false,
        });
        sendJson(res, 201, { ok: true });
        return;
      }
      const webhookProvider = providerFromPath(path);
      if (req.method === "POST" && webhookProvider) {
        const result = await onWebhook(webhookProvider, await readRequestBody(req));
        sendJson(res, result.status, result.body);
        return;
      }
      sendJson(res, 404, { error: "not_found" });
    } catch (error) {
      console.error("[naive]", error);
      sendJson(res, 500, { error: "internal" });
    }
  });

  return new Promise((resolve) => {
    server.listen(port, "0.0.0.0", () => {
      console.log(`[naive] listening on ${port}`);
      resolve(server);
    });
  });
}
