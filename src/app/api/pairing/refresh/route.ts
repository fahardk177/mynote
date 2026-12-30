import { z } from "zod";
import { NextResponse } from "next/server";
import { one, run } from "@/lib/db";
import { errorResponse, safeJson } from "@/lib/http";
import { secureToken, sha256 } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const schema = z.object({ refresh_token: z.string().min(20).max(256) });

export async function POST(request: Request) {
  const parsed = schema.safeParse(await safeJson(request));
  if (!parsed.success) return errorResponse(400, "VALIDATION_ERROR", "Refresh token tidak valid.");
  const device = one<{ id: string; user_id: string; user_status: string }>("SELECT devices.id,devices.user_id,users.status AS user_status FROM devices JOIN users ON users.id=devices.user_id WHERE refresh_hash=? AND revoked_at IS NULL", sha256(parsed.data.refresh_token));
  if (!device || device.user_status !== "ACTIVE") return errorResponse(401, "INVALID_REFRESH_TOKEN", "Perangkat tidak dapat diperbarui. Pairing ulang diperlukan.");
  const deviceToken = secureToken();
  const refreshToken = secureToken();
  run("UPDATE devices SET token_hash=?,refresh_hash=?,last_seen_at=? WHERE id=?", sha256(deviceToken), sha256(refreshToken), new Date().toISOString(), device.id);
  return NextResponse.json({ device_id: device.id, device_token: deviceToken, refresh_token: refreshToken, token_type: "Bearer" });
}
