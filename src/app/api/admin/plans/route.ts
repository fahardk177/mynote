import { z } from "zod";
import { NextResponse } from "next/server";
import { id, many, one, run, type Row } from "@/lib/db";
import { errorResponse, safeJson } from "@/lib/http";
import { requireAdmin } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const schema = z.object({
  name: z.string().trim().min(2).max(80),
  amount: z.number().int().min(0).max(100_000_000),
  max_files: z.number().int().min(0).max(1_000_000).default(1000),
  max_file_size_mb: z.number().int().min(1).max(10_240).default(100),
  sort_order: z.number().int().min(0).max(1000).default(0),
  status: z.enum(["ACTIVE", "DRAFT"]).default("ACTIVE"),
});

export async function GET() {
  if (!(await requireAdmin())) return errorResponse(403, "ADMIN_REQUIRED", "Akses admin diperlukan.");
  return NextResponse.json({
    plans: many<Row & Record<string, string | number>>(
      "SELECT id,name,amount,max_files,max_file_size_mb,is_free,active,CASE WHEN active=1 THEN 'ACTIVE' ELSE 'DRAFT' END AS status,sort_order FROM plans WHERE archived=0 ORDER BY is_free DESC,sort_order,name",
    ),
  });
}

export async function POST(request: Request) {
  if (!(await requireAdmin())) return errorResponse(403, "ADMIN_REQUIRED", "Akses admin diperlukan.");
  const parsed = schema.safeParse(await safeJson(request));
  if (!parsed.success) return errorResponse(400, "VALIDATION_ERROR", "Data paket tidak valid.", parsed.error.flatten());
  if (parsed.data.amount === 0 && one("SELECT id FROM plans WHERE is_free=1")) {
    return errorResponse(409, "FREE_PLAN_EXISTS", "Paket Free sudah tersedia. Ubah kuotanya dari paket Free yang ada.");
  }
  const planId = id();
  run(
    "INSERT INTO plans(id,name,months,amount,max_files,max_file_size_mb,is_free,sort_order,active) VALUES(?,?,1,?,?,?,?,?,?)",
    planId, parsed.data.name, parsed.data.amount, parsed.data.max_files, parsed.data.max_file_size_mb, Number(parsed.data.amount === 0), parsed.data.sort_order, Number(parsed.data.status === "ACTIVE"),
  );
  return NextResponse.json({ id: planId, ...parsed.data, is_free: Number(parsed.data.amount === 0), active: Number(parsed.data.status === "ACTIVE") }, { status: 201 });
}
