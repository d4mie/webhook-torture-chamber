-- A reversed transfer is not a refund. The status check has to name it.
ALTER TABLE transactions DROP CONSTRAINT IF EXISTS transactions_status_check;
ALTER TABLE transactions ADD CONSTRAINT transactions_status_check
  CHECK (status IN ('initialized', 'pending', 'success', 'failed', 'refunded', 'reversed'));
