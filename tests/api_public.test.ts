import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import app from '../worker/index.ts';
import { createTestWorkerEnv } from './helpers/testEnv.ts';

describe('Public Worker API (/api/health, /api/weddings, RSVPs, Orders, Refunds)', () => {
  it('returns healthy DB status and public wedding list without leaking PII', async () => {
    const { env, cleanup } = await createTestWorkerEnv();
    try {
      const healthRes = await app.fetch(new Request('http://localhost/api/health'), env);
      assert.equal(healthRes.status, 200);
      const healthJson = (await healthRes.json()) as Record<string, unknown>;
      assert.equal(healthJson.status, 'ok');
      assert.equal(healthJson.db, 'connected');
      assert.equal(healthJson.weddingsCount, 6);

      const listRes = await app.fetch(new Request('http://localhost/api/weddings'), env);
      assert.equal(listRes.status, 200);
      const listJson = (await listRes.json()) as { weddings: Array<Record<string, unknown>> };
      assert.equal(listJson.weddings.length, 6);
      assert.equal('pinHash' in listJson.weddings[0]!, false);
      assert.equal('paVendorId' in listJson.weddings[0]!, false);
    } finally {
      cleanup();
    }
  });

  it('enforces PIN gate on Meera & Karthik micro-site and unlocks with valid PIN 1212', async () => {
    const { env, cleanup } = await createTestWorkerEnv();
    try {
      const lockedRes = await app.fetch(
        new Request('http://localhost/api/weddings/meera-weds-karthik'),
        env,
      );
      assert.equal(lockedRes.status, 200);
      const lockedJson = (await lockedRes.json()) as {
        pinRequired: boolean;
        events: unknown[];
        goals: unknown[];
      };
      assert.equal(lockedJson.pinRequired, true);
      assert.equal(lockedJson.events.length, 0);
      assert.equal(lockedJson.goals.length, 0);

      const badPinRes = await app.fetch(
        new Request('http://localhost/api/weddings/meera-weds-karthik/verify-pin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pin: '9999' }),
        }),
        env,
      );
      assert.equal(badPinRes.status, 401);

      const okPinRes = await app.fetch(
        new Request('http://localhost/api/weddings/meera-weds-karthik/verify-pin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pin: '1212' }),
        }),
        env,
      );
      assert.equal(okPinRes.status, 200);
      const okPinJson = (await okPinRes.json()) as { verified: boolean };
      assert.equal(okPinJson.verified, true);

      const unlockedRes = await app.fetch(
        new Request('http://localhost/api/weddings/meera-weds-karthik', {
          headers: { 'X-Invite-Pin': '1212' },
        }),
        env,
      );
      assert.equal(unlockedRes.status, 200);
      const unlockedJson = (await unlockedRes.json()) as {
        pinRequired: boolean;
        events: unknown[];
        goals: unknown[];
      };
      assert.equal(unlockedJson.pinRequired, false);
      assert.ok(unlockedJson.events.length > 0);
      assert.ok(unlockedJson.goals.length > 0);
    } finally {
      cleanup();
    }
  });

  it('upserts RSVPs idempotently by normalized phone number', async () => {
    const { env, cleanup } = await createTestWorkerEnv();
    try {
      const res1 = await app.fetch(
        new Request('http://localhost/api/weddings/ananya-weds-rohan/rsvps', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            guestName: 'Kavita Rao',
            guestPhone: '9820199988',
            headcount: 2,
            attendingEventIds: ['evt_ar_1'],
            notes: 'Jain meals',
          }),
        }),
        env,
      );
      assert.equal(res1.status, 201);
      const body1 = (await res1.json()) as { rsvp: { id: string; guestPhone: string; headcount: number } };
      assert.equal(body1.rsvp.guestPhone, '+919820199988');
      assert.equal(body1.rsvp.headcount, 2);

      const res2 = await app.fetch(
        new Request('http://localhost/api/weddings/ananya-weds-rohan/rsvps', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            guestName: 'Kavita Rao',
            guestPhone: '+91 98201 99988',
            headcount: 4,
            attendingEventIds: ['evt_ar_1', 'evt_ar_2'],
            notes: 'Updated headcount',
          }),
        }),
        env,
      );
      assert.equal(res2.status, 200);
      const body2 = (await res2.json()) as { rsvp: { id: string; headcount: number } };
      assert.equal(body2.rsvp.id, body1.rsvp.id);
      assert.equal(body2.rsvp.headcount, 4);
    } finally {
      cleanup();
    }
  });

  it('creates multi-goal gift order with 0% GST default, validates >₹50k PAN & ₹2L cap, and supports 24h refund request', async () => {
    const { env, cleanup } = await createTestWorkerEnv();
    try {
      // Missing PAN on ₹55,000 must fail
      const noPanRes = await app.fetch(
        new Request('http://localhost/api/weddings/ananya-weds-rohan/orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            guestName: 'Suresh Iyer',
            guestPhone: '9820998877',
            relationship: 'Uncle',
            blessingMessage: 'God bless',
            feeBearer: 'GUEST',
            consentAccepted: true,
            allocations: [{ goalId: 'goal_ar_1', amountPaise: 5_500_000 }],
          }),
        }),
        env,
      );
      assert.equal(noPanRes.status, 400);
      const noPanJson = (await noPanRes.json()) as { error: string };
      assert.match(noPanJson.error, /PAN/i);

      // Exceeding ₹2,00,000 cumulative cap must fail
      const capRes = await app.fetch(
        new Request('http://localhost/api/weddings/ananya-weds-rohan/orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            guestName: 'Suresh Iyer',
            guestPhone: '9820998877',
            guestPan: 'ABCDE1234F',
            relationship: 'Uncle',
            blessingMessage: 'Blessings',
            feeBearer: 'GUEST',
            consentAccepted: true,
            allocations: [{ goalId: 'goal_ar_1', amountPaise: 20_500_000 }],
          }),
        }),
        env,
      );
      assert.equal(capRes.status, 400);

      // Valid ₹1,000 multi-goal order (pre-GST unregistered mode = 0% GST)
      const okRes = await app.fetch(
        new Request('http://localhost/api/weddings/ananya-weds-rohan/orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            guestName: 'Ritu Verma',
            guestPhone: '9820111222',
            guestEmail: 'ritu@example.in',
            relationship: 'Friend',
            blessingMessage: 'Happy married life!',
            feeBearer: 'GUEST',
            consentAccepted: true,
            allocations: [
              { goalId: 'goal_ar_1', amountPaise: 50_000 },
              { goalId: 'goal_ar_2', amountPaise: 50_000 },
            ],
          }),
        }),
        env,
      );
      assert.equal(okRes.status, 201);
      const okJson = (await okRes.json()) as {
        order: { id: string; status: string; giftTotalPaise: number; platformFeePaise: number; gstOnFeePaise: number; totalPayablePaise: number };
        paymentSession: { upiUri: string; provider: string };
      };
      assert.equal(okJson.order.status, 'PENDING');
      assert.equal(okJson.order.giftTotalPaise, 100_000);
      assert.equal(okJson.order.platformFeePaise, 2_500);
      assert.equal(okJson.order.gstOnFeePaise, 0);
      assert.equal(okJson.order.totalPayablePaise, 102_500);
      assert.match(okJson.paymentSession.upiUri, /^upi:\/\/pay\?/);

      // Simulate capture via dev endpoint, then request 24h refund
      const capSim = await app.fetch(
        new Request('http://localhost/api/webhooks/simulate-capture', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: okJson.order.id, outcome: 'CAPTURED' }),
        }),
        env,
      );
      assert.equal(capSim.status, 200);

      const refundRes = await app.fetch(
        new Request(`http://localhost/api/orders/${okJson.order.id}/refund-request`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reason: 'Extra zero typo' }),
        }),
        env,
      );
      assert.equal(refundRes.status, 200);
      const refundJson = (await refundRes.json()) as { order: { status: string } };
      assert.equal(refundJson.order.status, 'REFUND_REQUESTED');
    } finally {
      cleanup();
    }
  });
});
