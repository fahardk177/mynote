import { z } from "zod";
import { NextResponse } from "next/server";
import { one, run } from "@/lib/db";
import { errorResponse, safeJson } from "@/lib/http";
import { requireUser, sha256 } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const schema = z.object({ pairing_code: z.string().regex(/^[A-F0-9]{12}$/) });

export async function POST(request: Request) {
  const user = await requireUser();
  if (!user) return errorResponse(401, "UNAUTHORIZED", "Masuk untuk memasangkan perangkat.");
  const parsed = schema.safeParse(await safeJson(request));
  if (!parsed.success) return errorResponse(400, "VALIDATION_ERROR", "Kode pairing tidak valid.");
  const hash = sha256(parsed.data.pairing_code);
  const pairing = one<{ expires_at: string; claimed_at: string | null }>("SELECT expires_at,claimed_at FROM pairings WHERE code_hash = ?", hash);
  if (!pairing) return errorResponse(404, "PAIRING_NOT_FOUND", "Kode pairing tidak ditemukan atau sudah ditukar.");
  if (new Date(pairing.expires_at) <= new Date()) return errorResponse(410, "PAIRING_EXPIRED", "Kode pairing sudah kedaluwarsa.");
  if (pairing.claimed_at) return errorResponse(409, "PAIRING_CLAIMED", "Kode pairing sudah digunakan.");
  const claimedAt = new Date().toISOString();
  const result = run("UPDATE pairings SET user_id = ?, claimed_at = ? WHERE code_hash = ? AND claimed_at IS NULL AND expires_at > ?", user.id, claimedAt, hash, claimedAt);
  if (Number(result.changes) !== 1) return errorResponse(409, "PAIRING_CLAIMED", "Kode pairing sudah digunakan.");
  return NextResponse.json({ ok: true, device_name: one<{ device_name: string }>("SELECT device_name FROM pairings WHERE code_hash = ?", hash)?.device_name });
}
