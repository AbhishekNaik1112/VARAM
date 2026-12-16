import { createInitialSeedState } from '../src/data/seedData.ts';
import type { VaramDb } from './index.ts';
import * as schema from './schema.ts';

export async function seedDatabase(
  db: VaramDb,
  options: { defaultPasswordHash?: string | null } = {},
): Promise<void> {
  const existing = await db.select({ id: schema.weddings.id }).from(schema.weddings).limit(1);
  if (existing.length > 0) {
    return;
  }

  const seed = createInitialSeedState();
  const pwHash = options.defaultPasswordHash ?? null;

  for (const u of seed.users) {
    await db
      .insert(schema.users)
      .values({
        id: u.id,
        phone: u.phone,
        email: u.email,
        fullName: u.fullName,
        role: u.role,
        passwordHash: pwHash,
        createdAt: u.createdAt,
      })
      .onConflictDoNothing();
  }

  for (const w of seed.weddings) {
    await db
      .insert(schema.weddings)
      .values({
        id: w.id,
        ownerUserId: w.ownerUserId,
        slug: w.slug,
        brideName: w.brideName,
        groomName: w.groomName,
        weddingDate: w.weddingDate,
        city: w.city,
        storySubtitle: w.storySubtitle,
        themeId: w.themeId,
        pinHash: w.pinHash,
        showGoalProgress: w.showGoalProgress,
        status: w.status,
        paVendorId: w.paVendorId,
        payoutHolderName: w.payoutHolderName,
        bankAccountMasked: w.bankAccountMasked,
        bankIfscMasked: w.bankIfscMasked,
        pennyDropStatus: w.pennyDropStatus,
        bankLockedAt: w.bankLockedAt,
        bankEmergencyFreezeUntil: w.bankEmergencyFreezeUntil,
        coupleFeeCapPaise: w.coupleFeeCapPaise,
        coupleFeesChargedPaise: w.coupleFeesChargedPaise,
        giftingOpensAt: w.giftingOpensAt,
        giftingClosesAt: w.giftingClosesAt,
        kycRawPurgeScheduledAt: w.kycRawPurgeScheduledAt,
        kycRawPurgedAt: w.kycRawPurgedAt,
        venueFingerprintHash: w.venueFingerprintHash,
        referralCode: w.referralCode,
        actionRequiredReason: w.actionRequiredReason,
        createdAt: w.createdAt,
      })
      .onConflictDoNothing();
  }

  for (const k of seed.kycDocuments) {
    await db
      .insert(schema.kycDocuments)
      .values({
        id: k.id,
        weddingId: k.weddingId,
        docType: k.docType,
        r2ObjectKey: k.r2ObjectKey,
        fileName: k.fileName,
        extractedRefId: k.extractedRefId,
        status: k.status,
        reviewedBy: k.reviewedBy,
        reviewedAt: k.reviewedAt,
        rejectionReason: k.rejectionReason,
        purgedAt: k.purgedAt,
        uploadedAt: k.uploadedAt,
      })
      .onConflictDoNothing();
  }

  for (const e of seed.events) {
    await db
      .insert(schema.weddingEvents)
      .values({
        id: e.id,
        weddingId: e.weddingId,
        title: e.title,
        startTime: e.startTime,
        venueName: e.venueName,
        mapsUrl: e.mapsUrl,
        dressCode: e.dressCode,
        displayOrder: e.displayOrder,
      })
      .onConflictDoNothing();
  }

  for (const r of seed.rsvps) {
    await db
      .insert(schema.rsvpEntries)
      .values({
        id: r.id,
        weddingId: r.weddingId,
        guestName: r.guestName,
        guestPhone: r.guestPhone,
        headcount: r.headcount,
        attendingEventIdsJson: JSON.stringify(r.attendingEventIds),
        notes: r.notes,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      })
      .onConflictDoNothing();
  }

  for (const g of seed.goals) {
    await db
      .insert(schema.weddingGoals)
      .values({
        id: g.id,
        weddingId: g.weddingId,
        title: g.title,
        description: g.description,
        iconKey: g.iconKey,
        targetPaise: g.targetPaise,
        displayOrder: g.displayOrder,
        isActive: g.isActive,
      })
      .onConflictDoNothing();
  }

  for (const o of seed.giftOrders) {
    await db
      .insert(schema.giftOrders)
      .values({
        id: o.id,
        weddingId: o.weddingId,
        guestName: o.guestName,
        guestPhone: o.guestPhone,
        guestEmail: o.guestEmail,
        guestPanEncrypted: o.guestPanEncrypted,
        relationship: o.relationship,
        blessingMessage: o.blessingMessage,
        giftTotalPaise: o.giftTotalPaise,
        platformFeePaise: o.platformFeePaise,
        gstOnFeePaise: o.gstOnFeePaise,
        coupleSettlementPaise: o.coupleSettlementPaise,
        totalPayablePaise: o.totalPayablePaise,
        feeBearer: o.feeBearer,
        feeWaiverReason: o.feeWaiverReason,
        paProvider: o.paProvider,
        paOrderId: o.paOrderId,
        paPaymentId: o.paPaymentId,
        bankUtr: o.bankUtr,
        settlementUtr: o.settlementUtr,
        status: o.status,
        refundReason: o.refundReason,
        refundRequestedAt: o.refundRequestedAt,
        refundedAt: o.refundedAt,
        createdAt: o.createdAt,
        capturedAt: o.capturedAt,
        settledAt: o.settledAt,
      })
      .onConflictDoNothing();
  }

  for (const a of seed.goalAllocations) {
    await db
      .insert(schema.goalAllocations)
      .values({
        id: a.id,
        giftOrderId: a.giftOrderId,
        goalId: a.goalId,
        amountPaise: a.amountPaise,
      })
      .onConflictDoNothing();
  }

  for (const log of seed.auditLogs) {
    await db
      .insert(schema.auditLogs)
      .values({
        id: log.id,
        actorId: log.actorId,
        actorRole: log.actorRole,
        weddingId: log.weddingId,
        action: log.action,
        metadataJson: JSON.stringify(log.metadataJson),
        ipAddress: log.ipAddress,
        createdAt: log.createdAt,
      })
      .onConflictDoNothing();
  }

  for (const exc of seed.exceptions) {
    await db
      .insert(schema.reconciliationExceptions)
      .values({
        id: exc.id,
        weddingId: exc.weddingId,
        orderId: exc.orderId,
        type: exc.type,
        severity: exc.severity,
        title: exc.title,
        description: exc.description,
        status: exc.status,
        detectedAt: exc.detectedAt,
        resolvedAt: exc.resolvedAt,
        resolvedBy: exc.resolvedBy,
        resolutionNote: exc.resolutionNote,
      })
      .onConflictDoNothing();
  }
}
