# Flutterwave checklist

Signature status: **verified**. Amount unit: **naira** (major), verified. Neither scheme has a timestamp, so `stale-timestamp` and `late-signed-webhook` are skipped and the report says so.

Docs: [v3 webhooks](https://developer.flutterwave.com/docs/webhooks), [v4 webhooks](https://developer.flutterwave.com/v4/docs/webhooks).

- [ ] v3: compare `verif-hash` to the secret hash in constant time. It is the secret itself, not an HMAC.
- [ ] v4: `flutterwave-signature` is base64 HMAC-SHA256 of the raw body, keyed with the secret hash. If this header is present and wrong, a matching `verif-hash` does not save the request.
- [ ] `amount` is naira. 5000 means ₦5,000, stored as 500000 kobo. Do not treat it as kobo.
- [ ] `charge.completed` with status `successful` books a payment. `pending` must not downgrade a success. `refund.completed` un-pays the order.
- [ ] v4 `transfer.disburse` records a payout. v4 `transfer.reversal` puts the money back.
- [ ] Ack unknown events with 200. A non-JSON body is 400.
- [ ] A non-200 is a failure. v4 docs do not publish the retry interval.

Run: `npx wtc run --target http://127.0.0.1:4020 --provider flutterwave`
