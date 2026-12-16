import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import { createInMemoryD1 } from './helpers/sqliteD1.ts';
import { createDb } from '../db/index.ts';
import * as schema from '../db/schema.ts';
import { seedDatabase } from '../db/seed.ts';

function setupDb() {
  const d1 = createInMemoryD1();
  const sql = readFileSync(resolve('db/migrations/0001_initial.sql'), 'utf8');
  return { d1, sql };
}

describe('D1 Schema, Constraints & Seed', () => {
  it('applies 0001_initial.sql and seeds all 6 weddings idempotently', async () => {
    const { d1, sql } = setupDb();
    await d1.exec(sql);
    const db = createDb(d1);

    await seedDatabase(db);
    await seedDatabase(db); // idempotent second call must not throw or duplicate

    const weddings = await db.select().from(schema.weddings);
    const orders = await db.select().from(schema.giftOrders);
    const exceptions = await db.select().from(schema.reconciliationExceptions);
    const users = await db.select().from(schema.users);

    assert.equal(weddings.length, 6);
    assert.ok(orders.length >= 10);
    assert.equal(exceptions.filter((e) => e.status === 'OPEN').length, 5);
    assert.ok(users.some((u) => u.role === 'ADMIN'));
    assert.ok(users.some((u) => u.role === 'COUPLE'));
    d1.close();
  });

  it('enforces UNIQUE(slug) on weddings and stores referral_code & venue_fingerprint_hash', async () => {
    const { d1, sql } = setupDb();
    await d1.exec(sql);
    const db = createDb(d1);
    await seedDatabase(db);

    const [ananya] = await db
      .select()
      .from(schema.weddings)
      .where(eq(schema.weddings.id, 'wed_ananya_rohan'));
    assert.ok(ananya);
    assert.equal(ananya.referralCode, 'DESIGNER_KAVYA_INVITES');
    assert.equal(ananya.coupleFeeCapPaise, 499_900);
    assert.ok(ananya.venueFingerprintHash.length > 0);

    await assert.rejects(
      () =>
        db.insert(schema.weddings).values({
          ...ananya,
          id: 'wed_dup_slug',
          slug: ananya.slug,
        }),
      (err: unknown) => {
        const e = err as { message?: string; cause?: { message?: string } };
        return /UNIQUE constraint failed/i.test(`${e.message ?? ''} ${e.cause?.message ?? ''}`);
      },
    );
    d1.close();
  });

  it('enforces UNIQUE(wedding_id, guest_phone) on rsvp_entries and UNIQUE(pa_payment_id) on gift_orders', async () => {
    const { d1, sql } = setupDb();
    await d1.exec(sql);
    const db = createDb(d1);
    await seedDatabase(db);

    const existingRsvp = (await db.select().from(schema.rsvpEntries))[0]!;
    await assert.rejects(
      () =>
        db.insert(schema.rsvpEntries).values({
          ...existingRsvp,
          id: 'rsvp_dup_phone',
        }),
      (err: unknown) => {
        const e = err as { message?: string; cause?: { message?: string } };
        return /UNIQUE constraint failed/i.test(`${e.message ?? ''} ${e.cause?.message ?? ''}`);
      },
    );

    const paidOrder = (await db.select().from(schema.giftOrders)).find((o) => o.paPaymentId !== null)!;
    await assert.rejects(
      () =>
        db.insert(schema.giftOrders).values({
          ...paidOrder,
          id: 'ord_dup_payment',
          paOrderId: 'cf_order_dup_999',
          paPaymentId: paidOrder.paPaymentId,
        }),
      (err: unknown) => {
        const e = err as { message?: string; cause?: { message?: string } };
        return /UNIQUE constraint failed/i.test(`${e.message ?? ''} ${e.cause?.message ?? ''}`);
      },
    );
    d1.close();
  });

  it('rejects raw Aadhaar doc types in kyc_documents CHECK constraint (Aadhaar Act §29)', async () => {
    const { d1, sql } = setupDb();
    await d1.exec(sql);
    const db = createDb(d1);
    await seedDatabase(db);

    await assert.rejects(
      () =>
        d1
          .prepare(
            `INSERT INTO kyc_documents (id, wedding_id, doc_type, extracted_ref_id, status, uploaded_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
          )
          .bind('kyc_bad_1', 'wed_ananya_rohan', 'RAW_AADHAAR_IMAGE', 'ref', 'PENDING', '2026-12-01T10:00:00Z')
          .run(),
      /CHECK constraint failed/i,
    );

    // Token-only DigiLocker doc type succeeds
    await d1
      .prepare(
        `INSERT INTO kyc_documents (id, wedding_id, doc_type, extracted_ref_id, status, uploaded_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind('kyc_ok_dl', 'wed_ananya_rohan', 'DIGILOCKER_TOKEN', 'DL_TOK_9988', 'VERIFIED', '2026-12-01T10:00:00Z')
      .run();

    const row = await d1
      .prepare(`SELECT doc_type FROM kyc_documents WHERE id = ?`)
      .bind('kyc_ok_dl')
      .first<{ doc_type: string }>();
    assert.equal(row?.doc_type, 'DIGILOCKER_TOKEN');
    d1.close();
  });

  it('supports email_outbox persistence for reliable receipt queuing', async () => {
    const { d1, sql } = setupDb();
    await d1.exec(sql);
    const db = createDb(d1);

    await db.insert(schema.emailOutbox).values({
      id: 'mail_1',
      toEmail: 'guest@example.in',
      subject: 'Varam Blessing Receipt — UTR 631400112233',
      bodyText: 'Thank you for blessing Ananya & Rohan.',
      status: 'PENDING',
      attempts: 0,
      createdAt: '2026-12-16T12:00:00Z',
    });

    const rows = await db.select().from(schema.emailOutbox);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.status, 'PENDING');
    d1.close();
  });
});
