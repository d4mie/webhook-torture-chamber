import assert from "node:assert/strict";
import { test } from "node:test";

import { buildDelivery } from "../src/build.js";
import { majorToMinor, parseEvent } from "../src/parse.js";
import { LOCAL_SECRETS } from "../src/secrets.js";
import { verifySignature } from "../src/signing.js";
import type { DeliveryRequest } from "../src/types.js";

function request(provider: DeliveryRequest["provider"], kind: DeliveryRequest["kind"] = "charge.success"): DeliveryRequest {
  return {
    provider,
    kind,
    providerObjectId: provider === "stripe" ? "evt_1001" : "1001",
    reference: "ref_demo",
    amountMinor: 500_000,
    occurredAt: 1_700_000_000,
    signedAt: 1_700_000_000,
    signature: "valid",
  };
}

test("paystack, stripe, and flutterwave deliveries parse back to one canonical charge", () => {
  for (const provider of ["paystack", "stripe", "flutterwave"] as const) {
    const delivery = buildDelivery(request(provider), LOCAL_SECRETS);
    const verdict = verifySignature(provider, delivery.body, delivery.headers, LOCAL_SECRETS, 1_700_000_000);
    assert.equal(verdict.ok, true, provider);
    const parsed = parseEvent(provider, JSON.parse(delivery.body));
    assert.equal(parsed.ok, true);
    if (!parsed.ok) continue;
    assert.equal(parsed.kind, "charge.success");
    assert.equal(parsed.amountMinor, 500_000);
    assert.equal(parsed.currency, "NGN");
    assert.equal(parsed.reference, "ref_demo");
  }
});

test("flutterwave amount is naira on the wire and kobo after parsing", () => {
  const delivery = buildDelivery(request("flutterwave"), LOCAL_SECRETS);
  const body = JSON.parse(delivery.body) as { data: { amount: number } };
  assert.equal(body.data.amount, 5_000);
  assert.equal(majorToMinor(100, "NGN"), 10_000);
  assert.equal(majorToMinor(5000.5, "NGN"), 500_050);
});

test("a replay keeps the paystack idempotency key when the signature timestamp changes", () => {
  const first = buildDelivery(request("paystack"), LOCAL_SECRETS);
  const second = buildDelivery({ ...request("paystack"), signedAt: 1_700_000_001 }, LOCAL_SECRETS);
  assert.equal(first.body, second.body);
  assert.notEqual(first.headers["paystack-signature"], second.headers["paystack-signature"]);
  const a = parseEvent("paystack", JSON.parse(first.body));
  const b = parseEvent("paystack", JSON.parse(second.body));
  assert.equal(a.ok && b.ok && a.eventId === b.eventId, true);
});

test("refunds, pending, and unknown events keep their kinds", () => {
  const refund = parseEvent("paystack", JSON.parse(buildDelivery(request("paystack", "refund"), LOCAL_SECRETS).body));
  const pending = parseEvent("stripe", JSON.parse(buildDelivery(request("stripe", "charge.pending"), LOCAL_SECRETS).body));
  const unknown = parseEvent("paystack", JSON.parse(buildDelivery(request("paystack", "unknown"), LOCAL_SECRETS).body));
  assert.equal(refund.ok && refund.kind, "refund");
  assert.equal(pending.ok && pending.kind, "charge.pending");
  assert.equal(unknown.ok && unknown.kind, "unknown");
});

test("malformed bytes are what they say they are", () => {
  const delivery = buildDelivery(request("stripe", "malformed"), LOCAL_SECRETS);
  assert.equal(delivery.body, '{"event":');
  assert.equal(verifySignature("stripe", delivery.body, delivery.headers, LOCAL_SECRETS, 1_700_000_000).ok, true);
  assert.throws(() => JSON.parse(delivery.body));
});
