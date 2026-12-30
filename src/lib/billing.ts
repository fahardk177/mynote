import { db, id, one, run } from "@/lib/db";

type PaymentRecord = { reference: string; user_id: string; product_type: string; product_id: string; amount: number; status: string; subscription_months: number; affiliate_id: string | null; affiliate_rate: number; affiliate_amount: number };
type StorageAddonGrant = { billing_type: "MONTHLY" | "ONE_TIME" };

export function settleTransaction(reference: string, nextStatus: "PAID" | "PENDING" | "EXPIRED" | "FAILED", event: string) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const transaction = one<PaymentRecord>("SELECT reference,user_id,product_type,product_id,amount,status,subscription_months,affiliate_id,affiliate_rate,affiliate_amount FROM transactions WHERE reference=?", reference);
    if (!transaction) throw new Error("Transaction not found");
    if (transaction.status === "PAID" || transaction.status === "EXPIRED" || transaction.status === "FAILED") {
      db.exec("COMMIT");
      return { duplicate: true, status: transaction.status };
    }
    const updated = run("UPDATE transactions SET status=?,callback_event=?,updated_at=? WHERE reference=? AND status='PENDING'", nextStatus, event, new Date().toISOString(), reference);
    if (Number(updated.changes) === 0) {
      db.exec("COMMIT");
      return { duplicate: true, status: transaction.status };
    }
    if (nextStatus === "PAID" && transaction.product_type === "PLAN") {
      const plan = one<{ id: string }>("SELECT id FROM plans WHERE id=?", transaction.product_id);
      if (!plan) throw new Error(`Paid plan ${transaction.product_id} is missing`);
      const currentEnd = one<{ ends_at: string }>(
        "SELECT ends_at FROM subscriptions WHERE user_id=? AND status='ACTIVE' AND ends_at>? ORDER BY ends_at DESC LIMIT 1",
        transaction.user_id,
        new Date().toISOString(),
      )?.ends_at;
      const startsAt = currentEnd && new Date(currentEnd) > new Date() ? currentEnd : new Date().toISOString();
      const endsAt = new Date(startsAt);
      endsAt.setUTCMonth(endsAt.getUTCMonth() + transaction.subscription_months);
      run("INSERT INTO subscriptions(id,user_id,plan_id,status,starts_at,ends_at) VALUES(?,?,?,'ACTIVE',?,?)", id(), transaction.user_id, transaction.product_id, startsAt, endsAt.toISOString());
      if (transaction.affiliate_id && transaction.affiliate_amount > 0) {
        run(
          "INSERT OR IGNORE INTO affiliate_commissions(transaction_reference,affiliate_id,amount,rate) VALUES(?,?,?,?)",
          transaction.reference,
          transaction.affiliate_id,
          transaction.affiliate_amount,
          transaction.affiliate_rate,
        );
      }
    }
    if (nextStatus === "PAID" && transaction.product_type === "THEME") {
      run("INSERT OR IGNORE INTO user_themes(user_id,theme_id) VALUES(?,?)", transaction.user_id, transaction.product_id);
    }
    if (transaction.product_type === "STORAGE_ADDON") {
      if (nextStatus === "PAID") {
        const grant = one<StorageAddonGrant>(
          "SELECT billing_type FROM user_storage_addons WHERE transaction_reference=? AND status='PENDING'",
          transaction.reference,
        );
        if (!grant) throw new Error(`Pending storage add-on grant for transaction ${transaction.reference} is missing.`);
        const expiresAt = grant.billing_type === "MONTHLY"
          ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
          : null;
        const activated = run(
          "UPDATE user_storage_addons SET status='ACTIVE',expires_at=? WHERE transaction_reference=? AND status='PENDING'",
          expiresAt,
          transaction.reference,
        );
        if (Number(activated.changes) !== 1) throw new Error(`Storage add-on grant for transaction ${transaction.reference} could not be activated.`);
      } else if (nextStatus === "EXPIRED" || nextStatus === "FAILED") {
        run(
          "UPDATE user_storage_addons SET status='EXPIRED' WHERE transaction_reference=? AND status='PENDING'",
          transaction.reference,
        );
      }
    }
    db.exec("COMMIT");
    return { duplicate: false, status: nextStatus };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
