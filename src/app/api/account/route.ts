import { NextResponse } from "next/server";
import { many, one, type Row } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { getUserPlanLimits } from "@/lib/plan-limits";
import { getEffectiveMode } from "@/lib/billing-mode";
import { requireUser } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type RecordRow = Row & Record<string, string | number | null>;

export async function GET() {
  const user = await requireUser();
  if (!user) return errorResponse(401, "UNAUTHORIZED", "Masuk untuk melihat akun.");
  const subscription = one<RecordRow>(
    `SELECT subscriptions.id,subscriptions.status,subscriptions.starts_at,subscriptions.ends_at,plans.name AS plan_name
     FROM subscriptions LEFT JOIN plans ON plans.id=subscriptions.plan_id WHERE subscriptions.user_id=?
     ORDER BY subscriptions.ends_at DESC LIMIT 1`,
    user.id,
  );
  const devices = many<RecordRow>("SELECT id,name,last_seen_at,created_at FROM devices WHERE user_id=? AND revoked_at IS NULL ORDER BY last_seen_at DESC", user.id);
  const effectiveMode = getEffectiveMode();
  const themes = many<RecordRow>(
    `SELECT themes.id,themes.name,themes.description,themes.amount,themes.preview_bg,themes.preview_side,themes.preview_accent,theme_previews.preview_url,
       CASE WHEN user_themes.user_id IS NULL THEN 0 ELSE 1 END AS owned,COALESCE(user_themes.is_active,0) AS is_active
     FROM themes LEFT JOIN user_themes ON user_themes.theme_id=themes.id AND user_themes.user_id=?
     LEFT JOIN theme_previews ON theme_previews.theme_id=themes.id
     WHERE themes.active=1`,
    user.id,
  ).map((theme) => effectiveMode === "FREE_MODE" ? { ...theme, amount: 0 } : theme);
  const transactions = many<RecordRow>("SELECT reference,merchant_ref,amount,status,payment_method,created_at FROM transactions WHERE user_id=? ORDER BY created_at DESC LIMIT 20", user.id);
  const plans = many<RecordRow>("SELECT id,name,amount FROM plans WHERE active=1 AND is_free=0 AND archived=0 ORDER BY sort_order")
    .map((plan) => effectiveMode === "FREE_MODE" ? { ...plan, amount: 0 } : plan);
  const availableStorageAddons = many<RecordRow>(
    "SELECT id,name,extra_files,extra_storage_mb,max_file_size_mb,price_idr,billing_type FROM storage_addons WHERE active=1 ORDER BY price_idr,name",
  );
  const ownedStorageAddons = many<RecordRow>(
    `SELECT id,addon_id,status,expires_at,created_at,billing_type,extra_files,extra_storage_mb,max_file_size_mb
     FROM user_storage_addons WHERE user_id=? ORDER BY created_at DESC`,
    user.id,
  );
  const notesCount = one<{ count: number }>("SELECT COUNT(*) AS count FROM notes WHERE user_id=? AND deleted_at IS NULL", user.id)?.count ?? 0;
  const usedBytes = one<{ bytes: number }>("SELECT COALESCE(SUM(length(CAST(payload AS BLOB))+length(CAST(checklist AS BLOB))),0) AS bytes FROM notes WHERE user_id=?", user.id)?.bytes ?? 0;
  const fileLimits = getUserPlanLimits(user.id);
  const fileCount = one<{ count: number }>("SELECT COUNT(*) AS count FROM cloud_files WHERE user_id=?", user.id)?.count ?? 0;
  return NextResponse.json({
    user,
    effective_mode: effectiveMode,
    subscription: subscription ?? null,
    devices,
    themes,
    transactions,
    plans,
    notes: { count: notesCount, quota_bytes: 250 * 1024 * 1024, used_bytes: usedBytes, last_sync_at: devices[0]?.last_seen_at ?? null },
    files: {
      count: fileCount,
      max_files: fileLimits.max_files,
      max_file_size_mb: fileLimits.max_file_size_mb,
      is_free: Number(fileLimits.is_free) === 1,
      base_max_files: fileLimits.base_max_files,
      addon_files: fileLimits.addon_files,
      base_storage_mb: fileLimits.base_storage_mb,
      addon_storage_mb: fileLimits.addon_storage_mb,
      storage_mb: fileLimits.storage_mb,
      used_storage_bytes: one<{ bytes: number }>("SELECT COALESCE(SUM(size_bytes),0) AS bytes FROM cloud_files WHERE user_id=?", user.id)?.bytes ?? 0,
    },
    storage_addons: { available: availableStorageAddons, owned: ownedStorageAddons },
  });
}
