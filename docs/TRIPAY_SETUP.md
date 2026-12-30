# TriPay setup

## Environment

Set these values in the deployment secret manager (never commit them):

| Variable | Description |
|---|---|
| `TRIPAY_MODE` | `sandbox` (default when absent) or `production`. |
| `TRIPAY_MERCHANT_CODE` | Public merchant code from TriPay. |
| `TRIPAY_API_KEY` | Bearer key used for checkout and admin status re-check. |
| `TRIPAY_PRIVATE_KEY` | HMAC key used to sign checkout requests and validate callbacks. |
| `APP_URL` | Public HTTPS origin with no trailing slash; used for callback and return URLs. |
| `RESEND_API_KEY` | Required for production password-reset email delivery. |
| `PASSWORD_RESET_FROM` | Verified sender identity for reset emails. |

The configured callback endpoint is `POST ${APP_URL}/api/webhooks/tripay`. Add this exact URL to the TriPay merchant dashboard for the selected mode and allow inbound HTTPS callbacks. The endpoint accepts the `payment_status` event only.

Checkout is created by `POST /api/billing/checkout` after web session authentication. For a subscription, include `months` from 1 to 36; the server multiplies that duration by the monthly rate in the database and does not trust a browser-supplied amount. It then builds a unique `merchant_ref`, signs the request with HMAC-SHA256 of `merchant_code + merchant_ref + amount`, and sends method, customer data, `order_items`, callback URL, return URL, and signature to TriPay. Supported channel codes vary by merchant configuration (for example `QRIS`, virtual-account bank codes such as `BRIVA`/`BCAVA`, or e-wallet codes such as `DANA`/`OVO`). The gateway rejects unavailable methods. Never accept amount, ownership, or product details from the browser as authoritative.

Storage add-ons use the same endpoint with `product_type: "STORAGE_ADDON"` and an active add-on `product_id`. The server loads the price and quota values from `storage_addons`, creates a pending user grant, and grants no extra capacity until the verified callback is paid. Monthly add-ons expire after 30 days; one-time add-ons do not expire. When `payment_gateway_enabled` is false, this checkout returns `409 FREE_MODE` without creating a TriPay invoice.

## Callback verification

TriPay callback verification uses the exact raw HTTP body bytes and `X-Callback-Signature`:

```js
const expected = createHmac("sha256", TRIPAY_PRIVATE_KEY)
  .update(rawRequestBody)
  .digest("hex");
timingSafeEqual(Buffer.from(expected), Buffer.from(headerSignature.toLowerCase()));
```

Do not parse and re-serialize JSON before hashing. The handler rejects missing/invalid signatures, events other than `payment_status`, unknown references, amount mismatches, and invalid statuses. It checks both TriPay `reference` and the stored `merchant_ref`. A successful transition and product grant happen in one SQLite transaction. Repeated callbacks do not create extra subscriptions or duplicate theme grants. Terminal statuses (`PAID`, `EXPIRED`, `FAILED`) are not changed by later callbacks.

Accepted callback statuses:

- `PAID`: transaction becomes `PAID`; plan purchase extends the subscription from the later of now or the existing active end date, theme purchase grants that theme, and storage add-on purchase activates its snapshotted quota.
- `UNPAID`: transaction remains `PENDING`; no entitlement is granted.
- `EXPIRED`: transaction becomes `EXPIRED`; no entitlement is granted.
- `FAILED`: transaction becomes `FAILED`; no entitlement is granted.

Pending transactions may be re-checked by an administrator. The server calls TriPay's transaction detail endpoint and verifies the returned reference, merchant reference, and amount before applying the same idempotent settlement logic.

## Local sandbox test

1. Copy `.env.example` to `.env`, use sandbox merchant credentials, set `TRIPAY_MODE=sandbox`, and set `APP_URL` to a public HTTPS tunnel that forwards to local port 3000.
2. Set the TriPay sandbox callback URL to `${APP_URL}/api/webhooks/tripay`, then run `npm run db:seed` and `npm run dev`.
3. Sign in as the demo account, choose a Pro package, and complete checkout with a sandbox payment channel. The browser returns to `/dashboard`; the transaction initially appears as `PENDING`.
4. Confirm the sandbox `PAID` callback changes the transaction to `PAID` and activates/extends Pro. Send the exact callback a second time; the result must remain a single entitlement.
5. Create a fresh checkout and leave it unpaid; confirm it remains `PENDING` and no subscription/theme grant appears. Use the sandbox expiry flow (or wait for expiry) to confirm `EXPIRED` stays non-entitled. A failed payment must end in `FAILED`.
6. To test signature rejection, alter one byte of the raw callback body without recalculating the signature; expect `401 INVALID_SIGNATURE`. Do not use production credentials or issue real charges during testing.

Dashboard transaction badges map the canonical internal states to `PAID`, `PENDING`, `EXPIRED`, and `FAILED`. The web UI polls through `GET /api/billing/transactions/{reference}` when a transaction reference is available; entitlement changes are driven by verified callbacks or an explicit admin re-check, never by the return URL.

The password reset flow stores only a hash of a random one-time token and expires it after 30 minutes. Production requires the Resend credentials above; local development without them returns a reset URL only for a valid local account so the flow can be exercised without an email service.
