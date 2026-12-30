import { z } from "zod";
import { NextResponse } from "next/server";
import { one, run } from "@/lib/db";
import { errorResponse, safeJson } from "@/lib/http";
import { requireAdmin } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const schema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  amount: z.number().int().min(0).max(100_000_000).optional(),
  max_files: z.number().int().min(0).max(1_000_000).optional(),
  max_file_size_mb: z.number().int().min(1).max(10_240).optional(),
  sort_order: z.number().int().min(0).max(1000).optional(),
  status: z.enum(["ACTIVE", "DRAFT"]).optional(),
}).refine((value) => Object.keys(value).length > 0);

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requireAdmin())) return errorResponse(403, "ADMIN_REQUIRED", "Akses admin diperlukan.");
  const { id } = await params;
  const parsed = schema.safeParse(await safeJson(request));
  if (!parsed.success) return errorResponse(400, "VALIDATION_ERROR", "Perubahan paket tidak valid.", parsed.error.flatten());
  const plan = one<{ id: string; is_free: number }>("SELECT id,is_free FROM plans WHERE id=? AND archived=0", id);
  if (!plan) return errorResponse(404, "PLAN_NOT_FOUND", "Paket tidak ditemukan.");
  const fields = parsed.data;
  if (Number(plan.is_free) === 1 && (fields.amount !== undefined && fields.amount !== 0 || fields.status === "DRAFT")) {
    return errorResponse(409, "FREE_PLAN_PROTECTED", "Paket Free harus tetap gratis dan aktif.");
  }
  if (Number(plan.is_free) !== 1 && fields.amount === 0 && one("SELECT id FROM plans WHERE is_free=1")) {
    return errorResponse(409, "FREE_PLAN_EXISTS", "Paket Free sudah tersedia. Ubah paket Free yang ada.");
  }
  const updates: [string, string | number | boolean][] = [];
  if (fields.name !== undefined) updates.push(["name", fields.name]);
  if (fields.amount !== undefined) {
    updates.push(["amount", fields.amount]);
    updates.push(["is_free", fields.amount === 0]);
  }
  if (fields.max_files !== undefined) updates.push(["max_files", fields.max_files]);
  if (fields.max_file_size_mb !== undefined) updates.push(["max_file_size_mb", fields.max_file_size_mb]);
  if (fields.sort_order !== undefined) updates.push(["sort_order", fields.sort_order]);
  if (fields.status !== undefined) updates.push(["active", fields.status === "ACTIVE"]);
  run(`UPDATE plans SET ${updates.map(([column]) => `${column}=?`).join(",")} WHERE id=?`, ...updates.map(([, value]) => typeof value === "boolean" ? Number(value) : value), id);
  return NextResponse.json({ ok: true });
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requireAdmin())) return errorResponse(403, "ADMIN_REQUIRED", "Akses admin diperlukan.");
  const { id } = await params;
  if (one("SELECT id FROM plans WHERE id=? AND (is_free=1 OR archived=1)", id)) return errorResponse(409, "FREE_PLAN_PROTECTED", "Paket Free atau arsip tidak dapat dinonaktifkan.");
  const result = run("UPDATE plans SET active=0 WHERE id=?", id);
  if (Number(result.changes) !== 1) return errorResponse(404, "PLAN_NOT_FOUND", "Paket tidak ditemukan.");
  return NextResponse.json({ ok: true });
}
