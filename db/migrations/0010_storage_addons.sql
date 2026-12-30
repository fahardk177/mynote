CREATE TABLE transactions_with_addons (
  reference TEXT PRIMARY KEY,
  merchant_ref TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_type TEXT NOT NULL CHECK(product_type IN ('PLAN','THEME','STORAGE_ADDON')),
  product_id TEXT NOT NULL,
  amount INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('PENDING','PAID','EXPIRED','FAILED')),
  payment_method TEXT NOT NULL,
  checkout_url TEXT,
  checkout_data TEXT,
  callback_event TEXT,
  idempotency_key TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  subscription_months INTEGER NOT NULL DEFAULT 1 CHECK(subscription_months BETWEEN 1 AND 36),
  affiliate_id TEXT REFERENCES affiliates(user_id) ON DELETE SET NULL,
  affiliate_rate INTEGER NOT NULL DEFAULT 0 CHECK(affiliate_rate BETWEEN 0 AND 50),
  affiliate_amount INTEGER NOT NULL DEFAULT 0 CHECK(affiliate_amount >= 0)
);
INSERT INTO transactions_with_addons
SELECT reference,merchant_ref,user_id,product_type,product_id,amount,status,payment_method,checkout_url,checkout_data,callback_event,idempotency_key,created_at,updated_at,subscription_months,affiliate_id,affiliate_rate,affiliate_amount
FROM transactions;

CREATE TABLE affiliate_commissions_with_addons (
  transaction_reference TEXT PRIMARY KEY REFERENCES transactions_with_addons(reference) ON DELETE CASCADE,
  affiliate_id TEXT NOT NULL REFERENCES affiliates(user_id) ON DELETE CASCADE,
  amount INTEGER NOT NULL CHECK(amount >= 0),
  rate INTEGER NOT NULL CHECK(rate BETWEEN 0 AND 50),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO affiliate_commissions_with_addons
SELECT transaction_reference,affiliate_id,amount,rate,created_at FROM affiliate_commissions;

DROP TABLE affiliate_commissions;
DROP TABLE transactions;
ALTER TABLE transactions_with_addons RENAME TO transactions;
ALTER TABLE affiliate_commissions_with_addons RENAME TO affiliate_commissions;
CREATE INDEX transactions_user_idx ON transactions(user_id,created_at);
CREATE UNIQUE INDEX transactions_idempotency_idx ON transactions(user_id,idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX affiliate_commissions_user_idx ON affiliate_commissions(affiliate_id,created_at);

CREATE TABLE storage_addons (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  extra_files INTEGER NOT NULL CHECK(extra_files >= 0),
  extra_storage_mb INTEGER NOT NULL CHECK(extra_storage_mb >= 0),
  max_file_size_mb INTEGER NOT NULL CHECK(max_file_size_mb > 0),
  price_idr INTEGER NOT NULL CHECK(price_idr > 0),
  billing_type TEXT NOT NULL CHECK(billing_type IN ('MONTHLY','ONE_TIME')),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE user_storage_addons (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  addon_id TEXT NOT NULL REFERENCES storage_addons(id) ON DELETE RESTRICT,
  transaction_reference TEXT NOT NULL UNIQUE REFERENCES transactions(reference) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK(status IN ('PENDING','ACTIVE','EXPIRED')),
  expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  billing_type TEXT NOT NULL CHECK(billing_type IN ('MONTHLY','ONE_TIME')),
  extra_files INTEGER NOT NULL CHECK(extra_files >= 0),
  extra_storage_mb INTEGER NOT NULL CHECK(extra_storage_mb >= 0),
  max_file_size_mb INTEGER NOT NULL CHECK(max_file_size_mb > 0)
);
CREATE INDEX user_storage_addons_active_idx ON user_storage_addons(user_id,status,expires_at);

INSERT OR IGNORE INTO storage_addons(id,name,extra_files,extra_storage_mb,max_file_size_mb,price_idr,billing_type,active)
VALUES
  ('storage-50-monthly','+50 File / +1 GB',50,1024,100,5000,'MONTHLY',1),
  ('storage-250-onetime','+250 File / +5 GB',250,5120,250,39000,'ONE_TIME',1);
