import * as schema from '../../db/schema.ts';
import type {
  AuditActorRole,
  AuditLogEntry,
  ExceptionType,
  FeeBearer,
  FeeWaiverReason,
  GiftOrder,
  GiftOrderStatus,
  GoalAllocation,
  GoalDisplayOrder,
  GoalIconKey,
  KycDocStatus,
  KycDocType,
  KycDocument,
  PaymentAggregatorProvider,
  PennyDropStatus,
  ReconciliationException,
  RsvpEntry,
  ThemeId,
  Wedding,
  WeddingEvent,
  WeddingGoal,
  WeddingStatus,
} from '../../src/types/platform.ts';
import { parseCsvJsonArray } from './utils.ts';

export function mapWedding(row: typeof schema.weddings.$inferSelect): Wedding {
  return {
    id: row.id,
    ownerUserId: row.ownerUserId,
    slug: row.slug,
    brideName: row.brideName,
    groomName: row.groomName,
    weddingDate: row.weddingDate,
    city: row.city,
    storySubtitle: row.storySubtitle,
    themeId: row.themeId as ThemeId,
    pinHash: row.pinHash,
    showGoalProgress: row.showGoalProgress,
    status: row.status as WeddingStatus,
    paVendorId: row.paVendorId,
    payoutHolderName: row.payoutHolderName,
    bankAccountMasked: row.bankAccountMasked,
    bankIfscMasked: row.bankIfscMasked,
    pennyDropStatus: row.pennyDropStatus as PennyDropStatus,
    bankLockedAt: row.bankLockedAt,
    bankEmergencyFreezeUntil: row.bankEmergencyFreezeUntil,
    coupleFeeCapPaise: row.coupleFeeCapPaise,
    coupleFeesChargedPaise: row.coupleFeesChargedPaise,
    giftingOpensAt: row.giftingOpensAt,
    giftingClosesAt: row.giftingClosesAt,
    kycRawPurgeScheduledAt: row.kycRawPurgeScheduledAt,
    kycRawPurgedAt: row.kycRawPurgedAt,
    venueFingerprintHash: row.venueFingerprintHash,
    referralCode: row.referralCode,
    actionRequiredReason: row.actionRequiredReason,
    createdAt: row.createdAt,
  };
}

export function mapPublicWedding(row: typeof schema.weddings.$inferSelect) {
  return {
    id: row.id,
    slug: row.slug,
    brideName: row.brideName,
    groomName: row.groomName,
    weddingDate: row.weddingDate,
    city: row.city,
    storySubtitle: row.storySubtitle,
    themeId: row.themeId as ThemeId,
    pinProtected: row.pinHash !== null,
    showGoalProgress: row.showGoalProgress,
    status: row.status as WeddingStatus,
    payoutHolderName: row.payoutHolderName,
    bankAccountMasked: row.bankAccountMasked,
    pennyDropStatus: row.pennyDropStatus as PennyDropStatus,
    coupleFeeCapPaise: row.coupleFeeCapPaise,
    coupleFeesChargedPaise: row.coupleFeesChargedPaise,
    giftingOpensAt: row.giftingOpensAt,
    giftingClosesAt: row.giftingClosesAt,
    referralCode: row.referralCode,
    createdAt: row.createdAt,
  };
}

export function mapEvent(row: typeof schema.weddingEvents.$inferSelect): WeddingEvent {
  return {
    id: row.id,
    weddingId: row.weddingId,
    title: row.title,
    startTime: row.startTime,
    venueName: row.venueName,
    mapsUrl: row.mapsUrl,
    dressCode: row.dressCode,
    displayOrder: row.displayOrder,
  };
}

export function mapRsvp(row: typeof schema.rsvpEntries.$inferSelect): RsvpEntry {
  return {
    id: row.id,
    weddingId: row.weddingId,
    guestName: row.guestName,
    guestPhone: row.guestPhone,
    headcount: row.headcount,
    attendingEventIds: parseCsvJsonArray(row.attendingEventIdsJson),
    notes: row.notes,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function mapGoal(row: typeof schema.weddingGoals.$inferSelect): WeddingGoal {
  return {
    id: row.id,
    weddingId: row.weddingId,
    title: row.title,
    description: row.description,
    iconKey: row.iconKey as GoalIconKey,
    targetPaise: row.targetPaise,
    displayOrder: row.displayOrder as GoalDisplayOrder,
    isActive: row.isActive,
  };
}

export function mapGiftOrder(row: typeof schema.giftOrders.$inferSelect): GiftOrder {
  return {
    id: row.id,
    weddingId: row.weddingId,
    guestName: row.guestName,
    guestPhone: row.guestPhone,
    guestEmail: row.guestEmail,
    guestPanEncrypted: row.guestPanEncrypted,
    relationship: row.relationship,
    blessingMessage: row.blessingMessage,
    giftTotalPaise: row.giftTotalPaise,
    platformFeePaise: row.platformFeePaise,
    gstOnFeePaise: row.gstOnFeePaise,
    coupleSettlementPaise: row.coupleSettlementPaise,
    totalPayablePaise: row.totalPayablePaise,
    feeBearer: row.feeBearer as FeeBearer,
    feeWaiverReason: row.feeWaiverReason as FeeWaiverReason,
    paProvider: row.paProvider as PaymentAggregatorProvider,
    paOrderId: row.paOrderId,
    paPaymentId: row.paPaymentId,
    bankUtr: row.bankUtr,
    settlementUtr: row.settlementUtr,
    status: row.status as GiftOrderStatus,
    refundReason: row.refundReason,
    refundRequestedAt: row.refundRequestedAt,
    refundedAt: row.refundedAt,
    createdAt: row.createdAt,
    capturedAt: row.capturedAt,
    settledAt: row.settledAt,
  };
}

export function mapPublicOrderReceipt(row: typeof schema.giftOrders.$inferSelect) {
  return {
    id: row.id,
    weddingId: row.weddingId,
    guestName: row.guestName,
    relationship: row.relationship,
    blessingMessage: row.blessingMessage,
    giftTotalPaise: row.giftTotalPaise,
    platformFeePaise: row.platformFeePaise,
    gstOnFeePaise: row.gstOnFeePaise,
    coupleSettlementPaise: row.coupleSettlementPaise,
    totalPayablePaise: row.totalPayablePaise,
    feeBearer: row.feeBearer as FeeBearer,
    feeWaiverReason: row.feeWaiverReason as FeeWaiverReason,
    paProvider: row.paProvider as PaymentAggregatorProvider,
    paOrderId: row.paOrderId,
    paPaymentId: row.paPaymentId,
    bankUtr: row.bankUtr,
    settlementUtr: row.settlementUtr,
    status: row.status as GiftOrderStatus,
    refundReason: row.refundReason,
    refundRequestedAt: row.refundRequestedAt,
    refundedAt: row.refundedAt,
    createdAt: row.createdAt,
    capturedAt: row.capturedAt,
    settledAt: row.settledAt,
  };
}

export function mapAllocation(row: typeof schema.goalAllocations.$inferSelect): GoalAllocation {
  return {
    id: row.id,
    giftOrderId: row.giftOrderId,
    goalId: row.goalId,
    amountPaise: row.amountPaise,
  };
}

export function mapKycDoc(row: typeof schema.kycDocuments.$inferSelect): KycDocument {
  return {
    id: row.id,
    weddingId: row.weddingId,
    docType: row.docType as KycDocType,
    r2ObjectKey: row.r2ObjectKey,
    fileName: row.fileName,
    extractedRefId: row.extractedRefId,
    status: row.status as KycDocStatus,
    reviewedBy: row.reviewedBy,
    reviewedAt: row.reviewedAt,
    rejectionReason: row.rejectionReason,
    purgedAt: row.purgedAt,
    uploadedAt: row.uploadedAt,
  };
}

export function mapAuditLog(row: typeof schema.auditLogs.$inferSelect): AuditLogEntry {
  let metadataJson: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(row.metadataJson);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      metadataJson = parsed as Record<string, unknown>;
    }
  } catch {
    metadataJson = {};
  }
  return {
    id: row.id,
    actorId: row.actorId,
    actorRole: row.actorRole as AuditActorRole,
    weddingId: row.weddingId,
    action: row.action,
    metadataJson,
    ipAddress: row.ipAddress,
    createdAt: row.createdAt,
  };
}

export function mapException(
  row: typeof schema.reconciliationExceptions.$inferSelect,
): ReconciliationException {
  return {
    id: row.id,
    weddingId: row.weddingId,
    orderId: row.orderId,
    type: row.type as ExceptionType,
    severity: row.severity as 'HIGH' | 'MEDIUM' | 'LOW',
    title: row.title,
    description: row.description,
    status: row.status as 'OPEN' | 'RESOLVED',
    detectedAt: row.detectedAt,
    resolvedAt: row.resolvedAt,
    resolvedBy: row.resolvedBy,
    resolutionNote: row.resolutionNote,
  };
}
