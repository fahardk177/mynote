import { NextResponse } from "next/server";
import { many, type Row } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { requireAdmin } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await requireAdmin())) return errorResponse(403, "ADMIN_REQUIRED", "Akses admin diperlukan.");
  return NextResponse.json({
    payouts: many<Row & Record<string, string | number | null>>(
      `SELECT affiliate_payouts.id,affiliate_payouts.affiliate_id,affiliate_payouts.amount,affiliate_payouts.bank_name,
         affiliate_payouts.account_number,affiliate_payouts.account_holder,affiliate_payouts.status,affiliate_payouts.created_at,
         users.name,users.email
       FROM affiliate_payouts JOIN users ON users.id=affiliate_payouts.affiliate_id
       ORDER BY CASE affiliate_payouts.status WHEN 'PENDING' THEN 0 ELSE 1 END,affiliate_payouts.created_at DESC`,
    ),
  });
}
