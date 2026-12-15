import type { FinancialKind, ParseResult, ProviderName } from "./types.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  if (typeof value === "string" && value.length > 0) return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function minorAmount(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) return null;
  return value;
}

/**
 * Flutterwave v3 sends `amount` in major units (5000 means ₦5,000, not ₦50).
 * Paystack and Stripe send minor units. Callers of the parser always see kobo.
 */
export function majorToMinor(amount: unknown, currency: string): number | null {
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) return null;
  if (currency !== "NGN") return null;
  const minor = Math.round(amount * 100);
  if (Math.abs(amount * 100 - minor) > 1e-6) return null;
  return minor;
}

function currencyOf(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0) return null;
  return value.toUpperCase();
}

function financial(
  eventId: string,
  kind: FinancialKind,
  rawType: string,
  reference: string | null,
  amountMinor: number | null,
  currency: string | null,
): ParseResult {
  if (!reference || amountMinor === null || !currency) {
    return { ok: false, error: "malformed", detail: `${rawType} is missing reference, amount, or currency` };
  }
  return { ok: true, eventId, kind, rawType, reference, amountMinor, currency };
}

function unknown(eventId: string, rawType: string): ParseResult {
  return {
    ok: true,
    eventId,
    kind: "unknown",
    rawType,
    reference: null,
    amountMinor: null,
    currency: null,
  };
}

function parsePaystack(body: unknown): ParseResult {
  if (!isRecord(body) || typeof body.event !== "string" || !isRecord(body.data)) {
    return { ok: false, error: "malformed", detail: "paystack events are { event, data }" };
  }
  const rawType = body.event;
  const data = body.data;
  const id = asString(data.id ?? data.customer_id ?? data.customer_code);
  if (!id) return { ok: false, error: "malformed", detail: "paystack event has no id" };
  const eventId = `paystack:${rawType}:${id}`;
  const reference = asString(rawType.startsWith("refund.") ? data.transaction_reference : data.reference);
  const amount = minorAmount(data.amount);
  const currency = currencyOf(data.currency);

  if (rawType === "charge.success") return financial(eventId, "charge.success", rawType, reference, amount, currency);
  if (rawType === "charge.failed") return financial(eventId, "charge.failed", rawType, reference, amount, currency);
  if (rawType === "paymentrequest.pending") return financial(eventId, "charge.pending", rawType, reference, amount, currency);
  if (rawType === "refund.processed") return financial(eventId, "refund", rawType, reference, amount, currency);
  // https://paystack.com/docs/payments/webhooks/ — transfer.success, transfer.failed, transfer.reversed. Amount is kobo.
  if (rawType === "transfer.success") return financial(eventId, "transfer.success", rawType, reference, amount, currency);
  if (rawType === "transfer.failed") return financial(eventId, "transfer.failed", rawType, reference, amount, currency);
  if (rawType === "transfer.reversed") return financial(eventId, "transfer.reversed", rawType, reference, amount, currency);
  return unknown(eventId, rawType);
}

function parseStripe(body: unknown): ParseResult {
  if (!isRecord(body) || typeof body.id !== "string" || typeof body.type !== "string" || !isRecord(body.data)) {
    return { ok: false, error: "malformed", detail: "stripe events need id, type, and data" };
  }
  const rawType = body.type;
  const eventId = `stripe:${body.id}`;
  const object = body.data.object;
  if (!isRecord(object)) return unknown(eventId, rawType);

  const metadata = isRecord(object.metadata) ? object.metadata : {};
  const reference = asString(metadata.reference);
  const currency = currencyOf(object.currency);
  const amountSource = rawType === "charge.refunded" ? (object.amount_refunded ?? object.amount) : object.amount;
  const amount = minorAmount(amountSource);

  if (rawType === "payment_intent.succeeded") return financial(eventId, "charge.success", rawType, reference, amount, currency);
  if (rawType === "payment_intent.processing") return financial(eventId, "charge.pending", rawType, reference, amount, currency);
  if (rawType === "payment_intent.payment_failed") return financial(eventId, "charge.failed", rawType, reference, amount, currency);
  if (rawType === "charge.refunded") return financial(eventId, "refund", rawType, reference, amount, currency);
  return unknown(eventId, rawType);
}

function flutterwaveStatus(status: unknown): string {
  return typeof status === "string" ? status.toLowerCase() : "none";
}

function flutterwaveCharge(eventId: string, rawType: string, status: string, reference: string | null, amount: number | null, currency: string | null): ParseResult {
  if (status === "successful" || status === "succeeded" || status === "success") {
    return financial(eventId, "charge.success", rawType, reference, amount, currency);
  }
  if (status === "failed" || status === "failure") {
    return financial(eventId, "charge.failed", rawType, reference, amount, currency);
  }
  if (status === "pending") return financial(eventId, "charge.pending", rawType, reference, amount, currency);
  return unknown(eventId, rawType);
}

function parseFlutterwave(body: unknown): ParseResult {
  if (!isRecord(body) || !isRecord(body.data)) {
    return { ok: false, error: "malformed", detail: "flutterwave events need a data object" };
  }
  // v4 payloads use `type`. v3 payloads use `event`. Charge scenarios still send v3.
  // https://developer.flutterwave.com/v4/docs/webhooks
  // https://developer.flutterwave.com/docs/webhooks
  const rawType = typeof body.type === "string" ? body.type : typeof body.event === "string" ? body.event : null;
  if (!rawType) return { ok: false, error: "malformed", detail: "flutterwave events are { event, data } or { type, data }" };
  const data = body.data;
  const id = asString(data.id);
  if (!id) return { ok: false, error: "malformed", detail: "flutterwave event has no id" };
  const status = flutterwaveStatus(data.status);
  // Status is part of the key so a later `successful` update is not dropped as a retry of `pending`.
  // A retry of the same status still collides and is idempotent.
  const eventId = `flutterwave:${rawType}:${id}:${status}`;
  const reference = asString(data.tx_ref ?? data.reference);
  const currency = currencyOf(data.currency);
  const amountSource = rawType === "refund.completed" ? (data.amount_refunded ?? data.amount) : data.amount;
  const amount = currency ? majorToMinor(amountSource, currency) : null;

  if (rawType === "refund.completed") return financial(eventId, "refund", rawType, reference, amount, currency);
  if (rawType === "charge.completed") return flutterwaveCharge(eventId, rawType, status, reference, amount, currency);
  // https://developer.flutterwave.com/v4/api/refund-completed/refund_completed_webhook lists transfer.disburse and transfer.reversal.
  if (rawType === "transfer.disburse") {
    if (status === "failed" || status === "failure") {
      return financial(eventId, "transfer.failed", rawType, reference, amount, currency);
    }
    return financial(eventId, "transfer.success", rawType, reference, amount, currency);
  }
  if (rawType === "transfer.reversal") return financial(eventId, "transfer.reversed", rawType, reference, amount, currency);
  return unknown(eventId, rawType);
}

function monnifyAmount(data: Record<string, unknown>, currency: string | null): number | null {
  if (!currency) return null;
  // amountPaid is the candidate field. The webhook sample body is truncated; the profile is unverified.
  const raw = data.amountPaid ?? data.refundAmount ?? data.amount;
  return majorToMinor(raw, currency);
}

function parseMonnify(body: unknown): ParseResult {
  if (!isRecord(body) || typeof body.eventType !== "string" || !isRecord(body.eventData)) {
    return { ok: false, error: "malformed", detail: "monnify events are { eventType, eventData }" };
  }
  const rawType = body.eventType;
  const data = body.eventData;
  const id = asString(data.transactionReference ?? data.paymentReference);
  if (!id) return { ok: false, error: "malformed", detail: "monnify event has no transaction reference" };
  const eventId = `monnify:${rawType}:${id}`;
  const reference = asString(data.paymentReference ?? data.transactionReference);
  const currency = currencyOf(data.currency ?? "NGN");
  const amount = monnifyAmount(data, currency);

  if (rawType === "SUCCESSFUL_TRANSACTION") return financial(eventId, "charge.success", rawType, reference, amount, currency);
  if (rawType === "REJECTED_PAYMENT") return financial(eventId, "charge.failed", rawType, reference, amount, currency);
  if (rawType === "SUCCESSFUL_REFUND") return financial(eventId, "refund", rawType, reference, amount, currency);
  if (rawType === "FAILED_REFUND") return unknown(eventId, rawType);
  if (rawType === "SUCCESSFUL_DISBURSEMENT") return financial(eventId, "transfer.success", rawType, reference, amount, currency);
  if (rawType === "FAILED_DISBURSEMENT") return financial(eventId, "transfer.failed", rawType, reference, amount, currency);
  if (rawType === "REVERSED_DISBURSEMENT") return financial(eventId, "transfer.reversed", rawType, reference, amount, currency);
  return unknown(eventId, rawType);
}

function parseSquad(body: unknown): ParseResult {
  // https://docs.squadco.com/webhook-direct-url/webhook-and-direct-url/ — Event + Body, amount in kobo.
  if (!isRecord(body) || typeof body.Event !== "string" || !isRecord(body.Body)) {
    return { ok: false, error: "malformed", detail: "squad events are { Event, Body }" };
  }
  const rawType = body.Event;
  const data = body.Body;
  const reference = asString(data.transaction_ref ?? body.TransactionRef);
  if (!reference) return { ok: false, error: "malformed", detail: "squad event has no transaction_ref" };
  const eventId = `squad:${rawType}:${reference}`;
  const currency = currencyOf(data.currency);
  const amount = minorAmount(data.amount);
  if (rawType === "charge_successful") return financial(eventId, "charge.success", rawType, reference, amount, currency);
  return unknown(eventId, rawType);
}

function parseOpay(body: unknown): ParseResult {
  if (!isRecord(body) || typeof body.type !== "string" || !isRecord(body.payload)) {
    return { ok: false, error: "malformed", detail: "opay callbacks are { type, payload, sha512 }" };
  }
  const rawType = body.type;
  const payload = body.payload;
  const id = asString(payload.transactionId);
  if (!id) return { ok: false, error: "malformed", detail: "opay callback has no transactionId" };
  const refunded = payload.refunded === true;
  const eventId = `opay:${rawType}:${id}:${refunded ? "refunded" : "payment"}`;
  if (rawType !== "transaction-status") return unknown(eventId, rawType);
  const reference = asString(payload.reference);
  const currency = currencyOf(payload.currency);
  const amount = typeof payload.amount === "string" && /^[0-9]+$/.test(payload.amount) ? Number(payload.amount) : null;
  const status = typeof payload.status === "string" ? payload.status.toUpperCase() : "";
  if (refunded) return financial(eventId, "refund", rawType, reference, amount, currency);
  if (status === "SUCCESS") return financial(eventId, "charge.success", rawType, reference, amount, currency);
  if (status === "FAILED" || status === "FAIL") return financial(eventId, "charge.failed", rawType, reference, amount, currency);
  if (status === "PENDING") return financial(eventId, "charge.pending", rawType, reference, amount, currency);
  return unknown(eventId, rawType);
}

export function parseEvent(provider: ProviderName, body: unknown): ParseResult {
  if (provider === "paystack") return parsePaystack(body);
  if (provider === "stripe") return parseStripe(body);
  if (provider === "flutterwave") return parseFlutterwave(body);
  if (provider === "monnify") return parseMonnify(body);
  if (provider === "squad") return parseSquad(body);
  if (provider === "opay") return parseOpay(body);
  return { ok: false, error: "malformed", detail: `${provider} has no verified payload parser` };
}
