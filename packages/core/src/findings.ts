/**
 * Finding ids shared with Reconcile NG where that project already has a name,
 * plus webhook-only ids Reconcile NG does not have yet.
 *
 * Reconcile NG `ExceptionType` (packages/engine/src/types.ts on
 * https://github.com/d4mie/reconcile-ng , read 2026-12-15):
 *   missing_in_ledger, missing_in_processor, missing_in_bank, duplicate,
 *   fee_mismatch, amount_mismatch, partial_settlement, stuck_transfer.
 *
 * Those eight are copied here with the same spelling so a scenario and a
 * post-launch exception can be joined on the id. Reconcile NG has no type for
 * a refund that never hit the ledger, a transfer reversal that never hit the
 * ledger, a stale webhook, a kobo/naira mix-up, a forged event, or a malformed
 * body. Those ids are defined here for Reconcile NG to adopt. See docs/findings.md.
 */

export type FindingSource = "reconcile-ng" | "webhook-torture-chamber";

export interface Finding {
  id: string;
  source: FindingSource;
  /** Short label a business owner can read. */
  plain: string;
  /** How this shows up once the system is live. */
  books: string;
}

export const FINDINGS = {
  duplicate: {
    id: "duplicate",
    source: "reconcile-ng",
    plain: "Paid twice",
    books: "The same payment is booked more than once.",
  },
  amount_mismatch: {
    id: "amount_mismatch",
    source: "reconcile-ng",
    plain: "Amount differs",
    books: "The same reference has different amounts on the two sides.",
  },
  missing_in_processor: {
    id: "missing_in_processor",
    source: "reconcile-ng",
    plain: "Payment with no processor record",
    books: "The ledger shows a payment the processor export does not.",
  },
  missing_in_ledger: {
    id: "missing_in_ledger",
    source: "reconcile-ng",
    plain: "Paid but not booked",
    books: "The processor shows a payment the ledger does not.",
  },
  missing_in_bank: {
    id: "missing_in_bank",
    source: "reconcile-ng",
    plain: "Settlement missing from the bank",
    books: "A settlement batch has no matching bank credit.",
  },
  fee_mismatch: {
    id: "fee_mismatch",
    source: "reconcile-ng",
    plain: "Fee differs",
    books: "The fee taken is not the fee the schedule says.",
  },
  partial_settlement: {
    id: "partial_settlement",
    source: "reconcile-ng",
    plain: "Partial settlement",
    books: "The bank received less than the settlement batch.",
  },
  stuck_transfer: {
    id: "stuck_transfer",
    source: "reconcile-ng",
    plain: "Transfer stuck or failed",
    books: "A transfer is still pending, or it failed and the ledger was not reversed.",
  },
  refund_not_reflected: {
    id: "refund_not_reflected",
    source: "webhook-torture-chamber",
    plain: "Refund not reflected",
    books: "The processor refunded the customer and the order is still marked paid.",
  },
  transfer_reversal_missing: {
    id: "transfer_reversal_missing",
    source: "webhook-torture-chamber",
    plain: "Transfer reversal missing",
    books: "The processor reversed a transfer and the ledger still shows the money gone.",
  },
  stale_event_accepted: {
    id: "stale_event_accepted",
    source: "webhook-torture-chamber",
    plain: "Old webhook accepted",
    books: "A webhook signed hours earlier was booked as a new payment.",
  },
  unit_confusion: {
    id: "unit_confusion",
    source: "webhook-torture-chamber",
    plain: "Kobo and naira mixed up",
    books: "₦5,000 was booked as ₦50, or ₦50 as ₦5,000. Reconcile NG will also flag this as amount_mismatch.",
  },
  malformed_accepted: {
    id: "malformed_accepted",
    source: "webhook-torture-chamber",
    plain: "Broken payload accepted",
    books: "A body that is not JSON was treated as a payment, or acknowledged so the processor stops retrying.",
  },
  non_financial_posted: {
    id: "non_financial_posted",
    source: "webhook-torture-chamber",
    plain: "Non-payment event moved money",
    books: "An event that is not a payment changed the books, or a 500 made the processor retry it.",
  },
  status_regressed: {
    id: "status_regressed",
    source: "webhook-torture-chamber",
    plain: "Paid order marked unpaid",
    books: "A later pending or failed event downgraded an order that had already succeeded.",
  },
} as const satisfies Record<string, Finding>;

export type FindingId = keyof typeof FINDINGS;

export const FINDING_IDS = Object.keys(FINDINGS) as FindingId[];

export function findingById(id: string): Finding | undefined {
  return (FINDINGS as Record<string, Finding>)[id];
}
