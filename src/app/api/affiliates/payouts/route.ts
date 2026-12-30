import { z } from "zod";
import { NextResponse } from "next/server";
import { db, id, many, one, run, type Row } from "@/lib/db";
import { errorResponse, safeJson } from "@/lib/http";
import { requireUser } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const schema = z.object({
  amount: z.number().int().positive().max(100_000_000),
  bank_name: z.string().trim().min(2).max(80),
  account_number: z.string().trim().min(5).max(40).regex(/^[A-Za-z0-9 -]+$/),
  account_holder: z.string().trim().min(2).max(100),
});

export async function GET() {
  const user = await requireUser();
  if (!user) return errorResponse(401, "UNAUTHORIZED", "Masuk untuk melihat permintaan pencairan.");
  return NextResponse.json({
    payouts: many<Row & Record<string, string | number>>(
      "SELECT id,amount,bank_name,account_number,account_holder,status,created_at,reviewed_at FROM affiliate_payouts WHERE affiliate_id=? ORDER BY created_at DESC LIMIT 50",
      user.id,
    ),
  });
}

export async function POST(request: Request) {
  const user = await requireUser();
  if (!user) return errorResponse(401, "UNAUTHORIZED", "Masuk untuk mengajukan pencairan.");
  const affiliate = one<{ status: string }>("SELECT status FROM affiliates WHERE user_id=?", user.id);
  if (affiliate?.status !== "ACTIVE") return errorResponse(403, "AFFILIATE_NOT_ACTIVE", "Akun affiliate belum aktif.");
  const parsed = schema.safeParse(await safeJson(request));
  if (!parsed.success) return errorResponse(400, "VALIDATION_ERROR", "Data pencairan tidak valid.", parsed.error.flatten());
  const minimum = Number(one<{ value: string }>("SELECT value FROM system_settings WHERE key='affiliate_minimum_payout'")?.value ?? "50000");

  db.exec("BEGIN IMMEDIATE");
  try {
    const earned = one<{ amount: number }>("SELECT COALESCE(SUM(amount),0) AS amount FROM affiliate_commissions WHERE affiliate_id=?", user.id)?.amount ?? 0;
    const reserved = one<{ amount: number }>(
      "SELECT COALESCE(SUM(amount),0) AS amount FROM affiliate_payouts WHERE affiliate_id=? AND status IN ('PENDING','PAID')",
      user.id,
    )?.amount ?? 0;
    const balance = Math.max(0, earned - reserved);
    if (parsed.data.amount < minimum) {
      db.exec("ROLLBACK");
      return errorResponse(400, "BELOW_MINIMUM_PAYOUT", `Pencairan minimum ${minimum} rupiah.`);
    }
    if (parsed.data.amount > balance) {
      db.exec("ROLLBACK");
      return errorResponse(400, "INSUFFICIENT_AFFILIATE_BALANCE", "Saldo tersedia tidak mencukupi.");
    }
    const payoutId = id();
    run(
      "INSERT INTO affiliate_payouts(id,affiliate_id,amount,bank_name,account_number,account_holder) VALUES(?,?,?,?,?,?)",
      payoutId,
      user.id,
      parsed.data.amount,
      parsed.data.bank_name,
      parsed.data.account_number.replace(/\s+/g, ""),
      parsed.data.account_holder,
    );
    db.exec("COMMIT");
    return NextResponse.json({ id: payoutId, status: "PENDING" }, { status: 201 });
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
