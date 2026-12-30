import { deviceFromAuthorization, requireUser } from "@/lib/security";

export async function syncUserId(request: Request) {
  const authorization = request.headers.get("authorization");
  if (authorization) {
    const device = deviceFromAuthorization(authorization);
    return device?.user_status === "ACTIVE" ? device.user_id : null;
  }
  const user = await requireUser();
  return user?.id ?? null;
}
