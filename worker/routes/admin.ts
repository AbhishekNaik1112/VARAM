import { Hono } from 'hono';
import { and, asc, eq } from 'drizzle-orm';
import { createDb } from '../../db/index.ts';
import * as schema from '../../db/schema.ts';
import { computeGiftingWindow } from '../../src/utils/domainRules.ts';
import { calculateFeeSplit } from '../../src/utils/money.ts';
import { requireRole } from '../auth.ts';
import { runScheduledMaintenance } from '../cron.ts';
import type { AppVariables, Env } from '../env.ts';
import {
  mapAuditLog,
  mapException,
  mapGiftOrder,
  mapKycDoc,
  mapWedding,
} from '../lib/mappers.ts';
import { addAuditLog, getClientIp, isGstRegistered, nowIso } from '../lib/utils.ts';

export const adminRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

adminRoutes.use('*', requireRole('ADMIN'));

adminRoutes.get('/overview', async (c) => {
  const db = createDb(c.env.DB);
  const [weddings, kycDocuments, exceptions, giftOrders, auditLogs, emailOutbox] =
    await Promise.all([
      db.select().from(schema.weddings).orderBy(asc(schema.weddings.createdAt)),
      db.select().from(schema.kycDocuments),
      db.select().from(schema.reconciliationExceptions),
      db.select().from(schema.giftOrders),
      db.select().from(schema.auditLogs),
      db.select().from(schema.emailOutbox),
    ]);

  const fingerprintCounts = new Map<string, number>();
  for (const w of weddings) {
    fingerprintCounts.set(w.venueFingerprintHash, (fingerprintCounts.get(w.venueFingerprintHash) ?? 0) + 1);
  }

  return c.json({
    weddings: weddings.map((w) => ({
      ...mapWedding(w),
      venueFingerprintCollision: (fingerprintCounts.get(w.venueFingerprintHash) ?? 0) > 1,
    })),
    kycDocuments: kycDocuments.map(mapKycDoc),
    exceptions: exceptions.map(mapException),
    giftOrders: giftOrders.map(mapGiftOrder),
    auditLogs: auditLogs.map(mapAuditLog),
    emailOutbox,
  });
});

adminRoutes.post('/weddings/:id/kyc/approve', async (c) => {
  const db = createDb(c.env.DB);
  const admin = c.get('user')!;
  const weddingId = c.req.param('id');

  const [wedding] = await db
    .select()
    .from(schema.weddings)
    .where(eq(schema.weddings.id, weddingId))
    .limit(1);
  if (!wedding) return c.json({ error: 'Wedding not found' }, 404);
  if (wedding.status !== 'KYC_PENDING') {
    return c.json({ error: `Cannot approve KYC when status is ${wedding.status}` }, 409);
  }
  if (wedding.pennyDropStatus !== 'MATCHED') {
    return c.json({ error: 'Bank penny-drop must be MATCHED before approval' }, 409);
  }

  const docs = await db
    .select()
    .from(schema.kycDocuments)
    .where(eq(schema.kycDocuments.weddingId, weddingId));
  if (docs.some((d) => d.status === 'REJECTED')) {
    return c.json({ error: 'Cannot approve while rejected KYC documents remain' }, 409);
  }

  const ts = nowIso();
  const paVendorId = wedding.paVendorId ?? `cf_vnd_${wedding.id.slice(-8)}`;
  await db
    .update(schema.kycDocuments)
    .set({ status: 'VERIFIED', reviewedBy: admin.id, reviewedAt: ts })
    .where(
      and(eq(schema.kycDocuments.weddingId, weddingId), eq(schema.kycDocuments.status, 'PENDING')),
    );

  await db
    .update(schema.weddings)
    .set({
      status: 'LIVE',
      paVendorId,
      bankLockedAt: wedding.bankLockedAt ?? ts,
      actionRequiredReason: null,
    })
    .where(eq(schema.weddings.id, weddingId));

  await addAuditLog(db, {
    actorId: admin.id,
    actorRole: 'ADMIN',
    weddingId,
    action: 'ADMIN_KYC_APPROVED',
    metadata: { paVendorId },
    ipAddress: getClientIp(c),
    createdAt: ts,
  });

  const [updated] = await db
    .select()
    .from(schema.weddings)
    .where(eq(schema.weddings.id, weddingId))
    .limit(1);
  return c.json({ wedding: mapWedding(updated!) });
});

adminRoutes.post('/weddings/:id/kyc/reject', async (c) => {
  const db = createDb(c.env.DB);
  const admin = c.get('user')!;
  const weddingId = c.req.param('id');
  const body = (await c.req.json().catch(() => null)) as { reason?: string } | null;
  const reason = body?.reason?.trim() ?? '';
  if (!reason) return c.json({ error: 'Rejection reason is required' }, 400);

  const [wedding] = await db
    .select()
    .from(schema.weddings)
    .where(eq(schema.weddings.id, weddingId))
    .limit(1);
  if (!wedding) return c.json({ error: 'Wedding not found' }, 404);
  if (wedding.status !== 'KYC_PENDING' && wedding.status !== 'LIVE') {
    return c.json({ error: `Cannot reject KYC when status is ${wedding.status}` }, 409);
  }

  const ts = nowIso();
  await db
    .update(schema.weddings)
    .set({ status: 'ACTION_REQUIRED', actionRequiredReason: reason })
    .where(eq(schema.weddings.id, weddingId));

  await addAuditLog(db, {
    actorId: admin.id,
    actorRole: 'ADMIN',
    weddingId,
    action: 'ADMIN_KYC_REJECTED',
    metadata: { reason },
    ipAddress: getClientIp(c),
    createdAt: ts,
  });

  const [updated] = await db
    .select()
    .from(schema.weddings)
    .where(eq(schema.weddings.id, weddingId))
    .limit(1);
  return c.json({ wedding: mapWedding(updated!) });
});

adminRoutes.post('/exceptions/:id/resolve', async (c) => {
  const db = createDb(c.env.DB);
  const admin = c.get('user')!;
  const excId = c.req.param('id');
  const body = (await c.req.json().catch(() => null)) as { resolutionNote?: string } | null;

  const [exc] = await db
    .select()
    .from(schema.reconciliationExceptions)
    .where(eq(schema.reconciliationExceptions.id, excId))
    .limit(1);
  if (!exc) return c.json({ error: 'Exception not found' }, 404);
  if (exc.status === 'RESOLVED') {
    return c.json({ exception: mapException(exc), syncedOrder: null });
  }

  const ts = nowIso();
  let syncedOrder: typeof schema.giftOrders.$inferSelect | null = null;

  if (exc.orderId) {
    const [order] = await db
      .select()
      .from(schema.giftOrders)
      .where(eq(schema.giftOrders.id, exc.orderId))
      .limit(1);

    if (order && exc.type === 'PENDING_REFUND_REQUEST' && order.status === 'REFUND_REQUESTED') {
      await db
        .update(schema.giftOrders)
        .set({ status: 'REFUNDED', refundedAt: ts })
        .where(eq(schema.giftOrders.id, order.id));
    } else if (order && exc.type === 'STUCK_PENDING' && order.status === 'PENDING') {
      const [wedding] = await db
        .select()
        .from(schema.weddings)
        .where(eq(schema.weddings.id, order.weddingId))
        .limit(1);
      if (wedding) {
        const split = calculateFeeSplit(
          order.giftTotalPaise,
          order.feeBearer as 'GUEST' | 'COUPLE',
          wedding.coupleFeesChargedPaise,
          wedding.coupleFeeCapPaise,
          isGstRegistered(c.env),
        );
        await db
          .update(schema.giftOrders)
          .set({
            status: 'CAPTURED',
            capturedAt: ts,
            platformFeePaise: split.platformFeePaise,
            gstOnFeePaise: split.gstOnFeePaise,
            coupleSettlementPaise: split.coupleSettlementPaise,
            feeWaiverReason: split.feeWaiverReason,
            bankUtr: order.bankUtr ?? `6314${Date.now().toString().slice(-8)}`,
          })
          .where(eq(schema.giftOrders.id, order.id));
        if (order.feeBearer === 'COUPLE') {
          await db
            .update(schema.weddings)
            .set({ coupleFeesChargedPaise: split.newCoupleFeesChargedPaise })
            .where(eq(schema.weddings.id, wedding.id));
        }
      }
    } else if (order && exc.type === 'SETTLEMENT_FAILED' && order.status === 'CAPTURED') {
      await db
        .update(schema.giftOrders)
        .set({
          status: 'SETTLED',
          settledAt: ts,
          settlementUtr: order.settlementUtr ?? `NEFT${Date.now().toString().slice(-8)}`,
        })
        .where(eq(schema.giftOrders.id, order.id));
    }

    const [reloaded] = await db
      .select()
      .from(schema.giftOrders)
      .where(eq(schema.giftOrders.id, exc.orderId))
      .limit(1);
    syncedOrder = reloaded ?? null;
  }

  await db
    .update(schema.reconciliationExceptions)
    .set({
      status: 'RESOLVED',
      resolvedAt: ts,
      resolvedBy: admin.id,
      resolutionNote: body?.resolutionNote?.trim() || 'Resolved by admin',
    })
    .where(eq(schema.reconciliationExceptions.id, excId));

  const [updatedExc] = await db
    .select()
    .from(schema.reconciliationExceptions)
    .where(eq(schema.reconciliationExceptions.id, excId))
    .limit(1);

  return c.json({
    exception: mapException(updatedExc!),
    syncedOrder: syncedOrder ? mapGiftOrder(syncedOrder) : null,
  });
});

adminRoutes.post('/weddings/:id/shift-date', async (c) => {
  const db = createDb(c.env.DB);
  const admin = c.get('user')!;
  const weddingId = c.req.param('id');
  const body = (await c.req.json().catch(() => null)) as { weddingDate?: string } | null;
  const newDate = body?.weddingDate?.trim() ?? '';
  let win: ReturnType<typeof computeGiftingWindow>;
  try {
    win = computeGiftingWindow(newDate);
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : 'Wedding date must be a valid YYYY-MM-DD date' },
      400,
    );
  }

  const [wedding] = await db
    .select()
    .from(schema.weddings)
    .where(eq(schema.weddings.id, weddingId))
    .limit(1);
  if (!wedding) return c.json({ error: 'Wedding not found' }, 404);
  if (wedding.status === 'LOCKED' || wedding.status === 'CANCELLED') {
    return c.json({ error: `Cannot shift date when wedding is ${wedding.status}` }, 409);
  }
  await db
    .update(schema.weddings)
    .set({
      weddingDate: newDate,
      giftingOpensAt: win.giftingOpensAt,
      giftingClosesAt: win.giftingClosesAt,
      kycRawPurgeScheduledAt: win.kycRawPurgeScheduledAt,
    })
    .where(eq(schema.weddings.id, weddingId));

  await addAuditLog(db, {
    actorId: admin.id,
    actorRole: 'ADMIN',
    weddingId,
    action: 'ADMIN_WEDDING_DATE_SHIFTED',
    metadata: { previousDate: wedding.weddingDate, newDate },
    ipAddress: getClientIp(c),
  });

  const [updated] = await db
    .select()
    .from(schema.weddings)
    .where(eq(schema.weddings.id, weddingId))
    .limit(1);
  return c.json({ wedding: mapWedding(updated!) });
});

adminRoutes.post('/scheduler/run', async (c) => {
  const summary = await runScheduledMaintenance(c.env);
  return c.json(summary);
});
