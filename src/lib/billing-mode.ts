import { one } from "@/lib/db";

export type EffectiveMode = "FREE_MODE" | "PAID_MODE";

export function isPaymentGatewayEnabled() {
  return one<{ value: string }>(
    "SELECT value FROM system_settings WHERE key='payment_gateway_enabled'",
  )?.value === "true";
}

export function getEffectiveMode(): EffectiveMode {
  return isPaymentGatewayEnabled() ? "PAID_MODE" : "FREE_MODE";
}
