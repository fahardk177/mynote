import { z } from "zod";
import { NextResponse } from "next/server";
import { one, run } from "@/lib/db";
import { errorResponse, safeJson } from "@/lib/http";
import { requireAdmin } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const schema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  description: z.string().trim().max(300).optional(),
  amount: z.number().int().min(0).max(100_000_000).optional(),
  preview_bg: color.optional(),
  preview_side: color.optional(),
  preview_accent: color.optional(),
  active: z.boolean().optional(),
}).refine((value) => Object.keys(value).length > 0);

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requireAdmin())) return errorResponse(403, "ADMIN_REQUIRED", "Akses admin diperlukan.");
  const { id } = await params;
  const parsed = schema.safeParse(await safeJson(request));
  if (!parsed.success) return errorResponse(400, "VALIDATION_ERROR", "Perubahan tema tidak valid.", parsed.error.flatten());
  if (!one("SELECT id FROM themes WHERE id=?", id)) return errorResponse(404, "THEME_NOT_FOUND", "Tema tidak ditemukan.");
  const fields = parsed.data;
  const updates: [string, string | number | boolean][] = [];
  if (fields.name !== undefined) updates.push(["name", fields.name]);
  if (fields.description !== undefined) updates.push(["description", fields.description]);
  if (fields.amount !== undefined) updates.push(["amount", fields.amount]);
  if (fields.preview_bg !== undefined) updates.push(["preview_bg", fields.preview_bg]);
  if (fields.preview_side !== undefined) updates.push(["preview_side", fields.preview_side]);
  if (fields.preview_accent !== undefined) updates.push(["preview_accent", fields.preview_accent]);
  if (fields.active !== undefined) updates.push(["active", fields.active]);
  run(`UPDATE themes SET ${updates.map(([column]) => `${column}=?`).join(",")} WHERE id=?`, ...updates.map(([, value]) => typeof value === "boolean" ? Number(value) : value), id);
  return NextResponse.json({ ok: true });
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await requireAdmin())) return errorResponse(403, "ADMIN_REQUIRED", "Akses admin diperlukan.");
  const { id } = await params;
  const result = run("UPDATE themes SET active=0 WHERE id=?", id);
  if (Number(result.changes) !== 1) return errorResponse(404, "THEME_NOT_FOUND", "Tema tidak ditemukan.");
  return NextResponse.json({ ok: true });
}
