CREATE TABLE IF NOT EXISTS affiliates (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','ACTIVE','REJECTED')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_at TEXT,
  reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL
);

ALTER TABLE users ADD COLUMN referred_by TEXT REFERENCES affiliates(user_id) ON DELETE SET NULL;
ALTER TABLE transactions ADD COLUMN subscription_months INTEGER NOT NULL DEFAULT 1 CHECK(subscription_months BETWEEN 1 AND 36);
ALTER TABLE transactions ADD COLUMN affiliate_id TEXT REFERENCES affiliates(user_id) ON DELETE SET NULL;
ALTER TABLE transactions ADD COLUMN affiliate_rate INTEGER NOT NULL DEFAULT 0 CHECK(affiliate_rate BETWEEN 0 AND 50);
ALTER TABLE transactions ADD COLUMN affiliate_amount INTEGER NOT NULL DEFAULT 0 CHECK(affiliate_amount >= 0);

UPDATE transactions
SET subscription_months = COALESCE(
  (SELECT months FROM plans WHERE plans.id = transactions.product_id),
  1
)
WHERE product_type = 'PLAN';

UPDATE plans SET months=1,active=0;
UPDATE plans
SET name='Pro Bulanan',amount=13000,months=1,active=1,sort_order=0
WHERE id='pro-3-months';
INSERT OR IGNORE INTO plans(id,name,months,amount,active,sort_order)
VALUES('pro-3-months','Pro Bulanan',1,13000,1,0);

CREATE TABLE IF NOT EXISTS affiliate_commissions (
  transaction_reference TEXT PRIMARY KEY REFERENCES transactions(reference) ON DELETE CASCADE,
  affiliate_id TEXT NOT NULL REFERENCES affiliates(user_id) ON DELETE CASCADE,
  amount INTEGER NOT NULL CHECK(amount >= 0),
  rate INTEGER NOT NULL CHECK(rate BETWEEN 0 AND 50),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS affiliate_commissions_user_idx ON affiliate_commissions(affiliate_id,created_at);

CREATE TABLE IF NOT EXISTS affiliate_payouts (
  id TEXT PRIMARY KEY,
  affiliate_id TEXT NOT NULL REFERENCES affiliates(user_id) ON DELETE CASCADE,
  amount INTEGER NOT NULL CHECK(amount > 0),
  bank_name TEXT NOT NULL,
  account_number TEXT NOT NULL,
  account_holder TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','PAID','REJECTED')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_at TEXT,
  reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS affiliate_payouts_user_idx ON affiliate_payouts(affiliate_id,created_at);

INSERT OR IGNORE INTO system_settings(key,value) VALUES('affiliate_commission_percent','10');
INSERT OR IGNORE INTO system_settings(key,value) VALUES('affiliate_minimum_payout','50000');
