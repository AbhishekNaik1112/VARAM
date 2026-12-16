import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  phone: text('phone').notNull(),
  email: text('email'),
  fullName: text('full_name').notNull(),
  role: text('role').$type<'COUPLE' | 'ADMIN'>().notNull(),
  passwordHash: text('password_hash'),
  createdAt: text('created_at').notNull(),
});

export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  tokenHash: text('token_hash').notNull(),
  expiresAt: text('expires_at').notNull(),
  createdAt: text('created_at').notNull(),
});

export const magicLinks = sqliteTable('magic_links', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  tokenHash: text('token_hash').notNull(),
  expiresAt: text('expires_at').notNull(),
  usedAt: text('used_at'),
  createdAt: text('created_at').notNull(),
});

export const weddings = sqliteTable('weddings', {
  id: text('id').primaryKey(),
  ownerUserId: text('owner_user_id').notNull(),
  slug: text('slug').notNull().unique(),
  brideName: text('bride_name').notNull(),
  groomName: text('groom_name').notNull(),
  weddingDate: text('wedding_date').notNull(),
  city: text('city').notNull(),
  storySubtitle: text('story_subtitle'),
  themeId: text('theme_id').notNull(),
  pinHash: text('pin_hash'),
  showGoalProgress: integer('show_goal_progress', { mode: 'boolean' }).notNull().default(false),
  status: text('status').notNull(),
  paVendorId: text('pa_vendor_id'),
  payoutHolderName: text('payout_holder_name'),
  bankAccountMasked: text('bank_account_masked'),
  bankIfscMasked: text('bank_ifsc_masked'),
  pennyDropStatus: text('penny_drop_status').notNull(),
  bankLockedAt: text('bank_locked_at'),
  bankEmergencyFreezeUntil: text('bank_emergency_freeze_until'),
  coupleFeeCapPaise: integer('couple_fee_cap_paise').notNull().default(499900),
  coupleFeesChargedPaise: integer('couple_fees_charged_paise').notNull().default(0),
  giftingOpensAt: text('gifting_opens_at').notNull(),
  giftingClosesAt: text('gifting_closes_at').notNull(),
  kycRawPurgeScheduledAt: text('kyc_raw_purge_scheduled_at'),
  kycRawPurgedAt: text('kyc_raw_purged_at'),
  venueFingerprintHash: text('venue_fingerprint_hash').notNull(),
  referralCode: text('referral_code'),
  actionRequiredReason: text('action_required_reason'),
  createdAt: text('created_at').notNull(),
});

export const kycDocuments = sqliteTable('kyc_documents', {
  id: text('id').primaryKey(),
  weddingId: text('wedding_id').notNull(),
  docType: text('doc_type').notNull(),
  r2ObjectKey: text('r2_object_key'),
  fileName: text('file_name'),
  extractedRefId: text('extracted_ref_id').notNull(),
  status: text('status').notNull(),
  reviewedBy: text('reviewed_by'),
  reviewedAt: text('reviewed_at'),
  rejectionReason: text('rejection_reason'),
  purgedAt: text('purged_at'),
  uploadedAt: text('uploaded_at').notNull(),
});

export const weddingEvents = sqliteTable('wedding_events', {
  id: text('id').primaryKey(),
  weddingId: text('wedding_id').notNull(),
  title: text('title').notNull(),
  startTime: text('start_time').notNull(),
  venueName: text('venue_name').notNull(),
  mapsUrl: text('maps_url').notNull(),
  dressCode: text('dress_code'),
  displayOrder: integer('display_order').notNull(),
});

export const rsvpEntries = sqliteTable('rsvp_entries', {
  id: text('id').primaryKey(),
  weddingId: text('wedding_id').notNull(),
  guestName: text('guest_name').notNull(),
  guestPhone: text('guest_phone').notNull(),
  headcount: integer('headcount').notNull(),
  attendingEventIdsJson: text('attending_event_ids_json').notNull(),
  notes: text('notes'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at'),
});

export const weddingGoals = sqliteTable('wedding_goals', {
  id: text('id').primaryKey(),
  weddingId: text('wedding_id').notNull(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  iconKey: text('icon_key').notNull(),
  targetPaise: integer('target_paise'),
  displayOrder: integer('display_order').notNull(),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
});

export const giftOrders = sqliteTable('gift_orders', {
  id: text('id').primaryKey(),
  weddingId: text('wedding_id').notNull(),
  guestName: text('guest_name').notNull(),
  guestPhone: text('guest_phone').notNull(),
  guestEmail: text('guest_email'),
  guestPanEncrypted: text('guest_pan_encrypted'),
  relationship: text('relationship').notNull(),
  blessingMessage: text('blessing_message').notNull(),
  giftTotalPaise: integer('gift_total_paise').notNull(),
  platformFeePaise: integer('platform_fee_paise').notNull(),
  gstOnFeePaise: integer('gst_on_fee_paise').notNull(),
  coupleSettlementPaise: integer('couple_settlement_paise').notNull(),
  totalPayablePaise: integer('total_payable_paise').notNull(),
  feeBearer: text('fee_bearer').notNull(),
  feeWaiverReason: text('fee_waiver_reason').notNull(),
  paProvider: text('pa_provider').notNull(),
  paOrderId: text('pa_order_id').notNull(),
  paPaymentId: text('pa_payment_id'),
  bankUtr: text('bank_utr'),
  settlementUtr: text('settlement_utr'),
  status: text('status').notNull(),
  refundReason: text('refund_reason'),
  refundRequestedAt: text('refund_requested_at'),
  refundedAt: text('refunded_at'),
  createdAt: text('created_at').notNull(),
  capturedAt: text('captured_at'),
  settledAt: text('settled_at'),
});

export const goalAllocations = sqliteTable('goal_allocations', {
  id: text('id').primaryKey(),
  giftOrderId: text('gift_order_id').notNull(),
  goalId: text('goal_id').notNull(),
  amountPaise: integer('amount_paise').notNull(),
});

export const auditLogs = sqliteTable('audit_logs', {
  id: text('id').primaryKey(),
  actorId: text('actor_id'),
  actorRole: text('actor_role').notNull(),
  weddingId: text('wedding_id'),
  action: text('action').notNull(),
  metadataJson: text('metadata_json').notNull(),
  ipAddress: text('ip_address').notNull(),
  createdAt: text('created_at').notNull(),
});

export const reconciliationExceptions = sqliteTable('reconciliation_exceptions', {
  id: text('id').primaryKey(),
  weddingId: text('wedding_id').notNull(),
  orderId: text('order_id'),
  type: text('type').notNull(),
  severity: text('severity').notNull(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  status: text('status').notNull(),
  detectedAt: text('detected_at').notNull(),
  resolvedAt: text('resolved_at'),
  resolvedBy: text('resolved_by'),
  resolutionNote: text('resolution_note'),
});

export const emailOutbox = sqliteTable('email_outbox', {
  id: text('id').primaryKey(),
  toEmail: text('to_email').notNull(),
  subject: text('subject').notNull(),
  bodyText: text('body_text').notNull(),
  status: text('status').notNull(),
  attempts: integer('attempts').notNull().default(0),
  lastError: text('last_error'),
  sentAt: text('sent_at'),
  createdAt: text('created_at').notNull(),
});
