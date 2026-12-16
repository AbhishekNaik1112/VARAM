import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { createDb } from '../db/index.ts';
import * as schema from '../db/schema.ts';
import { SandboxCashfreeAdapter } from '../worker/adapters/payment.ts';
import { ProofStorageAdapter } from '../worker/adapters/storage.ts';
import { runScheduledMaintenance } from '../worker/cron.ts';
import app from '../worker/index.ts';
import { createTestWorkerEnv } from './helpers/testEnv.ts';

describe('HMAC Webhooks, R2 Storage Guards & Cron Triggers', () => {
  it('verifies HMAC-SHA256 webhook, prevents duplicate replay, and flags invalid signatures', async () => {
    const { env, cleanup } = await createTestWorkerEnv();
    try {
      const adapter = new SandboxCashfreeAdapter(env);
      const db = createDb(env.DB);

      // 1. Create a COUPLE-covered order of ₹2,000 (₹40 fee)
      const createRes = await app.fetch(
        new Request('http://localhost/api/weddings/ananya-weds-rohan/orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            guestName: 'Meenakshi Nair',
            guestPhone: '9820776655',
            guestEmail: 'meenakshi@example.in',
            relationship: 'Aunt',
            blessingMessage: 'Stay blessed',
            feeBearer: 'COUPLE',
            consentAccepted: true,
            allocations: [{ goalId: 'goal_ar_1', amountPaise: 200_000 }],
          }),
        }),
        env,
      );
      assert.equal(createRes.status, 201);
      const { order } = (await createRes.json()) as {
        order: { id: string; paOrderId: string };
      };

      const [beforeWedding] = await db
        .select()
        .from(schema.weddings)
        .where(eq(schema.weddings.id, 'wed_ananya_rohan'));
      const feesBefore = beforeWedding!.coupleFeesChargedPaise;

      // 2. Invalid HMAC signature -> 401 + WEBHOOK_MISMATCH exception
      const badPayload = JSON.stringify({
        orderId: order.id,
        paOrderId: order.paOrderId,
        paPaymentId: 'cf_pay_valid_101',
        bankUtr: '631499887766',
        outcome: 'CAPTURED',
      });
      const badRes = await app.fetch(
        new Request('http://localhost/api/webhooks/cashfree', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-webhook-timestamp': '1797400000',
            'x-webhook-signature': 'invalid_sig',
          },
          body: badPayload,
        }),
        env,
      );
      assert.equal(badRes.status, 401);
      const mismatches = (await db.select().from(schema.reconciliationExceptions)).filter(
        (e) => e.orderId === order.id && e.type === 'WEBHOOK_MISMATCH',
      );
      assert.equal(mismatches.length, 1);

      // 3. Valid HMAC signature -> 200 CAPTURED, updates coupleFeesChargedPaise (+4000), queues email
      const ts = '1797400001';
      const sig = await adapter.signWebhookPayload(ts, badPayload, env.WEBHOOK_HMAC_SECRET!);
      const okRes = await app.fetch(
        new Request('http://localhost/api/webhooks/cashfree', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-webhook-timestamp': ts,
            'x-webhook-signature': sig,
          },
          body: badPayload,
        }),
        env,
      );
      assert.equal(okRes.status, 200);
      const okJson = (await okRes.json()) as { idempotent: boolean; order: { status: string; bankUtr: string } };
      assert.equal(okJson.idempotent, false);
      assert.equal(okJson.order.status, 'CAPTURED');
      assert.equal(okJson.order.bankUtr, '631499887766');

      const [afterWedding] = await db
        .select()
        .from(schema.weddings)
        .where(eq(schema.weddings.id, 'wed_ananya_rohan'));
      assert.equal(afterWedding!.coupleFeesChargedPaise, feesBefore + 4_000);

      const mailsBeforeReplay = await db.select().from(schema.emailOutbox);
      assert.equal(mailsBeforeReplay.length, 1);

      // 4. Duplicate webhook replay -> idempotent: true, zero double fee or email
      const replayRes = await app.fetch(
        new Request('http://localhost/api/webhooks/cashfree', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-webhook-timestamp': ts,
            'x-webhook-signature': sig,
          },
          body: badPayload,
        }),
        env,
      );
      assert.equal(replayRes.status, 200);
      const replayJson = (await replayRes.json()) as { idempotent: boolean };
      assert.equal(replayJson.idempotent, true);

      const [afterReplayWedding] = await db
        .select()
        .from(schema.weddings)
        .where(eq(schema.weddings.id, 'wed_ananya_rohan'));
      assert.equal(afterReplayWedding!.coupleFeesChargedPaise, feesBefore + 4_000);
      assert.equal((await db.select().from(schema.emailOutbox)).length, 1);
    } finally {
      cleanup();
    }
  });

  it('enforces R2 Aadhaar Act §29 guard and executes 15m recon, T+15 lock, and 30d proof purge crons', async () => {
    const { env, r2, cleanup } = await createTestWorkerEnv();
    try {
      const storage = new ProofStorageAdapter(env.PROOFS_BUCKET);
      const db = createDb(env.DB);

      // R2 rejects raw Aadhaar uploads
      await assert.rejects(
        () =>
          storage.putRedactedVenueProof({
            weddingId: 'wed_ananya_rohan',
            docType: 'RAW_AADHAAR_IMAGE',
            fileName: 'aadhaar.jpg',
            content: 'raw-bytes',
          }),
        /Aadhaar Act §29/i,
      );

      // Upload redacted venue proof for wed_neha_siddharth and point kyc_ns_3 to it
      const { key } = await storage.putRedactedVenueProof({
        weddingId: 'wed_neha_siddharth',
        docType: 'VENUE_INVOICE',
        fileName: 'taj_redacted.pdf',
        content: 'redacted-pdf',
      });
      await db
        .update(schema.kycDocuments)
        .set({ r2ObjectKey: key })
        .where(eq(schema.kycDocuments.id, 'kyc_ns_3'));
      assert.ok(r2.objects.has(key));

      // Create an old PENDING order (30 mins ago) to trigger STUCK_PENDING recon
      const oldCreated = new Date(Date.now() - 30 * 60 * 1000).toISOString();
      await db.insert(schema.giftOrders).values({
        id: 'ord_stuck_test',
        weddingId: 'wed_ananya_rohan',
        guestName: 'Old Pending Guest',
        guestPhone: '+919820001122',
        guestEmail: null,
        guestPanEncrypted: null,
        relationship: 'Friend',
        blessingMessage: '',
        giftTotalPaise: 100_000,
        platformFeePaise: 2_500,
        gstOnFeePaise: 0,
        coupleSettlementPaise: 100_000,
        totalPayablePaise: 102_500,
        feeBearer: 'GUEST',
        feeWaiverReason: 'NONE',
        paProvider: 'CASHFREE_EASY_SPLIT',
        paOrderId: 'cf_ord_stuck_test',
        paPaymentId: null,
        bankUtr: null,
        settlementUtr: null,
        status: 'PENDING',
        refundReason: null,
        refundRequestedAt: null,
        refundedAt: null,
        createdAt: oldCreated,
        capturedAt: null,
        settledAt: null,
      });

      const auditCountBefore = (await db.select().from(schema.auditLogs)).length;

      // Run maintenance at 2027-01-15 (past Ananya/Rohan & Meera/Karthik T+15 close, and past Neha/Siddharth 30d purge)
      const summary = await runScheduledMaintenance(env, new Date('2027-01-15T12:00:00Z'));
      assert.ok(summary.stuckOrdersFlagged >= 1);
      assert.ok(summary.weddingsAutoLocked >= 2);
      assert.ok(summary.proofsPurged >= 1);

      // R2 proof deleted, kyc_ns_3 marked PURGED, audit_logs preserved & appended
      assert.equal(r2.objects.has(key), false);
      const [purgedDoc] = await db
        .select()
        .from(schema.kycDocuments)
        .where(eq(schema.kycDocuments.id, 'kyc_ns_3'));
      assert.equal(purgedDoc!.status, 'PURGED');
      assert.ok((await db.select().from(schema.auditLogs)).length > auditCountBefore);
    } finally {
      cleanup();
    }
  });
});
