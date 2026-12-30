import { z } from "zod";
import { NextResponse } from "next/server";
import { id, many, one, run, type Row } from "@/lib/db";
import { errorResponse, safeJson } from "@/lib/http";
import { requireAdmin } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reviewSchema = z.object({ user_id: z.string().min(1), status: z.enum(["ACTIVE", "REJECTED"]) });

export async function GET() {
  if (!(await requireAdmin())) return errorResponse(403, "ADMIN_REQUIRED", "Akses admin diperlukan.");
  return NextResponse.json({
    affiliates: many<Row & Record<string, string | number | null>>(
      `SELECT affiliates.user_id,affiliates.code,affiliates.status,affiliates.created_at,affiliates.reviewed_at,
         users.name,users.email,
         COALESCE((SELECT SUM(amount) FROM affiliate_commissions WHERE affiliate_id=affiliates.user_id),0) AS total_earned,
         COALESCE((SELECT COUNT(*) FROM affiliate_commissions WHERE affiliate_id=affiliates.user_id),0) AS paid_referrals
       FROM affiliates JOIN users ON users.id=affiliates.user_id
       ORDER BY CASE affiliates.status WHEN 'PENDING' THEN 0 WHEN 'ACTIVE' THEN 1 ELSE 2 END,affiliates.created_at DESC`,
    ),
  });
}

export async function PATCH(request: Request) {
  const admin = await requireAdmin();
  if (!admin) return errorResponse(403, "ADMIN_REQUIRED", "Akses admin diperlukan.");
  const parsed = reviewSchema.safeParse(await safeJson(request));
  if (!parsed.success) return errorResponse(400, "VALIDATION_ERROR", "Status affiliate tidak valid.");
  const affiliate = one<{ status: string }>("SELECT status FROM affiliates WHERE user_id=?", parsed.data.user_id);
  if (!affiliate) return errorResponse(404, "AFFILIATE_NOT_FOUND", "Pengajuan affiliate tidak ditemukan.");
  if (affiliate.status !== "PENDING") return errorResponse(409, "APPLICATION_ALREADY_REVIEWED", "Pengajuan ini sudah ditinjau.");
  run("UPDATE affiliates SET status=?,reviewed_at=?,reviewed_by=? WHERE user_id=? AND status='PENDING'", parsed.data.status, new Date().toISOString(), admin.id, parsed.data.user_id);
  run("INSERT INTO audit_logs(id,actor_id,target_user_id,action,details) VALUES(?,?,?,?,?)", id(), admin.id, parsed.data.user_id, "AFFILIATE_APPLICATION_REVIEWED", JSON.stringify({ status: parsed.data.status }));
  return NextResponse.json({ ok: true, status: parsed.data.status });
}
