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

function parseFlutterwave(body: unknown): ParseResult {
  if (!isRecord(body) || typeof body.event !== "string" || !isRecord(body.data)) {
    return { ok: false, error: "malformed", detail: "flutterwave events are { event, data }" };
  }
  const rawType = body.event;
  const data = body.data;
  const id = asString(data.id);
  if (!id) return { ok: false, error: "malformed", detail: "flutterwave event has no id" };
  const status = flutterwaveStatus(data.status);
  // Status is part of the key so a later `successful` update is not dropped as a retry of `pending`.
  // A retry of the same status still collides and is idempotent.
  const eventId = `flutterwave:${rawType}:${id}:${status}`;
  const reference = asString(data.tx_ref);
  const currency = currencyOf(data.currency);
  const amount = currency ? majorToMinor(data.amount, currency) : null;

  if (rawType === "refund.completed") return financial(eventId, "refund", rawType, reference, amount, currency);
  if (rawType === "charge.completed") {
    if (status === "successful" || status === "succeeded" || status === "success") {
      return financial(eventId, "charge.success", rawType, reference, amount, currency);
    }
    if (status === "failed" || status === "failure") {
      return financial(eventId, "charge.failed", rawType, reference, amount, currency);
    }
    if (status === "pending") return financial(eventId, "charge.pending", rawType, reference, amount, currency);
  }
  return unknown(eventId, rawType);
}

export function parseEvent(provider: ProviderName, body: unknown): ParseResult {
  if (provider === "paystack") return parsePaystack(body);
  if (provider === "stripe") return parseStripe(body);
  return parseFlutterwave(body);
}
