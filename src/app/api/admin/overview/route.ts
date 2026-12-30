import { NextResponse } from "next/server";
import { one, many, type Row } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { requireAdmin } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type CountRow = { count: number };

export async function GET() {
  const admin = await requireAdmin();
  if (!admin) return errorResponse(403, "ADMIN_REQUIRED", "Akses admin diperlukan.");
  const now = new Date().toISOString();
  const users = one<CountRow>("SELECT COUNT(*) AS count FROM users")?.count ?? 0;
  const activeSubscriptions = one<CountRow>("SELECT COUNT(DISTINCT user_id) AS count FROM subscriptions WHERE status='ACTIVE' AND ends_at>?", now)?.count ?? 0;
  const revenue = one<{ amount: number }>("SELECT COALESCE(SUM(amount),0) AS amount FROM transactions WHERE status='PAID'")?.amount ?? 0;
  const pendingTransactions = one<CountRow>("SELECT COUNT(*) AS count FROM transactions WHERE status='PENDING'")?.count ?? 0;
  const transactions = many<Row & Record<string, string | number | null>>(
    `SELECT transactions.reference,transactions.merchant_ref,transactions.amount,transactions.status,transactions.payment_method,transactions.created_at,users.email
     FROM transactions JOIN users ON users.id=transactions.user_id ORDER BY transactions.created_at DESC LIMIT 10`,
  );
  return NextResponse.json({ users, active_subscriptions: activeSubscriptions, revenue, pending_transactions: pendingTransactions, transactions });
}
