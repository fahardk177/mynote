import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import bcrypt from "bcryptjs";

const databasePath = path.resolve(process.env.DATABASE_PATH ?? "./data/mynote.sqlite");
mkdirSync(path.dirname(databasePath), { recursive: true });
const database = new DatabaseSync(databasePath);
database.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;");
database.exec("CREATE TABLE IF NOT EXISTS schema_migrations(name TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))");
for (const migration of readdirSync(path.resolve("db/migrations")).filter((file) => file.endsWith(".sql")).sort()) {
  database.exec("BEGIN IMMEDIATE");
  try {
    if (database.prepare("SELECT name FROM schema_migrations WHERE name=?").get(migration)) {
      database.exec("COMMIT");
      continue;
    }
    database.exec(readFileSync(path.resolve("db/migrations", migration), "utf8"));
    database.prepare("INSERT INTO schema_migrations(name) VALUES(?)").run(migration);
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

const adminEmail = process.env.SEED_ADMIN_EMAIL ?? "admin@mynote.local";
const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? "Admin123!ChangeMe";
const demoEmail = process.env.SEED_DEMO_EMAIL ?? "demo@mynote.local";
const demoPassword = process.env.SEED_DEMO_PASSWORD ?? "Demo123!ChangeMe";
if (process.env.NODE_ENV === "production" && (adminPassword === "Admin123!ChangeMe" || demoPassword === "Demo123!ChangeMe")) {
  throw new Error("Set unique SEED_ADMIN_PASSWORD and SEED_DEMO_PASSWORD values before production seeding.");
}

const insertUser = database.prepare("INSERT OR IGNORE INTO users(id,email,name,password_hash,role) VALUES(?,?,?,?,?)");
insertUser.run("seed-admin", adminEmail.toLowerCase(), "mynote Admin", await bcrypt.hash(adminPassword, 12), "ADMIN");
insertUser.run("seed-demo", demoEmail.toLowerCase(), "Demo User", await bcrypt.hash(demoPassword, 12), "USER");

const plans = [
  ["pro-3-months", "Pro Bulanan", 1, 13000, 1],
];
const insertPlan = database.prepare("INSERT OR IGNORE INTO plans(id,name,months,amount,sort_order) VALUES(?,?,?,?,?)");
for (const plan of plans) insertPlan.run(...plan);

const themes = [
  ["quiet-mist", "Quiet Mist", "Biru kabut yang tenang untuk fokus lebih lama.", 0, "#e5f6fd", "#f2fbff", "#39d987"],
  ["paper-garden", "Paper Garden", "Kertas hangat dengan sentuhan hijau lembut.", 0, "#edf5e6", "#f7fbf2", "#79b96f"],
  ["midnight-ink", "Midnight Ink", "Kontras dalam untuk catatan larut malam.", 19000, "#202334", "#171927", "#4b5078"],
  ["soft-terracotta", "Soft Terracotta", "Nuansa tanah hangat, tanpa kehilangan ketenangan.", 19000, "#fbefe6", "#fff8f1", "#c97b62"],
];
const insertTheme = database.prepare("INSERT OR IGNORE INTO themes(id,name,description,amount,preview_bg,preview_side,preview_accent) VALUES(?,?,?,?,?,?,?)");
for (const theme of themes) insertTheme.run(...theme);

database.prepare("INSERT OR IGNORE INTO user_themes(user_id,theme_id) VALUES('seed-demo',?)").run("quiet-mist");
database.prepare("INSERT OR IGNORE INTO user_themes(user_id,theme_id) VALUES('seed-demo',?)").run("paper-garden");
database.prepare("UPDATE user_themes SET is_active=0 WHERE user_id='seed-demo'").run();
database.prepare("UPDATE user_themes SET is_active=1 WHERE user_id='seed-demo' AND theme_id='quiet-mist'").run();
const start = new Date();
const end = new Date(start);
end.setUTCMonth(end.getUTCMonth() + 1);
database.prepare(
  "INSERT OR IGNORE INTO subscriptions(id,user_id,plan_id,status,starts_at,ends_at) VALUES('seed-demo-pro','seed-demo','pro-3-months','ACTIVE',?,?)",
).run(start.toISOString(), end.toISOString());
const demoChecklist = [{ id: "welcome-sync", text: "Buka catatan ini dari dashboard web", checked: false, position: 0 }];
database.prepare(
  "INSERT OR IGNORE INTO notes(id,user_id,group_name,pinned,deleted_at,updated_at,version,checklist,payload) VALUES(?,?,?,?,?,?,?,?,?)",
).run(
  "seed-demo-note",
  "seed-demo",
  "Pribadi",
  1,
  null,
  start.toISOString(),
  1,
  JSON.stringify(demoChecklist),
  JSON.stringify({
    format: "mynote-note-v1",
    title: "Selamat datang di editor web",
    body: "Catatan standar dapat dibuka dan diedit tanpa passphrase tambahan. Isi dan checklist dienkripsi saat disimpan di server.",
    checklist: demoChecklist,
  }),
);
database.close();

console.log(`Seed ready. Admin: ${adminEmail}; demo user: ${demoEmail}.`);
if (process.env.NODE_ENV !== "production") console.log("Local defaults: Admin123!ChangeMe / Demo123!ChangeMe");
