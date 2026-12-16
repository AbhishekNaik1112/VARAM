import { DEMO_REFERENCE_DATE } from '../data/seedData.ts';
import type {
  AuditActorRole,
  AuditLogEntry,
  FeeBearer,
  GiftOrder,
  GoalAllocation,
  GoalDisplayOrder,
  GoalIconKey,
  PennyDropStatus,
  PlatformState,
  RsvpEntry,
  SurfaceMode,
  ThemeId,
  WeddingEvent,
  WeddingGoal,
} from '../types/platform.ts';
import {
  calculateFeeSplit,
  TYPO_CONFIRMATION_THRESHOLD_PAISE,
  type FeeSplitResult,
} from '../utils/money.ts';
import {
  canAcceptGifts,
  canTransitionOrderStatus,
  canTransitionWeddingStatus,
  computeGiftingWindow,
  exceedsPerDonorCumulativeCap,
  hashPin,
  isBankAccountMutable,
  isValidEmail,
  isValidIndianPan,
  isWithinTypoRefundWindow,
  maskPan,
  normalizeIndianPhone,
  requiresDonorPan,
  sanitizeHttpUrl,
  validateGoalAllocations,
  validateMaxGoals,
} from '../utils/domainRules.ts';

export interface RsvpInput {
  guestName: string;
  guestPhone: string;
  headcount: number;
  attendingEventIds: string[];
  notes?: string | null;
}

export interface GiftCheckoutAllocationInput {
  goalId: string;
  amountPaise: number;
}

export interface GiftCheckoutPayload {
  weddingId: string;
  guestName: string;
  guestPhone: string;
  guestEmail?: string | null;
  guestPan?: string | null;
  relationship: string;
  blessingMessage?: string;
  feeBearer: FeeBearer;
  allocations: GiftCheckoutAllocationInput[];
  typoConfirmed?: boolean;
  outcome?: 'CAPTURED' | 'FAILED';
}

export interface WeddingSettingsPatch {
  brideName?: string;
  groomName?: string;
  weddingDate?: string;
  city?: string;
  storySubtitle?: string | null;
  themeId?: ThemeId;
  pin?: string | null;
  showGoalProgress?: boolean;
  referralCode?: string | null;
  events?: WeddingEvent[];
  payoutHolderName?: string | null;
  bankAccountMasked?: string | null;
  bankIfscMasked?: string | null;
  pennyDropStatus?: PennyDropStatus;
}

export interface GoalInput {
  id?: string;
  title: string;
  description: string;
  iconKey: GoalIconKey;
  targetPaise: number | null;
  displayOrder: GoalDisplayOrder;
  isActive?: boolean;
}

function nextId(prefix: string, existingCount: number): string {
  const randomSuffix = Math.random().toString(36).slice(2, 6);
  return `${prefix}_${existingCount + 1}_${randomSuffix}`;
}

function appendAudit(
  logs: AuditLogEntry[],
  params: {
    actorId: string | null;
    actorRole: AuditActorRole;
    weddingId: string | null;
    action: string;
    metadataJson: Record<string, unknown>;
    createdAt: string;
  },
): AuditLogEntry[] {
  const entry: AuditLogEntry = {
    id: nextId('aud', logs.length),
    actorId: params.actorId,
    actorRole: params.actorRole,
    weddingId: params.weddingId,
    action: params.action,
    metadataJson: params.metadataJson,
    ipAddress: '127.0.0.1',
    createdAt: params.createdAt,
  };
  return [entry, ...logs];
}

function addHoursIso(baseIso: string, hours: number): string {
  const ms = Date.parse(baseIso) + hours * 60 * 60 * 1000;
  return new Date(ms).toISOString();
}

function generateMockUtr(prefix: string, seedIndex: number): string {
  const numeric = String(633900100000 + seedIndex * 137 + Math.floor(Math.random() * 89));
  return `${prefix}${numeric}`;
}

export function switchActiveSurface(
  state: PlatformState,
  surface: SurfaceMode,
): PlatformState {
  if (state.activeSurface === surface) {
    return state;
  }
  return {
    ...state,
    activeSurface: surface,
  };
}

export function selectWedding(
  state: PlatformState,
  weddingId: string,
): PlatformState {
  const exists = state.weddings.some((w) => w.id === weddingId);
  if (!exists) {
    throw new Error(`Wedding not found: ${weddingId}`);
  }
  return {
    ...state,
    activeWeddingId: weddingId,
  };
}

export function toggleGstRegisteredMode(
  state: PlatformState,
  enabled: boolean,
  nowIso: string = DEMO_REFERENCE_DATE,
): PlatformState {
  return {
    ...state,
    gstRegisteredMode: enabled,
    auditLogs: appendAudit(state.auditLogs, {
      actorId: 'usr_admin_1',
      actorRole: 'ADMIN',
      weddingId: null,
      action: 'GST_MODE_TOGGLED',
      metadataJson: { gstRegisteredMode: enabled },
      createdAt: nowIso,
    }),
    lastUpdatedAt: nowIso,
  };
}

export function submitRsvp(
  state: PlatformState,
  weddingId: string,
  input: RsvpInput,
  nowIso: string = DEMO_REFERENCE_DATE,
): PlatformState {
  const wedding = state.weddings.find((w) => w.id === weddingId);
  if (!wedding) {
    throw new Error(`Wedding not found: ${weddingId}`);
  }
  if (wedding.status === 'LOCKED' || wedding.status === 'CANCELLED') {
    throw new Error(`Cannot submit RSVP for a ${wedding.status} wedding.`);
  }

  const guestName = input.guestName.trim();
  if (!guestName) {
    throw new Error('Guest name is required for RSVP.');
  }

  const normalizedPhone = normalizeIndianPhone(input.guestPhone);
  if (!normalizedPhone) {
    throw new Error('Please enter a valid 10-digit Indian mobile number.');
  }

  if (!Number.isInteger(input.headcount) || input.headcount < 1 || input.headcount > 20) {
    throw new Error('Headcount must be an integer between 1 and 20.');
  }

  const weddingEventIds = new Set(
    state.events.filter((e) => e.weddingId === weddingId).map((e) => e.id),
  );
  for (const eventId of input.attendingEventIds) {
    if (!weddingEventIds.has(eventId)) {
      throw new Error(`Invalid event selection for wedding: ${eventId}`);
    }
  }

  const existingIndex = state.rsvps.findIndex(
    (r) => r.weddingId === weddingId && r.guestPhone === normalizedPhone,
  );

  let nextRsvps: RsvpEntry[];
  let rsvpId: string;
  if (existingIndex >= 0) {
    const existing = state.rsvps[existingIndex];
    rsvpId = existing.id;
    const updated: RsvpEntry = {
      ...existing,
      guestName,
      headcount: input.headcount,
      attendingEventIds: [...input.attendingEventIds],
      notes: input.notes?.trim() ? input.notes.trim() : null,
      updatedAt: nowIso,
    };
    nextRsvps = state.rsvps.map((r, idx) => (idx === existingIndex ? updated : r));
  } else {
    rsvpId = nextId('rsvp', state.rsvps.length);
    const created: RsvpEntry = {
      id: rsvpId,
      weddingId,
      guestName,
      guestPhone: normalizedPhone,
      headcount: input.headcount,
      attendingEventIds: [...input.attendingEventIds],
      notes: input.notes?.trim() ? input.notes.trim() : null,
      createdAt: nowIso,
      updatedAt: null,
    };
    nextRsvps = [created, ...state.rsvps];
  }

  return {
    ...state,
    rsvps: nextRsvps,
    auditLogs: appendAudit(state.auditLogs, {
      actorId: null,
      actorRole: 'SYSTEM',
      weddingId,
      action: 'RSVP_SUBMITTED',
      metadataJson: {
        rsvpId,
        guestPhone: normalizedPhone,
        headcount: input.headcount,
        isUpdate: existingIndex >= 0,
      },
      createdAt: nowIso,
    }),
    lastUpdatedAt: nowIso,
  };
}

export function simulateGiftCheckout(
  state: PlatformState,
  payload: GiftCheckoutPayload,
  nowIso: string = DEMO_REFERENCE_DATE,
): { nextState: PlatformState; order: GiftOrder; split: FeeSplitResult } {
  const wedding = state.weddings.find((w) => w.id === payload.weddingId);
  if (!wedding) {
    throw new Error(`Wedding not found: ${payload.weddingId}`);
  }

  const giftEligibility = canAcceptGifts(wedding, nowIso);
  if (!giftEligibility.allowed) {
    throw new Error(giftEligibility.reason ?? 'Wedding is not accepting gifts.');
  }

  const guestName = payload.guestName.trim();
  if (!guestName) {
    throw new Error('Guest name is required.');
  }

  const normalizedPhone = normalizeIndianPhone(payload.guestPhone);
  if (!normalizedPhone) {
    throw new Error('Please enter a valid 10-digit Indian mobile number.');
  }

  const trimmedEmail = payload.guestEmail?.trim() ?? '';
  if (trimmedEmail.length > 0 && !isValidEmail(trimmedEmail)) {
    throw new Error('Please enter a valid email address.');
  }

  const weddingGoals = state.goals.filter((g) => g.weddingId === wedding.id);
  const allocationValidation = validateGoalAllocations(payload.allocations, weddingGoals);
  if (!allocationValidation.valid) {
    throw new Error(allocationValidation.errors.join(' '));
  }

  const { giftTotalPaise } = allocationValidation;

  if (giftTotalPaise > TYPO_CONFIRMATION_THRESHOLD_PAISE && payload.typoConfirmed !== true) {
    throw new Error('Typo confirmation required for gifts exceeding ₹10,000.');
  }

  const priorCumulativeGuestPaise = state.giftOrders
    .filter(
      (o) =>
        o.weddingId === wedding.id &&
        o.guestPhone === normalizedPhone &&
        (o.status === 'CAPTURED' || o.status === 'SETTLED' || o.status === 'REFUND_REQUESTED'),
    )
    .reduce((sum, o) => sum + o.giftTotalPaise, 0);

  if (exceedsPerDonorCumulativeCap(giftTotalPaise, priorCumulativeGuestPaise)) {
    throw new Error(
      'This contribution exceeds the ₹2,00,000 per-donor cumulative gifting cap for this wedding.',
    );
  }

  let guestPanEncrypted: string | null = null;
  if (requiresDonorPan(giftTotalPaise, priorCumulativeGuestPaise)) {
    if (!payload.guestPan || !isValidIndianPan(payload.guestPan)) {
      throw new Error(
        'Valid 10-character PAN is required for single or cumulative gifts exceeding ₹50,000.',
      );
    }
    guestPanEncrypted = maskPan(payload.guestPan);
  } else if (payload.guestPan && payload.guestPan.trim().length > 0) {
    if (!isValidIndianPan(payload.guestPan)) {
      throw new Error('Provided PAN format is invalid.');
    }
    guestPanEncrypted = maskPan(payload.guestPan);
  }

  const split = calculateFeeSplit(
    giftTotalPaise,
    payload.feeBearer,
    wedding.coupleFeesChargedPaise,
    wedding.coupleFeeCapPaise,
    state.gstRegisteredMode,
  );

  const isFailed = payload.outcome === 'FAILED';
  const orderId = nextId('ord', state.giftOrders.length);
  const paSeq = state.giftOrders.length + 101;
  const order: GiftOrder = {
    id: orderId,
    weddingId: wedding.id,
    guestName,
    guestPhone: normalizedPhone,
    guestEmail: trimmedEmail ? trimmedEmail : null,
    guestPanEncrypted,
    relationship: payload.relationship.trim() || 'Well-wisher',
    blessingMessage: payload.blessingMessage?.trim() || 'Warmest blessings on your wedding!',
    giftTotalPaise: split.giftTotalPaise,
    platformFeePaise: split.platformFeePaise,
    gstOnFeePaise: split.gstOnFeePaise,
    coupleSettlementPaise: split.coupleSettlementPaise,
    totalPayablePaise: split.totalPayablePaise,
    feeBearer: split.feeBearer,
    feeWaiverReason: split.feeWaiverReason,
    paProvider: 'CASHFREE_EASY_SPLIT',
    paOrderId: `cf_ord_sim_${paSeq}`,
    paPaymentId: isFailed ? null : `cf_pay_sim_${paSeq}`,
    bankUtr: isFailed ? null : generateMockUtr('HDFC', paSeq),
    settlementUtr: null,
    status: isFailed ? 'FAILED' : 'CAPTURED',
    refundReason: null,
    refundRequestedAt: null,
    refundedAt: null,
    createdAt: nowIso,
    capturedAt: isFailed ? null : nowIso,
    settledAt: null,
  };

  const newAllocations: GoalAllocation[] = payload.allocations.map((item, idx) => ({
    id: nextId('alloc', state.goalAllocations.length + idx),
    giftOrderId: orderId,
    goalId: item.goalId,
    amountPaise: item.amountPaise,
  }));

  const nextWeddings = isFailed
    ? state.weddings
    : state.weddings.map((w) =>
        w.id === wedding.id
          ? { ...w, coupleFeesChargedPaise: split.newCoupleFeesChargedPaise }
          : w,
      );

  let nextAuditLogs = appendAudit(state.auditLogs, {
    actorId: null,
    actorRole: 'SYSTEM',
    weddingId: wedding.id,
    action: 'ORDER_CREATED',
    metadataJson: {
      orderId,
      giftTotalPaise: split.giftTotalPaise,
      feeBearer: split.feeBearer,
      feeWaiverReason: split.feeWaiverReason,
    },
    createdAt: nowIso,
  });

  nextAuditLogs = appendAudit(nextAuditLogs, {
    actorId: null,
    actorRole: 'WEBHOOK',
    weddingId: wedding.id,
    action: isFailed ? 'ORDER_FAILED' : 'ORDER_CAPTURED',
    metadataJson: isFailed
      ? { orderId, reason: 'Simulated UPI decline or user cancellation' }
      : {
          orderId,
          bankUtr: order.bankUtr,
          platformFeePaise: split.platformFeePaise,
          gstOnFeePaise: split.gstOnFeePaise,
        },
    createdAt: nowIso,
  });

  return {
    nextState: {
      ...state,
      weddings: nextWeddings,
      giftOrders: [order, ...state.giftOrders],
      goalAllocations: [...state.goalAllocations, ...newAllocations],
      auditLogs: nextAuditLogs,
      lastUpdatedAt: nowIso,
    },
    order,
    split,
  };
}

export function requestGiftRefund(
  state: PlatformState,
  orderId: string,
  reason: string,
  nowIso: string = DEMO_REFERENCE_DATE,
): PlatformState {
  const order = state.giftOrders.find((o) => o.id === orderId);
  if (!order) {
    throw new Error(`Order not found: ${orderId}`);
  }
  if (!canTransitionOrderStatus(order.status, 'REFUND_REQUESTED')) {
    throw new Error(`Cannot request refund when order is in ${order.status} status.`);
  }
  if (!isWithinTypoRefundWindow(order.capturedAt ?? order.createdAt, nowIso)) {
    throw new Error('Typo refund requests are only permitted within 24 hours of payment capture.');
  }
  const cleanReason = reason.trim();
  if (!cleanReason) {
    throw new Error('Refund reason is required.');
  }

  const nextOrders = state.giftOrders.map((o) =>
    o.id === orderId
      ? {
          ...o,
          status: 'REFUND_REQUESTED' as const,
          refundReason: cleanReason,
          refundRequestedAt: nowIso,
        }
      : o,
  );

  const exceptionId = nextId('exc', state.exceptions.length);
  const newException = {
    id: exceptionId,
    weddingId: order.weddingId,
    orderId: order.id,
    type: 'PENDING_REFUND_REQUEST' as const,
    severity: 'HIGH' as const,
    title: `Refund Requested (${order.id})`,
    description: `${order.guestName} requested refund: ${cleanReason}`,
    status: 'OPEN' as const,
    detectedAt: nowIso,
    resolvedAt: null,
    resolvedBy: null,
    resolutionNote: null,
  };

  return {
    ...state,
    giftOrders: nextOrders,
    exceptions: [newException, ...state.exceptions],
    auditLogs: appendAudit(state.auditLogs, {
      actorId: null,
      actorRole: 'SYSTEM',
      weddingId: order.weddingId,
      action: 'REFUND_REQUESTED',
      metadataJson: { orderId, reason: cleanReason },
      createdAt: nowIso,
    }),
    lastUpdatedAt: nowIso,
  };
}

export function updateWeddingSettings(
  state: PlatformState,
  weddingId: string,
  patch: WeddingSettingsPatch,
  nowIso: string = DEMO_REFERENCE_DATE,
): PlatformState {
  const wedding = state.weddings.find((w) => w.id === weddingId);
  if (!wedding) {
    throw new Error(`Wedding not found: ${weddingId}`);
  }
  if (wedding.status === 'LOCKED' || wedding.status === 'CANCELLED') {
    throw new Error(`Cannot update settings for a ${wedding.status} wedding.`);
  }

  if (patch.brideName !== undefined && !patch.brideName.trim()) {
    throw new Error('Bride name cannot be blank.');
  }
  if (patch.groomName !== undefined && !patch.groomName.trim()) {
    throw new Error('Groom name cannot be blank.');
  }
  if (patch.city !== undefined && !patch.city.trim()) {
    throw new Error('City cannot be blank.');
  }

  if (patch.events !== undefined) {
    for (const ev of patch.events) {
      if (!sanitizeHttpUrl(ev.mapsUrl)) {
        throw new Error(
          `Invalid Maps URL for event "${ev.title}": must use http:// or https://.`,
        );
      }
    }
  }

  const touchesBankFields =
    patch.payoutHolderName !== undefined ||
    patch.bankAccountMasked !== undefined ||
    patch.bankIfscMasked !== undefined ||
    patch.pennyDropStatus !== undefined;

  if (touchesBankFields && !isBankAccountMutable(wedding)) {
    throw new Error(
      `Payout bank account is locked (${wedding.status}); use emergency bank change workflow instead.`,
    );
  }

  let nextPinHash = wedding.pinHash;
  if (patch.pin !== undefined) {
    if (patch.pin === null || patch.pin.trim() === '') {
      nextPinHash = null;
    } else {
      const trimmedPin = patch.pin.trim();
      if (!/^\d{4}$/.test(trimmedPin)) {
        throw new Error('Invite PIN must be exactly 4 digits.');
      }
      nextPinHash = hashPin(trimmedPin);
    }
  }

  const nextDate = patch.weddingDate ?? wedding.weddingDate;
  const windowDates =
    patch.weddingDate !== undefined
      ? computeGiftingWindow(patch.weddingDate)
      : {
          giftingOpensAt: wedding.giftingOpensAt,
          giftingClosesAt: wedding.giftingClosesAt,
          kycRawPurgeScheduledAt: wedding.kycRawPurgeScheduledAt,
        };

  const updatedWedding = {
    ...wedding,
    brideName: patch.brideName !== undefined ? patch.brideName.trim() : wedding.brideName,
    groomName: patch.groomName !== undefined ? patch.groomName.trim() : wedding.groomName,
    weddingDate: nextDate,
    city: patch.city !== undefined ? patch.city.trim() : wedding.city,
    storySubtitle:
      patch.storySubtitle !== undefined ? patch.storySubtitle : wedding.storySubtitle,
    themeId: patch.themeId ?? wedding.themeId,
    pinHash: nextPinHash,
    showGoalProgress: patch.showGoalProgress ?? wedding.showGoalProgress,
    referralCode: patch.referralCode !== undefined ? patch.referralCode : wedding.referralCode,
    payoutHolderName:
      patch.payoutHolderName !== undefined ? patch.payoutHolderName : wedding.payoutHolderName,
    bankAccountMasked:
      patch.bankAccountMasked !== undefined ? patch.bankAccountMasked : wedding.bankAccountMasked,
    bankIfscMasked:
      patch.bankIfscMasked !== undefined ? patch.bankIfscMasked : wedding.bankIfscMasked,
    pennyDropStatus: patch.pennyDropStatus ?? wedding.pennyDropStatus,
    ...windowDates,
  };

  const nextEvents =
    patch.events !== undefined
      ? [
          ...state.events.filter((e) => e.weddingId !== weddingId),
          ...patch.events.map((e, idx) => ({
            ...e,
            weddingId,
            mapsUrl: sanitizeHttpUrl(e.mapsUrl) ?? 'https://maps.google.com/?q=India',
            displayOrder: e.displayOrder || idx + 1,
          })),
        ]
      : state.events;

  const retainedEventIds =
    patch.events !== undefined
      ? new Set(patch.events.map((e) => e.id))
      : null;

  const nextRsvps =
    retainedEventIds !== null
      ? state.rsvps.map((r) =>
          r.weddingId === weddingId
            ? {
                ...r,
                attendingEventIds: r.attendingEventIds.filter((id) =>
                  retainedEventIds.has(id),
                ),
              }
            : r,
        )
      : state.rsvps;

  return {
    ...state,
    weddings: state.weddings.map((w) => (w.id === weddingId ? updatedWedding : w)),
    events: nextEvents,
    rsvps: nextRsvps,
    auditLogs: appendAudit(state.auditLogs, {
      actorId: wedding.ownerUserId,
      actorRole: 'COUPLE',
      weddingId,
      action: 'SETTINGS_UPDATED',
      metadataJson: { updatedKeys: Object.keys(patch) },
      createdAt: nowIso,
    }),
    lastUpdatedAt: nowIso,
  };
}

export function simulateEmergencyBankChange(
  state: PlatformState,
  weddingId: string,
  newBankMasked: string,
  newHolderName: string,
  nowIso: string = DEMO_REFERENCE_DATE,
): PlatformState {
  const wedding = state.weddings.find((w) => w.id === weddingId);
  if (!wedding) {
    throw new Error(`Wedding not found: ${weddingId}`);
  }
  if (wedding.status !== 'LIVE' || wedding.bankLockedAt === null) {
    throw new Error('Emergency bank change applies only to locked LIVE weddings.');
  }
  if (!newBankMasked.trim() || !newHolderName.trim()) {
    throw new Error('New masked bank account and holder name are required.');
  }

  const freezeUntil = addHoursIso(nowIso, 48);
  const nextWeddings = state.weddings.map((w) =>
    w.id === weddingId
      ? {
          ...w,
          bankAccountMasked: newBankMasked.trim(),
          payoutHolderName: newHolderName.trim(),
          bankEmergencyFreezeUntil: freezeUntil,
        }
      : w,
  );

  return {
    ...state,
    weddings: nextWeddings,
    auditLogs: appendAudit(state.auditLogs, {
      actorId: wedding.ownerUserId,
      actorRole: 'COUPLE',
      weddingId,
      action: 'BANK_EMERGENCY_CHANGE',
      metadataJson: {
        newBankMasked: newBankMasked.trim(),
        newHolderName: newHolderName.trim(),
        freezeUntil,
        dualSpouseAlertSent: true,
      },
      createdAt: nowIso,
    }),
    lastUpdatedAt: nowIso,
  };
}

export function upsertGoal(
  state: PlatformState,
  weddingId: string,
  goalInput: GoalInput,
  nowIso: string = DEMO_REFERENCE_DATE,
): PlatformState {
  const wedding = state.weddings.find((w) => w.id === weddingId);
  if (!wedding) {
    throw new Error(`Wedding not found: ${weddingId}`);
  }
  if (wedding.status === 'LOCKED' || wedding.status === 'CANCELLED') {
    throw new Error(`Cannot modify goals for a ${wedding.status} wedding.`);
  }

  const title = goalInput.title.trim();
  if (!title) {
    throw new Error('Goal title is required.');
  }
  if (
    goalInput.targetPaise !== null &&
    (!Number.isInteger(goalInput.targetPaise) || goalInput.targetPaise <= 0)
  ) {
    throw new Error('Goal target must be a positive integer in paise or null.');
  }

  const isActive = goalInput.isActive ?? true;
  const weddingGoals = state.goals.filter((g) => g.weddingId === weddingId);
  const maxCheck = validateMaxGoals(weddingGoals, {
    id: goalInput.id,
    displayOrder: goalInput.displayOrder,
    isActive,
  });
  if (!maxCheck.valid) {
    throw new Error(maxCheck.error ?? 'Goal constraint validation failed.');
  }

  const existingIndex = goalInput.id
    ? state.goals.findIndex((g) => g.id === goalInput.id && g.weddingId === weddingId)
    : -1;

  let nextGoals: WeddingGoal[];
  let goalId: string;
  if (existingIndex >= 0) {
    goalId = goalInput.id!;
    const updatedGoal: WeddingGoal = {
      id: goalId,
      weddingId,
      title,
      description: goalInput.description.trim(),
      iconKey: goalInput.iconKey,
      targetPaise: goalInput.targetPaise,
      displayOrder: goalInput.displayOrder,
      isActive,
    };
    nextGoals = state.goals.map((g, idx) => (idx === existingIndex ? updatedGoal : g));
  } else {
    goalId = nextId('goal', state.goals.length);
    const createdGoal: WeddingGoal = {
      id: goalId,
      weddingId,
      title,
      description: goalInput.description.trim(),
      iconKey: goalInput.iconKey,
      targetPaise: goalInput.targetPaise,
      displayOrder: goalInput.displayOrder,
      isActive,
    };
    nextGoals = [...state.goals, createdGoal];
  }

  return {
    ...state,
    goals: nextGoals,
    auditLogs: appendAudit(state.auditLogs, {
      actorId: wedding.ownerUserId,
      actorRole: 'COUPLE',
      weddingId,
      action: 'GOAL_UPSERTED',
      metadataJson: { goalId, title, displayOrder: goalInput.displayOrder, isActive },
      createdAt: nowIso,
    }),
    lastUpdatedAt: nowIso,
  };
}

export function deleteGoal(
  state: PlatformState,
  weddingId: string,
  goalId: string,
  nowIso: string = DEMO_REFERENCE_DATE,
): PlatformState {
  const wedding = state.weddings.find((w) => w.id === weddingId);
  if (!wedding) {
    throw new Error(`Wedding not found: ${weddingId}`);
  }
  if (wedding.status === 'LOCKED' || wedding.status === 'CANCELLED') {
    throw new Error(`Cannot delete goals for a ${wedding.status} wedding.`);
  }
  const goal = state.goals.find((g) => g.id === goalId && g.weddingId === weddingId);
  if (!goal) {
    throw new Error(`Goal not found: ${goalId}`);
  }

  const hasAllocations = state.goalAllocations.some((a) => a.goalId === goalId);
  const nextGoals = hasAllocations
    ? state.goals.map((g) => (g.id === goalId ? { ...g, isActive: false } : g))
    : state.goals.filter((g) => g.id !== goalId);

  return {
    ...state,
    goals: nextGoals,
    auditLogs: appendAudit(state.auditLogs, {
      actorId: wedding.ownerUserId,
      actorRole: 'COUPLE',
      weddingId,
      action: 'GOAL_DELETED',
      metadataJson: { goalId, softArchived: hasAllocations },
      createdAt: nowIso,
    }),
    lastUpdatedAt: nowIso,
  };
}

export function approveRefund(
  state: PlatformState,
  orderId: string,
  nowIso: string = DEMO_REFERENCE_DATE,
): PlatformState {
  const order = state.giftOrders.find((o) => o.id === orderId);
  if (!order) {
    throw new Error(`Order not found: ${orderId}`);
  }
  if (!canTransitionOrderStatus(order.status, 'REFUNDED')) {
    throw new Error(`Order ${orderId} in status ${order.status} cannot be refunded.`);
  }

  const nextOrders = state.giftOrders.map((o) =>
    o.id === orderId
      ? {
          ...o,
          status: 'REFUNDED' as const,
          refundedAt: nowIso,
        }
      : o,
  );

  const nextWeddings =
    order.feeBearer === 'COUPLE'
      ? state.weddings.map((w) =>
          w.id === order.weddingId
            ? {
                ...w,
                coupleFeesChargedPaise: Math.max(0, w.coupleFeesChargedPaise - order.platformFeePaise),
              }
            : w,
        )
      : state.weddings;

  const nextExceptions = state.exceptions.map((exc) =>
    exc.orderId === orderId && exc.type === 'PENDING_REFUND_REQUEST' && exc.status === 'OPEN'
      ? {
          ...exc,
          status: 'RESOLVED' as const,
          resolvedAt: nowIso,
          resolvedBy: 'usr_admin_1',
          resolutionNote: 'Refund approved and executed.',
        }
      : exc,
  );

  return {
    ...state,
    weddings: nextWeddings,
    giftOrders: nextOrders,
    exceptions: nextExceptions,
    auditLogs: appendAudit(state.auditLogs, {
      actorId: 'usr_admin_1',
      actorRole: 'ADMIN',
      weddingId: order.weddingId,
      action: 'REFUND_APPROVED',
      metadataJson: { orderId, refundedPaise: order.totalPayablePaise },
      createdAt: nowIso,
    }),
    lastUpdatedAt: nowIso,
  };
}

export function cancelWeddingAndRefundAll(
  state: PlatformState,
  weddingId: string,
  nowIso: string = DEMO_REFERENCE_DATE,
): PlatformState {
  const wedding = state.weddings.find((w) => w.id === weddingId);
  if (!wedding) {
    throw new Error(`Wedding not found: ${weddingId}`);
  }
  if (!canTransitionWeddingStatus(wedding.status, 'CANCELLED')) {
    throw new Error(`Wedding in ${wedding.status} status cannot be cancelled.`);
  }

  let coupleFeeReversalPaise = 0;
  let refundedCount = 0;

  const nextOrders = state.giftOrders.map((o) => {
    if (o.weddingId !== weddingId) {
      return o;
    }
    if (o.status === 'CAPTURED' || o.status === 'REFUND_REQUESTED') {
      refundedCount += 1;
      if (o.feeBearer === 'COUPLE') {
        coupleFeeReversalPaise += o.platformFeePaise;
      }
      return {
        ...o,
        status: 'REFUNDED' as const,
        refundReason: o.refundReason ?? 'Wedding cancelled by couple',
        refundedAt: nowIso,
      };
    }
    if (o.status === 'PENDING') {
      return {
        ...o,
        status: 'FAILED' as const,
      };
    }
    return o;
  });

  const nextWeddings = state.weddings.map((w) =>
    w.id === weddingId
      ? {
          ...w,
          status: 'CANCELLED' as const,
          coupleFeesChargedPaise: Math.max(0, w.coupleFeesChargedPaise - coupleFeeReversalPaise),
        }
      : w,
  );

  const nextExceptions = state.exceptions.map((exc) =>
    exc.weddingId === weddingId &&
    exc.status === 'OPEN' &&
    (exc.type === 'PENDING_REFUND_REQUEST' ||
      exc.type === 'STUCK_PENDING' ||
      exc.type === 'SETTLEMENT_FAILED' ||
      exc.type === 'WEBHOOK_MISMATCH')
      ? {
          ...exc,
          status: 'RESOLVED' as const,
          resolvedAt: nowIso,
          resolvedBy: 'usr_admin_1',
          resolutionNote: 'Closed automatically upon wedding cancellation & bulk refund.',
        }
      : exc,
  );

  return {
    ...state,
    weddings: nextWeddings,
    giftOrders: nextOrders,
    exceptions: nextExceptions,
    auditLogs: appendAudit(state.auditLogs, {
      actorId: wedding.ownerUserId,
      actorRole: 'COUPLE',
      weddingId,
      action: 'WEDDING_CANCELLED',
      metadataJson: { refundedCount, coupleFeeReversalPaise },
      createdAt: nowIso,
    }),
    lastUpdatedAt: nowIso,
  };
}

export function adminApproveKyc(
  state: PlatformState,
  weddingId: string,
  nowIso: string = DEMO_REFERENCE_DATE,
): PlatformState {
  const wedding = state.weddings.find((w) => w.id === weddingId);
  if (!wedding) {
    throw new Error(`Wedding not found: ${weddingId}`);
  }
  if (wedding.status !== 'KYC_PENDING') {
    throw new Error(
      `KYC approval requires KYC_PENDING status (current status: ${wedding.status}).`,
    );
  }
  if (!canTransitionWeddingStatus(wedding.status, 'LIVE')) {
    throw new Error(`Wedding in ${wedding.status} status cannot transition to LIVE.`);
  }
  const hasRejectedDoc = state.kycDocuments.some(
    (doc) => doc.weddingId === weddingId && doc.status === 'REJECTED',
  );
  if (hasRejectedDoc) {
    throw new Error('Cannot approve KYC while rejected documents remain unresolved.');
  }
  if (wedding.pennyDropStatus !== 'MATCHED') {
    throw new Error('Cannot approve KYC until bank penny-drop verification is MATCHED.');
  }

  const paVendorId = wedding.paVendorId ?? `cf_vnd_${wedding.id.replace('wed_', '')}`;

  const nextWeddings = state.weddings.map((w) =>
    w.id === weddingId
      ? {
          ...w,
          status: 'LIVE' as const,
          bankLockedAt: w.bankLockedAt ?? nowIso,
          paVendorId,
          actionRequiredReason: null,
        }
      : w,
  );

  const nextDocs = state.kycDocuments.map((doc) =>
    doc.weddingId === weddingId && doc.status !== 'PURGED'
      ? {
          ...doc,
          status: 'VERIFIED' as const,
          reviewedBy: 'usr_admin_1',
          reviewedAt: nowIso,
          rejectionReason: null,
        }
      : doc,
  );

  const nextExceptions = state.exceptions.map((exc) =>
    exc.weddingId === weddingId &&
    exc.status === 'OPEN' &&
    exc.type === 'VENUE_FINGERPRINT_COLLISION'
      ? {
          ...exc,
          status: 'RESOLVED' as const,
          resolvedAt: nowIso,
          resolvedBy: 'usr_admin_1',
          resolutionNote: 'Manual verification completed during KYC approval.',
        }
      : exc,
  );

  let nextLogs = appendAudit(state.auditLogs, {
    actorId: 'usr_admin_1',
    actorRole: 'ADMIN',
    weddingId,
    action: 'KYC_APPROVED',
    metadataJson: { paVendorId },
    createdAt: nowIso,
  });
  nextLogs = appendAudit(nextLogs, {
    actorId: 'usr_admin_1',
    actorRole: 'SYSTEM',
    weddingId,
    action: 'BANK_LOCKED',
    metadataJson: { bankAccountMasked: wedding.bankAccountMasked },
    createdAt: nowIso,
  });

  return {
    ...state,
    weddings: nextWeddings,
    kycDocuments: nextDocs,
    exceptions: nextExceptions,
    auditLogs: nextLogs,
    lastUpdatedAt: nowIso,
  };
}

export function adminRejectKyc(
  state: PlatformState,
  weddingId: string,
  reason: string,
  nowIso: string = DEMO_REFERENCE_DATE,
): PlatformState {
  const wedding = state.weddings.find((w) => w.id === weddingId);
  if (!wedding) {
    throw new Error(`Wedding not found: ${weddingId}`);
  }
  if (!canTransitionWeddingStatus(wedding.status, 'ACTION_REQUIRED')) {
    throw new Error(`Wedding in ${wedding.status} status cannot move to ACTION_REQUIRED.`);
  }
  const cleanReason = reason.trim();
  if (!cleanReason) {
    throw new Error('Rejection reason is required.');
  }

  const nextWeddings = state.weddings.map((w) =>
    w.id === weddingId
      ? {
          ...w,
          status: 'ACTION_REQUIRED' as const,
          actionRequiredReason: cleanReason,
        }
      : w,
  );

  const nextDocs = state.kycDocuments.map((doc) =>
    doc.weddingId === weddingId &&
    (doc.status === 'PENDING' || doc.docType === 'VENUE_INVOICE')
      ? {
          ...doc,
          status: 'REJECTED' as const,
          reviewedBy: 'usr_admin_1',
          reviewedAt: nowIso,
          rejectionReason: cleanReason,
        }
      : doc,
  );

  return {
    ...state,
    weddings: nextWeddings,
    kycDocuments: nextDocs,
    auditLogs: appendAudit(state.auditLogs, {
      actorId: 'usr_admin_1',
      actorRole: 'ADMIN',
      weddingId,
      action: 'KYC_REJECTED',
      metadataJson: { reason: cleanReason },
      createdAt: nowIso,
    }),
    lastUpdatedAt: nowIso,
  };
}

export function adminResolveException(
  state: PlatformState,
  exceptionId: string,
  resolutionNote?: string,
  nowIso: string = DEMO_REFERENCE_DATE,
): PlatformState {
  const exc = state.exceptions.find((e) => e.id === exceptionId);
  if (!exc) {
    throw new Error(`Exception not found: ${exceptionId}`);
  }
  if (exc.status === 'RESOLVED') {
    throw new Error(`Exception ${exceptionId} is already resolved.`);
  }

  let nextOrders = state.giftOrders;
  let nextWeddings = state.weddings;

  if (exc.type === 'STUCK_PENDING' && exc.orderId) {
    const targetOrder = state.giftOrders.find((o) => o.id === exc.orderId);
    if (targetOrder && targetOrder.status === 'PENDING') {
      const seq = state.giftOrders.length + 200;
      const targetWedding = state.weddings.find((w) => w.id === targetOrder.weddingId);
      const coupleSplit =
        targetOrder.feeBearer === 'COUPLE' && targetWedding
          ? calculateFeeSplit(
              targetOrder.giftTotalPaise,
              'COUPLE',
              targetWedding.coupleFeesChargedPaise,
              targetWedding.coupleFeeCapPaise,
              state.gstRegisteredMode,
            )
          : null;

      nextOrders = state.giftOrders.map((o) =>
        o.id === exc.orderId
          ? {
              ...o,
              status: 'CAPTURED' as const,
              capturedAt: nowIso,
              paPaymentId: o.paPaymentId ?? `cf_pay_rec_${seq}`,
              bankUtr: o.bankUtr ?? generateMockUtr('HDFC', seq),
              ...(coupleSplit
                ? {
                    platformFeePaise: coupleSplit.platformFeePaise,
                    gstOnFeePaise: coupleSplit.gstOnFeePaise,
                    coupleSettlementPaise: coupleSplit.coupleSettlementPaise,
                    feeWaiverReason: coupleSplit.feeWaiverReason,
                  }
                : {}),
            }
          : o,
      );
      if (coupleSplit && targetWedding) {
        nextWeddings = state.weddings.map((w) =>
          w.id === targetWedding.id
            ? {
                ...w,
                coupleFeesChargedPaise: coupleSplit.newCoupleFeesChargedPaise,
              }
            : w,
        );
      }
    }
  } else if (exc.type === 'SETTLEMENT_FAILED' && exc.orderId) {
    const seq = state.giftOrders.length + 300;
    nextOrders = state.giftOrders.map((o) =>
      o.id === exc.orderId && o.status === 'CAPTURED'
        ? {
            ...o,
            status: 'SETTLED' as const,
            settledAt: nowIso,
            settlementUtr: o.settlementUtr ?? generateMockUtr('CFSET', seq),
          }
        : o,
    );
  } else if (exc.type === 'PENDING_REFUND_REQUEST' && exc.orderId) {
    const targetOrder = state.giftOrders.find((o) => o.id === exc.orderId);
    if (targetOrder && targetOrder.status === 'REFUND_REQUESTED') {
      nextOrders = state.giftOrders.map((o) =>
        o.id === exc.orderId
          ? {
              ...o,
              status: 'REFUNDED' as const,
              refundedAt: nowIso,
            }
          : o,
      );
      if (targetOrder.feeBearer === 'COUPLE') {
        nextWeddings = state.weddings.map((w) =>
          w.id === targetOrder.weddingId
            ? {
                ...w,
                coupleFeesChargedPaise: Math.max(
                  0,
                  w.coupleFeesChargedPaise - targetOrder.platformFeePaise,
                ),
              }
            : w,
        );
      }
    }
  }

  const note = resolutionNote?.trim() || 'Resolved by Platform Ops';
  const nextExceptions = state.exceptions.map((e) =>
    e.id === exceptionId
      ? {
          ...e,
          status: 'RESOLVED' as const,
          resolvedAt: nowIso,
          resolvedBy: 'usr_admin_1',
          resolutionNote: note,
        }
      : e,
  );

  return {
    ...state,
    weddings: nextWeddings,
    giftOrders: nextOrders,
    exceptions: nextExceptions,
    auditLogs: appendAudit(state.auditLogs, {
      actorId: 'usr_admin_1',
      actorRole: 'ADMIN',
      weddingId: exc.weddingId,
      action: 'EXCEPTION_RESOLVED',
      metadataJson: { exceptionId, type: exc.type, orderId: exc.orderId, note },
      createdAt: nowIso,
    }),
    lastUpdatedAt: nowIso,
  };
}

export function adminTriggerAutoLock(
  state: PlatformState,
  weddingId: string,
  nowIso: string = DEMO_REFERENCE_DATE,
): PlatformState {
  const wedding = state.weddings.find((w) => w.id === weddingId);
  if (!wedding) {
    throw new Error(`Wedding not found: ${weddingId}`);
  }
  if (!canTransitionWeddingStatus(wedding.status, 'LOCKED')) {
    throw new Error(`Wedding in ${wedding.status} status cannot be locked.`);
  }

  return {
    ...state,
    weddings: state.weddings.map((w) =>
      w.id === weddingId ? { ...w, status: 'LOCKED' as const } : w,
    ),
    auditLogs: appendAudit(state.auditLogs, {
      actorId: 'usr_admin_1',
      actorRole: 'ADMIN',
      weddingId,
      action: 'WEDDING_AUTO_LOCKED',
      metadataJson: { previousStatus: wedding.status },
      createdAt: nowIso,
    }),
    lastUpdatedAt: nowIso,
  };
}

export function adminPurgeExpiredKyc(
  state: PlatformState,
  weddingId: string,
  nowIso: string = DEMO_REFERENCE_DATE,
): PlatformState {
  const wedding = state.weddings.find((w) => w.id === weddingId);
  if (!wedding) {
    throw new Error(`Wedding not found: ${weddingId}`);
  }
  if (wedding.status !== 'LOCKED' && wedding.status !== 'CANCELLED') {
    throw new Error('DPDP raw KYC purge is allowed only after wedding is LOCKED or CANCELLED.');
  }

  let purgedDocCount = 0;
  const nextDocs = state.kycDocuments.map((doc) => {
    if (doc.weddingId !== weddingId) {
      return doc;
    }
    purgedDocCount += 1;
    return {
      ...doc,
      r2ObjectKey: null,
      fileName: null,
      status: 'PURGED' as const,
      purgedAt: nowIso,
    };
  });

  const nextWeddings = state.weddings.map((w) =>
    w.id === weddingId ? { ...w, kycRawPurgedAt: nowIso } : w,
  );

  return {
    ...state,
    weddings: nextWeddings,
    kycDocuments: nextDocs,
    auditLogs: appendAudit(state.auditLogs, {
      actorId: 'usr_admin_1',
      actorRole: 'ADMIN',
      weddingId,
      action: 'KYC_RAW_PURGED',
      metadataJson: { purgedDocCount, retainedExtractedRefs: true },
      createdAt: nowIso,
    }),
    lastUpdatedAt: nowIso,
  };
}

export function adminShiftWeddingDate(
  state: PlatformState,
  weddingId: string,
  newWeddingDate: string,
  nowIso: string = DEMO_REFERENCE_DATE,
): PlatformState {
  const wedding = state.weddings.find((w) => w.id === weddingId);
  if (!wedding) {
    throw new Error(`Wedding not found: ${weddingId}`);
  }
  if (wedding.status === 'LOCKED' || wedding.status === 'CANCELLED') {
    throw new Error(`Cannot shift wedding date for a ${wedding.status} wedding.`);
  }

  const windowDates = computeGiftingWindow(newWeddingDate);

  return {
    ...state,
    weddings: state.weddings.map((w) =>
      w.id === weddingId
        ? {
            ...w,
            weddingDate: newWeddingDate,
            ...windowDates,
          }
        : w,
    ),
    auditLogs: appendAudit(state.auditLogs, {
      actorId: 'usr_admin_1',
      actorRole: 'ADMIN',
      weddingId,
      action: 'WEDDING_DATE_SHIFTED',
      metadataJson: {
        previousDate: wedding.weddingDate,
        newWeddingDate,
        giftingClosesAt: windowDates.giftingClosesAt,
        kycRawPurgeScheduledAt: windowDates.kycRawPurgeScheduledAt,
      },
      createdAt: nowIso,
    }),
    lastUpdatedAt: nowIso,
  };
}

export function coupleResubmitKyc(
  state: PlatformState,
  weddingId: string,
  nowIso: string = DEMO_REFERENCE_DATE,
): PlatformState {
  const wedding = state.weddings.find((w) => w.id === weddingId);
  if (!wedding) {
    throw new Error(`Wedding not found: ${weddingId}`);
  }
  if (wedding.status !== 'ACTION_REQUIRED') {
    throw new Error(`KYC resubmission requires ACTION_REQUIRED status (current: ${wedding.status}).`);
  }
  if (!canTransitionWeddingStatus(wedding.status, 'KYC_PENDING')) {
    throw new Error(`Wedding in ${wedding.status} status cannot move to KYC_PENDING.`);
  }

  return {
    ...state,
    weddings: state.weddings.map((w) =>
      w.id === weddingId
        ? {
            ...w,
            status: 'KYC_PENDING' as const,
            actionRequiredReason: null,
          }
        : w,
    ),
    kycDocuments: state.kycDocuments.map((doc) =>
      doc.weddingId === weddingId && doc.status === 'REJECTED'
        ? {
            ...doc,
            status: 'PENDING' as const,
            rejectionReason: null,
          }
        : doc,
    ),
    auditLogs: appendAudit(state.auditLogs, {
      actorId: wedding.ownerUserId,
      actorRole: 'COUPLE',
      weddingId,
      action: 'KYC_RESUBMITTED',
      metadataJson: { previousReason: wedding.actionRequiredReason },
      createdAt: nowIso,
    }),
    lastUpdatedAt: nowIso,
  };
}
