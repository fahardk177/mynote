import { z } from "zod";
import { NextResponse } from "next/server";
import { one, run } from "@/lib/db";
import { errorResponse, safeJson } from "@/lib/http";
import { requireAdmin } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const schema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  extra_files: z.number().int().min(0).max(1_000_000).optional(),
  extra_storage_mb: z.number().int().min(0).max(10_000_000).optional(),
  max_file_size_mb: z.number().int().min(1).max(10_240).optional(),
  price_idr: z.number().int().min(1).max(100_000_000).optional(),
  billing_type: z.enum(["MONTHLY", "ONE_TIME"]).optional(),
  active: z.boolean().optional(),
}).refine((value) => Object.keys(value).length > 0);

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requireAdmin())) return errorResponse(403, "ADMIN_REQUIRED", "Akses admin diperlukan.");
  const { id } = await params;
  const parsed = schema.safeParse(await safeJson(request));
  if (!parsed.success) return errorResponse(400, "VALIDATION_ERROR", "Perubahan add-on tidak valid.", parsed.error.flatten());
  if (!one("SELECT id FROM storage_addons WHERE id=?", id)) return errorResponse(404, "STORAGE_ADDON_NOT_FOUND", "Add-on tidak ditemukan.");
  const fields = parsed.data;
  const updates: [string, string | number | boolean][] = [];
  if (fields.name !== undefined) updates.push(["name", fields.name]);
  if (fields.extra_files !== undefined) updates.push(["extra_files", fields.extra_files]);
  if (fields.extra_storage_mb !== undefined) updates.push(["extra_storage_mb", fields.extra_storage_mb]);
  if (fields.max_file_size_mb !== undefined) updates.push(["max_file_size_mb", fields.max_file_size_mb]);
  if (fields.price_idr !== undefined) updates.push(["price_idr", fields.price_idr]);
  if (fields.billing_type !== undefined) updates.push(["billing_type", fields.billing_type]);
  if (fields.active !== undefined) updates.push(["active", fields.active]);
  run(
    `UPDATE storage_addons SET ${updates.map(([column]) => `${column}=?`).join(",")},updated_at=? WHERE id=?`,
    ...updates.map(([, value]) => typeof value === "boolean" ? Number(value) : value),
    new Date().toISOString(),
    id,
  );
  return NextResponse.json({ ok: true });
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requireAdmin())) return errorResponse(403, "ADMIN_REQUIRED", "Akses admin diperlukan.");
  const { id } = await params;
  const result = run("UPDATE storage_addons SET active=0,updated_at=? WHERE id=? AND active=1", new Date().toISOString(), id);
  if (Number(result.changes) !== 1) return errorResponse(404, "STORAGE_ADDON_NOT_FOUND", "Add-on aktif tidak ditemukan.");
  return NextResponse.json({ ok: true });
}
