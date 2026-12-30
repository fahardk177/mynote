import { z } from "zod";
import { NextResponse } from "next/server";
import { many, type Row } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { requireAdmin } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const statusSchema = z.enum(["PENDING", "PAID", "EXPIRED", "FAILED"]);
type TransactionRow = Row & Record<string, string | number | null>;

export async function GET(request: Request) {
  if (!(await requireAdmin())) return errorResponse(403, "ADMIN_REQUIRED", "Akses admin diperlukan.");
  const status = new URL(request.url).searchParams.get("status");
  if (status && !statusSchema.safeParse(status).success) return errorResponse(400, "VALIDATION_ERROR", "Filter status tidak valid.");
  const transactions = status
    ? many<TransactionRow>("SELECT transactions.reference,transactions.merchant_ref,transactions.amount,transactions.status,transactions.payment_method,transactions.product_type,transactions.created_at,users.email FROM transactions JOIN users ON users.id=transactions.user_id WHERE transactions.status=? ORDER BY transactions.created_at DESC LIMIT 200", status)
    : many<TransactionRow>("SELECT transactions.reference,transactions.merchant_ref,transactions.amount,transactions.status,transactions.payment_method,transactions.product_type,transactions.created_at,users.email FROM transactions JOIN users ON users.id=transactions.user_id ORDER BY transactions.created_at DESC LIMIT 200");
  return NextResponse.json({ transactions });
}
