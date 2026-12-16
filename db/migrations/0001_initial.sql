-- Varam Cloudflare D1 Initial Schema
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  phone TEXT NOT NULL,
  email TEXT UNIQUE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('COUPLE', 'ADMIN')),
  password_hash TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS magic_links (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS weddings (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL REFERENCES users(id),
  slug TEXT NOT NULL UNIQUE,
  bride_name TEXT NOT NULL,
  groom_name TEXT NOT NULL,
  wedding_date TEXT NOT NULL,
  city TEXT NOT NULL,
  story_subtitle TEXT,
  theme_id TEXT NOT NULL CHECK (theme_id IN ('royal_maroon_gold', 'modern_minimalist_ivory', 'south_indian_temple_gold')),
  pin_hash TEXT,
  show_goal_progress INTEGER NOT NULL DEFAULT 0 CHECK (show_goal_progress IN (0, 1)),
  status TEXT NOT NULL CHECK (status IN ('DRAFT', 'KYC_PENDING', 'ACTION_REQUIRED', 'LIVE', 'LOCKED', 'CANCELLED')),
  pa_vendor_id TEXT,
  payout_holder_name TEXT,
  bank_account_masked TEXT,
  bank_ifsc_masked TEXT,
  penny_drop_status TEXT NOT NULL CHECK (penny_drop_status IN ('NOT_STARTED', 'MATCHED', 'MISMATCH', 'FAILED')),
  bank_locked_at TEXT,
  bank_emergency_freeze_until TEXT,
  couple_fee_cap_paise INTEGER NOT NULL DEFAULT 499900 CHECK (couple_fee_cap_paise >= 0),
  couple_fees_charged_paise INTEGER NOT NULL DEFAULT 0 CHECK (couple_fees_charged_paise >= 0),
  gifting_opens_at TEXT NOT NULL,
  gifting_closes_at TEXT NOT NULL,
  kyc_raw_purge_scheduled_at TEXT,
  kyc_raw_purged_at TEXT,
  venue_fingerprint_hash TEXT NOT NULL,
  referral_code TEXT,
  action_required_reason TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS kyc_documents (
  id TEXT PRIMARY KEY,
  wedding_id TEXT NOT NULL REFERENCES weddings(id) ON DELETE CASCADE,
  doc_type TEXT NOT NULL CHECK (doc_type IN (
    'DIGILOCKER_TOKEN',
    'BRIDE_PAN',
    'GROOM_PAN',
    'BRIDE_AADHAAR_SELFIE',
    'GROOM_AADHAAR_SELFIE',
    'BANK_PENNY_DROP',
    'VENUE_INVOICE',
    'MARRIAGE_NOTICE',
    'VENDOR_INVOICE'
  )),
  r2_object_key TEXT,
  file_name TEXT,
  extracted_ref_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'VERIFIED', 'REJECTED', 'PURGED')),
  reviewed_by TEXT,
  reviewed_at TEXT,
  rejection_reason TEXT,
  purged_at TEXT,
  uploaded_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS wedding_events (
  id TEXT PRIMARY KEY,
  wedding_id TEXT NOT NULL REFERENCES weddings(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  start_time TEXT NOT NULL,
  venue_name TEXT NOT NULL,
  maps_url TEXT NOT NULL,
  dress_code TEXT,
  display_order INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS rsvp_entries (
  id TEXT PRIMARY KEY,
  wedding_id TEXT NOT NULL REFERENCES weddings(id) ON DELETE CASCADE,
  guest_name TEXT NOT NULL,
  guest_phone TEXT NOT NULL,
  headcount INTEGER NOT NULL CHECK (headcount >= 1 AND headcount <= 20),
  attending_event_ids_json TEXT NOT NULL,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT,
  UNIQUE (wedding_id, guest_phone)
);

CREATE TABLE IF NOT EXISTS wedding_goals (
  id TEXT PRIMARY KEY,
  wedding_id TEXT NOT NULL REFERENCES weddings(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  icon_key TEXT NOT NULL,
  target_paise INTEGER,
  display_order INTEGER NOT NULL CHECK (display_order >= 1 AND display_order <= 5),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
);

CREATE TABLE IF NOT EXISTS gift_orders (
  id TEXT PRIMARY KEY,
  wedding_id TEXT NOT NULL REFERENCES weddings(id) ON DELETE CASCADE,
  guest_name TEXT NOT NULL,
  guest_phone TEXT NOT NULL,
  guest_email TEXT,
  guest_pan_encrypted TEXT,
  relationship TEXT NOT NULL,
  blessing_message TEXT NOT NULL,
  gift_total_paise INTEGER NOT NULL CHECK (gift_total_paise > 0),
  platform_fee_paise INTEGER NOT NULL CHECK (platform_fee_paise >= 0),
  gst_on_fee_paise INTEGER NOT NULL CHECK (gst_on_fee_paise >= 0),
  couple_settlement_paise INTEGER NOT NULL CHECK (couple_settlement_paise >= 0),
  total_payable_paise INTEGER NOT NULL CHECK (
    total_payable_paise = gift_total_paise + (CASE WHEN fee_bearer = 'GUEST' THEN platform_fee_paise ELSE 0 END)
  ),
  fee_bearer TEXT NOT NULL CHECK (fee_bearer IN ('GUEST', 'COUPLE')),
  fee_waiver_reason TEXT NOT NULL CHECK (fee_waiver_reason IN ('NONE', 'PARTIAL_CAP_APPLIED', 'WAIVED_CAP_REACHED')),
  pa_provider TEXT NOT NULL CHECK (pa_provider IN ('CASHFREE_EASY_SPLIT', 'RAZORPAY_ROUTE')),
  pa_order_id TEXT NOT NULL UNIQUE,
  pa_payment_id TEXT UNIQUE,
  bank_utr TEXT,
  settlement_utr TEXT,
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'CAPTURED', 'SETTLED', 'FAILED', 'REFUND_REQUESTED', 'REFUNDED')),
  refund_reason TEXT,
  refund_requested_at TEXT,
  refunded_at TEXT,
  created_at TEXT NOT NULL,
  captured_at TEXT,
  settled_at TEXT
);

CREATE TABLE IF NOT EXISTS goal_allocations (
  id TEXT PRIMARY KEY,
  gift_order_id TEXT NOT NULL REFERENCES gift_orders(id) ON DELETE CASCADE,
  goal_id TEXT NOT NULL REFERENCES wedding_goals(id),
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT,
  actor_role TEXT NOT NULL CHECK (actor_role IN ('COUPLE', 'ADMIN', 'SYSTEM', 'WEBHOOK')),
  wedding_id TEXT,
  action TEXT NOT NULL,
  metadata_json TEXT NOT NULL,
  ip_address TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reconciliation_exceptions (
  id TEXT PRIMARY KEY,
  wedding_id TEXT NOT NULL REFERENCES weddings(id) ON DELETE CASCADE,
  order_id TEXT,
  type TEXT NOT NULL CHECK (type IN (
    'STUCK_PENDING',
    'SETTLEMENT_FAILED',
    'WEBHOOK_MISMATCH',
    'PENDING_REFUND_REQUEST',
    'VELOCITY_FRAUD_ALERT',
    'VENUE_FINGERPRINT_COLLISION'
  )),
  severity TEXT NOT NULL CHECK (severity IN ('HIGH', 'MEDIUM', 'LOW')),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('OPEN', 'RESOLVED')),
  detected_at TEXT NOT NULL,
  resolved_at TEXT,
  resolved_by TEXT,
  resolution_note TEXT
);

CREATE TABLE IF NOT EXISTS email_outbox (
  id TEXT PRIMARY KEY,
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  body_text TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'SENT', 'FAILED')),
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  sent_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_weddings_owner ON weddings(owner_user_id);
CREATE INDEX IF NOT EXISTS idx_weddings_venue_fp ON weddings(venue_fingerprint_hash);
CREATE INDEX IF NOT EXISTS idx_gift_orders_wedding ON gift_orders(wedding_id, status);
CREATE INDEX IF NOT EXISTS idx_gift_orders_phone ON gift_orders(wedding_id, guest_phone);
CREATE INDEX IF NOT EXISTS idx_exceptions_status ON reconciliation_exceptions(status, wedding_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_wedding ON audit_logs(wedding_id, created_at);
CREATE INDEX IF NOT EXISTS idx_email_outbox_status ON email_outbox(status);
