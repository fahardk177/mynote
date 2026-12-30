import { NextResponse } from "next/server";
import { many, type Row } from "@/lib/db";
import { errorResponse } from "@/lib/http";
import { requireAdmin } from "@/lib/security";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type UserListRow = Row & Record<string, string | number | null>;

export async function GET() {
  if (!(await requireAdmin())) return errorResponse(403, "ADMIN_REQUIRED", "Akses admin diperlukan.");
  const users = many<UserListRow>(
    `SELECT users.id,users.email,users.name,users.role,users.status,users.created_at,
      (SELECT MAX(ends_at) FROM subscriptions WHERE subscriptions.user_id=users.id AND status='ACTIVE') AS subscription_ends_at
     FROM users ORDER BY users.created_at DESC LIMIT 200`,
  );
  return NextResponse.json({ users });
}
