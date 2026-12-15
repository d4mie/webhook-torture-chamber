# Squad checklist

Signature status: **verified** for the card webhook. Amount unit: **kobo**, verified. POS and virtual-account webhooks use a different scheme and are not covered. Refund and reversal event names were not in the public samples, so those scenarios are skipped and the report says so.

Docs: [Signature validation](https://docs.squadco.com/webhook-direct-url/signature-validation), [Webhook samples](https://docs.squadco.com/webhook-direct-url/webhook-and-direct-url/), [Amount in kobo](https://docs.squadco.com/Payments/direct-api-integration/) (`10000 = 100NGN`).

- [ ] Header `x-squad-encrypted-body` is uppercase hex HMAC-SHA512 of the raw body, keyed with the secret key. The PHP sample hashes the raw input. The Node sample re-stringifies JSON; do not copy that.
- [ ] There is no timestamp. A valid signature does not prove the event is fresh. `stale-timestamp` and `late-signed-webhook` are skipped.
- [ ] `Body.amount` is kobo.
- [ ] Dedupe on `transaction_ref`. The docs tell you to, and they do not publish a retry interval.
- [ ] `Event: charge_successful` is the documented success event, including the transfer sample. Do not invent a refund or reversal name.
- [ ] A non-JSON body is 400. An unknown event is 200 and posts nothing.

Run: `npx wtc run --target http://127.0.0.1:4020 --provider squad`
