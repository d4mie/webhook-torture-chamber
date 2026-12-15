import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import { assertSignable } from "./processors.js";
import type { ChamberSecrets, ProviderName, SignatureVerdict } from "./types.js";

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function hmacHex(algorithm: "sha256" | "sha512", secret: string, payload: string): string {
  return createHmac(algorithm, secret).update(payload).digest("hex");
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function safeEqualHex(expectedHex: string, receivedHex: string): boolean {
  if (!/^[0-9a-f]+$/i.test(receivedHex) || expectedHex.length !== receivedHex.length) return false;
  const left = Buffer.from(expectedHex, "hex");
  const right = Buffer.from(receivedHex, "hex");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/** Legacy Paystack header: HMAC-SHA512 of the raw body, keyed with the secret key. */
export function signPaystackLegacy(rawBody: string, secretKey: string): string {
  return hmacHex("sha512", secretKey, rawBody);
}

/**
 * Current Paystack-Signature header.
 * `t=<unix>,v1=<key id>:<hmac sha512 hex of `${t}.${rawBody}`>` keyed with the whsec signing secret.
 */
export function signPaystackModern(
  rawBody: string,
  webhookSecret: string,
  timestamp: number,
  keyId: string,
): string {
  const hex = createHmac("sha512", webhookSecret).update(`${timestamp}.`).update(rawBody).digest("hex");
  return `t=${timestamp},v1=${keyId}:${hex}`;
}

/** Stripe-Signature: `t=<unix>,v1=<hmac sha256 hex of `${t}.${rawBody}`>`. */
export function signStripe(rawBody: string, webhookSecret: string, timestamp: number): string {
  const hex = createHmac("sha256", webhookSecret).update(`${timestamp}.`).update(rawBody).digest("hex");
  return `t=${timestamp},v1=${hex}`;
}

/** Flutterwave v4: HMAC-SHA256 of the raw body, base64, in `flutterwave-signature`. */
export function signFlutterwaveV4(rawBody: string, secretHash: string): string {
  return createHmac("sha256", secretHash).update(rawBody).digest("base64");
}

export function headerValue(headers: Record<string, string | string[] | undefined>, name: string): string | undefined {
  const value = headers[name.toLowerCase()];
  if (Array.isArray(value)) return value[0];
  return value;
}

interface SignatureParts {
  timestamp: number | null;
  signatures: string[];
}

function parseCommaHeader(header: string): SignatureParts {
  let timestamp: number | null = null;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (key === "t") {
      if (!/^[0-9]+$/.test(value)) return { timestamp: null, signatures: [] };
      timestamp = Number(value);
    } else if (key === "v1") {
      signatures.push(value);
    }
  }
  return { timestamp, signatures };
}

function withinTolerance(timestamp: number, nowSeconds: number, toleranceSeconds: number): boolean {
  return Math.abs(nowSeconds - timestamp) <= toleranceSeconds;
}

/**
 * Paystack sends two headers while a secret key still exists.
 * If `Paystack-Signature` is present it must verify, including the 300s window.
 * A valid legacy header does not rescue a failed modern header.
 * If the modern header is absent, fall back to `x-paystack-signature`.
 */
export function verifyPaystack(
  rawBody: string,
  headers: Record<string, string | string[] | undefined>,
  secrets: ChamberSecrets,
  nowSeconds: number,
): SignatureVerdict {
  const modern = headerValue(headers, "paystack-signature");
  if (modern) {
    const parts = parseCommaHeader(modern);
    if (parts.timestamp === null || parts.signatures.length === 0) {
      return { ok: false, reason: "invalid" };
    }
    const matched = parts.signatures.some((entry) => {
      const colon = entry.indexOf(":");
      if (colon === -1) return false;
      const hex = entry.slice(colon + 1);
      if (!/^[0-9a-f]{128}$/i.test(hex)) return false;
      const expected = createHmac("sha512", secrets.paystackWebhookSecret)
        .update(`${parts.timestamp}.`)
        .update(rawBody)
        .digest("hex");
      return safeEqualHex(expected, hex);
    });
    if (!matched) return { ok: false, reason: "invalid" };
    if (!withinTolerance(parts.timestamp, nowSeconds, secrets.toleranceSeconds)) {
      return { ok: false, reason: "stale" };
    }
    return { ok: true, scheme: "paystack-signature" };
  }

  const legacy = headerValue(headers, "x-paystack-signature");
  if (!legacy) return { ok: false, reason: "missing" };
  if (!/^[0-9a-f]{128}$/i.test(legacy)) return { ok: false, reason: "invalid" };
  const expected = signPaystackLegacy(rawBody, secrets.paystackSecretKey);
  if (!safeEqualHex(expected, legacy)) return { ok: false, reason: "invalid" };
  return { ok: true, scheme: "x-paystack-signature" };
}

export function verifyStripe(
  rawBody: string,
  headers: Record<string, string | string[] | undefined>,
  secrets: ChamberSecrets,
  nowSeconds: number,
): SignatureVerdict {
  const header = headerValue(headers, "stripe-signature");
  if (!header) return { ok: false, reason: "missing" };
  const parts = parseCommaHeader(header);
  if (parts.timestamp === null || parts.signatures.length === 0) {
    return { ok: false, reason: "invalid" };
  }
  const expected = createHmac("sha256", secrets.stripeWebhookSecret)
    .update(`${parts.timestamp}.`)
    .update(rawBody)
    .digest("hex");
  const matched = parts.signatures.some((hex) => /^[0-9a-f]{64}$/i.test(hex) && safeEqualHex(expected, hex));
  if (!matched) return { ok: false, reason: "invalid" };
  if (!withinTolerance(parts.timestamp, nowSeconds, secrets.toleranceSeconds)) {
    return { ok: false, reason: "stale" };
  }
  return { ok: true, scheme: "stripe-signature" };
}

/**
 * Flutterwave v4 (`flutterwave-signature`) is an HMAC of the raw body.
 * v3 (`verif-hash`) is the secret hash itself, compared in constant time.
 * Neither scheme carries a timestamp.
 * If the v4 header is present it wins; a matching v3 header cannot override a bad v4 signature.
 */
export function verifyFlutterwave(
  rawBody: string,
  headers: Record<string, string | string[] | undefined>,
  secrets: ChamberSecrets,
): SignatureVerdict {
  const v4 = headerValue(headers, "flutterwave-signature");
  if (v4) {
    const expected = signFlutterwaveV4(rawBody, secrets.flutterwaveSecretHash);
    if (!safeEqual(expected, v4)) return { ok: false, reason: "invalid" };
    return { ok: true, scheme: "flutterwave-signature" };
  }
  const v3 = headerValue(headers, "verif-hash");
  if (!v3) return { ok: false, reason: "missing" };
  if (!safeEqual(secrets.flutterwaveSecretHash, v3)) return { ok: false, reason: "invalid" };
  return { ok: true, scheme: "verif-hash" };
}

/** Squad card webhook: uppercase hex HMAC-SHA512 of the raw body. */
export function signSquad(rawBody: string, secretKey: string): string {
  return hmacHex("sha512", secretKey, rawBody).toUpperCase();
}

/**
 * Monnify candidate: lowercase hex HMAC-SHA512 of the raw body.
 * The profile is unverified. See processors.ts.
 */
export function signMonnify(rawBody: string, clientSecret: string): string {
  return hmacHex("sha512", clientSecret, rawBody);
}

/**
 * OPay canonical string.
 * https://doc.opaycheckout.com/callback-signature.html
 * Refunded is `t` or `f`. An empty token is an empty string, not the word null.
 */
export function opayCanonical(fields: {
  amount: string;
  currency: string;
  reference: string;
  refunded: boolean;
  status: string;
  timestamp: string;
  token: string;
  transactionId: string;
}): string {
  const refunded = fields.refunded ? "t" : "f";
  return `{Amount:"${fields.amount}",Currency:"${fields.currency}",Reference:"${fields.reference}",Refunded:${refunded},Status:"${fields.status}",Timestamp:"${fields.timestamp}",Token:"${fields.token}",TransactionID:"${fields.transactionId}"}`;
}

/** HMAC-SHA3-512 hex of the OPay canonical string. */
export function signOpay(canonical: string, secretKey: string): string {
  return createHmac("sha3-512", secretKey).update(canonical).digest("hex");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function verifySquad(
  rawBody: string,
  headers: Record<string, string | string[] | undefined>,
  secrets: ChamberSecrets,
): SignatureVerdict {
  const header = headerValue(headers, "x-squad-encrypted-body");
  if (!header) return { ok: false, reason: "missing" };
  const expected = signSquad(rawBody, secrets.squadSecretKey);
  if (!/^[0-9a-f]{128}$/i.test(header)) return { ok: false, reason: "invalid" };
  if (!safeEqualHex(expected, header)) return { ok: false, reason: "invalid" };
  return { ok: true, scheme: "x-squad-encrypted-body" };
}

export function verifyMonnify(
  rawBody: string,
  headers: Record<string, string | string[] | undefined>,
  secrets: ChamberSecrets,
): SignatureVerdict {
  const header = headerValue(headers, "monnify-signature");
  if (!header) return { ok: false, reason: "missing" };
  const expected = signMonnify(rawBody, secrets.monnifyClientSecret);
  if (!/^[0-9a-f]{128}$/i.test(header)) return { ok: false, reason: "invalid" };
  if (!safeEqualHex(expected, header)) return { ok: false, reason: "invalid" };
  return { ok: true, scheme: "monnify-signature" };
}

export function verifyOpay(rawBody: string, secrets: ChamberSecrets): SignatureVerdict {
  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return { ok: false, reason: "invalid" };
  }
  if (!isRecord(body) || !isRecord(body.payload)) return { ok: false, reason: "invalid" };
  const signature = body.sha512;
  if (typeof signature !== "string" || signature.length === 0) return { ok: false, reason: "missing" };
  const payload = body.payload;
  const amount = payload.amount;
  const currency = payload.currency;
  const reference = payload.reference;
  const status = payload.status;
  const timestamp = payload.timestamp;
  const transactionId = payload.transactionId;
  if (
    typeof amount !== "string" ||
    typeof currency !== "string" ||
    typeof reference !== "string" ||
    typeof status !== "string" ||
    typeof timestamp !== "string" ||
    typeof transactionId !== "string" ||
    typeof payload.refunded !== "boolean"
  ) {
    return { ok: false, reason: "invalid" };
  }
  const token = typeof payload.token === "string" ? payload.token : "";
  const expected = signOpay(
    opayCanonical({
      amount,
      currency,
      reference,
      refunded: payload.refunded,
      status,
      timestamp,
      token,
      transactionId,
    }),
    secrets.opaySecretKey,
  );
  if (!/^[0-9a-f]{128}$/i.test(signature)) return { ok: false, reason: "invalid" };
  if (!safeEqualHex(expected, signature)) return { ok: false, reason: "invalid" };
  return { ok: true, scheme: "opay-sha512" };
}

/**
 * paid_at / created_at on a Paystack body, as unix seconds.
 * Used when only x-paystack-signature is present: that header has no clock.
 */
export function paystackPaidAtSeconds(body: unknown): number | null {
  if (!isRecord(body) || !isRecord(body.data)) return null;
  const value = body.data.paid_at ?? body.data.created_at ?? body.data.transferred_at;
  if (typeof value !== "string" || value.length === 0) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  return Math.floor(ms / 1000);
}

export function timestampIsStale(eventSeconds: number, nowSeconds: number, toleranceSeconds: number): boolean {
  return Math.abs(nowSeconds - eventSeconds) > toleranceSeconds;
}

export function verifySignature(
  provider: ProviderName,
  rawBody: string,
  headers: Record<string, string | string[] | undefined>,
  secrets: ChamberSecrets,
  nowSeconds: number,
): SignatureVerdict {
  assertSignable(provider);
  if (provider === "paystack") return verifyPaystack(rawBody, headers, secrets, nowSeconds);
  if (provider === "stripe") return verifyStripe(rawBody, headers, secrets, nowSeconds);
  if (provider === "flutterwave") return verifyFlutterwave(rawBody, headers, secrets);
  if (provider === "monnify") return verifyMonnify(rawBody, headers, secrets);
  if (provider === "squad") return verifySquad(rawBody, headers, secrets);
  return verifyOpay(rawBody, secrets);
}

/** Flip the last hex nibble so the header is still well-formed and still wrong. */
export function corruptHex(hex: string): string {
  const last = hex.slice(-1).toLowerCase();
  const replacement = last === "0" ? "1" : "0";
  return hex.slice(0, -1) + replacement;
}
