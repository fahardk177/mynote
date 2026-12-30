import { NextResponse } from "next/server";
import { many, one, type Row } from "@/lib/db";
import { getEffectiveMode } from "@/lib/billing-mode";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type PublicPlan = Row & {
  id: string;
  name: string;
  amount: number;
  max_files: number;
  max_file_size_mb: number;
  is_free: number;
};

export async function GET() {
  const effectiveMode = getEffectiveMode();
  const freePlan = one<PublicPlan>(
    "SELECT id,name,amount,max_files,max_file_size_mb,is_free FROM plans WHERE is_free=1 LIMIT 1",
  );
  const plans = many<PublicPlan>(
    "SELECT id,name,amount,max_files,max_file_size_mb,is_free FROM plans WHERE active=1 AND archived=0 ORDER BY is_free DESC,sort_order,name",
  ).map((plan) => effectiveMode === "FREE_MODE" && Number(plan.is_free) !== 1 && freePlan
    ? { ...plan, amount: 0, max_files: freePlan.max_files, max_file_size_mb: freePlan.max_file_size_mb }
    : plan);

  return NextResponse.json({ effective_mode: effectiveMode, plans });
}
