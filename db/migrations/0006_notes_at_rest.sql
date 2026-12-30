ALTER TABLE notes ADD COLUMN storage_version INTEGER NOT NULL DEFAULT 0 CHECK(storage_version IN (0,1));
