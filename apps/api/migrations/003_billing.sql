ALTER TABLE usage_records
  ADD COLUMN IF NOT EXISTS user_id TEXT,
  ADD COLUMN IF NOT EXISTS entitlement_ms INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS entitlements (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  plan TEXT NOT NULL,
  status TEXT NOT NULL,
  allowance_ms INTEGER NOT NULL,
  consumed_ms INTEGER NOT NULL DEFAULT 0,
  audio_ms INTEGER NOT NULL DEFAULT 0,
  period_start TIMESTAMPTZ,
  period_end TIMESTAMPTZ,
  stripe_customer_id TEXT,
  stripe_subscription_id TEXT,
  stripe_checkout_session_id TEXT,
  stripe_payment_intent_id TEXT,
  cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS billing_events (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  status TEXT NOT NULL,
  payload JSONB NOT NULL,
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_entitlements_stripe_customer
  ON entitlements(stripe_customer_id);
CREATE INDEX IF NOT EXISTS idx_entitlements_stripe_subscription
  ON entitlements(stripe_subscription_id);
CREATE INDEX IF NOT EXISTS idx_entitlements_payment_intent
  ON entitlements(stripe_payment_intent_id);
CREATE INDEX IF NOT EXISTS idx_usage_records_user_id
  ON usage_records(user_id);
