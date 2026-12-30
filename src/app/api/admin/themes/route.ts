import { z } from "zod";
import { NextResponse } from "next/server";
import { id, many, run, type Row } from "@/lib/db";
import { errorResponse, safeJson } from "@/lib/http";
import { requireAdmin } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const schema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).default(""),
  amount: z.number().int().min(0).max(100_000_000),
  preview_bg: color,
  preview_side: color,
  preview_accent: color,
  active: z.boolean().default(true),
});

export async function GET() {
  if (!(await requireAdmin())) return errorResponse(403, "ADMIN_REQUIRED", "Akses admin diperlukan.");
  return NextResponse.json({ themes: many<Row & Record<string, string | number | null>>("SELECT themes.id,themes.name,themes.description,themes.amount,themes.preview_bg,themes.preview_side,themes.preview_accent,themes.active,theme_previews.preview_url FROM themes LEFT JOIN theme_previews ON theme_previews.theme_id=themes.id ORDER BY themes.name") });
}

export async function POST(request: Request) {
  if (!(await requireAdmin())) return errorResponse(403, "ADMIN_REQUIRED", "Akses admin diperlukan.");
  const parsed = schema.safeParse(await safeJson(request));
  if (!parsed.success) return errorResponse(400, "VALIDATION_ERROR", "Data tema tidak valid.", parsed.error.flatten());
  const themeId = id();
  const { name, description, amount, preview_bg, preview_side, preview_accent, active } = parsed.data;
  run("INSERT INTO themes(id,name,description,amount,preview_bg,preview_side,preview_accent,active) VALUES(?,?,?,?,?,?,?,?)", themeId, name, description, amount, preview_bg, preview_side, preview_accent, Number(active));
  return NextResponse.json({ id: themeId, ...parsed.data, active: Number(active) }, { status: 201 });
}
