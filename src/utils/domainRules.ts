import type {
  GiftOrder,
  GiftOrderStatus,
  GoalAllocation,
  PlatformState,
  RsvpEntry,
  Wedding,
  WeddingGoal,
  WeddingStatus,
} from '../types/platform.ts';
import {
  DONOR_PAN_THRESHOLD_PAISE,
  MAX_GOALS_PER_WEDDING,
  PER_DONOR_CUMULATIVE_CAP_PAISE,
  rupeesToPaise,
  TYPO_CONFIRMATION_THRESHOLD_PAISE,
} from './money.ts';

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const WEDDING_TRANSITIONS: Record<WeddingStatus, readonly WeddingStatus[]> = {
  DRAFT: ['KYC_PENDING', 'CANCELLED'],
  KYC_PENDING: ['ACTION_REQUIRED', 'LIVE', 'CANCELLED'],
  ACTION_REQUIRED: ['KYC_PENDING', 'LIVE', 'CANCELLED'],
  LIVE: ['LOCKED', 'CANCELLED'],
  LOCKED: [],
  CANCELLED: [],
};

const ORDER_TRANSITIONS: Record<GiftOrderStatus, readonly GiftOrderStatus[]> = {
  PENDING: ['CAPTURED', 'FAILED'],
  CAPTURED: ['SETTLED', 'REFUND_REQUESTED', 'REFUNDED'],
  SETTLED: ['REFUND_REQUESTED'],
  FAILED: [],
  REFUND_REQUESTED: ['REFUNDED'],
  REFUNDED: [],
};

export function requiresTypoConfirmation(giftTotalPaise: number): boolean {
  return giftTotalPaise > TYPO_CONFIRMATION_THRESHOLD_PAISE;
}

export function requiresDonorPan(
  singleGiftPaise: number,
  priorCumulativeGuestPaise: number = 0,
): boolean {
  return singleGiftPaise + priorCumulativeGuestPaise > DONOR_PAN_THRESHOLD_PAISE;
}

export function exceedsPerDonorCumulativeCap(
  singleGiftPaise: number,
  priorCumulativeGuestPaise: number = 0,
): boolean {
  return singleGiftPaise + priorCumulativeGuestPaise > PER_DONOR_CUMULATIVE_CAP_PAISE;
}

export function normalizeIndianPhone(phone: string): string | null {
  const digits = phone.replace(/\D/g, '');
  let tenDigits = '';
  if (digits.length === 10) {
    tenDigits = digits;
  } else if (digits.length === 11 && digits.startsWith('0')) {
    tenDigits = digits.slice(1);
  } else if (digits.length === 12 && digits.startsWith('91')) {
    tenDigits = digits.slice(2);
  } else {
    return null;
  }
  if (!/^[6-9]\d{9}$/.test(tenDigits)) {
    return null;
  }
  return `+91${tenDigits}`;
}

export function isValidIndianPan(pan: string): boolean {
  return /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan.trim().toUpperCase());
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function escapeCsvCell(value: string): string {
  const sanitized = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  const escaped = sanitized.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function sanitizeHttpUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function computeEvenSplitCart(
  goalIds: string[],
  currentCart: Record<string, number>,
): Record<string, number> {
  if (goalIds.length === 0) {
    return {};
  }
  const existingTotalPaise = goalIds.reduce(
    (sum, id) => sum + (currentCart[id] ?? 0),
    0,
  );
  const targetTotalPaise =
    existingTotalPaise > 0 ? existingTotalPaise : goalIds.length * 100_100;
  const totalRupees = Math.max(1, Math.round(targetTotalPaise / 100));
  const baseRupees = Math.floor(totalRupees / goalIds.length);
  const extraGoals = totalRupees % goalIds.length;

  const nextCart: Record<string, number> = {};
  goalIds.forEach((goalId, idx) => {
    const rupees = baseRupees + (idx < extraGoals ? 1 : 0);
    if (rupees > 0) {
      nextCart[goalId] = rupeesToPaise(rupees);
    }
  });
  return nextCart;
}

export function maskPan(pan: string): string {
  const normalized = pan.trim().toUpperCase();
  if (!isValidIndianPan(normalized)) {
    throw new Error('Invalid Indian PAN format');
  }
  return `PAN_ENC_${normalized.slice(0, 5)}****${normalized.slice(-1)}`;
}

export function hashPin(pin: string): string {
  const trimmed = pin.trim();
  let hash = 0x811c9dc5;
  for (let i = 0; i < trimmed.length; i += 1) {
    hash ^= trimmed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const hex = (hash >>> 0).toString(16).padStart(8, '0');
  return `pin_fnv1a_${hex}`;
}

export function verifyPin(pin: string, pinHash: string | null): boolean {
  if (!pinHash) {
    return true;
  }
  return hashPin(pin.trim()) === pinHash;
}

export function validateGoalAllocations(
  allocations: Array<{ goalId: string; amountPaise: number }>,
  weddingGoals: WeddingGoal[],
): { valid: boolean; giftTotalPaise: number; errors: string[] } {
  const errors: string[] = [];

  if (allocations.length === 0) {
    errors.push('Select at least 1 goal allocation.');
  }
  if (allocations.length > MAX_GOALS_PER_WEDDING) {
    errors.push(`Cannot allocate across more than ${MAX_GOALS_PER_WEDDING} goals.`);
  }

  const seenGoalIds = new Set<string>();
  const activeGoalMap = new Map(
    weddingGoals.filter((g) => g.isActive).map((g) => [g.id, g]),
  );

  let giftTotalPaise = 0;
  for (const item of allocations) {
    if (seenGoalIds.has(item.goalId)) {
      errors.push(`Duplicate goal allocation for goalId: ${item.goalId}`);
    }
    seenGoalIds.add(item.goalId);

    if (!activeGoalMap.has(item.goalId)) {
      errors.push(`Goal ${item.goalId} is not an active goal for this wedding.`);
    }

    if (!Number.isSafeInteger(item.amountPaise) || item.amountPaise <= 0) {
      errors.push(`Allocation amount for goal ${item.goalId} must be a positive safe integer in paise.`);
    } else {
      giftTotalPaise += item.amountPaise;
    }
  }

  return {
    valid: errors.length === 0,
    giftTotalPaise,
    errors,
  };
}

export function validateMaxGoals(
  existingGoals: WeddingGoal[],
  candidate: { id?: string; displayOrder: number; isActive: boolean },
): { valid: boolean; error?: string } {
  if (!Number.isInteger(candidate.displayOrder) || candidate.displayOrder < 1 || candidate.displayOrder > MAX_GOALS_PER_WEDDING) {
    return {
      valid: false,
      error: `displayOrder must be an integer between 1 and ${MAX_GOALS_PER_WEDDING}.`,
    };
  }

  const otherGoals = existingGoals.filter((g) => g.id !== candidate.id);
  const resultingActiveCount =
    otherGoals.filter((g) => g.isActive).length + (candidate.isActive ? 1 : 0);

  if (resultingActiveCount > MAX_GOALS_PER_WEDDING) {
    return {
      valid: false,
      error: `A wedding can have at most ${MAX_GOALS_PER_WEDDING} active goals.`,
    };
  }

  if (candidate.isActive) {
    const collidingOrder = otherGoals.find(
      (g) => g.isActive && g.displayOrder === candidate.displayOrder,
    );
    if (collidingOrder) {
      return {
        valid: false,
        error: `displayOrder ${candidate.displayOrder} is already occupied by active goal "${collidingOrder.title}".`,
      };
    }
  }

  return { valid: true };
}

export function isBankAccountMutable(
  wedding: Pick<Wedding, 'status' | 'bankLockedAt'>,
): boolean {
  return (
    wedding.bankLockedAt === null &&
    (wedding.status === 'DRAFT' ||
      wedding.status === 'KYC_PENDING' ||
      wedding.status === 'ACTION_REQUIRED')
  );
}

export function canTransitionWeddingStatus(from: WeddingStatus, to: WeddingStatus): boolean {
  return WEDDING_TRANSITIONS[from].includes(to);
}

export function canTransitionOrderStatus(from: GiftOrderStatus, to: GiftOrderStatus): boolean {
  return ORDER_TRANSITIONS[from].includes(to);
}

export function canAcceptGifts(
  wedding: Pick<Wedding, 'status' | 'bankLockedAt' | 'giftingOpensAt' | 'giftingClosesAt'>,
  nowIso: string = new Date().toISOString(),
): { allowed: boolean; reason?: string } {
  if (wedding.status !== 'LIVE') {
    return {
      allowed: false,
      reason: `Wedding is currently ${wedding.status}; gifts are accepted only when LIVE.`,
    };
  }
  if (wedding.bankLockedAt === null) {
    return {
      allowed: false,
      reason: 'Payout bank account is not verified and locked yet.',
    };
  }

  const nowMs = Date.parse(nowIso);
  const opensMs = Date.parse(wedding.giftingOpensAt);
  const closesMs = Date.parse(wedding.giftingClosesAt);

  if (Number.isNaN(nowMs) || Number.isNaN(opensMs) || Number.isNaN(closesMs)) {
    return {
      allowed: false,
      reason: 'Invalid gifting window timestamp.',
    };
  }
  if (nowMs < opensMs) {
    return {
      allowed: false,
      reason: 'Gifting window has not opened yet (opens T-30 days before wedding).',
    };
  }
  if (nowMs > closesMs) {
    return {
      allowed: false,
      reason: 'Gifting window has closed (T+15 days post-wedding).',
    };
  }

  return { allowed: true };
}

export function isWithinTypoRefundWindow(
  capturedAtIso: string,
  nowIso: string = new Date().toISOString(),
): boolean {
  const capturedMs = Date.parse(capturedAtIso);
  const nowMs = Date.parse(nowIso);
  if (Number.isNaN(capturedMs) || Number.isNaN(nowMs) || nowMs < capturedMs) {
    return false;
  }
  return nowMs - capturedMs <= TWENTY_FOUR_HOURS_MS;
}

export function isPostWeddingAutoLockDue(
  wedding: Pick<Wedding, 'status' | 'giftingClosesAt'>,
  nowIso: string = new Date().toISOString(),
): boolean {
  if (wedding.status !== 'LIVE') {
    return false;
  }
  const closesMs = Date.parse(wedding.giftingClosesAt);
  const nowMs = Date.parse(nowIso);
  if (Number.isNaN(closesMs) || Number.isNaN(nowMs)) {
    return false;
  }
  return nowMs >= closesMs;
}

export function isDpdpRawKycPurgeDue(
  wedding: Pick<Wedding, 'status' | 'kycRawPurgeScheduledAt' | 'kycRawPurgedAt'>,
  nowIso: string = new Date().toISOString(),
): boolean {
  if (wedding.status !== 'LOCKED' && wedding.status !== 'CANCELLED') {
    return false;
  }
  if (wedding.kycRawPurgedAt !== null || wedding.kycRawPurgeScheduledAt === null) {
    return false;
  }
  const scheduledMs = Date.parse(wedding.kycRawPurgeScheduledAt);
  const nowMs = Date.parse(nowIso);
  if (Number.isNaN(scheduledMs) || Number.isNaN(nowMs)) {
    return false;
  }
  return nowMs >= scheduledMs;
}

function formatIstDateOnly(ms: number): string {
  // Shift by +05:30 to extract calendar YYYY-MM-DD in IST
  const istMs = ms + 330 * 60 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

export function computeGiftingWindow(weddingDate: string): {
  giftingOpensAt: string;
  giftingClosesAt: string;
  kycRawPurgeScheduledAt: string;
} {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(weddingDate);
  if (!match) {
    throw new Error('weddingDate must be formatted as YYYY-MM-DD');
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    utcCheck.getUTCFullYear() !== year ||
    utcCheck.getUTCMonth() + 1 !== month ||
    utcCheck.getUTCDate() !== day
  ) {
    throw new Error(`Invalid calendar weddingDate: ${weddingDate}`);
  }
  const baseMs = Date.parse(`${weddingDate}T00:00:00+05:30`);
  if (Number.isNaN(baseMs)) {
    throw new Error(`Invalid weddingDate: ${weddingDate}`);
  }

  const opensDate = formatIstDateOnly(baseMs - 30 * DAY_MS);
  const closesDate = formatIstDateOnly(baseMs + 15 * DAY_MS);
  const purgeDate = formatIstDateOnly(baseMs + 45 * DAY_MS);

  return {
    giftingOpensAt: `${opensDate}T00:00:00+05:30`,
    giftingClosesAt: `${closesDate}T23:59:59+05:30`,
    kycRawPurgeScheduledAt: `${purgeDate}T23:59:59+05:30`,
  };
}

export interface WeddingSummaryMetrics {
  weddingId: string;
  capturedGmvPaise: number;
  settledPaise: number;
  capturedPendingSettlementPaise: number;
  pendingOrderPaise: number;
  refundedPaise: number;
  platformFeeEarnedPaise: number;
  gstOnFeePaise: number;
  coupleNetSettlementPaise: number;
  capProgressPct: number;
  remainingCapPaise: number;
  rsvpCount: number;
  totalHeadcount: number;
  activeGoalCount: number;
  orderCount: number;
  goalRaisedPaiseMap: Record<string, number>;
}

export function computeWeddingSummaryMetrics(
  wedding: Wedding,
  orders: GiftOrder[],
  rsvps: RsvpEntry[],
  goals: WeddingGoal[],
  allocations: GoalAllocation[],
): WeddingSummaryMetrics {
  const weddingOrders = orders.filter((o) => o.weddingId === wedding.id);
  const weddingRsvps = rsvps.filter((r) => r.weddingId === wedding.id);
  const weddingGoals = goals.filter((g) => g.weddingId === wedding.id);

  let capturedGmvPaise = 0;
  let settledPaise = 0;
  let capturedPendingSettlementPaise = 0;
  let pendingOrderPaise = 0;
  let refundedPaise = 0;
  let platformFeeEarnedPaise = 0;
  let gstOnFeePaise = 0;
  let coupleNetSettlementPaise = 0;

  const activeOrderIds = new Set<string>();

  for (const order of weddingOrders) {
    if (order.status === 'CAPTURED' || order.status === 'SETTLED' || order.status === 'REFUND_REQUESTED') {
      capturedGmvPaise += order.giftTotalPaise;
      platformFeeEarnedPaise += order.platformFeePaise;
      gstOnFeePaise += order.gstOnFeePaise;
      coupleNetSettlementPaise += order.coupleSettlementPaise;
      activeOrderIds.add(order.id);
      if (order.status === 'SETTLED') {
        settledPaise += order.coupleSettlementPaise;
      } else {
        capturedPendingSettlementPaise += order.coupleSettlementPaise;
      }
    } else if (order.status === 'PENDING') {
      pendingOrderPaise += order.giftTotalPaise;
    } else if (order.status === 'REFUNDED') {
      refundedPaise += order.giftTotalPaise;
    }
  }

  const goalRaisedPaiseMap: Record<string, number> = {};
  for (const goal of weddingGoals) {
    goalRaisedPaiseMap[goal.id] = 0;
  }
  for (const alloc of allocations) {
    if (activeOrderIds.has(alloc.giftOrderId)) {
      goalRaisedPaiseMap[alloc.goalId] = (goalRaisedPaiseMap[alloc.goalId] ?? 0) + alloc.amountPaise;
    }
  }

  const totalHeadcount = weddingRsvps.reduce((sum, r) => sum + r.headcount, 0);
  const activeGoalCount = weddingGoals.filter((g) => g.isActive).length;
  const remainingCapPaise = Math.max(0, wedding.coupleFeeCapPaise - wedding.coupleFeesChargedPaise);
  const capProgressPct =
    wedding.coupleFeeCapPaise > 0
      ? Math.min(
          100,
          Math.round((wedding.coupleFeesChargedPaise / wedding.coupleFeeCapPaise) * 1000) / 10,
        )
      : 100;

  return {
    weddingId: wedding.id,
    capturedGmvPaise,
    settledPaise,
    capturedPendingSettlementPaise,
    pendingOrderPaise,
    refundedPaise,
    platformFeeEarnedPaise,
    gstOnFeePaise,
    coupleNetSettlementPaise,
    capProgressPct,
    remainingCapPaise,
    rsvpCount: weddingRsvps.length,
    totalHeadcount,
    activeGoalCount,
    orderCount: weddingOrders.length,
    goalRaisedPaiseMap,
  };
}

const VALID_SURFACES = new Set(['guest', 'couple', 'admin']);
const VALID_THEMES = new Set([
  'royal_maroon_gold',
  'modern_minimalist_ivory',
  'south_indian_temple_gold',
]);
const VALID_WEDDING_STATUSES = new Set([
  'DRAFT',
  'KYC_PENDING',
  'ACTION_REQUIRED',
  'LIVE',
  'LOCKED',
  'CANCELLED',
]);
const VALID_PENNY_DROP_STATUSES = new Set([
  'NOT_STARTED',
  'MATCHED',
  'MISMATCH',
  'FAILED',
]);
const VALID_ORDER_STATUSES = new Set([
  'PENDING',
  'CAPTURED',
  'SETTLED',
  'FAILED',
  'REFUND_REQUESTED',
  'REFUNDED',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isValidWeddingEntry(w: unknown): w is Wedding {
  if (!isRecord(w)) {
    return false;
  }
  return (
    isNonEmptyString(w.id) &&
    typeof w.ownerUserId === 'string' &&
    typeof w.slug === 'string' &&
    typeof w.brideName === 'string' &&
    typeof w.groomName === 'string' &&
    typeof w.weddingDate === 'string' &&
    typeof w.city === 'string' &&
    isNullableString(w.storySubtitle) &&
    typeof w.themeId === 'string' &&
    VALID_THEMES.has(w.themeId) &&
    isNullableString(w.pinHash) &&
    typeof w.showGoalProgress === 'boolean' &&
    typeof w.status === 'string' &&
    VALID_WEDDING_STATUSES.has(w.status) &&
    isNullableString(w.paVendorId) &&
    isNullableString(w.payoutHolderName) &&
    isNullableString(w.bankAccountMasked) &&
    isNullableString(w.bankIfscMasked) &&
    typeof w.pennyDropStatus === 'string' &&
    VALID_PENNY_DROP_STATUSES.has(w.pennyDropStatus) &&
    isNullableString(w.bankLockedAt) &&
    isNullableString(w.bankEmergencyFreezeUntil) &&
    typeof w.coupleFeeCapPaise === 'number' &&
    Number.isSafeInteger(w.coupleFeeCapPaise) &&
    w.coupleFeeCapPaise >= 0 &&
    typeof w.coupleFeesChargedPaise === 'number' &&
    Number.isSafeInteger(w.coupleFeesChargedPaise) &&
    w.coupleFeesChargedPaise >= 0 &&
    typeof w.giftingOpensAt === 'string' &&
    typeof w.giftingClosesAt === 'string' &&
    isNullableString(w.kycRawPurgeScheduledAt) &&
    isNullableString(w.kycRawPurgedAt) &&
    typeof w.venueFingerprintHash === 'string' &&
    isNullableString(w.referralCode) &&
    isNullableString(w.actionRequiredReason) &&
    typeof w.createdAt === 'string'
  );
}

function areValidRecordsWithStringFields(
  arr: unknown,
  requiredStrings: readonly string[],
  nullableStrings: readonly string[] = [],
): arr is Array<Record<string, unknown>> {
  if (!Array.isArray(arr)) {
    return false;
  }
  return arr.every((item) => {
    if (!isRecord(item)) {
      return false;
    }
    return (
      requiredStrings.every((key) => typeof item[key] === 'string') &&
      nullableStrings.every((key) => isNullableString(item[key]))
    );
  });
}

export function isValidPersistedState(candidate: unknown): candidate is PlatformState {
  if (!isRecord(candidate)) {
    return false;
  }
  if (
    candidate.schemaVersion !== 1 ||
    typeof candidate.activeSurface !== 'string' ||
    !VALID_SURFACES.has(candidate.activeSurface) ||
    typeof candidate.gstRegisteredMode !== 'boolean' ||
    typeof candidate.lastUpdatedAt !== 'string'
  ) {
    return false;
  }

  if (
    !Array.isArray(candidate.weddings) ||
    candidate.weddings.length === 0 ||
    !candidate.weddings.every(isValidWeddingEntry)
  ) {
    return false;
  }

  if (
    typeof candidate.activeWeddingId !== 'string' ||
    !candidate.weddings.some((w) => w.id === candidate.activeWeddingId)
  ) {
    return false;
  }

  if (
    !areValidRecordsWithStringFields(
      candidate.users,
      ['id', 'phone', 'fullName', 'role', 'createdAt'],
      ['email'],
    ) ||
    !areValidRecordsWithStringFields(
      candidate.kycDocuments,
      ['id', 'weddingId', 'docType', 'extractedRefId', 'status', 'uploadedAt'],
      ['r2ObjectKey', 'fileName', 'reviewedBy', 'reviewedAt', 'rejectionReason', 'purgedAt'],
    ) ||
    !areValidRecordsWithStringFields(
      candidate.events,
      ['id', 'weddingId', 'title', 'startTime', 'venueName', 'mapsUrl'],
      ['dressCode'],
    ) ||
    !areValidRecordsWithStringFields(
      candidate.rsvps,
      ['id', 'weddingId', 'guestName', 'guestPhone', 'createdAt'],
      ['notes', 'updatedAt'],
    ) ||
    !areValidRecordsWithStringFields(
      candidate.goals,
      ['id', 'weddingId', 'title', 'description', 'iconKey'],
    ) ||
    !areValidRecordsWithStringFields(
      candidate.giftOrders,
      [
        'id',
        'weddingId',
        'guestName',
        'guestPhone',
        'relationship',
        'blessingMessage',
        'feeBearer',
        'feeWaiverReason',
        'paProvider',
        'paOrderId',
        'status',
        'createdAt',
      ],
      [
        'guestEmail',
        'guestPanEncrypted',
        'paPaymentId',
        'bankUtr',
        'settlementUtr',
        'refundReason',
        'refundRequestedAt',
        'refundedAt',
        'capturedAt',
        'settledAt',
      ],
    ) ||
    !areValidRecordsWithStringFields(candidate.goalAllocations, ['id', 'giftOrderId', 'goalId']) ||
    !areValidRecordsWithStringFields(
      candidate.auditLogs,
      ['id', 'actorRole', 'action', 'ipAddress', 'createdAt'],
      ['actorId', 'weddingId'],
    ) ||
    !areValidRecordsWithStringFields(
      candidate.exceptions,
      ['id', 'weddingId', 'type', 'severity', 'title', 'description', 'status', 'detectedAt'],
      ['orderId', 'resolvedAt', 'resolvedBy', 'resolutionNote'],
    )
  ) {
    return false;
  }

  const eventsOk = candidate.events.every(
    (e) =>
      isRecord(e) &&
      typeof e.displayOrder === 'number' &&
      Number.isInteger(e.displayOrder),
  );
  const rsvpsOk = candidate.rsvps.every(
    (r) =>
      isRecord(r) &&
      Array.isArray(r.attendingEventIds) &&
      r.attendingEventIds.every((id) => typeof id === 'string') &&
      typeof r.headcount === 'number' &&
      Number.isInteger(r.headcount) &&
      r.headcount >= 1,
  );
  const goalsOk = candidate.goals.every(
    (g) =>
      isRecord(g) &&
      typeof g.isActive === 'boolean' &&
      typeof g.displayOrder === 'number' &&
      Number.isInteger(g.displayOrder) &&
      g.displayOrder >= 1 &&
      g.displayOrder <= 5 &&
      (g.targetPaise === null ||
        (typeof g.targetPaise === 'number' &&
          Number.isSafeInteger(g.targetPaise) &&
          g.targetPaise > 0)),
  );
  const ordersOk = candidate.giftOrders.every(
    (o) =>
      isRecord(o) &&
      (o.feeBearer === 'GUEST' || o.feeBearer === 'COUPLE') &&
      typeof o.status === 'string' &&
      VALID_ORDER_STATUSES.has(o.status) &&
      typeof o.giftTotalPaise === 'number' &&
      Number.isSafeInteger(o.giftTotalPaise) &&
      o.giftTotalPaise >= 0 &&
      typeof o.platformFeePaise === 'number' &&
      Number.isSafeInteger(o.platformFeePaise) &&
      o.platformFeePaise >= 0 &&
      typeof o.gstOnFeePaise === 'number' &&
      Number.isSafeInteger(o.gstOnFeePaise) &&
      o.gstOnFeePaise >= 0 &&
      typeof o.coupleSettlementPaise === 'number' &&
      Number.isSafeInteger(o.coupleSettlementPaise) &&
      o.coupleSettlementPaise >= 0 &&
      typeof o.totalPayablePaise === 'number' &&
      Number.isSafeInteger(o.totalPayablePaise) &&
      o.totalPayablePaise >= 0,
  );
  const allocsOk = candidate.goalAllocations.every(
    (a) =>
      isRecord(a) &&
      typeof a.amountPaise === 'number' &&
      Number.isSafeInteger(a.amountPaise) &&
      a.amountPaise >= 0,
  );
  const auditLogsOk = candidate.auditLogs.every(
    (l) => isRecord(l) && isRecord(l.metadataJson),
  );
  const exceptionsOk = candidate.exceptions.every(
    (ex) =>
      isRecord(ex) &&
      (ex.status === 'OPEN' || ex.status === 'RESOLVED') &&
      (ex.severity === 'HIGH' || ex.severity === 'MEDIUM' || ex.severity === 'LOW'),
  );

  return eventsOk && rsvpsOk && goalsOk && ordersOk && allocsOk && auditLogsOk && exceptionsOk;
}
