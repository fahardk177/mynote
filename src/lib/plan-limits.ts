import { many, one, run, type Row } from "@/lib/db";
import { isPaymentGatewayEnabled } from "@/lib/billing-mode";

type BasePlan = Row & {
  id: string;
  name: string;
  amount: number;
  max_files: number;
  max_file_size_mb: number;
  is_free: number;
};

export type PlanLimits = {
  id: string;
  name: string;
  amount: number;
  max_files: number;
  max_file_size_mb: number;
  is_free: number;
  base_max_files: number;
  base_max_file_size_mb: number;
  base_storage_mb: number;
  addon_files: number;
  addon_storage_mb: number;
  storage_mb: number;
  active_addons: ActiveStorageAddon[];
};

export type ActiveStorageAddon = Row & {
  id: string;
  addon_id: string;
  name: string;
  billing_type: "MONTHLY" | "ONE_TIME";
  extra_files: number;
  extra_storage_mb: number;
  max_file_size_mb: number;
  expires_at: string | null;
};

export function getUserPlanLimits(userId: string): PlanLimits {
  const paymentEnabled = isPaymentGatewayEnabled();
  const activePlan = paymentEnabled ? one<BasePlan>(
    `SELECT plans.id,plans.name,plans.amount,plans.max_files,plans.max_file_size_mb,plans.is_free
     FROM subscriptions JOIN plans ON plans.id=subscriptions.plan_id
     WHERE subscriptions.user_id=? AND subscriptions.status='ACTIVE' AND subscriptions.ends_at>? AND plans.archived=0
     ORDER BY subscriptions.ends_at DESC LIMIT 1`,
    userId,
    new Date().toISOString(),
  ) : undefined;
  const basePlan = activePlan ?? one<BasePlan>(
    "SELECT id,name,amount,max_files,max_file_size_mb,is_free FROM plans WHERE is_free=1 LIMIT 1",
  );
  if (!basePlan) throw new Error("The Free plan is missing from the database.");

  const now = new Date().toISOString();
  run("UPDATE user_storage_addons SET status='EXPIRED' WHERE user_id=? AND status='ACTIVE' AND expires_at IS NOT NULL AND expires_at<=?", userId, now);
  const activeAddons = many<ActiveStorageAddon>(
    `SELECT user_storage_addons.id,user_storage_addons.addon_id,COALESCE(storage_addons.name,'Storage add-on') AS name,
       user_storage_addons.billing_type,user_storage_addons.extra_files,user_storage_addons.extra_storage_mb,
       user_storage_addons.max_file_size_mb,user_storage_addons.expires_at
     FROM user_storage_addons LEFT JOIN storage_addons ON storage_addons.id=user_storage_addons.addon_id
     WHERE user_storage_addons.user_id=? AND user_storage_addons.status='ACTIVE'
       AND (user_storage_addons.expires_at IS NULL OR user_storage_addons.expires_at>?)`,
    userId,
    now,
  );
  const addonFiles = activeAddons.reduce((total, addon) => total + addon.extra_files, 0);
  const addonStorageMb = activeAddons.reduce((total, addon) => total + addon.extra_storage_mb, 0);
  const baseFiles = basePlan.max_files;
  const baseFileSizeMb = basePlan.max_file_size_mb;
  const baseStorageMb = baseFiles * baseFileSizeMb;
  const maxFileSizeMb = activeAddons.reduce((maximum, addon) => Math.max(maximum, addon.max_file_size_mb), baseFileSizeMb);

  return {
    ...basePlan,
    base_max_files: baseFiles,
    base_max_file_size_mb: baseFileSizeMb,
    base_storage_mb: baseStorageMb,
    addon_files: addonFiles,
    addon_storage_mb: addonStorageMb,
    max_files: baseFiles + addonFiles,
    max_file_size_mb: maxFileSizeMb,
    storage_mb: baseStorageMb + addonStorageMb,
    active_addons: activeAddons,
  };
}
