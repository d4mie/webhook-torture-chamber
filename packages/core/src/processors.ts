import type { ProviderName } from "./types.js";

/**
 * Nigerian (and Stripe) processor profiles.
 *
 * `signatureStatus: "unverified"` means the public docs do not pin one scheme.
 * The chamber still names the profile. It does not invent a scheme and then
 * call a pass a pass. Moniepoint has no candidate, so every scenario is
 * skipped. Monnify has a candidate (HMAC-SHA512 of the raw body) because two
 * official texts say that, and a third sentence on the same page says
 * something else; runs against that candidate are reported as unverified.
 */

export type SignatureStatus = "verified" | "unverified";

export interface ProcessorProfile {
  id: ProviderName;
  displayName: string;
  signatureStatus: SignatureStatus;
  /** False when we refuse to sign because no public scheme could be confirmed. */
  signsWithCandidate: boolean;
  /** Header names a verifier should look at, lowercase. Empty when the signature is inside the body. */
  headers: readonly string[];
  /** Where the signature lives. */
  signaturePlacement: "header" | "body" | "none";
  signatureSummary: string;
  /** Set when signatureStatus is unverified. Printed on every run. */
  unverifiedReason?: string;
  amountUnit: "minor" | "major";
  amountUnitStatus: SignatureStatus;
  amountNote: string;
  retryNote: string;
  docUrls: readonly string[];
}

export const PROCESSORS: Record<ProviderName, ProcessorProfile> = {
  paystack: {
    id: "paystack",
    displayName: "Paystack",
    signatureStatus: "verified",
    signsWithCandidate: true,
    headers: ["paystack-signature", "x-paystack-signature"],
    signaturePlacement: "header",
    // https://paystack.com/docs/payments/webhooks/
    // Paystack-Signature: t=<unix>,v1=<key id>:<HMAC-SHA512 hex of `${t}.${rawBody}`>, 300s window, whsec_ secret.
    // x-paystack-signature: HMAC-SHA512 hex of the raw body, secret key, no timestamp.
    signatureSummary:
      "Paystack-Signature is HMAC-SHA512 of t + '.' + raw body, 300 second window. x-paystack-signature is HMAC-SHA512 of the raw body and has no clock.",
    amountUnit: "minor",
    amountUnitStatus: "verified",
    // https://paystack.com/docs/payments/accept-payments/ — amount is the subunit (kobo).
    amountNote: "Amounts are integer kobo. ₦5,000 is 500000.",
    // https://paystack.com/docs/payments/webhooks/ — live: every 3 minutes for 4 tries, then hourly for 72 hours.
    retryNote:
      "Live mode retries every 3 minutes for the first 4 tries, then hourly for 72 hours. Retries are re-signed with a new t. Test mode retries hourly for 10 hours. Request timeout is 30 seconds.",
    docUrls: [
      "https://paystack.com/docs/payments/webhooks/",
      "https://paystack.com/docs/payments/accept-payments/",
    ],
  },
  stripe: {
    id: "stripe",
    displayName: "Stripe",
    signatureStatus: "verified",
    signsWithCandidate: true,
    headers: ["stripe-signature"],
    signaturePlacement: "header",
    // https://docs.stripe.com/webhooks#verify-manually — HMAC-SHA256 of `${t}.${rawBody}`, default tolerance 300s.
    signatureSummary: "Stripe-Signature is HMAC-SHA256 of t + '.' + raw body, 300 second window.",
    amountUnit: "minor",
    amountUnitStatus: "verified",
    amountNote: "Amounts are integer minor units. NGN uses kobo.",
    retryNote: "Stripe retries a non-2xx with exponential backoff for up to three days.",
    docUrls: ["https://docs.stripe.com/webhooks", "https://docs.stripe.com/webhooks#verify-manually"],
  },
  flutterwave: {
    id: "flutterwave",
    displayName: "Flutterwave",
    signatureStatus: "verified",
    signsWithCandidate: true,
    headers: ["flutterwave-signature", "verif-hash"],
    signaturePlacement: "header",
    // v3: https://developer.flutterwave.com/docs/webhooks — verif-hash is the secret hash itself. No timestamp.
    // v4: https://developer.flutterwave.com/v4/docs/webhooks — flutterwave-signature is base64 HMAC-SHA256 of the raw body. No timestamp.
    signatureSummary:
      "v3 verif-hash is the secret hash, compared in constant time. v4 flutterwave-signature is base64 HMAC-SHA256 of the raw body. Neither scheme has a timestamp. If the v4 header is present it must verify.",
    amountUnit: "major",
    amountUnitStatus: "verified",
    // v3 webhook samples and v4 charge payloads use decimal major units (5000 means ₦5,000).
    amountNote: "Webhook amount is naira (major units). ₦5,000 arrives as 5000 and is stored as 500000 kobo.",
    // https://developer.flutterwave.com/v4/docs/webhooks — non-200 is a failure. The page does not publish a retry schedule.
    retryNote:
      "A non-200 is a failure. v4 docs do not publish the retry schedule, so this profile does not invent one.",
    docUrls: [
      "https://developer.flutterwave.com/docs/webhooks",
      "https://developer.flutterwave.com/v4/docs/webhooks",
      "https://developer.flutterwave.com/v4/api/refund-completed/refund_completed_webhook",
    ],
  },
  monnify: {
    id: "monnify",
    displayName: "Monnify",
    signatureStatus: "unverified",
    signsWithCandidate: true,
    headers: ["monnify-signature"],
    signaturePlacement: "header",
    signatureSummary:
      "Candidate only: HMAC-SHA512 hex of the raw body, keyed with the client secret, header monnify-signature. Not a verified scheme.",
    // The security reminder says HMAC-SHA512 of the body. The Node sample on the TeamApt confluence page calls sha512.hmac(secret, body).
    // The same pages also say "SHA-512(client secret key + object of request body)", which is concatenation, not HMAC.
    // Sandbox notifications omit the header. The published sample request body is truncated, so the golden hash cannot be recomputed here.
    unverifiedReason:
      "Monnify's public docs disagree. The security reminder and the Node sha512.hmac sample say HMAC-SHA512 of the body (header monnify-signature). The same pages also say SHA-512 of the client secret concatenated with the body. Sandbox webhooks omit the header. This profile signs with the HMAC candidate and every Monnify result is unverified, not a pass. https://developers.monnify.com/docs/webhooks",
    amountUnit: "major",
    amountUnitStatus: "unverified",
    // The verify-transaction page and the 2026 sandbox blog print amountPaid as naira. The webhook sample body is truncated ("..."), so the field's place inside eventData is not confirmed.
    amountNote:
      "Candidate: amountPaid is naira, from the verify-transaction docs and the sandbox blog. The webhook sample body on the docs page is truncated, so the field is unverified.",
    // https://developers.monnify.com/docs/webhooks — resend when the response is not 200 or the request times out. No interval is published.
    retryNote:
      "Monnify resends a notification when it does not get HTTP 200 or the request times out. No interval is published. The signature header is absent on sandbox notifications.",
    docUrls: [
      "https://developers.monnify.com/docs/webhooks",
      "https://developers.monnify.com/docs/webhooks/event-types",
      "https://developers.monnify.com/docs/collections/manage-payments/verify-transactions",
      "https://developers.monnify.com/blog/testing-pay-with-transfer-on-monnify-sandbox",
      "https://github.com/Monnify/monnify-laravel",
    ],
  },
  squad: {
    id: "squad",
    displayName: "Squad",
    signatureStatus: "verified",
    signsWithCandidate: true,
    headers: ["x-squad-encrypted-body"],
    signaturePlacement: "header",
    // https://docs.squadco.com/webhook-direct-url/signature-validation
    // Prose: HMAC SHA512 of the event payload, secret key, header x-squad-encrypted-body.
    // PHP sample hashes the raw input and uppercases the hex. The Node sample JSON.stringifies a parsed body; we follow the PHP raw-body sample.
    // Virtual-account and POS webhooks use a different header and a field list. This profile does not cover them.
    signatureSummary:
      "Card webhook: uppercase hex HMAC-SHA512 of the raw body, header x-squad-encrypted-body. No timestamp. POS and virtual-account webhooks use a different scheme and are not covered.",
    amountUnit: "minor",
    amountUnitStatus: "verified",
    // https://docs.squadco.com/Payments/direct-api-integration/ — "10000 = 100NGN".
    amountNote: "Amounts are integer kobo. 10000 means ₦100.",
    retryNote:
      "Squad's webhook pages tell you to dedupe on the transaction reference. They do not publish a retry interval.",
    docUrls: [
      "https://docs.squadco.com/webhook-direct-url/signature-validation",
      "https://docs.squadco.com/webhook-direct-url/webhook-and-direct-url/",
      "https://docs.squadco.com/Payments/direct-api-integration/",
    ],
  },
  opay: {
    id: "opay",
    displayName: "OPay",
    signatureStatus: "verified",
    signsWithCandidate: true,
    headers: [],
    signaturePlacement: "body",
    // https://doc.opaycheckout.com/callback-signature.html
    // sha512 field is HMAC-SHA3-512 of
    // {Amount:"...",Currency:"...",Reference:"...",Refunded:t|f,Status:"...",Timestamp:"...",Token:"...",TransactionID:"..."}
    // Refunded is t or f. The signature is not a header and is not the raw body.
    signatureSummary:
      "The sha512 field inside the JSON is HMAC-SHA3-512 of a canonical string of eight fields, keyed with the secret. It is not a header and it does not cover the whole body. No separate timestamp window is documented.",
    amountUnit: "minor",
    amountUnitStatus: "unverified",
    // The callback page shows amount as a string ("30000") and does not say kobo or naira. The Egypt sample is EGP. We store the integer string as minor units and flag the unit.
    amountNote:
      "The callback signs amount as a string. The public page does not say whether that string is kobo or naira. This profile stores an integer string as minor units and reports the unit as unverified.",
    retryNote: "OPay's callback page does not publish a retry schedule.",
    docUrls: [
      "https://doc.opaycheckout.com/callback-signature.html",
      "https://documentation.opaycheckout.com/payment-notifications-callbacks.html",
    ],
  },
  moniepoint: {
    id: "moniepoint",
    displayName: "Moniepoint",
    signatureStatus: "unverified",
    signsWithCandidate: false,
    headers: [],
    signaturePlacement: "none",
    signatureSummary: "No public merchant webhook signature scheme was found.",
    unverifiedReason:
      "Unverified. No public Moniepoint merchant webhook signature, header, or payload schema could be confirmed. Monnify (a Moniepoint company) publishes a different product's webhooks; those were not copied onto this profile. Every Moniepoint check is skipped, not passed.",
    amountUnit: "minor",
    amountUnitStatus: "unverified",
    amountNote: "Amount unit is unverified because no public webhook payload was found.",
    retryNote: "Retry behaviour is unverified because no public webhook docs were found.",
    docUrls: ["https://docs.pos.moniepoint.com/"],
  },
};

export function processorProfile(provider: ProviderName): ProcessorProfile {
  return PROCESSORS[provider];
}

export function isProviderName(value: string): value is ProviderName {
  return Object.prototype.hasOwnProperty.call(PROCESSORS, value);
}

/** Pathname `/webhooks/paystack` → `paystack`. Anything else, including an unknown processor, is null. */
export function providerFromPath(pathname: string): ProviderName | null {
  const match = /^\/webhooks\/([^/]+)$/.exec(pathname);
  if (!match?.[1] || !isProviderName(match[1])) return null;
  return match[1];
}

export function assertSignable(provider: ProviderName): void {
  const profile = PROCESSORS[provider];
  if (!profile.signsWithCandidate) {
    throw new Error(`${profile.displayName} is unverified. ${profile.unverifiedReason ?? "No signature scheme."}`);
  }
}
