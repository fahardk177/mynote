import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { db, one, run, type Row } from "@/lib/db";

const SESSION_COOKIE = "mynote_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

type Session = { userId: string; role: "USER" | "ADMIN"; sessionVersion: number; exp: number };
type UserRow = Row & { id: string; email: string; name: string; role: "USER" | "ADMIN"; status: string; session_version: number };

function sign(input: string) {
  const secret = process.env.SESSION_SECRET ?? (process.env.NODE_ENV === "production" ? "" : "local-development-secret-change-this");
  if (!secret) throw new Error("SESSION_SECRET must be set in production");
  return createHmac("sha256", secret).update(input).digest("base64url");
}

export function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function secureToken(bytes = 32) {
  return randomBytes(bytes).toString("base64url");
}

export function safeEqual(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function sessionCookieOptions() {
  return { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/", maxAge: SESSION_TTL_SECONDS };
}

export function createSessionToken(userId: string, role: Session["role"], sessionVersion = 0) {
  const payload = Buffer.from(JSON.stringify({ userId, role, sessionVersion, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

function decodeSession(token: string): Session | null {
  const [payload, signature] = token.split(".");
  if (!payload || !signature || !safeEqual(sign(payload), signature)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Session;
    return data.exp > Math.floor(Date.now() / 1000) ? data : null;
  } catch {
    return null;
  }
}

export async function currentUser() {
  const cookieJar = await cookies();
  const token = cookieJar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = decodeSession(token);
  if (!session) return null;
  const user = one<UserRow>("SELECT id,email,name,role,status,session_version FROM users WHERE id = ?", session.userId);
  if (!user || user.session_version !== session.sessionVersion) return null;
  return { id: user.id, email: user.email, name: user.name, role: user.role, status: user.status };
}

export async function requireUser() {
  const user = await currentUser();
  if (!user || user.status !== "ACTIVE") return null;
  return user;
}

export async function requireAdmin() {
  const user = await requireUser();
  return user?.role === "ADMIN" ? user : null;
}

export function deviceFromAuthorization(header: string | null) {
  if (!header?.startsWith("Bearer ")) return null;
  const hash = sha256(header.slice(7));
  const device = one<Row & { id: string; user_id: string; user_status: string }>(
    "SELECT devices.id, devices.user_id, users.status AS user_status FROM devices JOIN users ON users.id = devices.user_id WHERE devices.token_hash = ? AND devices.revoked_at IS NULL",
    hash,
  );
  if (device) run("UPDATE devices SET last_seen_at = ? WHERE id = ?", new Date().toISOString(), device.id);
  return device ?? null;
}

export function rateLimit(key: string, max: number, windowMs: number) {
  const now = Date.now();
  db.prepare("DELETE FROM rate_limits WHERE reset_at < ?").run(now);
  const bucket = db.prepare("SELECT count, reset_at FROM rate_limits WHERE key = ?").get(key) as { count: number; reset_at: number } | undefined;
  if (!bucket || now >= bucket.reset_at) {
    db.prepare("INSERT INTO rate_limits(key,count,reset_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=1,reset_at=excluded.reset_at").run(key, now + windowMs);
    return true;
  }
  if (bucket.count >= max) return false;
  db.prepare("UPDATE rate_limits SET count=count+1 WHERE key = ?").run(key);
  return true;
}

export function newPairCode() {
  return randomBytes(6).toString("hex").toUpperCase();
}
