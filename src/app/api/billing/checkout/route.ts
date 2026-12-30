import { createHmac, randomBytes } from "node:crypto";
import { z } from "zod";
import { NextResponse } from "next/server";
import { db, id, one, run } from "@/lib/db";
import { errorResponse, safeJson } from "@/lib/http";
import { requireUser, rateLimit } from "@/lib/security";
import { getEffectiveMode, isPaymentGatewayEnabled } from "@/lib/billing-mode";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const schema = z.object({
  product_type: z.enum(["PLAN", "THEME", "STORAGE_ADDON"]),
  product_id: z.string().min(1).max(100),
  method: z.string().min(2).max(32),
  months: z.number().int().min(1).max(36).default(1),
});
type Product = {
  id: string;
  name: string;
  amount: number;
  billing_type?: "MONTHLY" | "ONE_TIME";
  extra_files?: number;
  extra_storage_mb?: number;
  max_file_size_mb?: number;
};

function tripayUrl() {
  return process.env.TRIPAY_MODE === "production"
    ? "https://tripay.co.id/api/transaction/create"
    : "https://tripay.co.id/api-sandbox/transaction/create";
}

export async function POST(request: Request) {
  const user = await requireUser();
  if (!user) return errorResponse(401, "UNAUTHORIZED", "Masuk untuk melanjutkan pembayaran.");
  const parsed = schema.safeParse(await safeJson(request));
  if (!parsed.success) return errorResponse(400, "VALIDATION_ERROR", "Pilihan pembayaran tidak valid.", parsed.error.flatten());
  if (!rateLimit(`checkout:${user.id}`, 10, 60 * 60 * 1000)) return errorResponse(429, "RATE_LIMITED", "Terlalu banyak permintaan checkout.");
  const { product_type, product_id, method } = parsed.data;
  if (product_type !== "PLAN" && parsed.data.months !== 1) return errorResponse(400, "INVALID_DURATION", "Durasi bulan hanya berlaku untuk langganan.");
  const product = product_type === "PLAN"
    ? one<Product>("SELECT id,name,amount,months FROM plans WHERE id=? AND active=1 AND is_free=0", product_id)
    : product_type === "THEME"
      ? one<Product>("SELECT id,name,amount FROM themes WHERE id=? AND active=1", product_id)
      : one<Product>(
        "SELECT id,name,price_idr AS amount,billing_type,extra_files,extra_storage_mb,max_file_size_mb FROM storage_addons WHERE id=? AND active=1",
        product_id,
      );
  if (!product) return errorResponse(404, "PRODUCT_NOT_FOUND", "Paket, tema, atau add-on tidak ditemukan.");
  if (product_type === "STORAGE_ADDON" && (product.billing_type === undefined || product.extra_files === undefined || product.extra_storage_mb === undefined || product.max_file_size_mb === undefined)) {
    return errorResponse(500, "ADDON_CONFIGURATION_INVALID", "Konfigurasi add-on tidak lengkap.");
  }
  if (product.amount <= 0) return errorResponse(400, "FREE_PRODUCT", "Produk gratis tidak memerlukan checkout.");
  if (!isPaymentGatewayEnabled()) {
    return NextResponse.json(
      { error: { code: "FREE_MODE", message: "Mode Gratis sedang aktif. Transaksi berbayar dinonaktifkan.", effective_mode: getEffectiveMode() } },
      { status: 409 },
    );
  }
  if (product_type === "THEME" && one("SELECT theme_id FROM user_themes WHERE user_id=? AND theme_id=?", user.id, product_id)) return errorResponse(409, "THEME_ALREADY_OWNED", "Tema ini sudah dimiliki.");
  const amount = product.amount * (product_type === "PLAN" ? parsed.data.months : 1);
  if (!Number.isSafeInteger(amount) || amount > 100_000_000) return errorResponse(400, "INVALID_AMOUNT", "Total pembayaran melebihi batas yang didukung.");
  const idempotencyKey = request.headers.get("idempotency-key")?.trim().slice(0, 100) || null;
  if (idempotencyKey) {
    const previous = one<{ reference: string; checkout_url: string | null; status: string; product_type: string; product_id: string; amount: number; subscription_months: number }>(
      "SELECT reference,checkout_url,status,product_type,product_id,amount,subscription_months FROM transactions WHERE user_id=? AND idempotency_key=?",
      user.id,
      idempotencyKey,
    );
    if (previous) {
      if (previous.product_type !== product_type || previous.product_id !== product_id || previous.amount !== amount || previous.subscription_months !== (product_type === "PLAN" ? parsed.data.months : 1)) {
        return errorResponse(409, "IDEMPOTENCY_CONFLICT", "Idempotency-Key sudah digunakan untuk produk atau durasi lain.");
      }
      return NextResponse.json({ reference: previous.reference, checkout_url: previous.checkout_url, status: previous.status });
    }
  }
  const apiKey = process.env.TRIPAY_API_KEY;
  const privateKey = process.env.TRIPAY_PRIVATE_KEY;
  const merchantCode = process.env.TRIPAY_MERCHANT_CODE;
  const baseUrl = process.env.APP_URL?.replace(/\/$/, "");
  if (!apiKey || !privateKey || !merchantCode || !baseUrl) return errorResponse(503, "PAYMENT_NOT_CONFIGURED", "TriPay belum dikonfigurasi. Hubungi administrator.");
  const merchantRef = `MN-${Date.now()}-${randomBytes(3).toString("hex").toUpperCase()}`;
  const affiliate = product_type === "PLAN"
    ? one<{ user_id: string }>("SELECT affiliates.user_id FROM users JOIN affiliates ON affiliates.user_id=users.referred_by WHERE users.id=? AND affiliates.status='ACTIVE' AND affiliates.user_id!=?", user.id, user.id)
    : undefined;
  const configuredRate = Number(one<{ value: string }>("SELECT value FROM system_settings WHERE key='affiliate_commission_percent'")?.value ?? "10");
  const affiliateRate = affiliate && Number.isInteger(configuredRate) && configuredRate >= 0 && configuredRate <= 50 ? configuredRate : 0;
  const affiliateAmount = affiliateRate > 0 ? Math.floor(amount * affiliateRate / 100) : 0;
  const signature = createHmac("sha256", privateKey).update(`${merchantCode}${merchantRef}${amount}`).digest("hex");
  const payload = {
    method,
    merchant_ref: merchantRef,
    amount,
    customer_name: user.name,
    customer_email: user.email,
    order_items: [{ sku: product.id, name: product_type === "PLAN" ? `${product.name} (${parsed.data.months} bulan)` : product.name, price: amount, quantity: 1 }],
    callback_url: `${baseUrl}/api/webhooks/tripay`,
    return_url: `${baseUrl}/dashboard?payment=return`,
    signature,
  };
  let gateway: { success?: boolean; message?: string; data?: { reference?: string; pay_url?: string; checkout_url?: string } };
  try {
    const response = await fetch(tripayUrl(), {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(12_000),
      cache: "no-store",
    });
    gateway = await response.json() as typeof gateway;
    if (!response.ok || !gateway.success || !gateway.data?.reference) return errorResponse(502, "PAYMENT_GATEWAY_ERROR", gateway.message || "TriPay tidak dapat membuat transaksi.");
  } catch {
    return errorResponse(502, "PAYMENT_GATEWAY_UNAVAILABLE", "Tidak dapat menghubungi TriPay. Coba lagi.");
  }
  const checkoutUrl = gateway.data.checkout_url ?? gateway.data.pay_url ?? null;
  if (!checkoutUrl) return errorResponse(502, "PAYMENT_GATEWAY_ERROR", "TriPay tidak mengembalikan URL pembayaran.");
  const gatewayReference = gateway.data.reference;
  const insertTransaction = () => run(
    `INSERT INTO transactions(reference,merchant_ref,user_id,product_type,product_id,amount,status,payment_method,checkout_url,checkout_data,idempotency_key,subscription_months,affiliate_id,affiliate_rate,affiliate_amount)
     VALUES(?,?,?,?,?,?,'PENDING',?,?,?,?,?,?,?,?)`,
    gatewayReference, merchantRef, user.id, product_type, product_id, amount, method, checkoutUrl, JSON.stringify(gateway.data), idempotencyKey,
    product_type === "PLAN" ? parsed.data.months : 1, affiliate?.user_id ?? null, affiliateRate, affiliateAmount,
  );
  if (product_type === "STORAGE_ADDON") {
    const billingType = product.billing_type;
    const extraFiles = product.extra_files;
    const extraStorageMb = product.extra_storage_mb;
    const maxFileSizeMb = product.max_file_size_mb;
    if (billingType === undefined || extraFiles === undefined || extraStorageMb === undefined || maxFileSizeMb === undefined) {
      throw new Error("Validated storage add-on terms are unavailable.");
    }
    db.exec("BEGIN IMMEDIATE");
    try {
      insertTransaction();
      run(
        `INSERT INTO user_storage_addons(id,user_id,addon_id,transaction_reference,status,billing_type,extra_files,extra_storage_mb,max_file_size_mb)
         VALUES(?,?,?,?,'PENDING',?,?,?,?)`,
        id(), user.id, product.id, gatewayReference, billingType, extraFiles, extraStorageMb, maxFileSizeMb,
      );
      db.exec("COMMIT");
    } catch (issue) {
      db.exec("ROLLBACK");
      throw issue;
    }
  } else {
    insertTransaction();
  }
  return NextResponse.json({ reference: gatewayReference, merchant_ref: merchantRef, amount, status: "PENDING", checkout_url: checkoutUrl }, { status: 201 });
}
