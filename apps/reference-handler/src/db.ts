import { randomUUID } from "node:crypto";

import pg from "pg";

import { DEFAULTS } from "@wtc/core";

// int8 comes back as a string by default. Amounts here fit in a JS safe integer.
pg.types.setTypeParser(20, (value) => Number(value));

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL || DEFAULTS.databaseUrl,
  max: 10,
});

export interface TxRow {
  reference: string;
  provider: string;
  expected_amount_minor: number;
  currency: string;
  status: "initialized" | "pending" | "success" | "failed" | "refunded";
  refund_requested: boolean;
  refund_event_id: string | null;
  charge_posted: boolean;
  refund_posted: boolean;
}

export async function resetState(): Promise<void> {
  await pool.query("TRUNCATE ledger_entries, processed_events, transactions, handler_rejections");
}

export async function insertTransaction(input: {
  reference: string;
  provider: string;
  amountMinor: number;
  currency: string;
}): Promise<void> {
  await pool.query(
    `INSERT INTO transactions (reference, provider, expected_amount_minor, currency, status)
     VALUES ($1, $2, $3, $4, 'initialized')
     ON CONFLICT (reference) DO NOTHING`,
    [input.reference, input.provider, input.amountMinor, input.currency],
  );
}

export async function recordRejection(kind: string, detail: string): Promise<void> {
  await pool.query(`INSERT INTO handler_rejections (id, kind, detail) VALUES ($1, $2, $3)`, [
    randomUUID(),
    kind,
    detail,
  ]);
}
