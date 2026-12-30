import { z } from "zod";
import { NextResponse } from "next/server";
import { db, id, one, run } from "@/lib/db";
import { errorResponse, requestAddress, safeJson } from "@/lib/http";
import { rateLimit, secureToken, sha256 } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const schema = z.object({ pairing_code: z.string().regex(/^[A-F0-9]{12}$/) });

export async function POST(request: Request) {
  if (!rateLimit(`pair-exchange:${requestAddress(request)}`, 20, 60 * 1000)) return errorResponse(429, "RATE_LIMITED", "Coba lagi sebentar lagi.");
  const parsed = schema.safeParse(await safeJson(request));
  if (!parsed.success) return errorResponse(400, "VALIDATION_ERROR", "Kode pairing tidak valid.");
  const codeHash = sha256(parsed.data.pairing_code);
  const pairing = one<{ user_id: string | null; device_name: string; expires_at: string; claimed_at: string | null; exchanged_at: string | null }>("SELECT user_id,device_name,expires_at,claimed_at,exchanged_at FROM pairings WHERE code_hash = ?", codeHash);
  if (!pairing) return errorResponse(404, "PAIRING_NOT_FOUND", "Kode pairing tidak ditemukan.");
  if (new Date(pairing.expires_at) <= new Date()) return errorResponse(410, "PAIRING_EXPIRED", "Kode pairing sudah kedaluwarsa.");
  if (!pairing.claimed_at || !pairing.user_id) return errorResponse(409, "PAIRING_NOT_CLAIMED", "Menunggu persetujuan dari dashboard.");
  if (pairing.exchanged_at) return errorResponse(409, "PAIRING_EXCHANGED", "Kode pairing sudah ditukar.");
  const deviceToken = secureToken();
  const refreshToken = secureToken();
  const deviceId = id();
  const now = new Date().toISOString();
  db.exec("BEGIN IMMEDIATE");
  try {
    const updated = run("UPDATE pairings SET exchanged_at = ? WHERE code_hash = ? AND exchanged_at IS NULL AND expires_at > ?", now, codeHash, now);
    if (Number(updated.changes) !== 1) {
      db.exec("ROLLBACK");
      return errorResponse(409, "PAIRING_EXCHANGED", "Kode pairing sudah ditukar.");
    }
    run("INSERT INTO devices(id,user_id,name,token_hash,refresh_hash) VALUES(?,?,?,?,?)", deviceId, pairing.user_id, pairing.device_name, sha256(deviceToken), sha256(refreshToken));
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return NextResponse.json({ device_id: deviceId, device_token: deviceToken, refresh_token: refreshToken, token_type: "Bearer", expires_in: null });
}
