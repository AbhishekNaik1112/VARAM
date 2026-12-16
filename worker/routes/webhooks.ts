import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import { createDb, type VaramDb } from '../../db/index.ts';
import * as schema from '../../db/schema.ts';
import { calculateFeeSplit } from '../../src/utils/money.ts';
import { createPaymentAdapter } from '../adapters/payment.ts';
import type { AppVariables, Env } from '../env.ts';
import { mapPublicOrderReceipt } from '../lib/mappers.ts';
import {
  addAuditLog,
  generateId,
  getClientIp,
  isGstRegistered,
  nowIso,
} from '../lib/utils.ts';

export const webhookRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

async function applyPaymentCaptureOrFailure(
  db: VaramDb,
  env: Env,
  params: {
    orderId?: string;
    paOrderId?: string;
    paPaymentId: string;
    bankUtr: string;
    outcome: 'CAPTURED' | 'SETTLED' | 'FAILED';
    ipAddress: string;
  },
): Promise<{ status: number; body: Record<string, unknown> }> {
  // Idempotency check by paPaymentId
  const [alreadyPaid] = await db
    .select()
    .from(schema.giftOrders)
    .where(eq(schema.giftOrders.paPaymentId, params.paPaymentId))
    .limit(1);
  if (alreadyPaid) {
    return {
      status: 200,
      body: { idempotent: true, order: mapPublicOrderReceipt(alreadyPaid) },
    };
  }

  const orderRows = params.orderId
    ? await db.select().from(schema.giftOrders).where(eq(schema.giftOrders.id, params.orderId)).limit(1)
    : params.paOrderId
      ? await db.select().from(schema.giftOrders).where(eq(schema.giftOrders.paOrderId, params.paOrderId)).limit(1)
      : [];

  const order = orderRows[0];
  if (!order) {
    return { status: 404, body: { error: 'Order not found for webhook' } };
  }

  const ts = nowIso();
  if (params.outcome === 'FAILED') {
    await db
      .update(schema.giftOrders)
      .set({ status: 'FAILED', paPaymentId: params.paPaymentId })
      .where(eq(schema.giftOrders.id, order.id));

    await addAuditLog(db, {
      actorId: null,
      actorRole: 'WEBHOOK',
      weddingId: order.weddingId,
      action: 'PG_WEBHOOK_FAILED',
      metadata: { orderId: order.id, paPaymentId: params.paPaymentId },
      ipAddress: params.ipAddress,
      createdAt: ts,
    });

    const [updated] = await db
      .select()
      .from(schema.giftOrders)
      .where(eq(schema.giftOrders.id, order.id))
      .limit(1);
    return { status: 200, body: { idempotent: false, order: mapPublicOrderReceipt(updated!) } };
  }

  const [wedding] = await db
    .select()
    .from(schema.weddings)
    .where(eq(schema.weddings.id, order.weddingId))
    .limit(1);
  if (!wedding) {
    return { status: 404, body: { error: 'Wedding not found' } };
  }

  const split = calculateFeeSplit(
    order.giftTotalPaise,
    order.feeBearer as 'GUEST' | 'COUPLE',
    wedding.coupleFeesChargedPaise,
    wedding.coupleFeeCapPaise,
    isGstRegistered(env),
  );

  await db
    .update(schema.giftOrders)
    .set({
      status: params.outcome,
      paPaymentId: params.paPaymentId,
      bankUtr: params.bankUtr,
      settlementUtr: params.outcome === 'SETTLED' ? `NEFT${params.bankUtr.slice(-8)}` : null,
      platformFeePaise: split.platformFeePaise,
      gstOnFeePaise: split.gstOnFeePaise,
      coupleSettlementPaise: split.coupleSettlementPaise,
      feeWaiverReason: split.feeWaiverReason,
      capturedAt: order.capturedAt ?? ts,
      settledAt: params.outcome === 'SETTLED' ? ts : null,
    })
    .where(eq(schema.giftOrders.id, order.id));

  if (order.feeBearer === 'COUPLE') {
    await db
      .update(schema.weddings)
      .set({ coupleFeesChargedPaise: split.newCoupleFeesChargedPaise })
      .where(eq(schema.weddings.id, wedding.id));
  }

  if (order.guestEmail) {
    await db.insert(schema.emailOutbox).values({
      id: generateId('mail'),
      toEmail: order.guestEmail,
      subject: `Varam Blessing Receipt — UTR ${params.bankUtr}`,
      bodyText: `Namaste ${order.guestName}, your blessing of ₹${(order.giftTotalPaise / 100).toFixed(2)} for ${wedding.brideName} & ${wedding.groomName} is verified (Bank UTR: ${params.bankUtr}).`,
      status: 'PENDING',
      attempts: 0,
      lastError: null,
      sentAt: null,
      createdAt: ts,
    });
  }

  await addAuditLog(db, {
    actorId: null,
    actorRole: 'WEBHOOK',
    weddingId: wedding.id,
    action: `PG_WEBHOOK_${params.outcome}`,
    metadata: {
      orderId: order.id,
      paPaymentId: params.paPaymentId,
      bankUtr: params.bankUtr,
    },
    ipAddress: getClientIpFromString(params.ipAddress),
    createdAt: ts,
  });

  const [updated] = await db
    .select()
    .from(schema.giftOrders)
    .where(eq(schema.giftOrders.id, order.id))
    .limit(1);
  return { status: 200, body: { idempotent: false, order: mapPublicOrderReceipt(updated!) } };
}

function getClientIpFromString(ip: string): string {
  return ip || '127.0.0.1';
}

interface WebhookPayload {
  paOrderId?: string;
  orderId?: string;
  paPaymentId?: string;
  bankUtr?: string;
  outcome?: 'CAPTURED' | 'SETTLED' | 'FAILED';
}

function parseWebhookPayload(rawBody: string): WebhookPayload | null {
  try {
    const parsed: unknown = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    return parsed as WebhookPayload;
  } catch {
    return null;
  }
}

webhookRoutes.post('/cashfree', async (c) => {
  const db = createDb(c.env.DB);
  const rawBody = await c.req.text();
  const timestamp = c.req.header('x-webhook-timestamp') ?? '';
  const signature = c.req.header('x-webhook-signature') ?? '';
  const secret = c.env.WEBHOOK_HMAC_SECRET ?? c.env.CASHFREE_SECRET_KEY ?? 'dev-webhook-secret';

  const paymentAdapter = createPaymentAdapter(c.env);
  const valid = await paymentAdapter.verifyWebhookSignature(timestamp, rawBody, signature, secret);

  const payload = parseWebhookPayload(rawBody);
  if (!payload) {
    return c.json({ error: 'Invalid webhook JSON' }, 400);
  }

  if (!valid) {
    // Log WEBHOOK_MISMATCH exception if order can be resolved
    const orderRows = payload.orderId
      ? await db.select().from(schema.giftOrders).where(eq(schema.giftOrders.id, payload.orderId)).limit(1)
      : payload.paOrderId
        ? await db.select().from(schema.giftOrders).where(eq(schema.giftOrders.paOrderId, payload.paOrderId)).limit(1)
        : [];
    const targetOrder = orderRows[0];
    if (targetOrder) {
      await db.insert(schema.reconciliationExceptions).values({
        id: generateId('exc'),
        weddingId: targetOrder.weddingId,
        orderId: targetOrder.id,
        type: 'WEBHOOK_MISMATCH',
        severity: 'HIGH',
        title: 'Webhook HMAC signature mismatch',
        description: 'Rejected incoming webhook due to invalid HMAC signature.',
        status: 'OPEN',
        detectedAt: nowIso(),
        resolvedAt: null,
        resolvedBy: null,
        resolutionNote: null,
      });
    }
    return c.json({ error: 'Invalid webhook signature' }, 401);
  }

  if (!payload.paPaymentId) {
    return c.json({ error: 'paPaymentId is required' }, 400);
  }

  const outcome = payload.outcome ?? 'CAPTURED';
  const bankUtr = payload.bankUtr ?? `6314${Date.now().toString().slice(-8)}`;
  const result = await applyPaymentCaptureOrFailure(db, c.env, {
    orderId: payload.orderId,
    paOrderId: payload.paOrderId,
    paPaymentId: payload.paPaymentId,
    bankUtr,
    outcome,
    ipAddress: getClientIp(c),
  });

  return c.json(result.body, result.status as 200 | 404);
});

webhookRoutes.post('/simulate-capture', async (c) => {
  if (c.env.APP_ENV !== 'development') {
    return c.json({ error: 'Simulation endpoint only enabled in development' }, 403);
  }

  const db = createDb(c.env.DB);
  const body = (await c.req.json().catch(() => null)) as {
    orderId?: string;
    outcome?: 'CAPTURED' | 'SETTLED' | 'FAILED';
  } | null;

  if (!body?.orderId) {
    return c.json({ error: 'orderId is required' }, 400);
  }

  const outcome = body.outcome ?? 'CAPTURED';
  const paPaymentId = `cf_pay_sim_${body.orderId.slice(-8)}_${Date.now()}`;
  const bankUtr = `6314${Date.now().toString().slice(-8)}`;

  const result = await applyPaymentCaptureOrFailure(db, c.env, {
    orderId: body.orderId,
    paPaymentId,
    bankUtr,
    outcome,
    ipAddress: getClientIp(c),
  });
  return c.json(result.body, result.status as 200 | 404);
});
