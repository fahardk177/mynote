import { NextResponse } from "next/server";
import { db, one, run } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { requireUser } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return errorResponse(401, "UNAUTHORIZED", "Masuk untuk mengaktifkan tema.");
  const { id } = await params;
  const theme = one<{ amount: number }>("SELECT themes.amount FROM themes JOIN user_themes ON user_themes.theme_id=themes.id AND user_themes.user_id=? WHERE themes.id=? AND themes.active=1", user.id, id);
  if (!theme) return errorResponse(404, "THEME_NOT_OWNED", "Tema aktif hanya dapat dipilih dari koleksimu.");
  db.exec("BEGIN IMMEDIATE");
  try {
    run("UPDATE user_themes SET is_active=0 WHERE user_id=?", user.id);
    run("UPDATE user_themes SET is_active=1 WHERE user_id=? AND theme_id=?", user.id, id);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return NextResponse.json({ ok: true, theme_id: id });
}
