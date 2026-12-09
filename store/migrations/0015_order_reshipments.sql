CREATE TABLE IF NOT EXISTS order_reshipments (
    rate_id TEXT PRIMARY KEY NOT NULL,
    order_id INTEGER NOT NULL REFERENCES orders(id),
    previous_tracking_number TEXT,
    previous_label_url TEXT,
    previous_transaction_id TEXT,
    transaction_id TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_order_reshipment_pending
    ON order_reshipments(order_id) WHERE transaction_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_order_reshipments_order ON order_reshipments(order_id);
CREATE INDEX IF NOT EXISTS idx_order_reshipments_tracking ON order_reshipments(previous_tracking_number);
