import { assertSignable } from "./processors.js";
import {
  corruptHex,
  opayCanonical,
  signFlutterwaveV4,
  signMonnify,
  signOpay,
  signPaystackLegacy,
  signPaystackModern,
  signSquad,
  signStripe,
} from "./signing.js";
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
  if (request.kind === "transfer.success" || request.kind === "transfer.failed" || request.kind === "transfer.reversed") {
    const event =
      request.kind === "transfer.failed" ? "transfer.failed" : request.kind === "transfer.reversed" ? "transfer.reversed" : "transfer.success";
    const status = request.kind === "transfer.failed" ? "failed" : request.kind === "transfer.reversed" ? "reversed" : "success";
    return {
      event,
      data: {
        id: idValue(request.providerObjectId),
        amount: request.amountMinor,
        currency: "NGN",
        reference: request.reference,
        status,
        reason: "wtc transfer",
        transferred_at: occurred,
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

function naira(amountMinor: number): number {
  if (amountMinor % 100 !== 0) throw new Error("major-unit builder expects a kobo amount divisible by 100");
  return amountMinor / 100;
}

function monnifyBody(request: DeliveryRequest): unknown {
  const amount = naira(request.amountMinor);
  // https://developers.monnify.com/docs/collections/recurring-payments/retry-failure-handling
  // says a collection webhook is sent for a successful transaction, not for pending.
  if (request.kind === "charge.pending") {
    throw new Error("Monnify does not document a pending collection webhook");
  }
  if (request.kind === "unknown") {
    return {
      eventType: request.unknownType ?? "SETTLEMENT",
      eventData: { transactionReference: request.providerObjectId, paymentStatus: "SUCCESS" },
    };
  }
  const eventType =
    request.kind === "refund"
      ? "SUCCESSFUL_REFUND"
      : request.kind === "transfer.success"
        ? "SUCCESSFUL_DISBURSEMENT"
        : request.kind === "transfer.failed"
          ? "FAILED_DISBURSEMENT"
          : request.kind === "transfer.reversed"
            ? "REVERSED_DISBURSEMENT"
            : request.kind === "charge.failed"
              ? "REJECTED_PAYMENT"
              : "SUCCESSFUL_TRANSACTION";
  const eventData: Record<string, unknown> = {
    transactionReference: request.providerObjectId,
    paymentReference: request.reference,
    currency: "NGN",
    paidOn: iso(request.occurredAt),
  };
  if (request.kind === "refund") eventData.refundAmount = amount;
  else if (request.kind === "transfer.success" || request.kind === "transfer.failed" || request.kind === "transfer.reversed") {
    eventData.amount = amount;
  } else eventData.amountPaid = amount;
  if (eventType === "SUCCESSFUL_TRANSACTION") eventData.paymentStatus = "PAID";
  if (eventType === "REJECTED_PAYMENT") eventData.paymentStatus = "FAILED";
  return { eventType, eventData };
}

function squadBody(request: DeliveryRequest): unknown {
  if (request.kind !== "charge.success" && request.kind !== "unknown") {
    throw new Error(`Squad's public webhook samples only document charge_successful, not ${request.kind}`);
  }
  if (request.kind === "unknown") {
    return {
      Event: request.unknownType ?? "mandate_update",
      TransactionRef: request.reference,
      Body: { transaction_ref: request.reference, transaction_status: "Ignored" },
    };
  }
  // Public samples only document charge_successful. Transfers in those samples use the same event name.
  return {
    Event: "charge_successful",
    TransactionRef: request.reference,
    Body: {
      amount: request.amountMinor,
      transaction_ref: request.reference,
      gateway_ref: `SQ-WTC-${request.providerObjectId}`,
      transaction_status: "Success",
      email: "customer@example.com",
      merchant_id: "WTCLOCAL",
      currency: "NGN",
      transaction_type: "Card",
      merchant_amount: request.amountMinor,
      created_at: iso(request.occurredAt),
    },
  };
}

function opayBody(request: DeliveryRequest, secrets: ChamberSecrets): unknown {
  const refunded = request.kind === "refund";
  const status =
    request.kind === "charge.failed" ? "FAILED" : request.kind === "charge.pending" ? "PENDING" : request.kind === "unknown" ? "UNKNOWN" : "SUCCESS";
  const payload = {
    amount: String(request.amountMinor),
    channel: "Web",
    country: "NG",
    currency: "NGN",
    displayedFailure: "",
    fee: "0",
    feeCurrency: "NGN",
    instrumentType: "BankCard",
    reference: request.reference,
    refunded,
    status,
    timestamp: iso(request.occurredAt),
    token: "",
    transactionId: request.providerObjectId,
    updated_at: iso(request.occurredAt),
  };
  const type = request.kind === "unknown" ? (request.unknownType ?? "unknown-event") : "transaction-status";
  const signed = opayCanonical({
    amount: payload.amount,
    currency: payload.currency,
    reference: payload.reference,
    refunded,
    status,
    timestamp: payload.timestamp,
    token: payload.token,
    transactionId: payload.transactionId,
  });
  const sha = signOpay(signed, secrets.opaySecretKey);
  return {
    payload,
    sha512: request.signature === "invalid" ? corruptHex(sha) : request.signature === "missing" ? "" : sha,
    type,
  };
}

function flutterwaveTransferBody(request: DeliveryRequest): unknown {
  const nairaAmount = naira(request.amountMinor);
  const type = request.kind === "transfer.reversed" ? "transfer.reversal" : "transfer.disburse";
  const status = request.kind === "transfer.failed" ? "failed" : "succeeded";
  return {
    id: `wbk_${request.providerObjectId}`,
    type,
    timestamp: request.occurredAt * 1000,
    data: {
      id: `trf_${request.providerObjectId}`,
      amount: nairaAmount,
      currency: "NGN",
      reference: request.reference,
      status,
    },
  };
}

function bodyFor(request: DeliveryRequest, secrets: ChamberSecrets): string {
  if (request.kind === "malformed") return '{"event":';
  if (request.provider === "opay") return JSON.stringify(opayBody(request, secrets));
  const payload =
    request.provider === "paystack"
      ? paystackBody(request)
      : request.provider === "stripe"
        ? stripeBody(request)
        : request.provider === "flutterwave"
          ? request.kind === "transfer.success" || request.kind === "transfer.failed" || request.kind === "transfer.reversed"
            ? flutterwaveTransferBody(request)
            : flutterwaveBody(request)
          : request.provider === "monnify"
            ? monnifyBody(request)
            : squadBody(request);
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
    headers["x-paystack-signature"] = request.signature === "invalid" ? corruptHex(legacy) : legacy;
    if (request.headerMode !== "legacy-only") {
      const modern = signPaystackModern(rawBody, secrets.paystackWebhookSecret, signedAt, secrets.paystackKeyId);
      headers["paystack-signature"] = request.signature === "invalid" ? corruptHex(modern) : modern;
    }
    return headers;
  }

  if (provider === "stripe") {
    const header = signStripe(rawBody, secrets.stripeWebhookSecret, signedAt);
    headers["stripe-signature"] = request.signature === "invalid" ? corruptHex(header) : header;
    return headers;
  }

  if (provider === "flutterwave") {
    const transfer = request.kind === "transfer.success" || request.kind === "transfer.failed" || request.kind === "transfer.reversed";
    if (transfer) {
      // v4 transfer events are signed with flutterwave-signature. https://developer.flutterwave.com/v4/docs/webhooks
      const signature = signFlutterwaveV4(rawBody, secrets.flutterwaveSecretHash);
      headers["flutterwave-signature"] = request.signature === "invalid" ? `${signature}aa` : signature;
      return headers;
    }
    // v3 verif-hash is what the charge suite sends. v4 charges are covered by unit tests and verifyFlutterwave.
    const hash = secrets.flutterwaveSecretHash;
    headers["verif-hash"] = request.signature === "invalid" ? `${hash}-tampered` : hash;
    return headers;
  }

  if (provider === "monnify") {
    const signature = signMonnify(rawBody, secrets.monnifyClientSecret);
    headers["monnify-signature"] = request.signature === "invalid" ? corruptHex(signature) : signature;
    return headers;
  }

  if (provider === "squad") {
    const signature = signSquad(rawBody, secrets.squadSecretKey);
    headers["x-squad-encrypted-body"] = request.signature === "invalid" ? corruptHex(signature) : signature;
    return headers;
  }

  // OPay's signature is the sha512 field inside the body, written by opayBody.
  return headers;
}

export function buildDelivery(request: DeliveryRequest, secrets: ChamberSecrets): SignedDelivery {
  assertSignable(request.provider);
  const body = bodyFor(request, secrets);
  return {
    body,
    headers: applySignature(request.provider, body, request, secrets),
  };
}
