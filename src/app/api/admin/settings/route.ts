import { z } from "zod";
import { NextResponse } from "next/server";
import { many, run, type Row } from "@/lib/db";
import { errorResponse, safeJson } from "@/lib/http";
import { requireAdmin } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const schema = z.object({
  maintenance: z.boolean().optional(),
  registration_enabled: z.boolean().optional(),
  payment_gateway_enabled: z.boolean().optional(),
  affiliate_commission_percent: z.number().int().min(0).max(50).optional(),
  affiliate_minimum_payout: z.number().int().min(1).max(100_000_000).optional(),
}).refine((value) => Object.keys(value).length > 0);

export async function GET() {
  if (!(await requireAdmin())) return errorResponse(403, "ADMIN_REQUIRED", "Akses admin diperlukan.");
  const saved = many<Row & { key: string; value: string }>("SELECT key,value FROM system_settings");
  const values = Object.fromEntries(saved.map(({ key, value }) => [key, value === "true"]));
  const numericValues = Object.fromEntries(saved.map(({ key, value }) => [key, Number(value)]));
  return NextResponse.json({
    maintenance: values.maintenance ?? false,
    registration_enabled: values.registration_enabled ?? true,
    payment_gateway_enabled: values.payment_gateway_enabled ?? false,
    effective_mode: values.payment_gateway_enabled ? "PAID_MODE" : "FREE_MODE",
    affiliate_commission_percent: Number.isInteger(numericValues.affiliate_commission_percent) ? numericValues.affiliate_commission_percent : 10,
    affiliate_minimum_payout: Number.isInteger(numericValues.affiliate_minimum_payout) ? numericValues.affiliate_minimum_payout : 50000,
    tripay_mode: process.env.TRIPAY_MODE ?? "sandbox",
    tripay_merchant_code: process.env.TRIPAY_MERCHANT_CODE ?? "",
    tripay_configured: Boolean(process.env.TRIPAY_API_KEY && process.env.TRIPAY_PRIVATE_KEY && process.env.TRIPAY_MERCHANT_CODE && process.env.APP_URL),
  });
}

export async function PATCH(request: Request) {
  const admin = await requireAdmin();
  if (!admin) return errorResponse(403, "ADMIN_REQUIRED", "Akses admin diperlukan.");
  const parsed = schema.safeParse(await safeJson(request));
  if (!parsed.success) return errorResponse(400, "VALIDATION_ERROR", "Pengaturan tidak valid.");
  for (const [key, value] of Object.entries(parsed.data)) run("INSERT INTO system_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", key, String(value));
  run("INSERT INTO audit_logs(id,actor_id,action,details) VALUES(?,?,?,?)", crypto.randomUUID(), admin.id, "SYSTEM_SETTINGS_CHANGED", JSON.stringify(parsed.data));
  return NextResponse.json({ ok: true });
}
