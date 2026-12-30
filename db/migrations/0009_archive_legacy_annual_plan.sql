UPDATE plans
SET archived=1
WHERE active=0
  AND is_free=0
  AND (id='pro-annual' OR lower(name) LIKE '%tahunan%')
  AND NOT EXISTS (
    SELECT 1
    FROM subscriptions
    WHERE subscriptions.plan_id=plans.id
      AND subscriptions.status='ACTIVE'
      AND subscriptions.ends_at>datetime('now')
  );
