import { z } from "zod";
import { NextResponse } from "next/server";
import { settleTransaction } from "@/lib/billing";
import { one } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { rateLimit, requireAdmin } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const responseSchema = z.object({
  success: z.boolean(),
  data: z.object({ reference: z.string(), merchant_ref: z.string(), status: z.enum(["PAID", "UNPAID", "EXPIRED", "FAILED"]), amount: z.number().int().optional(), total_amount: z.number().int().optional() }),
});

export async function POST(request: Request, { params }: { params: Promise<{ reference: string }> }) {
  const admin = await requireAdmin();
  if (!admin) return errorResponse(403, "ADMIN_REQUIRED", "Akses admin diperlukan.");
  if (!rateLimit(`tripay-recheck:${admin.id}`, 20, 60 * 60 * 1000)) return errorResponse(429, "RATE_LIMITED", "Terlalu banyak permintaan pengecekan ulang.");
  const { reference } = await params;
  const transaction = one<{ reference: string; merchant_ref: string; amount: number; status: string }>("SELECT reference,merchant_ref,amount,status FROM transactions WHERE reference=?", reference);
  if (!transaction) return errorResponse(404, "TRANSACTION_NOT_FOUND", "Transaksi tidak ditemukan.");
  if (transaction.status !== "PENDING") return NextResponse.json({ status: transaction.status, unchanged: true });
  const apiKey = process.env.TRIPAY_API_KEY;
  if (!apiKey) return errorResponse(503, "PAYMENT_NOT_CONFIGURED", "TRIPAY_API_KEY belum dikonfigurasi.");
  const baseUrl = process.env.TRIPAY_MODE === "production" ? "https://tripay.co.id/api" : "https://tripay.co.id/api-sandbox";
  let responseData: unknown;
  try {
    const response = await fetch(`${baseUrl}/transaction/detail?reference=${encodeURIComponent(reference)}`, {
      headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    responseData = await response.json();
    if (!response.ok) return errorResponse(502, "PAYMENT_GATEWAY_ERROR", "TriPay gagal mengembalikan status transaksi.");
  } catch {
    return errorResponse(502, "PAYMENT_GATEWAY_UNAVAILABLE", "Tidak dapat menghubungi TriPay.");
  }
  const parsed = responseSchema.safeParse(responseData);
  if (!parsed.success || !parsed.data.success) return errorResponse(502, "PAYMENT_GATEWAY_ERROR", "Respons status transaksi TriPay tidak valid.");
  const result = parsed.data.data;
  if (result.reference !== transaction.reference || result.merchant_ref !== transaction.merchant_ref || (result.total_amount ?? result.amount) !== transaction.amount) {
    return errorResponse(502, "PAYMENT_DATA_MISMATCH", "Data transaksi dari TriPay tidak cocok.");
  }
  const nextStatus = result.status === "UNPAID" ? "PENDING" : result.status;
  return NextResponse.json(settleTransaction(reference, nextStatus, `admin-recheck:${admin.id}:${result.status}`));
}
