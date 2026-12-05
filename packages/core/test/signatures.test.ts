import assert from "node:assert/strict";
import { test } from "node:test";

import { LOCAL_SECRETS } from "../src/secrets.js";
import {
  signFlutterwaveV4,
  signPaystackLegacy,
  signPaystackModern,
  signStripe,
  verifyFlutterwave,
  verifyPaystack,
  verifyStripe,
} from "../src/signing.js";

const NOW = 1_700_000_000;
const BODY = '{"event":"charge.success","data":{"id":1}}';

test("paystack legacy signature round-trips on the raw body", () => {
  const header = signPaystackLegacy(BODY, LOCAL_SECRETS.paystackSecretKey);
  const verdict = verifyPaystack(BODY, { "x-paystack-signature": header }, LOCAL_SECRETS, NOW);
  assert.deepEqual(verdict, { ok: true, scheme: "x-paystack-signature" });
});

test("re-stringified JSON does not match a paystack legacy signature", () => {
  const raw = '{"amount": 500000, "currency": "NGN"}';
  const header = signPaystackLegacy(raw, LOCAL_SECRETS.paystackSecretKey);
  const restrung = JSON.stringify(JSON.parse(raw));
  assert.notEqual(raw, restrung);
  const verdict = verifyPaystack(restrung, { "x-paystack-signature": header }, LOCAL_SECRETS, NOW);
  assert.equal(verdict.ok, false);
  const original = verifyPaystack(raw, { "x-paystack-signature": header }, LOCAL_SECRETS, NOW);
  assert.equal(original.ok, true);
});

test("paystack modern signature accepts a fresh timestamp and a rotated v1", () => {
  const header = signPaystackModern(BODY, LOCAL_SECRETS.paystackWebhookSecret, NOW, LOCAL_SECRETS.paystackKeyId);
  const rotated = `${header},v1=whk_old:${"ab".repeat(64)}`;
  const verdict = verifyPaystack(BODY, { "paystack-signature": rotated }, LOCAL_SECRETS, NOW);
  assert.deepEqual(verdict, { ok: true, scheme: "paystack-signature" });
});

test("a stale Paystack-Signature is rejected even when x-paystack-signature is valid", () => {
  const stale = signPaystackModern(BODY, LOCAL_SECRETS.paystackWebhookSecret, NOW - 301, LOCAL_SECRETS.paystackKeyId);
  const legacy = signPaystackLegacy(BODY, LOCAL_SECRETS.paystackSecretKey);
  const verdict = verifyPaystack(
    BODY,
    { "paystack-signature": stale, "x-paystack-signature": legacy },
    LOCAL_SECRETS,
    NOW,
  );
  assert.deepEqual(verdict, { ok: false, reason: "stale" });
});

test("missing paystack signatures are not confused with a bad one", () => {
  assert.deepEqual(verifyPaystack(BODY, {}, LOCAL_SECRETS, NOW), { ok: false, reason: "missing" });
  assert.equal(verifyPaystack(BODY, { "x-paystack-signature": "nope" }, LOCAL_SECRETS, NOW).ok, false);
});

test("stripe signature uses t.rawBody and a 300 second window", () => {
  const header = signStripe(BODY, LOCAL_SECRETS.stripeWebhookSecret, NOW - 300);
  assert.deepEqual(verifyStripe(BODY, { "stripe-signature": header }, LOCAL_SECRETS, NOW), {
    ok: true,
    scheme: "stripe-signature",
  });
  const stale = signStripe(BODY, LOCAL_SECRETS.stripeWebhookSecret, NOW - 301);
  assert.deepEqual(verifyStripe(BODY, { "stripe-signature": stale }, LOCAL_SECRETS, NOW), {
    ok: false,
    reason: "stale",
  });
});

test("stripe ignores unknown header parts and accepts one matching v1", () => {
  const header = `t=${NOW},v0=deadbeef,v1=${"11".repeat(32)},${signStripe(BODY, LOCAL_SECRETS.stripeWebhookSecret, NOW).replace(`t=${NOW},`, "")}`;
  const verdict = verifyStripe(BODY, { "stripe-signature": header }, LOCAL_SECRETS, NOW);
  assert.equal(verdict.ok, true);
});

test("flutterwave v3 compares verif-hash and v4 checks the raw body", () => {
  assert.deepEqual(
    verifyFlutterwave(BODY, { "verif-hash": LOCAL_SECRETS.flutterwaveSecretHash }, LOCAL_SECRETS),
    { ok: true, scheme: "verif-hash" },
  );
  assert.equal(verifyFlutterwave(BODY, { "verif-hash": "wrong" }, LOCAL_SECRETS).ok, false);
  assert.deepEqual(verifyFlutterwave(BODY, {}, LOCAL_SECRETS), { ok: false, reason: "missing" });

  const v4 = signFlutterwaveV4(BODY, LOCAL_SECRETS.flutterwaveSecretHash);
  assert.deepEqual(verifyFlutterwave(BODY, { "flutterwave-signature": v4, "verif-hash": "wrong" }, LOCAL_SECRETS), {
    ok: true,
    scheme: "flutterwave-signature",
  });
  assert.equal(
    verifyFlutterwave(BODY, { "flutterwave-signature": "aaaa", "verif-hash": LOCAL_SECRETS.flutterwaveSecretHash }, LOCAL_SECRETS)
      .ok,
    false,
  );
});
