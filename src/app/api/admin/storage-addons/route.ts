import { z } from "zod";
import { NextResponse } from "next/server";
import { id, many, run, type Row } from "@/lib/db";
import { errorResponse, safeJson } from "@/lib/http";
import { requireAdmin } from "@/lib/security";
import { isPaymentGatewayEnabled } from "@/lib/billing-mode";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const schema = z.object({
  name: z.string().trim().min(2).max(80),
  extra_files: z.number().int().min(0).max(1_000_000),
  extra_storage_mb: z.number().int().min(0).max(10_000_000),
  max_file_size_mb: z.number().int().min(1).max(10_240),
  price_idr: z.number().int().min(1).max(100_000_000),
  billing_type: z.enum(["MONTHLY", "ONE_TIME"]),
  active: z.boolean().default(true),
});

export async function GET() {
  if (!(await requireAdmin())) return errorResponse(403, "ADMIN_REQUIRED", "Akses admin diperlukan.");
  const addons = many<Row & Record<string, string | number>>(
    "SELECT id,name,extra_files,extra_storage_mb,max_file_size_mb,price_idr,billing_type,active FROM storage_addons ORDER BY active DESC,name",
  );
  return NextResponse.json({ addons, payment_gateway_enabled: isPaymentGatewayEnabled() });
}

export async function POST(request: Request) {
  if (!(await requireAdmin())) return errorResponse(403, "ADMIN_REQUIRED", "Akses admin diperlukan.");
  const parsed = schema.safeParse(await safeJson(request));
  if (!parsed.success) return errorResponse(400, "VALIDATION_ERROR", "Data add-on penyimpanan tidak valid.", parsed.error.flatten());
  const addonId = id();
  const addon = parsed.data;
  run(
    "INSERT INTO storage_addons(id,name,extra_files,extra_storage_mb,max_file_size_mb,price_idr,billing_type,active) VALUES(?,?,?,?,?,?,?,?)",
    addonId, addon.name, addon.extra_files, addon.extra_storage_mb, addon.max_file_size_mb, addon.price_idr, addon.billing_type, Number(addon.active),
  );
  return NextResponse.json({ id: addonId, ...addon, active: Number(addon.active) }, { status: 201 });
}
