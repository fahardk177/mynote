import { createHmac } from "node:crypto";
import { z } from "zod";
import { NextResponse } from "next/server";
import { settleTransaction } from "@/lib/billing";
import { one } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { safeEqual } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const callbackSchema = z.object({
  reference: z.string().min(1),
  merchant_ref: z.string().min(1),
  status: z.enum(["PAID", "EXPIRED", "FAILED", "UNPAID"]),
  total_amount: z.number().int().nonnegative().optional(),
  amount: z.number().int().nonnegative().optional(),
}).refine((value) => value.total_amount !== undefined || value.amount !== undefined);
type Transaction = { reference: string; merchant_ref: string; amount: number };

export async function POST(request: Request) {
  const rawBody = await request.text();
  const signature = request.headers.get("x-callback-signature");
  const event = request.headers.get("x-callback-event");
  const privateKey = process.env.TRIPAY_PRIVATE_KEY;
  if (!privateKey || !signature || !event) return errorResponse(401, "INVALID_CALLBACK", "Header callback tidak lengkap.");
  if (!safeEqual(createHmac("sha256", privateKey).update(rawBody).digest("hex"), signature.toLowerCase())) return errorResponse(401, "INVALID_SIGNATURE", "Signature callback tidak valid.");
  if (event !== "payment_status") return errorResponse(400, "UNSUPPORTED_EVENT", "Event callback tidak didukung.");
  let raw: unknown;
  try {
    raw = JSON.parse(rawBody);
  } catch {
    return errorResponse(400, "INVALID_JSON", "Payload callback harus berupa JSON.");
  }
  const parsed = callbackSchema.safeParse(raw);
  if (!parsed.success) return errorResponse(400, "VALIDATION_ERROR", "Payload callback tidak lengkap.");
  const callback = parsed.data;
  const transaction = one<Transaction>("SELECT reference,merchant_ref,amount FROM transactions WHERE reference=? AND merchant_ref=?", callback.reference, callback.merchant_ref);
  if (!transaction) return errorResponse(404, "TRANSACTION_NOT_FOUND", "Transaksi tidak ditemukan.");
  const callbackAmount = callback.total_amount ?? callback.amount;
  if (callbackAmount !== undefined && callbackAmount !== transaction.amount) return errorResponse(400, "AMOUNT_MISMATCH", "Jumlah callback tidak cocok dengan transaksi.");
  const nextStatus = callback.status === "UNPAID" ? "PENDING" : callback.status;
  const result = settleTransaction(transaction.reference, nextStatus, `${event}:${callback.status}`);
  return NextResponse.json({ ok: true, ...result });
}
