import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { assertNoteStorageConfigured, encryptNoteStorage } from "@/lib/note-storage";

declare global {
  var mynoteDb: DatabaseSync | undefined;
}

function openDatabase() {
  const filename = process.env.DATABASE_PATH ?? path.join(process.cwd(), "data", "mynote.sqlite");
  mkdirSync(path.dirname(filename), { recursive: true });
  const database = new DatabaseSync(filename);
  database.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;");
  database.exec("CREATE TABLE IF NOT EXISTS schema_migrations(name TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))");
  const migrationDirectory = path.join(process.cwd(), "db/migrations");
  for (const migration of readdirSync(migrationDirectory).filter((file) => file.endsWith(".sql")).sort()) {
    database.exec("BEGIN IMMEDIATE");
    try {
      if (database.prepare("SELECT name FROM schema_migrations WHERE name=?").get(migration)) {
        database.exec("COMMIT");
        continue;
      }
      database.exec(readFileSync(path.join(migrationDirectory, migration), "utf8"));
      database.prepare("INSERT INTO schema_migrations(name) VALUES(?)").run(migration);
      database.exec("COMMIT");
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
  }
  assertNoteStorageConfigured();
  const legacyNotes = database.prepare("SELECT id,user_id,payload,checklist FROM notes WHERE storage_version=0").all() as
    { id: string; user_id: string; payload: string; checklist: string }[];
  if (legacyNotes.length) {
    database.exec("BEGIN IMMEDIATE");
    try {
      const update = database.prepare("UPDATE notes SET payload=?,checklist=?,storage_version=1 WHERE user_id=? AND id=? AND storage_version=0");
      for (const note of legacyNotes) {
        update.run(
          encryptNoteStorage(note.user_id, note.id, "payload", note.payload),
          encryptNoteStorage(note.user_id, note.id, "checklist", note.checklist),
          note.user_id,
          note.id,
        );
      }
      database.exec("COMMIT");
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
  }
  return database;
}

export const db = globalThis.mynoteDb ?? openDatabase();
if (process.env.NODE_ENV !== "production") globalThis.mynoteDb = db;

export type Row = Record<string, string | number | null | bigint | Uint8Array>;

export function one<T extends Row>(sql: string, ...params: SQLInputValue[]) {
  return db.prepare(sql).get(...params) as T | undefined;
}

export function many<T extends Row>(sql: string, ...params: SQLInputValue[]) {
  return db.prepare(sql).all(...params) as T[];
}

export function run(sql: string, ...params: SQLInputValue[]) {
  return db.prepare(sql).run(...params);
}

export function id() {
  return randomUUID();
}

export function isSubscriptionActive(userId: string) {
  if (one<{ value: string }>("SELECT value FROM system_settings WHERE key='payment_gateway_enabled'")?.value !== "true") return true;
  return Boolean(one("SELECT id FROM subscriptions WHERE user_id = ? AND status = 'ACTIVE' AND ends_at > ? LIMIT 1", userId, new Date().toISOString()));
}
