import { NextRequest, NextResponse } from "next/server";
import { one } from "@/lib/db";

const availableDuringMaintenance = [
  "/admin",
  "/api/admin",
  "/api/auth/login",
  "/api/auth/logout",
  "/api/auth/password-reset",
  "/api/auth/reset-password",
  "/api/webhooks/tripay",
  "/forgot-password",
  "/login",
  "/maintenance",
  "/reset-password",
];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (availableDuringMaintenance.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))) return NextResponse.next();
  const setting = one<{ value: string }>("SELECT value FROM system_settings WHERE key='maintenance'");
  if (setting?.value !== "true") return NextResponse.next();
  if (pathname.startsWith("/api/")) return NextResponse.json({ error: { code: "MAINTENANCE", message: "Layanan sedang dalam pemeliharaan. Coba lagi nanti." } }, { status: 503 });
  return NextResponse.redirect(new URL("/maintenance", request.url));
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|uploads/|api/cloud/files(?:/|$)).*)"],
};
