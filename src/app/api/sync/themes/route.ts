import { NextResponse } from "next/server";
import { many, type Row } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { deviceFromAuthorization } from "@/lib/security";
import { getEffectiveMode } from "@/lib/billing-mode";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type ThemeRow = Row & { id: string; name: string; description: string; amount: number; preview_bg: string; preview_side: string; preview_accent: string; preview_url: string | null; is_active: number; granted_at: string | null };

export async function GET(request: Request) {
  const device = deviceFromAuthorization(request.headers.get("authorization"));
  if (!device || device.user_status !== "ACTIVE") return errorResponse(401, "UNAUTHORIZED", "Bearer device_token diperlukan.");
  const effectiveMode = getEffectiveMode();
  const themes = many<ThemeRow>(
    `SELECT themes.id,themes.name,themes.description,themes.amount,themes.preview_bg,themes.preview_side,themes.preview_accent,theme_previews.preview_url,user_themes.is_active,user_themes.granted_at
     FROM themes LEFT JOIN user_themes ON user_themes.theme_id=themes.id AND user_themes.user_id=?
     LEFT JOIN theme_previews ON theme_previews.theme_id=themes.id
     WHERE themes.active=1 AND (?='FREE_MODE' OR themes.amount=0 OR user_themes.user_id IS NOT NULL) ORDER BY themes.name`,
    device.user_id,
    effectiveMode,
  ).map((theme) => effectiveMode === "FREE_MODE" ? { ...theme, amount: 0 } : theme);
  return NextResponse.json({ themes });
}
