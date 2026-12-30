import { NextResponse } from "next/server";
import { one, type Row } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { requireUser } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type TransactionRow = Row & { reference: string; merchant_ref: string; user_id: string; amount: number; status: string; payment_method: string; created_at: string; updated_at: string };

export async function GET(_request: Request, { params }: { params: Promise<{ reference: string }> }) {
  const user = await requireUser();
  if (!user) return errorResponse(401, "UNAUTHORIZED", "Masuk untuk melihat status transaksi.");
  const { reference } = await params;
  const transaction = one<TransactionRow>("SELECT reference,merchant_ref,user_id,amount,status,payment_method,created_at,updated_at FROM transactions WHERE reference=?", reference);
  if (!transaction) return errorResponse(404, "TRANSACTION_NOT_FOUND", "Transaksi tidak ditemukan.");
  const { user_id: ownerId, ...safeTransaction } = transaction;
  if (ownerId !== user.id && user.role !== "ADMIN") return errorResponse(404, "TRANSACTION_NOT_FOUND", "Transaksi tidak ditemukan.");
  return NextResponse.json({ transaction: safeTransaction });
}
