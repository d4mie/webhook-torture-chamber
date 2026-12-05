-- Reference handler ledger.
-- Runs on local Postgres (docker compose) and on Supabase. No extensions.
-- `npm run migrate` applies this file and records it in schema_migrations.

-- The checkout the merchant created before the customer paid.
CREATE TABLE transactions (
  reference text PRIMARY KEY,
  provider text NOT NULL,
  expected_amount_minor bigint NOT NULL CHECK (expected_amount_minor > 0),
  currency text NOT NULL,
  status text NOT NULL CHECK (status IN ('initialized', 'pending', 'success', 'failed', 'refunded')),
  refund_requested boolean NOT NULL DEFAULT false,
  refund_event_id text,
  charge_posted boolean NOT NULL DEFAULT false,
  refund_posted boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- One row per provider event. The primary key is the idempotency lock:
-- two concurrent deliveries cannot both insert.
CREATE TABLE processed_events (
  id text PRIMARY KEY,
  provider text NOT NULL,
  event_type text NOT NULL,
  reference text,
  payload_hash text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);

-- Double entry. Debits and credits are stored as positive amounts.
-- A deferred constraint trigger refuses to commit an unbalanced book.
CREATE TABLE ledger_entries (
  id text PRIMARY KEY,
  transaction_reference text NOT NULL REFERENCES transactions (reference),
  event_id text NOT NULL REFERENCES processed_events (id),
  account text NOT NULL CHECK (account IN ('psp_clearing', 'merchant_payable')),
  direction text NOT NULL CHECK (direction IN ('debit', 'credit')),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  currency text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, account, direction)
);

CREATE INDEX ledger_entries_reference_idx ON ledger_entries (transaction_reference);

CREATE TABLE handler_rejections (
  id text PRIMARY KEY,
  kind text NOT NULL,
  detail text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION assert_ledger_balanced() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  total bigint;
BEGIN
  SELECT COALESCE(SUM(CASE WHEN direction = 'debit' THEN amount_minor ELSE -amount_minor END), 0)
    INTO total
  FROM ledger_entries;
  IF total <> 0 THEN
    RAISE EXCEPTION 'ledger unbalanced: signed sum %', total;
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER ledger_balanced
AFTER INSERT OR UPDATE OR DELETE ON ledger_entries
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION assert_ledger_balanced();
