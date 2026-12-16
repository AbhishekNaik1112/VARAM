import { Hono } from 'hono';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { createDb } from '../../db/index.ts';
import * as schema from '../../db/schema.ts';
import {
  canAcceptGifts,
  exceedsPerDonorCumulativeCap,
  isValidEmail,
  isValidIndianPan,
  isWithinTypoRefundWindow,
  maskPan,
  normalizeIndianPhone,
  requiresDonorPan,
  validateGoalAllocations,
  verifyPin,
} from '../../src/utils/domainRules.ts';
import { calculateFeeSplit } from '../../src/utils/money.ts';
import { createPaymentAdapter } from '../adapters/payment.ts';
import { hashPassword } from '../auth.ts';
import type { AppVariables, Env } from '../env.ts';
import {
  mapEvent,
  mapGoal,
  mapPublicOrderReceipt,
  mapPublicWedding,
  mapRsvp,
} from '../lib/mappers.ts';
import {
  addAuditLog,
  ensureDevSeeded,
  generateId,
  getClientIp,
  isGstRegistered,
  nowIso,
} from '../lib/utils.ts';

export const publicRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

publicRoutes.get('/health', async (c) => {
  const db = createDb(c.env.DB);
  await ensureDevSeeded(db, c.env, hashPassword);
  const rows = await db.select({ id: schema.weddings.id }).from(schema.weddings);
  return c.json({
    status: 'ok',
    db: 'connected',
    weddingsCount: rows.length,
    gstRegisteredMode: isGstRegistered(c.env),
    timestamp: nowIso(),
  });
});

publicRoutes.get('/weddings', async (c) => {
  const db = createDb(c.env.DB);
  await ensureDevSeeded(db, c.env, hashPassword);
  const rows = await db.select().from(schema.weddings).orderBy(asc(schema.weddings.createdAt));
  return c.json({
    weddings: rows.map(mapPublicWedding),
  });
});

publicRoutes.get('/weddings/:slug', async (c) => {
  const db = createDb(c.env.DB);
  await ensureDevSeeded(db, c.env, hashPassword);
  const slug = c.req.param('slug');

  const [wedding] = await db
    .select()
    .from(schema.weddings)
    .where(eq(schema.weddings.slug, slug))
    .limit(1);
  if (!wedding) {
    return c.json({ error: 'Wedding not found' }, 404);
  }

  const providedPin = c.req.header('x-invite-pin') ?? c.req.query('pin') ?? '';
  const pinRequired = wedding.pinHash !== null && !verifyPin(providedPin, wedding.pinHash);

  if (pinRequired) {
    return c.json({
      wedding: mapPublicWedding(wedding),
      pinRequired: true,
      events: [],
      goals: [],
      blessingWall: [],
    });
  }

  const events = await db
    .select()
    .from(schema.weddingEvents)
    .where(eq(schema.weddingEvents.weddingId, wedding.id))
    .orderBy(asc(schema.weddingEvents.displayOrder));

  const goals = await db
    .select()
    .from(schema.weddingGoals)
    .where(
      and(eq(schema.weddingGoals.weddingId, wedding.id), eq(schema.weddingGoals.isActive, true)),
    )
    .orderBy(asc(schema.weddingGoals.displayOrder));

  const orders = await db
    .select()
    .from(schema.giftOrders)
    .where(
      and(
        eq(schema.giftOrders.weddingId, wedding.id),
        inArray(schema.giftOrders.status, ['CAPTURED', 'SETTLED']),
      ),
    );

  const orderIds = orders.map((o) => o.id);
  const allocations =
    orderIds.length > 0
      ? await db
          .select()
          .from(schema.goalAllocations)
          .where(inArray(schema.goalAllocations.giftOrderId, orderIds))
      : [];

  const goalRaisedPaiseMap: Record<string, number> = {};
  for (const a of allocations) {
    goalRaisedPaiseMap[a.goalId] = (goalRaisedPaiseMap[a.goalId] ?? 0) + a.amountPaise;
  }

  return c.json({
    wedding: mapPublicWedding(wedding),
    pinRequired: false,
    events: events.map(mapEvent),
    goals: goals.map(mapGoal),
    goalRaisedPaiseMap,
    blessingWall: orders.map((o) => ({
      id: o.id,
      guestName: o.guestName,
      relationship: o.relationship,
      blessingMessage: o.blessingMessage,
      createdAt: o.createdAt,
    })),
  });
});

publicRoutes.post('/weddings/:slug/verify-pin', async (c) => {
  const db = createDb(c.env.DB);
  const slug = c.req.param('slug');
  const body = (await c.req.json().catch(() => null)) as { pin?: string } | null;

  const [wedding] = await db
    .select()
    .from(schema.weddings)
    .where(eq(schema.weddings.slug, slug))
    .limit(1);
  if (!wedding) {
    return c.json({ error: 'Wedding not found' }, 404);
  }
  if (!wedding.pinHash) {
    return c.json({ verified: true });
  }
  if (!body?.pin || !verifyPin(body.pin.trim(), wedding.pinHash)) {
    return c.json({ verified: false, error: 'Invalid 4-digit PIN' }, 401);
  }
  return c.json({ verified: true });
});

publicRoutes.post('/weddings/:slug/rsvps', async (c) => {
  const db = createDb(c.env.DB);
  const slug = c.req.param('slug');
  const body = (await c.req.json().catch(() => null)) as {
    guestName?: string;
    guestPhone?: string;
    headcount?: number;
    attendingEventIds?: string[];
    notes?: string;
  } | null;

  const [wedding] = await db
    .select()
    .from(schema.weddings)
    .where(eq(schema.weddings.slug, slug))
    .limit(1);
  if (!wedding) {
    return c.json({ error: 'Wedding not found' }, 404);
  }

  const guestName = body?.guestName?.trim() ?? '';
  const normalizedPhone = normalizeIndianPhone(body?.guestPhone ?? '');
  const headcount = Number(body?.headcount ?? 0);
  const attendingEventIds = Array.isArray(body?.attendingEventIds) ? body.attendingEventIds : [];

  if (!guestName) {
    return c.json({ error: 'Guest name is required' }, 400);
  }
  if (!normalizedPhone) {
    return c.json({ error: 'Enter a valid 10-digit Indian mobile number' }, 400);
  }
  if (!Number.isInteger(headcount) || headcount < 1 || headcount > 20) {
    return c.json({ error: 'Headcount must be an integer between 1 and 20' }, 400);
  }
  if (attendingEventIds.length === 0) {
    return c.json({ error: 'Select at least one ceremony event' }, 400);
  }

  const validEvents = await db
    .select({ id: schema.weddingEvents.id })
    .from(schema.weddingEvents)
    .where(eq(schema.weddingEvents.weddingId, wedding.id));
  const validEventSet = new Set(validEvents.map((e) => e.id));
  const filteredEventIds = attendingEventIds.filter((id) => validEventSet.has(id));
  if (filteredEventIds.length === 0) {
    return c.json({ error: 'Selected ceremony events do not belong to this wedding' }, 400);
  }

  const [existing] = await db
    .select()
    .from(schema.rsvpEntries)
    .where(
      and(
        eq(schema.rsvpEntries.weddingId, wedding.id),
        eq(schema.rsvpEntries.guestPhone, normalizedPhone),
      ),
    )
    .limit(1);

  const ts = nowIso();
  if (existing) {
    await db
      .update(schema.rsvpEntries)
      .set({
        guestName,
        headcount,
        attendingEventIdsJson: JSON.stringify(filteredEventIds),
        notes: body?.notes?.trim() || null,
        updatedAt: ts,
      })
      .where(eq(schema.rsvpEntries.id, existing.id));

    const [updated] = await db
      .select()
      .from(schema.rsvpEntries)
      .where(eq(schema.rsvpEntries.id, existing.id))
      .limit(1);
    return c.json({ rsvp: mapRsvp(updated!) }, 200);
  }

  const rsvpId = generateId('rsvp');
  await db.insert(schema.rsvpEntries).values({
    id: rsvpId,
    weddingId: wedding.id,
    guestName,
    guestPhone: normalizedPhone,
    headcount,
    attendingEventIdsJson: JSON.stringify(filteredEventIds),
    notes: body?.notes?.trim() || null,
    createdAt: ts,
    updatedAt: null,
  });

  const [created] = await db
    .select()
    .from(schema.rsvpEntries)
    .where(eq(schema.rsvpEntries.id, rsvpId))
    .limit(1);
  return c.json({ rsvp: mapRsvp(created!) }, 201);
});

publicRoutes.post('/weddings/:slug/orders', async (c) => {
  const db = createDb(c.env.DB);
  const slug = c.req.param('slug');
  const body = (await c.req.json().catch(() => null)) as {
    guestName?: string;
    guestPhone?: string;
    guestEmail?: string;
    guestPan?: string;
    relationship?: string;
    blessingMessage?: string;
    feeBearer?: 'GUEST' | 'COUPLE';
    consentAccepted?: boolean;
    allocations?: Array<{ goalId: string; amountPaise: number }>;
  } | null;

  const [wedding] = await db
    .select()
    .from(schema.weddings)
    .where(eq(schema.weddings.slug, slug))
    .limit(1);
  if (!wedding) {
    return c.json({ error: 'Wedding not found' }, 404);
  }

  const now = new Date();
  const giftCheck = canAcceptGifts(
    {
      status: wedding.status as 'LIVE' | 'DRAFT' | 'KYC_PENDING' | 'ACTION_REQUIRED' | 'LOCKED' | 'CANCELLED',
      bankLockedAt: wedding.bankLockedAt,
      giftingOpensAt: wedding.giftingOpensAt,
      giftingClosesAt: wedding.giftingClosesAt,
    },
    nowIso(now),
  );
  if (!giftCheck.allowed) {
    return c.json({ error: giftCheck.reason ?? 'Gifting window for this wedding is currently closed' }, 409);
  }
  if (!body?.consentAccepted) {
    return c.json({ error: 'Explicit consent acknowledgement is required before proceeding' }, 400);
  }

  const guestName = body.guestName?.trim() ?? '';
  const normalizedPhone = normalizeIndianPhone(body.guestPhone ?? '');
  const guestEmail = body.guestEmail?.trim() ? body.guestEmail.trim() : null;
  if (!guestName) {
    return c.json({ error: 'Guest name is required' }, 400);
  }
  if (!normalizedPhone) {
    return c.json({ error: 'Enter a valid 10-digit Indian mobile number' }, 400);
  }
  if (guestEmail && !isValidEmail(guestEmail)) {
    return c.json({ error: 'Invalid guest email address' }, 400);
  }
  if (body.feeBearer !== 'GUEST' && body.feeBearer !== 'COUPLE') {
    return c.json({ error: 'Select who covers the platform service fee (GUEST or COUPLE)' }, 400);
  }

  const activeGoals = await db
    .select()
    .from(schema.weddingGoals)
    .where(
      and(eq(schema.weddingGoals.weddingId, wedding.id), eq(schema.weddingGoals.isActive, true)),
    );
  const goalCheck = validateGoalAllocations(
    body.allocations ?? [],
    activeGoals.map(mapGoal),
  );
  if (!goalCheck.valid) {
    return c.json({ error: goalCheck.errors[0] ?? 'Invalid goal allocations' }, 400);
  }

  const priorOrders = await db
    .select()
    .from(schema.giftOrders)
    .where(
      and(
        eq(schema.giftOrders.weddingId, wedding.id),
        eq(schema.giftOrders.guestPhone, normalizedPhone),
        inArray(schema.giftOrders.status, ['CAPTURED', 'SETTLED', 'REFUND_REQUESTED']),
      ),
    );
  const priorCumulativePaise = priorOrders.reduce((sum, o) => sum + o.giftTotalPaise, 0);

  if (exceedsPerDonorCumulativeCap(goalCheck.giftTotalPaise, priorCumulativePaise)) {
    return c.json(
      { error: 'Single or cumulative gifts from one mobile number cannot exceed ₹2,00,000.' },
      400,
    );
  }

  let encryptedPan: string | null = null;
  if (requiresDonorPan(goalCheck.giftTotalPaise, priorCumulativePaise)) {
    const cleanPan = (body.guestPan ?? '').trim().toUpperCase();
    if (!isValidIndianPan(cleanPan)) {
      return c.json(
        { error: 'Valid 10-character Donor PAN is required for gifts above ₹50,000.' },
        400,
      );
    }
    encryptedPan = maskPan(cleanPan);
  }

  const split = calculateFeeSplit(
    goalCheck.giftTotalPaise,
    body.feeBearer,
    wedding.coupleFeesChargedPaise,
    wedding.coupleFeeCapPaise,
    isGstRegistered(c.env),
  );

  const orderId = generateId('ord');
  const paOrderId = `cf_ord_${orderId.slice(-10)}`;
  const ts = nowIso(now);

  await db.insert(schema.giftOrders).values({
    id: orderId,
    weddingId: wedding.id,
    guestName,
    guestPhone: normalizedPhone,
    guestEmail,
    guestPanEncrypted: encryptedPan,
    relationship: body.relationship?.trim() || 'Well-wisher',
    blessingMessage: body.blessingMessage?.trim() || '',
    giftTotalPaise: split.giftTotalPaise,
    platformFeePaise: split.platformFeePaise,
    gstOnFeePaise: split.gstOnFeePaise,
    coupleSettlementPaise: split.coupleSettlementPaise,
    totalPayablePaise: split.totalPayablePaise,
    feeBearer: split.feeBearer,
    feeWaiverReason: split.feeWaiverReason,
    paProvider: 'CASHFREE_EASY_SPLIT',
    paOrderId,
    paPaymentId: null,
    bankUtr: null,
    settlementUtr: null,
    status: 'PENDING',
    refundReason: null,
    refundRequestedAt: null,
    refundedAt: null,
    createdAt: ts,
    capturedAt: null,
    settledAt: null,
  });

  for (const alloc of body.allocations ?? []) {
    await db.insert(schema.goalAllocations).values({
      id: generateId('alloc'),
      giftOrderId: orderId,
      goalId: alloc.goalId,
      amountPaise: alloc.amountPaise,
    });
  }

  await addAuditLog(db, {
    actorId: null,
    actorRole: 'SYSTEM',
    weddingId: wedding.id,
    action: 'GIFT_ORDER_INITIATED',
    metadata: {
      orderId,
      giftTotalPaise: split.giftTotalPaise,
      feeBearer: split.feeBearer,
    },
    ipAddress: getClientIp(c),
    createdAt: ts,
  });

  const paymentAdapter = createPaymentAdapter(c.env);
  const paymentSession = await paymentAdapter.createOrder({
    orderId,
    paOrderId,
    totalPayablePaise: split.totalPayablePaise,
    coupleNames: `${wedding.brideName} & ${wedding.groomName}`,
    slug: wedding.slug,
    guestName,
    guestPhone: normalizedPhone,
    guestEmail,
    paVendorId: wedding.paVendorId,
  });

  const [createdOrder] = await db
    .select()
    .from(schema.giftOrders)
    .where(eq(schema.giftOrders.id, orderId))
    .limit(1);

  return c.json(
    {
      order: mapPublicOrderReceipt(createdOrder!),
      split,
      paymentSession,
    },
    201,
  );
});

publicRoutes.get('/orders/:id', async (c) => {
  const db = createDb(c.env.DB);
  const orderId = c.req.param('id');
  const [order] = await db
    .select()
    .from(schema.giftOrders)
    .where(eq(schema.giftOrders.id, orderId))
    .limit(1);
  if (!order) {
    return c.json({ error: 'Order not found' }, 404);
  }
  return c.json({ order: mapPublicOrderReceipt(order) });
});

publicRoutes.post('/orders/:id/refund-request', async (c) => {
  const db = createDb(c.env.DB);
  const orderId = c.req.param('id');
  const body = (await c.req.json().catch(() => null)) as { reason?: string } | null;
  const reason = body?.reason?.trim() ?? '';
  if (!reason) {
    return c.json({ error: 'Refund reason is required' }, 400);
  }

  const [order] = await db
    .select()
    .from(schema.giftOrders)
    .where(eq(schema.giftOrders.id, orderId))
    .limit(1);
  if (!order) {
    return c.json({ error: 'Order not found' }, 404);
  }
  if (order.status !== 'CAPTURED' && order.status !== 'SETTLED') {
    return c.json({ error: `Cannot request refund when order status is ${order.status}` }, 409);
  }

  const now = new Date();
  if (!order.capturedAt || !isWithinTypoRefundWindow(order.capturedAt, nowIso(now))) {
    return c.json({ error: '24-hour typo refund request window has expired' }, 409);
  }

  const ts = nowIso(now);
  await db
    .update(schema.giftOrders)
    .set({
      status: 'REFUND_REQUESTED',
      refundReason: reason,
      refundRequestedAt: ts,
    })
    .where(eq(schema.giftOrders.id, orderId));

  await db.insert(schema.reconciliationExceptions).values({
    id: generateId('exc'),
    weddingId: order.weddingId,
    orderId: order.id,
    type: 'PENDING_REFUND_REQUEST',
    severity: 'MEDIUM',
    title: `24h Typo Refund Request — ${order.guestName}`,
    description: `Guest requested refund (${reason}).`,
    status: 'OPEN',
    detectedAt: ts,
    resolvedAt: null,
    resolvedBy: null,
    resolutionNote: null,
  });

  await addAuditLog(db, {
    actorId: null,
    actorRole: 'SYSTEM',
    weddingId: order.weddingId,
    action: 'GUEST_REFUND_REQUESTED',
    metadata: { orderId, reason },
    ipAddress: getClientIp(c),
    createdAt: ts,
  });

  const [updated] = await db
    .select()
    .from(schema.giftOrders)
    .where(eq(schema.giftOrders.id, orderId))
    .limit(1);
  return c.json({ order: mapPublicOrderReceipt(updated!) });
});
