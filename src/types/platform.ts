export type UserRole = 'COUPLE' | 'ADMIN';
export type SurfaceMode = 'guest' | 'couple' | 'admin';

export type ThemeId =
  | 'royal_maroon_gold'
  | 'modern_minimalist_ivory'
  | 'south_indian_temple_gold';

export type WeddingStatus =
  | 'DRAFT'
  | 'KYC_PENDING'
  | 'ACTION_REQUIRED'
  | 'LIVE'
  | 'LOCKED'
  | 'CANCELLED';

export type PennyDropStatus = 'NOT_STARTED' | 'MATCHED' | 'MISMATCH' | 'FAILED';

export type KycDocType =
  | 'DIGILOCKER_TOKEN'
  | 'BRIDE_PAN'
  | 'GROOM_PAN'
  | 'BRIDE_AADHAAR_SELFIE'
  | 'GROOM_AADHAAR_SELFIE'
  | 'BANK_PENNY_DROP'
  | 'VENUE_INVOICE'
  | 'MARRIAGE_NOTICE'
  | 'VENDOR_INVOICE';

export type KycDocStatus = 'PENDING' | 'VERIFIED' | 'REJECTED' | 'PURGED';

export type GoalIconKey =
  | 'honeymoon'
  | 'car'
  | 'home'
  | 'kitchen'
  | 'date_night'
  | 'art'
  | 'wellness'
  | 'charity'
  | 'travel'
  | 'custom';

export type GoalDisplayOrder = 1 | 2 | 3 | 4 | 5;

export type FeeBearer = 'GUEST' | 'COUPLE';
export type FeeWaiverReason = 'NONE' | 'PARTIAL_CAP_APPLIED' | 'WAIVED_CAP_REACHED';
export type PaymentAggregatorProvider = 'CASHFREE_EASY_SPLIT' | 'RAZORPAY_ROUTE';

export type GiftOrderStatus =
  | 'PENDING'
  | 'CAPTURED'
  | 'SETTLED'
  | 'FAILED'
  | 'REFUND_REQUESTED'
  | 'REFUNDED';

export type AuditActorRole = 'COUPLE' | 'ADMIN' | 'SYSTEM' | 'WEBHOOK';

export type ExceptionType =
  | 'STUCK_PENDING'
  | 'SETTLEMENT_FAILED'
  | 'WEBHOOK_MISMATCH'
  | 'PENDING_REFUND_REQUEST'
  | 'VELOCITY_FRAUD_ALERT'
  | 'VENUE_FINGERPRINT_COLLISION';

export interface User {
  id: string;
  phone: string;
  email: string | null;
  fullName: string;
  role: UserRole;
  createdAt: string;
}

export interface Wedding {
  id: string;
  ownerUserId: string;
  slug: string;
  brideName: string;
  groomName: string;
  weddingDate: string;
  city: string;
  storySubtitle: string | null;
  themeId: ThemeId;
  pinHash: string | null;
  showGoalProgress: boolean;
  status: WeddingStatus;
  paVendorId: string | null;
  payoutHolderName: string | null;
  bankAccountMasked: string | null;
  bankIfscMasked: string | null;
  pennyDropStatus: PennyDropStatus;
  bankLockedAt: string | null;
  bankEmergencyFreezeUntil: string | null;
  coupleFeeCapPaise: number;
  coupleFeesChargedPaise: number;
  giftingOpensAt: string;
  giftingClosesAt: string;
  kycRawPurgeScheduledAt: string | null;
  kycRawPurgedAt: string | null;
  venueFingerprintHash: string;
  referralCode: string | null;
  actionRequiredReason: string | null;
  createdAt: string;
}

export interface KycDocument {
  id: string;
  weddingId: string;
  docType: KycDocType;
  r2ObjectKey: string | null;
  fileName: string | null;
  extractedRefId: string;
  status: KycDocStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
  purgedAt: string | null;
  uploadedAt: string;
}

export interface WeddingEvent {
  id: string;
  weddingId: string;
  title: string;
  startTime: string;
  venueName: string;
  mapsUrl: string;
  dressCode: string | null;
  displayOrder: number;
}

export interface RsvpEntry {
  id: string;
  weddingId: string;
  guestName: string;
  guestPhone: string;
  headcount: number;
  attendingEventIds: string[];
  notes: string | null;
  createdAt: string;
  updatedAt: string | null;
}

export interface WeddingGoal {
  id: string;
  weddingId: string;
  title: string;
  description: string;
  iconKey: GoalIconKey;
  targetPaise: number | null;
  displayOrder: GoalDisplayOrder;
  isActive: boolean;
}

export interface GiftOrder {
  id: string;
  weddingId: string;
  guestName: string;
  guestPhone: string;
  guestEmail: string | null;
  guestPanEncrypted: string | null;
  relationship: string;
  blessingMessage: string;
  giftTotalPaise: number;
  platformFeePaise: number;
  gstOnFeePaise: number;
  coupleSettlementPaise: number;
  totalPayablePaise: number;
  feeBearer: FeeBearer;
  feeWaiverReason: FeeWaiverReason;
  paProvider: PaymentAggregatorProvider;
  paOrderId: string;
  paPaymentId: string | null;
  bankUtr: string | null;
  settlementUtr: string | null;
  status: GiftOrderStatus;
  refundReason: string | null;
  refundRequestedAt: string | null;
  refundedAt: string | null;
  createdAt: string;
  capturedAt: string | null;
  settledAt: string | null;
}

export interface GoalAllocation {
  id: string;
  giftOrderId: string;
  goalId: string;
  amountPaise: number;
}

export interface AuditLogEntry {
  id: string;
  actorId: string | null;
  actorRole: AuditActorRole;
  weddingId: string | null;
  action: string;
  metadataJson: Record<string, unknown>;
  ipAddress: string;
  createdAt: string;
}

export interface ReconciliationException {
  id: string;
  weddingId: string;
  orderId: string | null;
  type: ExceptionType;
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  title: string;
  description: string;
  status: 'OPEN' | 'RESOLVED';
  detectedAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
  resolutionNote: string | null;
}

export interface PlatformState {
  schemaVersion: number;
  activeSurface: SurfaceMode;
  activeWeddingId: string;
  gstRegisteredMode: boolean;
  users: User[];
  weddings: Wedding[];
  kycDocuments: KycDocument[];
  events: WeddingEvent[];
  rsvps: RsvpEntry[];
  goals: WeddingGoal[];
  giftOrders: GiftOrder[];
  goalAllocations: GoalAllocation[];
  auditLogs: AuditLogEntry[];
  exceptions: ReconciliationException[];
  lastUpdatedAt: string;
}
