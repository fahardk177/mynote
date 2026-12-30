import { hash } from "bcryptjs";
import { z } from "zod";
import { NextResponse } from "next/server";
import { db, run } from "@/lib/db";
import { errorResponse, safeJson } from "@/lib/http";
import { rateLimit, sha256 } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const schema = z.object({ token: z.string().min(20).max(256), password: z.string().min(10).max(128) });

export async function POST(request: Request) {
  if (!rateLimit(`reset-password:${request.headers.get("x-forwarded-for")?.split(",")[0] ?? "unknown"}`, 8, 60 * 60 * 1000)) return errorResponse(429, "RATE_LIMITED", "Terlalu banyak percobaan. Coba lagi nanti.");
  const parsed = schema.safeParse(await safeJson(request));
  if (!parsed.success) return errorResponse(400, "VALIDATION_ERROR", "Tautan reset atau kata sandi tidak valid.");
  const tokenHash = sha256(parsed.data.token);
  const passwordHash = await hash(parsed.data.password, 12);
  db.exec("BEGIN IMMEDIATE");
  try {
    const reset = db.prepare("SELECT user_id FROM password_resets WHERE token_hash=? AND used_at IS NULL AND expires_at>?").get(tokenHash, new Date().toISOString()) as { user_id: string } | undefined;
    if (!reset) {
      db.exec("ROLLBACK");
      return errorResponse(410, "RESET_TOKEN_EXPIRED", "Tautan reset tidak valid atau sudah kedaluwarsa.");
    }
    const updated = run("UPDATE password_resets SET used_at=? WHERE token_hash=? AND used_at IS NULL", new Date().toISOString(), tokenHash);
    if (Number(updated.changes) !== 1) {
      db.exec("ROLLBACK");
      return errorResponse(410, "RESET_TOKEN_EXPIRED", "Tautan reset sudah digunakan.");
    }
    run("UPDATE users SET password_hash=?,session_version=session_version+1 WHERE id=?", passwordHash, reset.user_id);
    run("UPDATE devices SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL", new Date().toISOString(), reset.user_id);
    run("UPDATE password_resets SET used_at=? WHERE user_id=? AND used_at IS NULL", new Date().toISOString(), reset.user_id);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  const response = NextResponse.json({ ok: true, message: "Kata sandi diperbarui. Masuk kembali di semua perangkat." });
  response.cookies.set("mynote_session", "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 0 });
  return response;
}
