# Moniepoint checklist

Signature status: **unverified**. Amount unit: **unverified**. Every scenario is skipped. A skip is not a pass.

No public Moniepoint merchant webhook signature, header, or payload schema could be confirmed. The POS docs at <https://docs.pos.moniepoint.com/> did not yield a signature algorithm. Monnify is a Moniepoint company and publishes its own webhooks; those were not copied onto this profile.

- [ ] Do not implement a Moniepoint verifier from Monnify's headers.
- [ ] A `POST /webhooks/moniepoint` to the sample handlers returns 501 and says the profile is unverified.
- [ ] When a public scheme exists, add it to `packages/core/src/processors.ts` with the doc URL, set `signsWithCandidate`, and delete this skip.

Run: `npx wtc run --target http://127.0.0.1:4020 --provider moniepoint`
The report lists every check as skipped.
