ALTER TABLE plans ADD COLUMN max_files INTEGER NOT NULL DEFAULT 1000 CHECK(max_files >= 0);
ALTER TABLE plans ADD COLUMN max_file_size_mb INTEGER NOT NULL DEFAULT 100 CHECK(max_file_size_mb > 0);
ALTER TABLE plans ADD COLUMN is_free INTEGER NOT NULL DEFAULT 0 CHECK(is_free IN (0,1));

UPDATE plans SET max_files=1000,max_file_size_mb=100 WHERE is_free=0;
INSERT OR IGNORE INTO plans(id,name,months,amount,active,sort_order,max_files,max_file_size_mb,is_free)
VALUES('free','Free',1,0,1,-1,5,50,1);
CREATE UNIQUE INDEX IF NOT EXISTS plans_single_free_idx ON plans(is_free) WHERE is_free=1;

CREATE TABLE IF NOT EXISTS cloud_files (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK(size_bytes >= 0),
  created_at TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE
);
CREATE INDEX IF NOT EXISTS cloud_files_user_created_idx ON cloud_files(user_id,created_at DESC);
