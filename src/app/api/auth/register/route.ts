import { hash } from "bcryptjs";
import { z } from "zod";
import { NextResponse } from "next/server";
import { id, one, run } from "@/lib/db";
import { errorResponse, requestAddress, safeJson } from "@/lib/http";
import { createSessionToken, rateLimit, sessionCookieOptions } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const schema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.email().max(254),
  password: z.string().min(10).max(128),
  affiliate_code: z.string().trim().min(1).max(20).optional(),
});

export async function POST(request: Request) {
  if (!rateLimit(`register:${requestAddress(request)}`, 5, 60 * 60 * 1000)) return errorResponse(429, "RATE_LIMITED", "Coba lagi satu jam lagi.");
  const parsed = schema.safeParse(await safeJson(request));
  if (!parsed.success) return errorResponse(400, "VALIDATION_ERROR", "Nama, email, atau kata sandi tidak valid.", parsed.error.flatten());
  if (one("SELECT value FROM system_settings WHERE key='registration_enabled'")?.value === "false") return errorResponse(403, "REGISTRATION_DISABLED", "Pendaftaran sementara dinonaktifkan.");
  const email = parsed.data.email.toLowerCase();
  if (one("SELECT id FROM users WHERE email = ?", email)) return errorResponse(409, "EMAIL_EXISTS", "Email sudah terdaftar.");
  const affiliate = parsed.data.affiliate_code
    ? one<{ user_id: string }>("SELECT user_id FROM affiliates WHERE code=? AND status='ACTIVE'", parsed.data.affiliate_code.toUpperCase())
    : undefined;
  if (parsed.data.affiliate_code && !affiliate) return errorResponse(400, "INVALID_AFFILIATE_LINK", "Tautan affiliate tidak valid atau sudah tidak aktif.");
  const userId = id();
  try {
    run(
      "INSERT INTO users(id,email,name,password_hash,referred_by) VALUES(?,?,?,?,?)",
      userId,
      email,
      parsed.data.name,
      await hash(parsed.data.password, 12),
      affiliate?.user_id ?? null,
    );
  } catch (error) {
    if (error instanceof Error && error.message.includes("UNIQUE constraint failed: users.email")) return errorResponse(409, "EMAIL_EXISTS", "Email sudah terdaftar.");
    throw error;
  }
  const response = NextResponse.json({ user: { id: userId, email, name: parsed.data.name, role: "USER" } }, { status: 201 });
  response.cookies.set("mynote_session", createSessionToken(userId, "USER"), sessionCookieOptions());
  return response;
}
