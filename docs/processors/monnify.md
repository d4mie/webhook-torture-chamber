# Monnify checklist

Signature status: **unverified**. Amount unit: **unverified**. Every Monnify result in the chamber is printed as unverified and is not counted as a pass.

The public docs disagree. The [security reminder](https://developers.monnify.com/docs/webhooks) says to compute an HMAC-SHA512 of the request body with the client secret and compare it to `monnify-signature`. The hash section on the same page says `SHA-512(client secret + body)`, which is concatenation, not HMAC. Sandbox notifications omit the header. The published sample body is truncated, so the golden hash cannot be recomputed here.

The chamber signs with the HMAC candidate so a handler can be exercised. Do not treat a pass as production-ready.

- [ ] Do not ship a Monnify verifier until you have captured a production body and the `monnify-signature` header and checked it against both formulas.
- [ ] Whitelist `35.242.133.146` if you follow Monnify's IP advice. The chamber does not spoof that address.
- [ ] Event names the docs do list: `SUCCESSFUL_TRANSACTION`, `SUCCESSFUL_DISBURSEMENT`, `FAILED_DISBURSEMENT`, `REVERSED_DISBURSEMENT`, `SUCCESSFUL_REFUND`, `FAILED_REFUND`.
- [ ] `amountPaid` is printed as naira on the verify-transaction page and the sandbox blog. The webhook sample does not show the field. Confirm it before dividing or multiplying by 100.
- [ ] Return 200 only after you have stored the event id. Monnify resends when it does not get 200 or the request times out. No interval is published.
- [ ] There is no documented pending collection webhook, so out-of-order pending is skipped.

Run: `npx wtc run --target http://127.0.0.1:4020 --provider monnify`
The report will say the profile is unverified.
