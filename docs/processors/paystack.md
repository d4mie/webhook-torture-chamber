# Paystack checklist

Signature status: **verified**. Amount unit: **kobo**, verified.

Docs: [Webhooks](https://paystack.com/docs/payments/webhooks/), [Accept payments](https://paystack.com/docs/payments/accept-payments/).

- [ ] Read the raw body before parsing JSON. Re-stringifying changes the HMAC.
- [ ] If `Paystack-Signature` is present, verify HMAC-SHA512 of `` `${t}.${rawBody}` `` with the `whsec_` secret, and reject `t` outside 300 seconds. A valid `x-paystack-signature` does not rescue a bad modern header.
- [ ] If only `x-paystack-signature` is present, verify HMAC-SHA512 of the raw body with the secret key, and also reject a `paid_at` older than 300 seconds. That header has no clock.
- [ ] Treat `amount` as kobo. ₦5,000 is `500000`.
- [ ] Book `charge.success` once per event id. A retry is re-signed with a new `t` and the same event.
- [ ] On `refund.processed`, un-pay the order. A refund that arrives first must still net to zero when the charge arrives.
- [ ] On `transfer.success`, record the payout. On `transfer.reversed`, put the money back.
- [ ] Ack an unknown event with 200 and post nothing. A non-JSON body is 400, not 500.
- [ ] Live retries: every 3 minutes for 4 tries, then hourly for 72 hours.

Run: `npx wtc run --target http://127.0.0.1:4020 --provider paystack`
