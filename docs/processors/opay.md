# OPay checklist

Signature status: **verified**. Amount unit: **unverified**. Amount-bearing checks run and are not counted as passes.

Docs: [Callback signature](https://doc.opaycheckout.com/callback-signature.html), [Payment notifications](https://documentation.opaycheckout.com/payment-notifications-callbacks.html).

- [ ] The signature is the `sha512` field inside the JSON, not a header. It is HMAC-SHA3-512 of this string, keyed with the secret:

  `{Amount:"…",Currency:"…",Reference:"…",Refunded:t|f,Status:"…",Timestamp:"…",Token:"…",TransactionID:"…"}`

- [ ] `Refunded` is `t` or `f`. An empty token is an empty string.
- [ ] Fields that are not in that string (channel, fee, country) are not signed. Changing `amount` must fail the check.
- [ ] A truncated body cannot be verified and is rejected. It is not a 400, because the signature lives in the JSON. `malformed-body` is skipped for that reason.
- [ ] The docs show `amount` as a string and do not say kobo or naira. This profile stores an integer string as minor units and labels the unit unverified. Confirm against a real Nigerian callback before relying on the amount.
- [ ] `refunded: true` un-pays the order. There is no documented transfer-reversal event, so that scenario is skipped.
- [ ] No retry interval is published.

Run: `npx wtc run --target http://127.0.0.1:4020 --provider opay`
