ALTER TABLE plans ADD COLUMN archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0,1));

UPDATE plans
SET archived=1
WHERE is_free=0 AND months>1 AND active=0;

INSERT OR IGNORE INTO system_settings(key,value) VALUES('payment_gateway_enabled','false');
