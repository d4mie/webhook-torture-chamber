import { corruptHex, signPaystackLegacy, signPaystackModern, signStripe } from "./signing.js";
import type { ChamberSecrets, DeliveryRequest, ProviderName, SignedDelivery } from "./types.js";

function idValue(id: string): string | number {
  if (/^\d+$/.test(id) && id.length < 16) return Number(id);
  return id;
}

function iso(seconds: number): string {
  return new Date(seconds * 1000).toISOString();
}

function paystackBody(request: DeliveryRequest): unknown {
  const occurred = iso(request.occurredAt);
  if (request.kind === "unknown") {
    return {
      event: request.unknownType ?? "customeridentification.success",
      data: {
        customer_id: idValue(request.providerObjectId),
        customer_code: "CUS_WTC",
        email: "customer@example.com",
      },
    };
  }
  if (request.kind === "refund") {
    return {
      event: "refund.processed",
      data: {
        id: idValue(request.providerObjectId),
        status: "processed",
        amount: request.amountMinor,
        currency: "NGN",
        transaction_reference: request.reference,
        refund_reference: `rf_${request.providerObjectId}`,
        paid_at: occurred,
      },
    };
  }
  const event =
    request.kind === "charge.failed"
      ? "charge.failed"
      : request.kind === "charge.pending"
        ? "paymentrequest.pending"
        : "charge.success";
  const status = request.kind === "charge.failed" ? "failed" : request.kind === "charge.pending" ? "pending" : "success";
  return {
    event,
    data: {
      id: idValue(request.providerObjectId),
      domain: "test",
      status,
      reference: request.reference,
      amount: request.amountMinor,
      currency: "NGN",
      gateway_response: status === "success" ? "Successful" : status,
      channel: "card",
      paid_at: occurred,
      created_at: occurred,
      customer: { email: "customer@example.com" },
    },
  };
}

function stripeType(request: DeliveryRequest): string {
  if (request.kind === "unknown") return request.unknownType ?? "customer.created";
  if (request.kind === "refund") return "charge.refunded";
  if (request.kind === "charge.pending") return "payment_intent.processing";
  if (request.kind === "charge.failed") return "payment_intent.payment_failed";
  return "payment_intent.succeeded";
}

function stripeBody(request: DeliveryRequest): unknown {
  const type = stripeType(request);
  const refund = request.kind === "refund";
  const object =
    request.kind === "unknown"
      ? { id: `cus_${request.providerObjectId}`, object: "customer" }
      : {
          id: refund ? `ch_${request.reference}` : `pi_${request.reference}`,
          object: refund ? "charge" : "payment_intent",
          amount: request.amountMinor,
          amount_refunded: refund ? request.amountMinor : 0,
          currency: "ngn",
          status: request.kind === "charge.failed" ? "requires_payment_method" : request.kind === "charge.pending" ? "processing" : "succeeded",
          metadata: { reference: request.reference },
        };
  return {
    id: request.providerObjectId,
    object: "event",
    api_version: "2024-11-20.acacia",
    created: request.occurredAt,
    type,
    livemode: false,
    pending_webhooks: 1,
    data: { object },
  };
}

function flutterwaveBody(request: DeliveryRequest): unknown {
  if (request.amountMinor % 100 !== 0) {
    throw new Error("Flutterwave builder expects a kobo amount divisible by 100");
  }
  const naira = request.amountMinor / 100;
  if (request.kind === "unknown") {
    return {
      event: request.unknownType ?? "subscription.cancelled",
      data: {
        id: idValue(request.providerObjectId),
        status: "cancelled",
      },
    };
  }
  const event = request.kind === "refund" ? "refund.completed" : "charge.completed";
  const status =
    request.kind === "charge.failed" ? "failed" : request.kind === "charge.pending" ? "pending" : request.kind === "refund" ? "completed" : "successful";
  return {
    event,
    data: {
      id: idValue(request.providerObjectId),
      tx_ref: request.reference,
      flw_ref: `FLW-MOCK-${request.reference}`,
      amount: naira,
      currency: "NGN",
      status,
      created_at: iso(request.occurredAt),
      customer: { email: "customer@example.com" },
    },
  };
}

function bodyFor(request: DeliveryRequest): string {
  if (request.kind === "malformed") return '{"event":';
  const payload =
    request.provider === "paystack"
      ? paystackBody(request)
      : request.provider === "stripe"
        ? stripeBody(request)
        : flutterwaveBody(request);
  return JSON.stringify(payload);
}

function applySignature(
  provider: ProviderName,
  rawBody: string,
  request: DeliveryRequest,
  secrets: ChamberSecrets,
): Record<string, string> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "user-agent": "webhook-torture-chamber",
  };
  if (request.signature === "missing") return headers;
  const signedAt = request.signedAt ?? request.occurredAt;

  if (provider === "paystack") {
    const legacy = signPaystackLegacy(rawBody, secrets.paystackSecretKey);
    const modern = signPaystackModern(rawBody, secrets.paystackWebhookSecret, signedAt, secrets.paystackKeyId);
    headers["x-paystack-signature"] = request.signature === "invalid" ? corruptHex(legacy) : legacy;
    headers["paystack-signature"] = request.signature === "invalid" ? corruptHex(modern) : modern;
    return headers;
  }

  if (provider === "stripe") {
    const header = signStripe(rawBody, secrets.stripeWebhookSecret, signedAt);
    headers["stripe-signature"] = request.signature === "invalid" ? corruptHex(header) : header;
    return headers;
  }

  // v3 verif-hash is what the suite sends. v4 is covered by unit tests and verifyFlutterwave.
  const hash = secrets.flutterwaveSecretHash;
  headers["verif-hash"] = request.signature === "invalid" ? `${hash}-tampered` : hash;
  return headers;
}

export function buildDelivery(request: DeliveryRequest, secrets: ChamberSecrets): SignedDelivery {
  const body = bodyFor(request);
  return {
    body,
    headers: applySignature(request.provider, body, request, secrets),
  };
}
