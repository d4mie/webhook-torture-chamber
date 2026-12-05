import { randomUUID } from "node:crypto";

import { decide, sha256 } from "@wtc/core";
import type { ParsedEvent, ProviderName, TxState } from "@wtc/core";

import { pool } from "./db.js";
import type { TxRow } from "./db.js";

function stateOf(row: TxRow): TxState {
  return {
    status: row.status,
    refundRequested: row.refund_requested,
    refundEventId: row.refund_event_id,
    chargePosted: row.charge_posted,
    refundPosted: row.refund_posted,
  };
}

export async function rememberEvent(
  provider: ProviderName,
  event: ParsedEvent,
  rawBody: string,
): Promise<{ duplicate: boolean }> {
  const inserted = await pool.query(
    `INSERT INTO processed_events (id, provider, event_type, reference, payload_hash)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (id) DO NOTHING
     RETURNING id`,
    [event.eventId, provider, event.rawType, event.reference, sha256(rawBody)],
  );
  return { duplicate: (inserted.rowCount ?? 0) === 0 };
}

/**
 * Insert the event id and the ledger lines in one transaction.
 * ON CONFLICT DO NOTHING is the race: only one delivery gets a row back.
 * The balanced-book trigger runs at commit, so a one-sided post cannot land.
 */
export async function settle(
  provider: ProviderName,
  event: ParsedEvent,
  rawBody: string,
): Promise<{ duplicate: boolean }> {
  if (!event.reference || event.amountMinor === null || event.kind === "unknown") {
    throw new Error("settle called with a non-financial event");
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const inserted = await client.query(
      `INSERT INTO processed_events (id, provider, event_type, reference, payload_hash)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (id) DO NOTHING
       RETURNING id`,
      [event.eventId, provider, event.rawType, event.reference, sha256(rawBody)],
    );
    if ((inserted.rowCount ?? 0) === 0) {
      await client.query("COMMIT");
      return { duplicate: true };
    }

    const locked = await client.query<TxRow>(
      `SELECT reference, provider, expected_amount_minor, currency, status,
              refund_requested, refund_event_id, charge_posted, refund_posted
       FROM transactions WHERE reference = $1 FOR UPDATE`,
      [event.reference],
    );
    const row = locked.rows[0];
    if (!row) {
      throw new Error(`transaction ${event.reference} disappeared`);
    }

    const decision = decide(stateOf(row), {
      kind: event.kind,
      eventId: event.eventId,
      amountMinor: event.amountMinor,
    });
    await client.query(
      `UPDATE transactions
       SET status = $2, refund_requested = $3, refund_event_id = $4,
           charge_posted = $5, refund_posted = $6, updated_at = now()
       WHERE reference = $1`,
      [
        event.reference,
        decision.state.status,
        decision.state.refundRequested,
        decision.state.refundEventId,
        decision.state.chargePosted,
        decision.state.refundPosted,
      ],
    );
    for (const posting of decision.postings) {
      for (const leg of posting.legs) {
        await client.query(
          `INSERT INTO ledger_entries
             (id, transaction_reference, event_id, account, direction, amount_minor, currency)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [randomUUID(), event.reference, posting.eventId, leg.account, leg.direction, leg.amountMinor, row.currency],
        );
      }
    }
    await client.query("COMMIT");
    return { duplicate: false };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
