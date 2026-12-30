import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { many, one, run, type Row } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { requireUser } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await requireUser();
  if (!user) return errorResponse(401, "UNAUTHORIZED", "Masuk untuk melihat program affiliate.");

  const affiliate = one<{ code: string; status: string; created_at: string }>(
    "SELECT code,status,created_at FROM affiliates WHERE user_id=?",
    user.id,
  );
  const commissionRate = Number(one<{ value: string }>("SELECT value FROM system_settings WHERE key='affiliate_commission_percent'")?.value ?? "10");
  const minimumPayout = Number(one<{ value: string }>("SELECT value FROM system_settings WHERE key='affiliate_minimum_payout'")?.value ?? "50000");
  const earned = one<{ amount: number }>("SELECT COALESCE(SUM(amount),0) AS amount FROM affiliate_commissions WHERE affiliate_id=?", user.id)?.amount ?? 0;
  const reserved = one<{ amount: number }>(
    "SELECT COALESCE(SUM(amount),0) AS amount FROM affiliate_payouts WHERE affiliate_id=? AND status IN ('PENDING','PAID')",
    user.id,
  )?.amount ?? 0;
  const commissions = affiliate?.status === "ACTIVE"
    ? one<{ count: number }>("SELECT COUNT(*) AS count FROM affiliate_commissions WHERE affiliate_id=?", user.id)?.count ?? 0
    : 0;
  const commissionHistory = affiliate?.status === "ACTIVE"
    ? many<Row & Record<string, string | number>>(
      `SELECT affiliate_commissions.transaction_reference,affiliate_commissions.amount,affiliate_commissions.rate,affiliate_commissions.created_at,
         transactions.amount AS order_amount
       FROM affiliate_commissions JOIN transactions ON transactions.reference=affiliate_commissions.transaction_reference
       WHERE affiliate_commissions.affiliate_id=? ORDER BY affiliate_commissions.created_at DESC LIMIT 50`,
      user.id,
    )
    : [];
  const payouts = affiliate?.status === "ACTIVE"
    ? many<Row & Record<string, string | number>>(
      "SELECT id,amount,bank_name,account_number,account_holder,status,created_at,reviewed_at FROM affiliate_payouts WHERE affiliate_id=? ORDER BY created_at DESC LIMIT 50",
      user.id,
    )
    : [];

  return NextResponse.json({
    affiliate: affiliate ?? null,
    commission_percent: commissionRate,
    minimum_payout: minimumPayout,
    balance: Math.max(0, earned - reserved),
    total_earned: earned,
    successful_payments: commissions,
    commission_history: commissionHistory,
    payouts,
    referral_url: affiliate?.status === "ACTIVE"
      ? `${process.env.APP_URL?.replace(/\/$/, "") || new URL(request.url).origin}/register?ref=${encodeURIComponent(affiliate.code)}`
      : null,
  });
}

export async function POST() {
  const user = await requireUser();
  if (!user) return errorResponse(401, "UNAUTHORIZED", "Masuk untuk mengajukan program affiliate.");
  const existing = one<{ status: string }>("SELECT status FROM affiliates WHERE user_id=?", user.id);
  if (existing?.status === "PENDING") return errorResponse(409, "APPLICATION_PENDING", "Pengajuan affiliate sedang menunggu persetujuan admin.");
  if (existing?.status === "ACTIVE") return errorResponse(409, "AFFILIATE_ACTIVE", "Akun affiliate sudah aktif.");

  const code = randomBytes(8).toString("hex").toUpperCase();
  if (existing) {
    run("UPDATE affiliates SET code=?,status='PENDING',created_at=datetime('now'),reviewed_at=NULL,reviewed_by=NULL WHERE user_id=?", code, user.id);
  } else {
    run("INSERT INTO affiliates(user_id,code,status) VALUES(?,?,'PENDING')", user.id, code);
  }
  return NextResponse.json({ ok: true, status: "PENDING" }, { status: 201 });
}
