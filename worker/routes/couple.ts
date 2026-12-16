import { Hono } from 'hono';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { createDb, type VaramDb } from '../../db/index.ts';
import * as schema from '../../db/schema.ts';
import {
  computeGiftingWindow,
  escapeCsvCell,
  hashPin,
  sanitizeHttpUrl,
} from '../../src/utils/domainRules.ts';
import { MAX_GOALS_PER_WEDDING } from '../../src/utils/money.ts';
import { createKycAdapter } from '../adapters/kyc.ts';
import { createPaymentAdapter } from '../adapters/payment.ts';
import { ProofStorageAdapter } from '../adapters/storage.ts';
import { requireRole } from '../auth.ts';
import type { AppVariables, Env } from '../env.ts';
import {
  mapAllocation,
  mapAuditLog,
  mapEvent,
  mapGiftOrder,
  mapGoal,
  mapKycDoc,
  mapRsvp,
  mapWedding,
} from '../lib/mappers.ts';
import {
  addAuditLog,
  generateId,
  getClientIp,
  nowIso,
  parseCsvJsonArray,
} from '../lib/utils.ts';

export const coupleRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

coupleRoutes.use('*', requireRole('COUPLE', 'ADMIN'));

async function loadOwnedWedding(
  db: VaramDb,
  weddingId: string,
  user: NonNullable<AppVariables['user']>,
): Promise<
  | { ok: true; wedding: typeof schema.weddings.$inferSelect }
  | { ok: false; status: 403 | 404; error: string }
> {
  const [wedding] = await db
    .select()
    .from(schema.weddings)
    .where(eq(schema.weddings.id, weddingId))
    .limit(1);
  if (!wedding) {
    return { ok: false, status: 404, error: 'Wedding not found' };
  }
  if (user.role !== 'ADMIN' && wedding.ownerUserId !== user.id) {
    return { ok: false, status: 403, error: 'Forbidden: wedding belongs to another account' };
  }
  return { ok: true, wedding };
}

coupleRoutes.get('/weddings/:id', async (c) => {
  const db = createDb(c.env.DB);
  const user = c.get('user')!;
  const access = await loadOwnedWedding(db, c.req.param('id'), user);
  if (!access.ok) return c.json({ error: access.error }, access.status);

  const wId = access.wedding.id;
  const [events, goals, rsvps, giftOrders, kycDocuments, auditLogs] = await Promise.all([
    db.select().from(schema.weddingEvents).where(eq(schema.weddingEvents.weddingId, wId)).orderBy(asc(schema.weddingEvents.displayOrder)),
    db.select().from(schema.weddingGoals).where(eq(schema.weddingGoals.weddingId, wId)).orderBy(asc(schema.weddingGoals.displayOrder)),
    db.select().from(schema.rsvpEntries).where(eq(schema.rsvpEntries.weddingId, wId)),
    db.select().from(schema.giftOrders).where(eq(schema.giftOrders.weddingId, wId)),
    db.select().from(schema.kycDocuments).where(eq(schema.kycDocuments.weddingId, wId)),
    db.select().from(schema.auditLogs).where(eq(schema.auditLogs.weddingId, wId)),
  ]);

  const orderIds = giftOrders.map((o) => o.id);
  const allocations =
    orderIds.length > 0
      ? await db
          .select()
          .from(schema.goalAllocations)
          .where(inArray(schema.goalAllocations.giftOrderId, orderIds))
      : [];

  return c.json({
    wedding: mapWedding(access.wedding),
    events: events.map(mapEvent),
    goals: goals.map(mapGoal),
    rsvps: rsvps.map(mapRsvp),
    giftOrders: giftOrders.map(mapGiftOrder),
    allocations: allocations.map(mapAllocation),
    kycDocuments: kycDocuments.map(mapKycDoc),
    auditLogs: auditLogs.map(mapAuditLog),
  });
});

coupleRoutes.patch('/weddings/:id/settings', async (c) => {
  const db = createDb(c.env.DB);
  const user = c.get('user')!;
  const access = await loadOwnedWedding(db, c.req.param('id'), user);
  if (!access.ok) return c.json({ error: access.error }, access.status);

  const wedding = access.wedding;
  if (wedding.status === 'LOCKED' || wedding.status === 'CANCELLED') {
    return c.json({ error: `Cannot edit settings when wedding is ${wedding.status}` }, 409);
  }

  const body = (await c.req.json().catch(() => null)) as {
    brideName?: string;
    groomName?: string;
    weddingDate?: string;
    city?: string;
    storySubtitle?: string | null;
    themeId?: string;
    showGoalProgress?: boolean;
    pin?: string | null;
  } | null;

  const brideName = body?.brideName !== undefined ? body.brideName.trim() : wedding.brideName;
  const groomName = body?.groomName !== undefined ? body.groomName.trim() : wedding.groomName;
  const city = body?.city !== undefined ? body.city.trim() : wedding.city;
  if (!brideName || !groomName || !city) {
    return c.json({ error: 'Bride name, Groom name, and City are required' }, 400);
  }

  let weddingDate = wedding.weddingDate;
  let giftingOpensAt = wedding.giftingOpensAt;
  let giftingClosesAt = wedding.giftingClosesAt;
  let kycRawPurgeScheduledAt = wedding.kycRawPurgeScheduledAt;

  if (body?.weddingDate !== undefined) {
    try {
      const win = computeGiftingWindow(body.weddingDate);
      weddingDate = body.weddingDate;
      giftingOpensAt = win.giftingOpensAt;
      giftingClosesAt = win.giftingClosesAt;
      kycRawPurgeScheduledAt = win.kycRawPurgeScheduledAt;
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : 'Wedding date must be a valid YYYY-MM-DD date' },
        400,
      );
    }
  }

  let pinHash = wedding.pinHash;
  if (body?.pin !== undefined) {
    if (body.pin === null || body.pin === '') {
      pinHash = null;
    } else if (/^\d{4}$/.test(body.pin)) {
      pinHash = hashPin(body.pin);
    } else {
      return c.json({ error: 'Invite PIN must be exactly 4 numeric digits' }, 400);
    }
  }

  const allowedThemes = new Set([
    'royal_maroon_gold',
    'modern_minimalist_ivory',
    'south_indian_temple_gold',
  ]);
  const themeId = body?.themeId && allowedThemes.has(body.themeId) ? body.themeId : wedding.themeId;

  await db
    .update(schema.weddings)
    .set({
      brideName,
      groomName,
      weddingDate,
      city,
      storySubtitle: body?.storySubtitle !== undefined ? body.storySubtitle : wedding.storySubtitle,
      themeId,
      showGoalProgress:
        body?.showGoalProgress !== undefined ? body.showGoalProgress : wedding.showGoalProgress,
      pinHash,
      giftingOpensAt,
      giftingClosesAt,
      kycRawPurgeScheduledAt,
    })
    .where(eq(schema.weddings.id, wedding.id));

  await addAuditLog(db, {
    actorId: user.id,
    actorRole: user.role,
    weddingId: wedding.id,
    action: 'COUPLE_SETTINGS_UPDATED',
    metadata: { weddingDate, city, themeId },
    ipAddress: getClientIp(c),
  });

  const [updated] = await db
    .select()
    .from(schema.weddings)
    .where(eq(schema.weddings.id, wedding.id))
    .limit(1);
  return c.json({ wedding: mapWedding(updated!) });
});

coupleRoutes.post('/weddings/:id/events', async (c) => {
  const db = createDb(c.env.DB);
  const user = c.get('user')!;
  const access = await loadOwnedWedding(db, c.req.param('id'), user);
  if (!access.ok) return c.json({ error: access.error }, access.status);
  if (access.wedding.status === 'LOCKED' || access.wedding.status === 'CANCELLED') {
    return c.json({ error: `Cannot modify events when wedding is ${access.wedding.status}` }, 409);
  }

  const body = (await c.req.json().catch(() => null)) as {
    title?: string;
    startTime?: string;
    venueName?: string;
    mapsUrl?: string;
    dressCode?: string | null;
  } | null;

  const title = body?.title?.trim() ?? '';
  const startTime = body?.startTime?.trim() ?? '';
  const venueName = body?.venueName?.trim() ?? '';
  if (!title || !startTime || !venueName) {
    return c.json({ error: 'Event title, startTime, and venueName are required' }, 400);
  }

  const mapsUrlRaw = body?.mapsUrl?.trim() || 'https://maps.google.com/?q=India';
  const safeUrl = sanitizeHttpUrl(mapsUrlRaw);
  if (!safeUrl) {
    return c.json({ error: 'Maps URL must start with http:// or https://' }, 400);
  }

  const existing = await db
    .select()
    .from(schema.weddingEvents)
    .where(eq(schema.weddingEvents.weddingId, access.wedding.id));
  const nextOrder = existing.reduce((max, e) => Math.max(max, e.displayOrder), 0) + 1;

  const eventId = generateId('evt');
  await db.insert(schema.weddingEvents).values({
    id: eventId,
    weddingId: access.wedding.id,
    title,
    startTime,
    venueName,
    mapsUrl: safeUrl,
    dressCode: body?.dressCode?.trim() || null,
    displayOrder: nextOrder,
  });

  const [created] = await db
    .select()
    .from(schema.weddingEvents)
    .where(eq(schema.weddingEvents.id, eventId))
    .limit(1);
  return c.json({ event: mapEvent(created!) }, 201);
});

coupleRoutes.delete('/weddings/:id/events/:eventId', async (c) => {
  const db = createDb(c.env.DB);
  const user = c.get('user')!;
  const access = await loadOwnedWedding(db, c.req.param('id'), user);
  if (!access.ok) return c.json({ error: access.error }, access.status);
  if (access.wedding.status === 'LOCKED' || access.wedding.status === 'CANCELLED') {
    return c.json({ error: `Cannot delete events when wedding is ${access.wedding.status}` }, 409);
  }

  const eventId = c.req.param('eventId');
  await db
    .delete(schema.weddingEvents)
    .where(
      and(
        eq(schema.weddingEvents.id, eventId),
        eq(schema.weddingEvents.weddingId, access.wedding.id),
      ),
    );

  // Clean deleted event ID from RSVPs
  const rsvps = await db
    .select()
    .from(schema.rsvpEntries)
    .where(eq(schema.rsvpEntries.weddingId, access.wedding.id));
  for (const rsvp of rsvps) {
    const ids = parseCsvJsonArray(rsvp.attendingEventIdsJson);
    if (ids.includes(eventId)) {
      await db
        .update(schema.rsvpEntries)
        .set({ attendingEventIdsJson: JSON.stringify(ids.filter((x) => x !== eventId)) })
        .where(eq(schema.rsvpEntries.id, rsvp.id));
    }
  }

  return c.json({ deleted: true, eventId });
});

coupleRoutes.put('/weddings/:id/goals', async (c) => {
  const db = createDb(c.env.DB);
  const user = c.get('user')!;
  const access = await loadOwnedWedding(db, c.req.param('id'), user);
  if (!access.ok) return c.json({ error: access.error }, access.status);
  if (access.wedding.status === 'LOCKED' || access.wedding.status === 'CANCELLED') {
    return c.json({ error: `Cannot edit goals when wedding is ${access.wedding.status}` }, 409);
  }

  const body = (await c.req.json().catch(() => null)) as {
    id?: string;
    title?: string;
    description?: string;
    iconKey?: string;
    targetPaise?: number | null;
  } | null;

  const title = body?.title?.trim() ?? '';
  if (!title) {
    return c.json({ error: 'Goal title is required' }, 400);
  }

  const existingGoals = await db
    .select()
    .from(schema.weddingGoals)
    .where(eq(schema.weddingGoals.weddingId, access.wedding.id));

  if (body?.id) {
    const target = existingGoals.find((g) => g.id === body.id);
    if (!target) {
      return c.json({ error: 'Goal not found' }, 404);
    }
    await db
      .update(schema.weddingGoals)
      .set({
        title,
        description: body.description?.trim() ?? target.description,
        iconKey: body.iconKey ?? target.iconKey,
        targetPaise: body.targetPaise !== undefined ? body.targetPaise : target.targetPaise,
      })
      .where(eq(schema.weddingGoals.id, target.id));

    const [updated] = await db
      .select()
      .from(schema.weddingGoals)
      .where(eq(schema.weddingGoals.id, target.id))
      .limit(1);
    return c.json({ goal: mapGoal(updated!) });
  }

  const activeGoals = existingGoals.filter((g) => g.isActive);
  if (activeGoals.length >= MAX_GOALS_PER_WEDDING) {
    return c.json({ error: `Maximum ${MAX_GOALS_PER_WEDDING} active goals allowed per wedding` }, 400);
  }

  const usedSlots = new Set(activeGoals.map((g) => g.displayOrder));
  let nextSlot = 1;
  while (usedSlots.has(nextSlot) && nextSlot <= MAX_GOALS_PER_WEDDING) {
    nextSlot += 1;
  }

  const goalId = generateId('goal');
  await db.insert(schema.weddingGoals).values({
    id: goalId,
    weddingId: access.wedding.id,
    title,
    description: body?.description?.trim() || '',
    iconKey: body?.iconKey ?? 'custom',
    targetPaise: body?.targetPaise ?? null,
    displayOrder: nextSlot,
    isActive: true,
  });

  const [created] = await db
    .select()
    .from(schema.weddingGoals)
    .where(eq(schema.weddingGoals.id, goalId))
    .limit(1);
  return c.json({ goal: mapGoal(created!) }, 201);
});

coupleRoutes.delete('/weddings/:id/goals/:goalId', async (c) => {
  const db = createDb(c.env.DB);
  const user = c.get('user')!;
  const access = await loadOwnedWedding(db, c.req.param('id'), user);
  if (!access.ok) return c.json({ error: access.error }, access.status);
  if (access.wedding.status === 'LOCKED' || access.wedding.status === 'CANCELLED') {
    return c.json({ error: `Cannot delete goals when wedding is ${access.wedding.status}` }, 409);
  }

  const goalId = c.req.param('goalId');
  const allocs = await db
    .select({ id: schema.goalAllocations.id })
    .from(schema.goalAllocations)
    .where(eq(schema.goalAllocations.goalId, goalId))
    .limit(1);

  if (allocs.length > 0) {
    await db
      .update(schema.weddingGoals)
      .set({ isActive: false })
      .where(
        and(eq(schema.weddingGoals.id, goalId), eq(schema.weddingGoals.weddingId, access.wedding.id)),
      );
    return c.json({ archived: true, goalId });
  }

  await db
    .delete(schema.weddingGoals)
    .where(
      and(eq(schema.weddingGoals.id, goalId), eq(schema.weddingGoals.weddingId, access.wedding.id)),
    );
  return c.json({ deleted: true, goalId });
});

coupleRoutes.post('/weddings/:id/kyc/submit', async (c) => {
  const db = createDb(c.env.DB);
  const user = c.get('user')!;
  const access = await loadOwnedWedding(db, c.req.param('id'), user);
  if (!access.ok) return c.json({ error: access.error }, access.status);

  const wedding = access.wedding;
  if (wedding.status !== 'DRAFT' && wedding.status !== 'ACTION_REQUIRED') {
    return c.json({ error: `Cannot submit KYC when wedding is ${wedding.status}` }, 409);
  }

  const body = (await c.req.json().catch(() => null)) as {
    digiLockerCode?: string;
    venueFileName?: string;
    venueGstin?: string;
  } | null;

  const dlCode = body?.digiLockerCode?.trim() || 'DL_SANDBOX_TOKEN';
  const kycAdapter = createKycAdapter();
  const dlResult = await kycAdapter.verifyDigiLockerToken(dlCode);
  const ts = nowIso();

  await db.insert(schema.kycDocuments).values({
    id: generateId('kyc'),
    weddingId: wedding.id,
    docType: dlResult.docType,
    r2ObjectKey: null,
    fileName: null,
    extractedRefId: dlResult.extractedRefId,
    status: dlResult.verified ? 'VERIFIED' : 'PENDING',
    reviewedBy: null,
    reviewedAt: null,
    rejectionReason: null,
    purgedAt: null,
    uploadedAt: ts,
  });

  if (body?.venueFileName) {
    const storage = new ProofStorageAdapter(c.env.PROOFS_BUCKET);
    const { key } = await storage.putRedactedVenueProof({
      weddingId: wedding.id,
      docType: 'VENUE_INVOICE',
      fileName: body.venueFileName,
      content: `Redacted venue proof placeholder (${body.venueGstin ?? 'NO_GSTIN'})`,
    });

    await db.insert(schema.kycDocuments).values({
      id: generateId('kyc'),
      weddingId: wedding.id,
      docType: 'VENUE_INVOICE',
      r2ObjectKey: key,
      fileName: body.venueFileName,
      extractedRefId: `GSTIN_${body.venueGstin ?? 'PENDING'}`,
      status: 'PENDING',
      reviewedBy: null,
      reviewedAt: null,
      rejectionReason: null,
      purgedAt: null,
      uploadedAt: ts,
    });
  }

  await db
    .update(schema.weddings)
    .set({ status: 'KYC_PENDING', actionRequiredReason: null })
    .where(eq(schema.weddings.id, wedding.id));

  await addAuditLog(db, {
    actorId: user.id,
    actorRole: user.role,
    weddingId: wedding.id,
    action: 'COUPLE_KYC_SUBMITTED',
    metadata: { digiLockerRef: dlResult.extractedRefId },
    ipAddress: getClientIp(c),
    createdAt: ts,
  });

  const [updated] = await db
    .select()
    .from(schema.weddings)
    .where(eq(schema.weddings.id, wedding.id))
    .limit(1);
  return c.json({ wedding: mapWedding(updated!) });
});

coupleRoutes.post('/weddings/:id/bank-emergency-change', async (c) => {
  const db = createDb(c.env.DB);
  const user = c.get('user')!;
  const access = await loadOwnedWedding(db, c.req.param('id'), user);
  if (!access.ok) return c.json({ error: access.error }, access.status);

  const wedding = access.wedding;
  if (wedding.status === 'LOCKED' || wedding.status === 'CANCELLED') {
    return c.json({ error: `Cannot change bank when wedding is ${wedding.status}` }, 409);
  }

  const body = (await c.req.json().catch(() => null)) as {
    newBankMasked?: string;
    newHolderName?: string;
  } | null;

  const newBankMasked = body?.newBankMasked?.trim() ?? '';
  const newHolderName = body?.newHolderName?.trim() ?? '';
  if (!newBankMasked || !newHolderName) {
    return c.json({ error: 'New masked bank account and account holder name are required' }, 400);
  }

  const freezeUntil = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
  await db
    .update(schema.weddings)
    .set({
      bankAccountMasked: newBankMasked,
      payoutHolderName: newHolderName,
      pennyDropStatus: 'NOT_STARTED',
      bankEmergencyFreezeUntil: freezeUntil,
    })
    .where(eq(schema.weddings.id, wedding.id));

  await addAuditLog(db, {
    actorId: user.id,
    actorRole: user.role,
    weddingId: wedding.id,
    action: 'BANK_EMERGENCY_CHANGE_FROZEN_48H',
    metadata: { newBankMasked, freezeUntil },
    ipAddress: getClientIp(c),
  });

  const [updated] = await db
    .select()
    .from(schema.weddings)
    .where(eq(schema.weddings.id, wedding.id))
    .limit(1);
  return c.json({ wedding: mapWedding(updated!) });
});

coupleRoutes.post('/orders/:orderId/approve-refund', async (c) => {
  const db = createDb(c.env.DB);
  const user = c.get('user')!;
  const orderId = c.req.param('orderId');

  const [order] = await db
    .select()
    .from(schema.giftOrders)
    .where(eq(schema.giftOrders.id, orderId))
    .limit(1);
  if (!order) {
    return c.json({ error: 'Order not found' }, 404);
  }

  const access = await loadOwnedWedding(db, order.weddingId, user);
  if (!access.ok) return c.json({ error: access.error }, access.status);

  if (order.status !== 'REFUND_REQUESTED' && order.status !== 'CAPTURED' && order.status !== 'SETTLED') {
    return c.json({ error: `Cannot refund order in status ${order.status}` }, 409);
  }

  const paymentAdapter = createPaymentAdapter(c.env);
  await paymentAdapter.issueRefund({
    paPaymentId: order.paPaymentId ?? order.paOrderId,
    amountPaise: order.totalPayablePaise,
    reason: order.refundReason ?? 'Couple approved refund',
  });

  const ts = nowIso();
  await db
    .update(schema.giftOrders)
    .set({ status: 'REFUNDED', refundedAt: ts })
    .where(eq(schema.giftOrders.id, orderId));

  await db
    .update(schema.reconciliationExceptions)
    .set({
      status: 'RESOLVED',
      resolvedAt: ts,
      resolvedBy: user.id,
      resolutionNote: 'Approved by couple',
    })
    .where(
      and(
        eq(schema.reconciliationExceptions.orderId, orderId),
        eq(schema.reconciliationExceptions.status, 'OPEN'),
      ),
    );

  const [updated] = await db
    .select()
    .from(schema.giftOrders)
    .where(eq(schema.giftOrders.id, orderId))
    .limit(1);
  return c.json({ order: mapGiftOrder(updated!) });
});

coupleRoutes.post('/weddings/:id/cancel', async (c) => {
  const db = createDb(c.env.DB);
  const user = c.get('user')!;
  const access = await loadOwnedWedding(db, c.req.param('id'), user);
  if (!access.ok) return c.json({ error: access.error }, access.status);

  const wedding = access.wedding;
  if (wedding.status === 'LOCKED' || wedding.status === 'CANCELLED') {
    return c.json({ error: `Wedding is already ${wedding.status}` }, 409);
  }

  const ts = nowIso();
  await db
    .update(schema.weddings)
    .set({ status: 'CANCELLED' })
    .where(eq(schema.weddings.id, wedding.id));

  await db
    .update(schema.giftOrders)
    .set({
      status: 'REFUNDED',
      refundedAt: ts,
      refundReason: 'Wedding cancelled — full refund initiated',
    })
    .where(
      and(
        eq(schema.giftOrders.weddingId, wedding.id),
        inArray(schema.giftOrders.status, ['CAPTURED', 'SETTLED', 'REFUND_REQUESTED']),
      ),
    );

  await db
    .update(schema.reconciliationExceptions)
    .set({
      status: 'RESOLVED',
      resolvedAt: ts,
      resolvedBy: user.id,
      resolutionNote: 'Closed automatically on wedding cancellation',
    })
    .where(
      and(
        eq(schema.reconciliationExceptions.weddingId, wedding.id),
        eq(schema.reconciliationExceptions.status, 'OPEN'),
      ),
    );

  await addAuditLog(db, {
    actorId: user.id,
    actorRole: user.role,
    weddingId: wedding.id,
    action: 'WEDDING_CANCELLED_ALL_REFUNDED',
    metadata: {},
    ipAddress: getClientIp(c),
    createdAt: ts,
  });

  const [updated] = await db
    .select()
    .from(schema.weddings)
    .where(eq(schema.weddings.id, wedding.id))
    .limit(1);
  return c.json({ wedding: mapWedding(updated!) });
});

coupleRoutes.get('/weddings/:id/ledger.csv', async (c) => {
  const db = createDb(c.env.DB);
  const user = c.get('user')!;
  const access = await loadOwnedWedding(db, c.req.param('id'), user);
  if (!access.ok) return c.json({ error: access.error }, access.status);

  const orders = await db
    .select()
    .from(schema.giftOrders)
    .where(eq(schema.giftOrders.weddingId, access.wedding.id));

  const header = [
    'Order ID',
    'Guest Name',
    'Guest Phone',
    'Relationship',
    'Gift INR',
    'Platform Fee INR',
    'GST INR',
    'Couple Settlement INR',
    'Fee Bearer',
    'Status',
    'Bank UTR',
    'Created At',
  ];

  const rows = orders.map((o) =>
    [
      o.id,
      o.guestName,
      o.guestPhone,
      o.relationship,
      (o.giftTotalPaise / 100).toFixed(2),
      (o.platformFeePaise / 100).toFixed(2),
      (o.gstOnFeePaise / 100).toFixed(2),
      (o.coupleSettlementPaise / 100).toFixed(2),
      o.feeBearer,
      o.status,
      o.bankUtr ?? '',
      o.createdAt,
    ]
      .map((cell) => escapeCsvCell(String(cell)))
      .join(','),
  );

  const csv = `\uFEFF${[header.join(','), ...rows].join('\r\n')}`;
  return new Response(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${access.wedding.slug}-shagun-ledger.csv"`,
    },
  });
});
