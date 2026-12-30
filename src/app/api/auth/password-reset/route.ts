import { z } from "zod";
import { NextResponse } from "next/server";
import { one, run } from "@/lib/db";
import { errorResponse, requestAddress, safeJson } from "@/lib/http";
import { rateLimit, secureToken, sha256 } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const schema = z.object({ email: z.email().max(254) });

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!);
}

export async function POST(request: Request) {
  if (!rateLimit(`password-reset:${requestAddress(request)}`, 5, 60 * 60 * 1000)) return errorResponse(429, "RATE_LIMITED", "Terlalu banyak permintaan. Coba lagi satu jam lagi.");
  const parsed = schema.safeParse(await safeJson(request));
  if (!parsed.success) return errorResponse(400, "VALIDATION_ERROR", "Email tidak valid.");
  const appUrl = process.env.APP_URL?.replace(/\/$/, "") || "http://localhost:3000";
  const emailToken = process.env.RESEND_API_KEY;
  const from = process.env.PASSWORD_RESET_FROM;
  if (process.env.NODE_ENV === "production" && (!emailToken || !from)) return errorResponse(503, "EMAIL_NOT_CONFIGURED", "Layanan email reset password belum dikonfigurasi.");
  const user = one<{ id: string; name: string }>("SELECT id,name FROM users WHERE email=?", parsed.data.email.toLowerCase());
  if (!user) return NextResponse.json({ ok: true, message: "Jika email terdaftar, tautan reset akan dikirim." });
  const token = secureToken();
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  run("UPDATE password_resets SET used_at=? WHERE user_id=? AND used_at IS NULL", new Date().toISOString(), user.id);
  run("INSERT INTO password_resets(token_hash,user_id,expires_at) VALUES(?,?,?)", sha256(token), user.id, expiresAt);
  const resetUrl = `${appUrl}/reset-password?token=${encodeURIComponent(token)}`;
  if (emailToken && from) {
    let response: Response;
    try {
      response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${emailToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from,
          to: [parsed.data.email],
          subject: "Reset kata sandi mynote",
          html: `<p>Hai ${escapeHtml(user.name)},</p><p>Gunakan tautan berikut untuk membuat kata sandi baru. Tautan berlaku 30 menit.</p><p><a href="${resetUrl}">Reset kata sandi</a></p><p>Abaikan email ini jika kamu tidak meminta reset.</p>`,
        }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      return errorResponse(502, "EMAIL_DELIVERY_FAILED", "Email reset tidak dapat dikirim. Coba lagi.");
    }
    if (!response.ok) return errorResponse(502, "EMAIL_DELIVERY_FAILED", "Email reset tidak dapat dikirim. Coba lagi.");
    return NextResponse.json({ ok: true, message: "Jika email terdaftar, tautan reset akan dikirim." });
  }
  return NextResponse.json({ ok: true, message: "Tautan reset lokal siap digunakan.", reset_url: resetUrl });
}
