-- Discount codes, redemption audit log, and order discount columns

CREATE TABLE IF NOT EXISTS discount_codes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    description TEXT DEFAULT '',
    type TEXT NOT NULL CHECK (type IN ('percent', 'fixed', 'free_shipping')),
    value REAL NOT NULL DEFAULT 0,
    min_order_amount REAL NOT NULL DEFAULT 0,
    max_uses INTEGER DEFAULT NULL,
    max_uses_per_customer INTEGER DEFAULT NULL,
    product_ids TEXT NOT NULL DEFAULT '[]',
    starts_at TEXT DEFAULT NULL,
    expires_at TEXT DEFAULT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS discount_redemptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    discount_code_id INTEGER,
    code TEXT NOT NULL,
    order_id INTEGER,
    invoice_number TEXT,
    stripe_session_id TEXT UNIQUE,
    customer_email TEXT DEFAULT '',
    discount_amount REAL NOT NULL DEFAULT 0,
    order_subtotal REAL NOT NULL DEFAULT 0,
    order_total REAL NOT NULL DEFAULT 0,
    source TEXT NOT NULL DEFAULT 'checkout',
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (discount_code_id) REFERENCES discount_codes(id)
);

ALTER TABLE orders ADD COLUMN discount_code TEXT DEFAULT NULL;
ALTER TABLE orders ADD COLUMN discount_amount REAL NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_discount_codes_code ON discount_codes(code);
CREATE INDEX IF NOT EXISTS idx_discount_redemptions_code_id ON discount_redemptions(discount_code_id);
CREATE INDEX IF NOT EXISTS idx_discount_redemptions_email ON discount_redemptions(discount_code_id, customer_email);
CREATE INDEX IF NOT EXISTS idx_discount_redemptions_created ON discount_redemptions(created_at);
