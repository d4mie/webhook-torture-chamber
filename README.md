# Webhook Torture Chamber

Chaos-test a payment webhook handler before a retry credits a customer twice.

Providers deliver webhooks **at least once**. They retry when you time out or return 5xx, they resend old events, and a refund can show up before the charge it reverses. A handler that updates a balance in place will get this wrong the first time traffic overlaps.

You point the chamber at a webhook URL. It signs Paystack, Stripe, and Flutterwave events **locally, with test secrets**, runs them through twelve scenarios, then reads the handler's books through a small verification contract. Each scenario is pass or fail. The dashboard shows both sample handlers side by side: the naive one goes red, the reference one goes green, and the reference ledger sums to zero.

No Paystack or Stripe account is required. Signatures are generated in-process. A real Paystack test key can be plugged in later through the verifier adapter.

## Why this matters

A small business or a nonprofit taking payments on Paystack, Flutterwave, or Stripe does not get each event once. The provider retries a slow or failed handler, resends old events, and a forged webhook gets through if the signature check is loose. Any of those can credit a customer twice, or credit a payment that never happened.

This is a free, open way to test the handler before launch. It signs the events on your own machine, so no provider account is required, and the run fails when the books are wrong.

It is the before-launch companion to [Reconcile NG](https://d4mie.github.io/reconcile-ng/), which catches what still slips through after the system is live. Reconcile NG is MIT-licensed at [d4mie/reconcile-ng](https://github.com/d4mie/reconcile-ng).

![A dashboard run: the naive handler goes red and the reference handler goes green](docs/demo.gif)

The dashboard is dark first, with a light mode on the header toggle.

![Naive handler in red, reference handler in green](docs/dashboard.png)

![The same screen in light mode](docs/dashboard-light.png)

The shareable report for that run:

![Shareable report page](docs/report.png)

## Quickstart

```bash
docker compose up -d --wait
npm install
npm run torture
npm run dev
```

`npm run torture` migrates Postgres, starts both sample handlers, runs every scenario against both, and writes `reports/<id>.json`. Open [http://localhost:3000](http://localhost:3000) for the dashboard. The shareable page for that run is `http://localhost:3000/reports/<id>`, and the same JSON is at `/api/reports/<id>`.

| Process | URL |
| --- | --- |
| Naive handler | http://127.0.0.1:4010 |
| Reference handler | http://127.0.0.1:4020 |
| Dashboard | http://localhost:3000 |
| Postgres | `postgres://wtc:wtc@localhost:5432/wtc` |

One provider, one target:

```bash
npx wtc run --target http://127.0.0.1:4020 --provider paystack --plain
npx wtc run --target http://127.0.0.1:4010 --provider stripe --scenario exact-duplicate
```

The reference target exits 0. The naive target exits 1.

## Architecture

```mermaid
flowchart LR
  subgraph drivers [Drivers]
    CLI[CLI]
    Dash[Dashboard]
  end
  Runner[Scenario runner]
  Adapters[Provider adapters]
  CLI --> Runner
  Dash --> Runner
  Runner --> Adapters
  Adapters -->|"signed raw body"| Naive[Naive handler]
  Adapters -->|"signed raw body"| Ref[Reference handler]
  Ref --> DB[(Postgres)]
  Runner -->|"GET /wtc/verify"| Naive
  Runner -->|"GET /wtc/verify"| Ref
  Runner --> Report[JSON report]
  Report --> Dash
```

`packages/core` owns signing, payload adapters, the scenario catalogue, and the runner. The handlers only implement the contract. The dashboard and the CLI are drivers.

## The twelve scenarios

| Scenario | What it proves |
| --- | --- |
| Exact duplicate | Two identical deliveries credit once |
| Replayed hours later | `paid_at` is old, the retry is re-signed, the event id is the same |
| Out of order | Success before pending does not downgrade. A refund before the charge still nets to zero |
| Concurrent duplicates | Eight in-flight copies, one credit |
| Invalid signature | A one-nibble-off HMAC is a 401 and posts nothing |
| Missing signature | No header, same outcome |
| Stale timestamp | Paystack-Signature and Stripe-Signature `t=` older than 300s is rejected. Flutterwave has no clock, so this one is skipped |
| Timeout then retry | The client aborts, the handler finishes, the retry does not credit again |
| 5xx then retry | The book is committed, then the response is 500. The retry is a no-op |
| Amount mismatch | Checkout was ₦5,000, the webhook says ₦7,500. Nothing is posted |
| Unknown event | A non-financial event is acknowledged with 200 and moves no money |
| Malformed body | Valid signature, bytes that are not JSON. 400, not a retry loop |

Amounts are kobo throughout the chamber. ₦5,000 is `500000`. Flutterwave's webhook sends that as `5000` naira; the parser converts it. Getting this backwards is a classic way to credit ₦50.

## Four more, from a Lagos checkout

The twelve above are the generic failures. A run against a Lagos food business also showed a refund left on the books as paid, a transfer reversal ignored, a kobo figure treated as naira, and a webhook signed six hours earlier accepted. Those are scenarios too. Each one names the finding it prevents. The machine-readable map is [`scenarios.json`](scenarios.json). Finding ids that [Reconcile NG](https://github.com/d4mie/reconcile-ng) already uses are copied. The rest are defined in [`docs/findings.md`](docs/findings.md) for Reconcile NG to adopt.

| Scenario | What it proves | Finding |
| --- | --- | --- |
| Refund after success | The charge is posted, then the refund un-pays the order, including when the two arrive together | `refund_not_reflected` |
| Transfer reversed | A payout and its reversal net to zero, including when they overlap | `transfer_reversal_missing` |
| Kobo / naira | An amount off by 100 is refused. The corrected delivery books ₦5,000 | `unit_confusion`, `amount_mismatch` |
| Signed six hours earlier | Paystack's legacy header has no clock. An old `paid_at` with no modern header is rejected. A fresh legacy header still posts | `stale_event_accepted` |

A failure says what that bug does to the books. "Customers could be charged once but orders marked paid twice."

`--plain` prints the same run for someone who does not read assertion names: "Your checkout passed 10 of 14 checks. Two could lose you money: …". Checks against an unverified profile are named and are not counted as passes. `--badge svg` and `--badge shields` write a pass/fail badge.

## Nigerian processors

| Processor | Signature | Amount | Status |
| --- | --- | --- | --- |
| Paystack | `Paystack-Signature` HMAC-SHA512 of `t.rawBody`, 300s; legacy `x-paystack-signature` HMAC-SHA512 of the raw body | kobo | verified |
| Flutterwave | v3 `verif-hash` is the secret; v4 `flutterwave-signature` is base64 HMAC-SHA256 of the raw body | naira | verified |
| Squad | `x-squad-encrypted-body`, uppercase hex HMAC-SHA512 of the raw body. Card webhooks only | kobo | verified |
| OPay | `sha512` inside the JSON, HMAC-SHA3-512 of the documented canonical string | integer string, unit not stated | signature verified, amount unverified |
| Monnify | Candidate HMAC-SHA512 of the raw body in `monnify-signature`. The same docs also describe SHA-512 of the secret concatenated with the body | naira in samples, webhook field truncated | unverified |
| Moniepoint | No public merchant webhook scheme. Not copied from Monnify | unknown | unverified |

Doc URLs are in `packages/core/src/processors.ts`. Checklists are in [`docs/processors/`](docs/processors/). Stripe stays, for the original twelve. A processor with no confirmed scheme is skipped out loud. Monnify runs against the HMAC candidate and every line says unverified.

## GitHub Action

```yaml
- uses: d4mie/webhook-torture-chamber@main
  with:
    target: http://127.0.0.1:4020
    provider: paystack
```

The action installs this repo, runs `wtc`, and writes `wtc-report.json` plus a shields endpoint JSON at `wtc-report.json.badge`. Set `scenario` to score one id. Set `badge: svg` for an SVG. This repo's own CI runs the action against the reference handler.

## Why the reference handler passes

**Signatures, on the raw body.** Parsing JSON and stringifying it again changes spaces and key order, and the HMAC stops matching.

- Paystack legacy `x-paystack-signature`: HMAC-SHA512 of the raw body, keyed with the secret key.
- Paystack `Paystack-Signature`: `t=<unix>,v1=<key id>:<hex>`. HMAC-SHA512 of `` `${t}.${rawBody}` ``, keyed with the `whsec_` signing secret, 300 second window. If this header is present and fails, a valid legacy header does not save the request. Paystack re-signs retries with a new `t`, which is why "replayed hours later" is not the same test as "stale timestamp".
- Stripe `Stripe-Signature`: `t=,v1=` HMAC-SHA256 of `` `${t}.${rawBody}` ``, 300 second window. Unknown parts (`v0`, debug fields) are ignored.
- Flutterwave v3 `verif-hash`: the secret hash itself, compared in constant time. v4 `flutterwave-signature` is HMAC-SHA256 of the raw body, base64. v3 has no timestamp.

**Idempotency is a unique key, not a check-then-act.** The provider event id is inserted in the same transaction as the ledger lines:

```sql
INSERT INTO processed_events (id, ...)
VALUES ($1, ...)
ON CONFLICT (id) DO NOTHING
RETURNING id;
```

Under concurrency one transaction gets the row. The others get a conflict, commit nothing, and return 200 so the provider stops retrying. The naive handler has no idempotency key at all, so every delivery adds the webhook amount, including a retry and eight copies in flight. The `await` before that write is there so the copies overlap the way they would around a real database round trip.

**Double entry.** A charge of ₦5,000 posts two legs:

| Account | Direction | Amount |
| --- | --- | --- |
| `psp_clearing` | debit | ₦5,000 |
| `merchant_payable` | credit | ₦5,000 |

Debits are positive and credits are negative in the signed sum, so the sum is zero. The merchant balance is the credit balance of `merchant_payable`. A refund posts the opposite pair. A deferred constraint trigger refuses to commit if the book does not sum to zero. The naive handler only writes the credit, so its signed sum is the balance with the sign flipped, and a duplicate makes it ₦10,000.

**Status does not move backwards.** `success` then `pending` stays `success`. A `refund` that arrives before the charge is remembered. When the charge arrives, both pairs post in one transaction, the status is `refunded`, and the merchant balance does not flicker up.

**The amount is checked against the checkout you created**, not against the webhook's word alone. `POST /wtc/transactions` is that initialized checkout. A mismatch is a 409 and does not consume the idempotency key, so a corrected delivery can still land.

The state machine itself is a pure function in `packages/core/src/decide.ts`, covered without Postgres. The SQL in `apps/reference-handler` is what makes it safe when two requests arrive together.

## Verification contract

Handlers under test expose:

```http
POST /webhooks/:provider
POST /wtc/reset
POST /wtc/transactions
POST /wtc/control
GET  /wtc/verify
```

`/wtc/*` requires `x-wtc-admin`. `/wtc/control` (`delayMs`, `failNext`) is how the suite simulates a slow handler and a 500 after commit. It is a harness, not something a provider sends. The full shape is on [/contract](http://localhost:3000/contract) once the dashboard is up, and in `apps/dashboard/app/contract/page.tsx`.

`GET /wtc/verify` returns the balance, the ledger lines, the signed sum, processed event ids, and why signatures were rejected. Scenarios score that snapshot. HTTP status alone cannot tell "credited once" from "credited eight times".

## Plugging in Paystack test mode

`PaystackApiVerifier` in `packages/core/src/remote.ts` calls `GET /transaction/verify/:reference`. It stays off unless you set a real test secret and `PAYSTACK_VERIFY_REMOTE=true`. The default path compares the webhook amount to the initialized transaction, which is the check you want even before the provider round-trip. Stripe and Flutterwave adapters are the same shape: build a signed raw body, parse it back to one canonical event.

Local secrets live in `.env.example`. They are fake. Do not point them at production.

## Supabase

The reference handler only needs `DATABASE_URL`. The migration is plain SQL with no extensions:

```bash
DATABASE_URL="postgres://..." npm run migrate
```

Use the direct connection (port 5432) or the session pooler. Transaction-mode poolers break the multi-statement transaction around the idempotency insert and the ledger post. `FOR UPDATE` needs a session.

## Tests and CI

```bash
npm test          # signatures, parsers, the state machine, the scenario map
npm run torture   # every scenario, both handlers, every processor profile
```

GitHub Actions runs both, plus `tsc` and the dashboard build, against Postgres 16. The job fails if the reference handler fails anything, or if the naive Paystack run stops failing the scenarios it is supposed to fail. That last check is there so a "fix" that makes the naive handler quietly correct does not turn the demo into two green columns.

## Layout

```
packages/core        signing, adapters, scenarios, runner
packages/cli         `wtc run`
apps/naive-handler   in-memory, wrong on purpose
apps/reference-handler
  migrations/        Postgres schema
apps/dashboard       Next.js report
scripts/torture.ts   the one command
```

## License

[MIT](LICENSE). Copyright (c) 2026 Damilola Ogunnaike.
