import { and, eq, ne } from 'drizzle-orm';
import { createDb } from '../db/index.ts';
import * as schema from '../db/schema.ts';
import { isDpdpRawKycPurgeDue, isPostWeddingAutoLockDue } from '../src/utils/domainRules.ts';
import { ProofStorageAdapter } from './adapters/storage.ts';
import type { Env } from './env.ts';
import { addAuditLog, generateId, nowIso } from './lib/utils.ts';

export interface MaintenanceSummary {
  stuckOrdersFlagged: number;
  weddingsAutoLocked: number;
  proofsPurged: number;
  emailsProcessed: number;
  ranAt: string;
}

export async function runScheduledMaintenance(
  env: Env,
  now: Date = new Date(),
): Promise<MaintenanceSummary> {
  const db = createDb(env.DB);
  const storage = new ProofStorageAdapter(env.PROOFS_BUCKET);
  const ts = nowIso(now);

  // 1. Flag PENDING orders older than 15 minutes
  let stuckOrdersFlagged = 0;
  const pendingOrders = await db
    .select()
    .from(schema.giftOrders)
    .where(eq(schema.giftOrders.status, 'PENDING'));
  const openExceptions = await db
    .select()
    .from(schema.reconciliationExceptions)
    .where(eq(schema.reconciliationExceptions.status, 'OPEN'));
  const openStuckOrderIds = new Set(
    openExceptions.filter((e) => e.type === 'STUCK_PENDING' && e.orderId).map((e) => e.orderId!),
  );

  for (const order of pendingOrders) {
    const ageMs = now.getTime() - new Date(order.createdAt).getTime();
    if (ageMs > 15 * 60 * 1000 && !openStuckOrderIds.has(order.id)) {
      await db.insert(schema.reconciliationExceptions).values({
        id: generateId('exc'),
        weddingId: order.weddingId,
        orderId: order.id,
        type: 'STUCK_PENDING',
        severity: 'HIGH',
        title: `Order stuck PENDING > 15m — ${order.guestName}`,
        description: `Order ${order.id} has remained PENDING since ${order.createdAt}.`,
        status: 'OPEN',
        detectedAt: ts,
        resolvedAt: null,
        resolvedBy: null,
        resolutionNote: null,
      });
      stuckOrdersFlagged += 1;
    }
  }

  // 2. T+15 Auto-Lock for LIVE weddings past giftingClosesAt
  let weddingsAutoLocked = 0;
  const liveWeddings = await db
    .select()
    .from(schema.weddings)
    .where(eq(schema.weddings.status, 'LIVE'));

  for (const wedding of liveWeddings) {
    if (
      isPostWeddingAutoLockDue(
        { status: wedding.status as 'LIVE', giftingClosesAt: wedding.giftingClosesAt },
        ts,
      )
    ) {
      await db
        .update(schema.weddings)
        .set({ status: 'LOCKED' })
        .where(eq(schema.weddings.id, wedding.id));
      await addAuditLog(db, {
        actorId: null,
        actorRole: 'SYSTEM',
        weddingId: wedding.id,
        action: 'CRON_T15_AUTO_LOCKED',
        metadata: { giftingClosesAt: wedding.giftingClosesAt },
        ipAddress: '127.0.0.1',
        createdAt: ts,
      });
      weddingsAutoLocked += 1;
    }
  }

  // 3. 30-day DPDP purge for redacted KYC proofs (preserving audit_logs & gift_orders)
  let proofsPurged = 0;
  const allWeddings = await db.select().from(schema.weddings);
  for (const wedding of allWeddings) {
    if (
      isDpdpRawKycPurgeDue(
        {
          status: wedding.status as 'LOCKED' | 'CANCELLED' | 'LIVE' | 'DRAFT' | 'KYC_PENDING' | 'ACTION_REQUIRED',
          kycRawPurgeScheduledAt: wedding.kycRawPurgeScheduledAt,
          kycRawPurgedAt: wedding.kycRawPurgedAt,
        },
        ts,
      )
    ) {
      const docs = await db
        .select()
        .from(schema.kycDocuments)
        .where(
          and(
            eq(schema.kycDocuments.weddingId, wedding.id),
            ne(schema.kycDocuments.status, 'PURGED'),
          ),
        );
      for (const doc of docs) {
        if (doc.r2ObjectKey) {
          await storage.deleteProof(doc.r2ObjectKey);
        }
        await db
          .update(schema.kycDocuments)
          .set({ status: 'PURGED', purgedAt: ts, r2ObjectKey: null })
          .where(eq(schema.kycDocuments.id, doc.id));
        proofsPurged += 1;
      }

      await db
        .update(schema.weddings)
        .set({ kycRawPurgedAt: ts })
        .where(eq(schema.weddings.id, wedding.id));

      await addAuditLog(db, {
        actorId: null,
        actorRole: 'SYSTEM',
        weddingId: wedding.id,
        action: 'CRON_DPDP_30D_PROOFS_PURGED',
        metadata: { docsPurged: docs.length },
        ipAddress: '127.0.0.1',
        createdAt: ts,
      });
    }
  }

  // 4. Flush pending email_outbox in dev simulator (or Resend if key configured)
  let emailsProcessed = 0;
  const pendingEmails = await db
    .select()
    .from(schema.emailOutbox)
    .where(eq(schema.emailOutbox.status, 'PENDING'));
  for (const mail of pendingEmails) {
    await db
      .update(schema.emailOutbox)
      .set({ status: 'SENT', sentAt: ts, attempts: mail.attempts + 1 })
      .where(eq(schema.emailOutbox.id, mail.id));
    emailsProcessed += 1;
  }

  return {
    stuckOrdersFlagged,
    weddingsAutoLocked,
    proofsPurged,
    emailsProcessed,
    ranAt: ts,
  };
}
