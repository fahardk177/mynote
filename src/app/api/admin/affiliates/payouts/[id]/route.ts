import { z } from "zod";
import { NextResponse } from "next/server";
import { db, id as newId, one, run } from "@/lib/db";
import { errorResponse, safeJson } from "@/lib/http";
import { requireAdmin } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const schema = z.object({ status: z.enum(["PAID", "REJECTED"]) });

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin();
  if (!admin) return errorResponse(403, "ADMIN_REQUIRED", "Akses admin diperlukan.");
  const { id } = await params;
  const parsed = schema.safeParse(await safeJson(request));
  if (!parsed.success) return errorResponse(400, "VALIDATION_ERROR", "Status pencairan tidak valid.");
  const payout = one<{ affiliate_id: string; status: string; amount: number }>(
    "SELECT affiliate_id,status,amount FROM affiliate_payouts WHERE id=?",
    id,
  );
  if (!payout) return errorResponse(404, "PAYOUT_NOT_FOUND", "Permintaan pencairan tidak ditemukan.");
  db.exec("BEGIN IMMEDIATE");
  try {
    const updated = run("UPDATE affiliate_payouts SET status=?,reviewed_at=?,reviewed_by=? WHERE id=? AND status='PENDING'", parsed.data.status, new Date().toISOString(), admin.id, id);
    if (Number(updated.changes) !== 1) {
      db.exec("ROLLBACK");
      return errorResponse(409, "PAYOUT_ALREADY_REVIEWED", "Permintaan pencairan sudah diproses.");
    }
    run("INSERT INTO audit_logs(id,actor_id,target_user_id,action,details) VALUES(?,?,?,?,?)", newId(), admin.id, payout.affiliate_id, `AFFILIATE_PAYOUT_${parsed.data.status}`, JSON.stringify({ payout_id: id, amount: payout.amount }));
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return NextResponse.json({ ok: true, status: parsed.data.status });
}
