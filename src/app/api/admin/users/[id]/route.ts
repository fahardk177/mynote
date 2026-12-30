import { z } from "zod";
import { NextResponse } from "next/server";
import { id as newId, one, run } from "@/lib/db";
import { errorResponse, safeJson } from "@/lib/http";
import { requireAdmin } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const statusSchema = z.object({ status: z.enum(["ACTIVE", "SUSPENDED"]) });
const subscriptionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("grant"), months: z.number().int().min(1).max(36), plan_id: z.string().nullable().optional() }),
  z.object({ action: z.literal("revoke") }),
]);

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin();
  if (!admin) return errorResponse(403, "ADMIN_REQUIRED", "Akses admin diperlukan.");
  const { id } = await params;
  const parsed = statusSchema.safeParse(await safeJson(request));
  if (!parsed.success) return errorResponse(400, "VALIDATION_ERROR", "Status akun tidak valid.");
  const user = one<{ id: string }>("SELECT id FROM users WHERE id=?", id);
  if (!user) return errorResponse(404, "USER_NOT_FOUND", "Pengguna tidak ditemukan.");
  run("UPDATE users SET status=? WHERE id=?", parsed.data.status, id);
  run("INSERT INTO audit_logs(id,actor_id,target_user_id,action,details) VALUES(?,?,?,?,?)", newId(), admin.id, id, "USER_STATUS_CHANGED", JSON.stringify({ status: parsed.data.status }));
  return NextResponse.json({ ok: true, status: parsed.data.status });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin();
  if (!admin) return errorResponse(403, "ADMIN_REQUIRED", "Akses admin diperlukan.");
  const { id } = await params;
  const parsed = subscriptionSchema.safeParse(await safeJson(request));
  if (!parsed.success) return errorResponse(400, "VALIDATION_ERROR", "Perubahan langganan tidak valid.");
  if (!one("SELECT id FROM users WHERE id=?", id)) return errorResponse(404, "USER_NOT_FOUND", "Pengguna tidak ditemukan.");
  if (parsed.data.action === "revoke") {
    run("UPDATE subscriptions SET status='REVOKED',updated_at=? WHERE user_id=? AND status='ACTIVE'", new Date().toISOString(), id);
  } else {
    if (parsed.data.plan_id && !one("SELECT id FROM plans WHERE id=?", parsed.data.plan_id)) return errorResponse(404, "PLAN_NOT_FOUND", "Paket langganan tidak ditemukan.");
    const now = new Date();
    const currentEnd = one<{ ends_at: string }>("SELECT ends_at FROM subscriptions WHERE user_id=? AND status='ACTIVE' AND ends_at>? ORDER BY ends_at DESC LIMIT 1", id, now.toISOString())?.ends_at;
    const startsAt = currentEnd ? new Date(currentEnd) : now;
    const endsAt = new Date(startsAt);
    endsAt.setUTCMonth(endsAt.getUTCMonth() + parsed.data.months);
    run("INSERT INTO subscriptions(id,user_id,plan_id,status,starts_at,ends_at) VALUES(?,?,?,'ACTIVE',?,?)", newId(), id, parsed.data.plan_id ?? null, startsAt.toISOString(), endsAt.toISOString());
  }
  run("INSERT INTO audit_logs(id,actor_id,target_user_id,action,details) VALUES(?,?,?,?,?)", newId(), admin.id, id, `SUBSCRIPTION_${parsed.data.action.toUpperCase()}`, JSON.stringify(parsed.data));
  return NextResponse.json({ ok: true });
}
