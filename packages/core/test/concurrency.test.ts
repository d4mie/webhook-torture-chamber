import assert from "node:assert/strict";
import { test } from "node:test";

import { startNaiveHandler } from "../../../apps/naive-handler/src/server.js";
import { buildDelivery } from "../src/build.js";
import { adminToken, LOCAL_SECRETS } from "../src/secrets.js";

test("concurrent deliveries overlap inside the naive handler", async () => {
  const server = await startNaiveHandler(0);
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("expected a tcp port");
  const root = `http://127.0.0.1:${address.port}`;
  try {
    const admin = { "content-type": "application/json", "x-wtc-admin": adminToken() };
    const reset = await fetch(`${root}/wtc/reset`, { method: "POST", headers: admin, body: "{}" });
    assert.equal(reset.status, 200);
    const created = await fetch(`${root}/wtc/transactions`, {
      method: "POST",
      headers: admin,
      body: JSON.stringify({ reference: "ref_overlap", amountMinor: 500_000, currency: "NGN", provider: "paystack" }),
    });
    assert.equal(created.status, 201);
    await fetch(`${root}/wtc/control`, {
      method: "POST",
      headers: admin,
      body: JSON.stringify({ delayMs: 80 }),
    });
    const delivery = buildDelivery(
      {
        provider: "paystack",
        kind: "charge.success",
        providerObjectId: "3001",
        reference: "ref_overlap",
        amountMinor: 500_000,
        occurredAt: 1_700_000_000,
        signedAt: 1_700_000_000,
        signature: "valid",
      },
      LOCAL_SECRETS,
    );
    const started = Date.now();
    const responses = await Promise.all(
      Array.from({ length: 8 }, () =>
        fetch(`${root}/webhooks/paystack`, { method: "POST", headers: delivery.headers, body: delivery.body }),
      ),
    );
    const elapsed = Date.now() - started;
    assert.ok(responses.every((response) => response.status === 200));
    assert.ok(elapsed < 500, `eight delayed deliveries took ${elapsed}ms, so they did not overlap`);
    const snapshot = (await (await fetch(`${root}/wtc/verify`, { headers: admin })).json()) as {
      inFlightPeak?: number;
      balanceMinor: number;
    };
    assert.ok((snapshot.inFlightPeak ?? 0) >= 2, `peak in flight was ${snapshot.inFlightPeak}`);
    assert.equal(snapshot.balanceMinor, 500_000 * 8);

    const unknown = await fetch(`${root}/webhooks/not-a-processor`, { method: "POST", body: "{}" });
    assert.equal(unknown.status, 404);
    const moniepoint = await fetch(`${root}/webhooks/moniepoint`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    assert.equal(moniepoint.status, 501);
    const detail = (await moniepoint.json()) as { detail?: string };
    assert.match(detail.detail ?? "", /unverified/i);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
});
