# Finding ids

Webhook Torture Chamber and [Reconcile NG](https://github.com/d4mie/reconcile-ng) should use the same id when they are talking about the same hole in the books.

Reconcile NG already has these exception types in `packages/engine/src/types.ts` (`ExceptionType`). This repo copies those spellings:

| Id | Plain name | Where it comes from |
| --- | --- | --- |
| `duplicate` | Paid twice | Reconcile NG |
| `amount_mismatch` | Amount differs | Reconcile NG |
| `missing_in_processor` | Books show a payment the processor never made | Reconcile NG |
| `missing_in_ledger` | Processor shows a payment the books never made | Reconcile NG |
| `missing_in_bank` | Settlement never arrived in the bank | Reconcile NG |
| `fee_mismatch` | Fee differs from the schedule | Reconcile NG |
| `partial_settlement` | Bank received less than the batch | Reconcile NG |
| `stuck_transfer` | Transfer stuck, or failed without a reversal | Reconcile NG |

Reconcile NG does not yet name a refund that never hit the ledger, a transfer that was reversed and not unwound, a stale webhook, a kobo/naira mix-up, a non-payment that moved money, a broken body that was accepted, or an order whose status moved backwards. Those ids are defined here, in `packages/core/src/findings.ts`, for Reconcile NG to adopt:

| Id | Plain name | What the books look like |
| --- | --- | --- |
| `refund_not_reflected` | Refund not reflected | The customer was refunded and the order is still marked paid |
| `transfer_reversal_missing` | Transfer reversal missing | A payout was reversed and the ledger still shows the money gone |
| `stale_event_accepted` | Old webhook accepted | A webhook signed hours earlier was booked as a new payment |
| `unit_confusion` | Kobo and naira mixed up | ₦5,000 booked as ₦50, or the reverse. Reconcile NG will also flag this as `amount_mismatch` |
| `malformed_accepted` | Broken payload accepted | A body that is not JSON was treated as a payment, or acknowledged so the processor stops retrying |
| `non_financial_posted` | Non-payment moved money | An event that is not a payment changed a balance |
| `status_regressed` | Paid order marked unpaid | A later pending or failed event downgraded a successful order |

`scenarios.json` is the machine-readable map: each scenario id, the processors it scores, the processors it skips and why, and the finding ids above. It is generated from the catalogue. `npm test` fails if the file drifts.

A failed scenario's developer output includes the books sentence, for example "customers could be charged once but orders marked paid twice".
