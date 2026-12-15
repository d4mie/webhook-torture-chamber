import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { buildDelivery } from "../src/build.js";
import { scenarioMap } from "../src/catalogue.js";
import { FINDING_IDS } from "../src/findings.js";
import { parseEvent } from "../src/parse.js";
import { PROCESSORS, providerFromPath } from "../src/processors.js";
import { plainLanguageSummary } from "../src/report-plain.js";
import { badgeSvg, shieldsBadge } from "../src/badge.js";
import { LOCAL_SECRETS } from "../src/secrets.js";
import { SCENARIOS } from "../src/scenarios.js";
import { paystackPaidAtSeconds, timestampIsStale, verifySignature } from "../src/signing.js";
import type { DeliveryRequest, ProviderName, Report } from "../src/types.js";

const NOW = 1_700_000_000;

function request(provider: ProviderName, kind: DeliveryRequest["kind"] = "charge.success"): DeliveryRequest {
  return {
    provider,
    kind,
    providerObjectId: "1001",
    reference: "ref_demo",
    amountMinor: 500_000,
    occurredAt: NOW,
    signedAt: NOW,
    signature: "valid",
  };
}

const SIGNABLE = ["paystack", "stripe", "flutterwave", "monnify", "squad", "opay"] as const;

test("each signable processor round-trips a charge to ₦5,000", () => {
  for (const provider of SIGNABLE) {
    const delivery = buildDelivery(request(provider), LOCAL_SECRETS);
    const verdict = verifySignature(provider, delivery.body, delivery.headers, LOCAL_SECRETS, NOW);
    assert.equal(verdict.ok, true, provider);
    const parsed = parseEvent(provider, JSON.parse(delivery.body));
    assert.equal(parsed.ok, true, provider);
    if (!parsed.ok) continue;
    assert.equal(parsed.kind, "charge.success", provider);
    assert.equal(parsed.amountMinor, 500_000, provider);
    assert.equal(parsed.currency, "NGN", provider);
    assert.equal(parsed.reference, "ref_demo", provider);
  }
});

test("wrong secret, wrong header, and a truncated body are rejected", () => {
  const squad = buildDelivery(request("squad"), LOCAL_SECRETS);
  const wrongSecret = verifySignature(
    "squad",
    squad.body,
    squad.headers,
    { ...LOCAL_SECRETS, squadSecretKey: "wtc_squad_other_local_only" },
    NOW,
  );
  assert.deepEqual(wrongSecret, { ok: false, reason: "invalid" });

  const wrongHeader = verifySignature("squad", squad.body, { "x-squad-signature": squad.headers["x-squad-encrypted-body"] }, LOCAL_SECRETS, NOW);
  assert.deepEqual(wrongHeader, { ok: false, reason: "missing" });

  const monnify = buildDelivery(request("monnify"), LOCAL_SECRETS);
  const monnifyWrong = verifySignature("monnify", monnify.body, { "x-monnify-signature": monnify.headers["monnify-signature"] }, LOCAL_SECRETS, NOW);
  assert.deepEqual(monnifyWrong, { ok: false, reason: "missing" });

  const truncated = buildDelivery(request("paystack", "malformed"), LOCAL_SECRETS);
  assert.equal(verifySignature("paystack", truncated.body, truncated.headers, LOCAL_SECRETS, NOW).ok, true);
  assert.throws(() => JSON.parse(truncated.body));

  const opayTruncated = '{"payload":';
  assert.deepEqual(verifySignature("opay", opayTruncated, {}, LOCAL_SECRETS, NOW), { ok: false, reason: "invalid" });
});

test("opay signs the canonical string, so an unsigned field can change without a new signature", () => {
  const delivery = buildDelivery(request("opay"), LOCAL_SECRETS);
  const body = JSON.parse(delivery.body) as { payload: { channel: string }; sha512: string };
  body.payload.channel = "USSD";
  const tampered = JSON.stringify(body);
  assert.equal(verifySignature("opay", tampered, {}, LOCAL_SECRETS, NOW).ok, true);
  const amountTamper = JSON.parse(delivery.body) as { payload: { amount: string } };
  amountTamper.payload.amount = "100";
  assert.equal(verifySignature("opay", JSON.stringify(amountTamper), {}, LOCAL_SECRETS, NOW).ok, false);
});

test("a paystack legacy header with paid_at six hours ago is stale, a fresh one is not", () => {
  const stale = buildDelivery(
    { ...request("paystack"), occurredAt: NOW - 6 * 60 * 60, signedAt: NOW - 6 * 60 * 60, headerMode: "legacy-only" },
    LOCAL_SECRETS,
  );
  assert.equal(stale.headers["paystack-signature"], undefined);
  assert.equal(verifySignature("paystack", stale.body, stale.headers, LOCAL_SECRETS, NOW).ok, true);
  const paidAt = paystackPaidAtSeconds(JSON.parse(stale.body));
  assert.equal(paidAt, NOW - 6 * 60 * 60);
  assert.equal(timestampIsStale(paidAt ?? 0, NOW, LOCAL_SECRETS.toleranceSeconds), true);

  const fresh = buildDelivery({ ...request("paystack"), headerMode: "legacy-only" }, LOCAL_SECRETS);
  const freshAt = paystackPaidAtSeconds(JSON.parse(fresh.body));
  assert.equal(timestampIsStale(freshAt ?? 0, NOW, LOCAL_SECRETS.toleranceSeconds), false);
});

test("moniepoint is unverified and refuses a guessed signature", () => {
  assert.equal(PROCESSORS.moniepoint.signatureStatus, "unverified");
  assert.equal(PROCESSORS.moniepoint.signsWithCandidate, false);
  assert.equal(providerFromPath("/webhooks/moniepoint"), "moniepoint");
  assert.equal(providerFromPath("/webhooks/not-a-processor"), null);
  assert.throws(() => buildDelivery(request("moniepoint"), LOCAL_SECRETS), /unverified/i);
});

test("monnify's profile says the signature docs disagree", () => {
  assert.equal(PROCESSORS.monnify.signatureStatus, "unverified");
  assert.equal(PROCESSORS.monnify.signsWithCandidate, true);
  assert.match(PROCESSORS.monnify.unverifiedReason ?? "", /HMAC-SHA512/);
  assert.match(PROCESSORS.monnify.unverifiedReason ?? "", /concatenated/);
});

test("refund and transfer payloads keep their kinds", () => {
  const paystackRefund = parseEvent("paystack", JSON.parse(buildDelivery(request("paystack", "refund"), LOCAL_SECRETS).body));
  const paystackReversal = parseEvent("paystack", JSON.parse(buildDelivery(request("paystack", "transfer.reversed"), LOCAL_SECRETS).body));
  const flutterwaveReversal = parseEvent(
    "flutterwave",
    JSON.parse(buildDelivery(request("flutterwave", "transfer.reversed"), LOCAL_SECRETS).body),
  );
  const monnifyRefund = parseEvent("monnify", JSON.parse(buildDelivery(request("monnify", "refund"), LOCAL_SECRETS).body));
  const opayRefund = parseEvent("opay", JSON.parse(buildDelivery(request("opay", "refund"), LOCAL_SECRETS).body));
  assert.equal(paystackRefund.ok && paystackRefund.kind, "refund");
  assert.equal(paystackReversal.ok && paystackReversal.kind, "transfer.reversed");
  assert.equal(flutterwaveReversal.ok && flutterwaveReversal.kind, "transfer.reversed");
  assert.equal(flutterwaveReversal.ok && flutterwaveReversal.amountMinor, 500_000);
  assert.equal(monnifyRefund.ok && monnifyRefund.kind, "refund");
  assert.equal(opayRefund.ok && opayRefund.kind, "refund");
});

test("flutterwave transfer uses the v4 signature header", () => {
  const delivery = buildDelivery(request("flutterwave", "transfer.success"), LOCAL_SECRETS);
  assert.equal(typeof delivery.headers["flutterwave-signature"], "string");
  assert.equal(delivery.headers["verif-hash"], undefined);
  const charge = buildDelivery(request("flutterwave"), LOCAL_SECRETS);
  assert.equal(typeof charge.headers["verif-hash"], "string");
  assert.equal(charge.headers["flutterwave-signature"], undefined);
});

test("the committed scenario map matches the catalogue", () => {
  const committed = JSON.parse(readFileSync(new URL("../../../scenarios.json", import.meta.url), "utf8"));
  assert.deepEqual(committed, scenarioMap());
  for (const scenario of SCENARIOS) {
    const entry = committed.scenarios.find((item: { id: string }) => item.id === scenario.id);
    assert.ok(entry, scenario.id);
    assert.ok(entry.findingIds.length > 0, scenario.id);
    for (const id of entry.findingIds) assert.ok((FINDING_IDS as readonly string[]).includes(id), id);
  }
  const exact = committed.scenarios.find((item: { id: string }) => item.id === "exact-duplicate");
  assert.ok(exact);
  assert.ok(exact.skipped.some((skip: { processor: string }) => skip.processor === "moniepoint"));
});

test("a plain summary does not count an unverified pass", () => {
  const report: Report = {
    id: "rpt_plain",
    createdAt: "2026-12-15T00:00:00.000Z",
    currency: "NGN",
    exhibit: {},
    summary: {},
    handlers: [
      {
        handler: "target",
        target: "http://127.0.0.1:1",
        providers: [
          {
            provider: "paystack",
            warnings: [],
            scenarios: [
              {
                id: "exact-duplicate",
                title: "Exact duplicate delivery",
                summary: "once",
                booksImpact: "Customers could be charged once but orders marked paid twice.",
                findingIds: ["duplicate"],
                status: "failed",
                assertions: [],
                durationMs: 1,
              },
              {
                id: "invalid-signature",
                title: "Invalid signature",
                summary: "forged",
                booksImpact: "A forged webhook could mark an order paid for money that never arrived.",
                findingIds: ["missing_in_processor"],
                status: "passed",
                assertions: [],
                durationMs: 1,
              },
            ],
          },
          {
            provider: "moniepoint",
            warnings: ["No public Moniepoint merchant webhook signature scheme was found."],
            scenarios: [
              {
                id: "exact-duplicate",
                title: "Exact duplicate delivery",
                summary: "once",
                booksImpact: "Customers could be charged once but orders marked paid twice.",
                findingIds: ["duplicate"],
                status: "skipped",
                skipReason: "No public Moniepoint merchant webhook signature scheme was found.",
                assertions: [],
                durationMs: 0,
              },
            ],
          },
        ],
      },
    ],
  };
  const text = plainLanguageSummary(report, "target");
  assert.match(text, /passed 1 of 2 checks/);
  assert.match(text, /could lose you money/);
  assert.match(text, /orders marked paid twice/);
  assert.match(text, /Skipped, not passed/);
  const badge = shieldsBadge({ passed: 1, failed: 1, scored: 2 });
  assert.equal(badge.color, "red");
  assert.match(badgeSvg({ passed: 2, failed: 0, scored: 2 }), /2 of 2/);
});
