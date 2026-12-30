import { NextResponse } from "next/server";
import { db, one, run } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { requireUser } from "@/lib/security";
import { isPaymentGatewayEnabled } from "@/lib/billing-mode";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return errorResponse(401, "UNAUTHORIZED", "Masuk untuk memasang tema.");
  const { id } = await params;
  const theme = one<{ amount: number }>("SELECT amount FROM themes WHERE id=? AND active=1", id);
  if (!theme) return errorResponse(404, "THEME_NOT_FOUND", "Tema tidak ditemukan.");
  if (theme.amount !== 0 && isPaymentGatewayEnabled()) return errorResponse(402, "PURCHASE_REQUIRED", "Tema berbayar harus dibeli terlebih dahulu.");
  db.exec("BEGIN IMMEDIATE");
  try {
    run("UPDATE user_themes SET is_active=0 WHERE user_id=?", user.id);
    run("INSERT INTO user_themes(user_id,theme_id,is_active) VALUES(?,?,1) ON CONFLICT(user_id,theme_id) DO UPDATE SET is_active=1", user.id, id);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return NextResponse.json({ ok: true });
}
