import { z } from "zod";
import { NextResponse } from "next/server";
import { one, run } from "@/lib/db";
import { errorResponse, requestAddress, safeJson } from "@/lib/http";
import { rateLimit, sha256 } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const schema = z.object({
  pairing_code: z.string().regex(/^[A-F0-9]{12}$/),
  device_name: z.string().trim().min(1).max(100).default("mynote Desktop"),
});

export async function POST(request: Request) {
  if (!rateLimit(`pair-init:${requestAddress(request)}`, 10, 60 * 60 * 1000)) return errorResponse(429, "RATE_LIMITED", "Terlalu banyak permintaan pairing.");
  const parsed = schema.safeParse(await safeJson(request) ?? {});
  if (!parsed.success) return errorResponse(400, "VALIDATION_ERROR", "Kode pairing atau nama perangkat tidak valid.");
  const codeHash = sha256(parsed.data.pairing_code);
  run("DELETE FROM pairings WHERE expires_at < ? OR (exchanged_at IS NOT NULL AND created_at < datetime('now','-1 day'))", new Date().toISOString());
  if (one("SELECT code_hash FROM pairings WHERE code_hash = ?", codeHash)) {
    return errorResponse(409, "PAIRING_CODE_IN_USE", "Kode pairing sudah terdaftar. Buat kode baru dari aplikasi desktop.");
  }
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
  run("INSERT INTO pairings(code_hash,device_name,expires_at) VALUES(?,?,?)", codeHash, parsed.data.device_name, expiresAt);
  return NextResponse.json({ expires_at: expiresAt, status: "PENDING" }, { status: 201 });
}
