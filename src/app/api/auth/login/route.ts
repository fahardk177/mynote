import { compare } from "bcryptjs";
import { z } from "zod";
import { NextResponse } from "next/server";
import { one, type Row } from "@/lib/db";
import { errorResponse, requestAddress, safeJson } from "@/lib/http";
import { createSessionToken, rateLimit, sessionCookieOptions } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const schema = z.object({ email: z.email().max(254), password: z.string().min(1).max(128) });
type LoginRow = Row & { id: string; email: string; name: string; password_hash: string; role: "USER" | "ADMIN"; status: string; session_version: number };

export async function POST(request: Request) {
  if (!rateLimit(`login:${requestAddress(request)}`, 8, 15 * 60 * 1000)) return errorResponse(429, "RATE_LIMITED", "Terlalu banyak percobaan masuk. Coba lagi nanti.");
  const parsed = schema.safeParse(await safeJson(request));
  if (!parsed.success) return errorResponse(400, "VALIDATION_ERROR", "Email atau kata sandi tidak valid.");
  const user = one<LoginRow>("SELECT id,email,name,password_hash,role,status,session_version FROM users WHERE email = ?", parsed.data.email.toLowerCase());
  if (!user || !(await compare(parsed.data.password, user.password_hash))) return errorResponse(401, "INVALID_CREDENTIALS", "Email atau kata sandi salah.");
  if (user.status !== "ACTIVE") return errorResponse(403, "ACCOUNT_SUSPENDED", "Akun ini sedang dinonaktifkan.");
  const response = NextResponse.json({ user: { id: user.id, email: user.email, name: user.name, role: user.role } });
  response.cookies.set("mynote_session", createSessionToken(user.id, user.role, user.session_version), sessionCookieOptions());
  return response;
}
