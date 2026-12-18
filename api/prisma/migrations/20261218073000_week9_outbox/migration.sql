CREATE TABLE "outbox_events" (
    "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    "aggregate_type" TEXT NOT NULL,
    "aggregate_id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "published_at" TIMESTAMPTZ(3),
    "attempts" INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX "idx_outbox_aggregate" ON "outbox_events" ("aggregate_type", "aggregate_id");
CREATE INDEX "idx_outbox_unpublished" ON "outbox_events" ("created_at", "id")
    WHERE "published_at" IS NULL;

CREATE TABLE "order_event_receipts" (
    "event_id" UUID PRIMARY KEY,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
