import { NextResponse } from "next/server";
import { run } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { requireUser } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user) return errorResponse(401, "UNAUTHORIZED", "Masuk untuk mengelola perangkat.");
  const { id } = await params;
  const result = run("UPDATE devices SET revoked_at=? WHERE id=? AND user_id=? AND revoked_at IS NULL", new Date().toISOString(), id, user.id);
  if (Number(result.changes) !== 1) return errorResponse(404, "DEVICE_NOT_FOUND", "Perangkat tidak ditemukan atau sudah dicabut.");
  return NextResponse.json({ ok: true });
}
