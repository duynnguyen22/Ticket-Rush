ALTER TABLE payments ADD COLUMN confirmed_at TIMESTAMPTZ(3);

-- Existing successful rows already completed settlement or refund classification.
UPDATE payments SET confirmed_at = updated_at WHERE status = 'SUCCEEDED';
-- The old webhook updated only provider_event_id and updated_at before enqueue.
UPDATE payments SET status = 'SUCCEEDED', paid_at = updated_at
WHERE status = 'PENDING' AND provider_event_id IS NOT NULL;

CREATE UNIQUE INDEX uq_payments_provider_event ON payments(provider, provider_event_id);
DROP INDEX payments_provider_event_id_key;
CREATE UNIQUE INDEX uq_pending_payment ON payments(order_id) WHERE status = 'PENDING';
CREATE INDEX idx_unconfirmed_payments ON payments(updated_at, id)
  WHERE status = 'SUCCEEDED' AND confirmed_at IS NULL;
CREATE INDEX idx_outbox_published ON outbox_events(published_at, id)
  WHERE type = 'OrderPaid' AND published_at IS NOT NULL;
