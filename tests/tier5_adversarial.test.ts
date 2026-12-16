import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createInitialSeedState, DEMO_REFERENCE_DATE } from '../src/data/seedData.ts';
import {
  adminResolveException,
  adminShiftWeddingDate,
  cancelWeddingAndRefundAll,
  deleteGoal,
  simulateGiftCheckout,
  updateWeddingSettings,
  upsertGoal,
} from '../src/state/platformActions.ts';
import {
  computeEvenSplitCart,
  computeGiftingWindow,
  escapeCsvCell,
  isValidEmail,
  isValidPersistedState,
  sanitizeHttpUrl,
} from '../src/utils/domainRules.ts';
import {
  calculateFeeSplit,
  formatINR,
  paiseToRupees,
  rupeesToPaise,
} from '../src/utils/money.ts';

describe('Tier 5 Adversarial Domain & Security Invariants', () => {
  it('rejects impossible calendar dates in computeGiftingWindow (no silent Date rollover)', () => {
    assert.throws(() => computeGiftingWindow('2026-02-30'), /Invalid weddingDate|calendar/i);
    assert.throws(() => computeGiftingWindow('2026-04-31'), /Invalid weddingDate|calendar/i);
  });

  it('rejects blank brideName, groomName, or city in updateWeddingSettings', () => {
    const state = createInitialSeedState();
    assert.throws(() =>
      updateWeddingSettings(state, 'wed_ananya_rohan', { brideName: '   ' }),
    );
    assert.throws(() =>
      updateWeddingSettings(state, 'wed_ananya_rohan', { groomName: '' }),
    );
    assert.throws(() =>
      updateWeddingSettings(state, 'wed_ananya_rohan', { city: '   ' }),
    );
  });

  it('rejects unsafe non-http(s) mapsUrl protocols on wedding events', () => {
    const state = createInitialSeedState();
    assert.throws(() =>
      updateWeddingSettings(state, 'wed_ananya_rohan', {
        events: [
          {
            id: 'evt_xss',
            weddingId: 'wed_ananya_rohan',
            title: 'Bad Link',
            startTime: '2026-12-18T16:00:00+05:30',
            venueName: 'Palace',
            mapsUrl: 'javascript:alert(1)',
            dressCode: null,
            displayOrder: 1,
          },
        ],
      }),
    );
  });

  it('rejects invalid non-empty guestEmail in simulateGiftCheckout', () => {
    const state = createInitialSeedState();
    assert.throws(() =>
      simulateGiftCheckout(state, {
        weddingId: 'wed_ananya_rohan',
        guestName: 'Email Probe',
        guestPhone: '+919820123400',
        guestEmail: 'not-an-email',
        relationship: 'Friend',
        feeBearer: 'GUEST',
        allocations: [{ goalId: 'goal_ar_1', amountPaise: 50_000 }],
      }),
    );
  });

  it('closes all open order-scoped exceptions (including SETTLEMENT_FAILED) when cancelling wedding', () => {
    const state = createInitialSeedState();
    const cancelled = cancelWeddingAndRefundAll(state, 'wed_meera_karthik', DEMO_REFERENCE_DATE);
    const exc3 = cancelled.exceptions.find((e) => e.id === 'exc_3');
    assert.equal(exc3?.status, 'RESOLVED');
  });

  it('synchronizes PENDING_REFUND_REQUEST order status when admin resolves exc_2', () => {
    const state = createInitialSeedState();
    const resolved = adminResolveException(state, 'exc_2', 'Refund approved by Ops', DEMO_REFERENCE_DATE);
    const ord = resolved.giftOrders.find((o) => o.id === 'ord_ar_7');
    assert.equal(ord?.status, 'REFUNDED');
  });

  it('removes deleted event IDs from existing RSVP attendingEventIds', () => {
    const state = createInitialSeedState();
    const remainingEvents = state.events.filter(
      (e) => e.weddingId === 'wed_ananya_rohan' && e.id !== 'evt_ar_1',
    );
    const updated = updateWeddingSettings(state, 'wed_ananya_rohan', {
      events: remainingEvents,
    });
    const rsvp = updated.rsvps.find((r) => r.id === 'rsvp_ar_1')!;
    assert.equal(rsvp.attendingEventIds.includes('evt_ar_1'), false);
  });

  it('guards money utilities against non-finite and unsafe-integer paise inputs', () => {
    assert.throws(() => formatINR(Infinity), RangeError);
    assert.throws(() => formatINR(Number.MAX_SAFE_INTEGER + 1), RangeError);
    assert.throws(() => rupeesToPaise(1e308), RangeError);
    assert.throws(() => paiseToRupees(Infinity), RangeError);
    assert.throws(() => calculateFeeSplit(Number.MAX_SAFE_INTEGER + 1, 'GUEST', 0), RangeError);
  });

  it('distributes split-evenly cart amounts without inflating small totals', () => {
    const goalIds = ['g1', 'g2', 'g3', 'g4', 'g5'];
    const twoRupees = computeEvenSplitCart(goalIds, { g1: 200 });
    assert.equal(
      Object.values(twoRupees).reduce((a, b) => a + b, 0),
      200,
    );
    assert.deepEqual(twoRupees, { g1: 100, g2: 100 });

    const oddSplit = computeEvenSplitCart(goalIds, { g1: 100_200 });
    assert.equal(
      Object.values(oddSplit).reduce((a, b) => a + b, 0),
      100_200,
    );
    assert.deepEqual(oddSplit, {
      g1: 20_100,
      g2: 20_100,
      g3: 20_000,
      g4: 20_000,
      g5: 20_000,
    });
  });

  it('neutralizes CSV formula injection prefixes and validates URLs & emails', () => {
    assert.equal(escapeCsvCell("=cmd|' /C calc'!A0"), '"\'=cmd|\' /C calc\'!A0"');
    assert.equal(escapeCsvCell('+1+1'), '"\'+1+1"');
    assert.equal(escapeCsvCell('-2+3'), '"\'-2+3"');
    assert.equal(escapeCsvCell('@SUM(A1:A2)'), '"\'@SUM(A1:A2)"');
    assert.equal(escapeCsvCell('\t1+1'), '"\'\t1+1"');
    assert.equal(escapeCsvCell('Normal Name'), '"Normal Name"');

    assert.equal(sanitizeHttpUrl('javascript:alert(1)'), null);
    assert.equal(sanitizeHttpUrl('data:text/html,<h1>x</h1>'), null);
    assert.equal(
      sanitizeHttpUrl('https://maps.google.com/?q=Jaipur'),
      'https://maps.google.com/?q=Jaipur',
    );

    assert.equal(isValidEmail('not-an-email'), false);
    assert.equal(isValidEmail('guest@example.com'), true);
  });

  it('validates persisted localStorage schema strictly and rejects partial payloads', () => {
    const valid = createInitialSeedState();
    assert.equal(isValidPersistedState(valid), true);

    assert.equal(
      isValidPersistedState({
        schemaVersion: 1,
        activeWeddingId: 'w1',
        activeSurface: 'guest',
        weddings: [{ id: 'w1' }],
      }),
      false,
    );

    assert.equal(
      isValidPersistedState({
        ...valid,
        gstRegisteredMode: 'true',
      }),
      false,
    );

    assert.equal(
      isValidPersistedState({
        ...valid,
        events: undefined,
      }),
      false,
    );
  });

  it('rejects partial giftOrders, exceptions, events, and non-string nullable Wedding fields', () => {
    const base = createInitialSeedState();

    const missingTotalPayable = structuredClone(base);
    delete (missingTotalPayable.giftOrders[0] as unknown as Record<string, unknown>).totalPayablePaise;
    assert.equal(isValidPersistedState(missingTotalPayable), false);

    const missingGstOnFee = structuredClone(base);
    delete (missingGstOnFee.giftOrders[0] as unknown as Record<string, unknown>).gstOnFeePaise;
    assert.equal(isValidPersistedState(missingGstOnFee), false);

    const missingRelationship = structuredClone(base);
    delete (missingRelationship.giftOrders[0] as unknown as Record<string, unknown>).relationship;
    assert.equal(isValidPersistedState(missingRelationship), false);

    const missingFeeBearer = structuredClone(base);
    delete (missingFeeBearer.giftOrders[0] as unknown as Record<string, unknown>).feeBearer;
    assert.equal(isValidPersistedState(missingFeeBearer), false);

    const missingCreatedAt = structuredClone(base);
    delete (missingCreatedAt.giftOrders[0] as unknown as Record<string, unknown>).createdAt;
    assert.equal(isValidPersistedState(missingCreatedAt), false);

    const badPurgedAt = structuredClone(base);
    (badPurgedAt.weddings[0] as unknown as Record<string, unknown>).kycRawPurgedAt = 12345;
    assert.equal(isValidPersistedState(badPurgedAt), false);

    const badBankLockedAt = structuredClone(base);
    (badBankLockedAt.weddings[0] as unknown as Record<string, unknown>).bankLockedAt = 999;
    assert.equal(isValidPersistedState(badBankLockedAt), false);

    const missingDetectedAt = structuredClone(base);
    delete (missingDetectedAt.exceptions[0] as unknown as Record<string, unknown>).detectedAt;
    assert.equal(isValidPersistedState(missingDetectedAt), false);

    const missingSeverity = structuredClone(base);
    delete (missingSeverity.exceptions[0] as unknown as Record<string, unknown>).severity;
    assert.equal(isValidPersistedState(missingSeverity), false);

    const badEventOrder = structuredClone(base);
    (badEventOrder.events[0] as unknown as Record<string, unknown>).displayOrder = '1';
    assert.equal(isValidPersistedState(badEventOrder), false);

    const missingEventStartTime = structuredClone(base);
    delete (missingEventStartTime.events[0] as unknown as Record<string, unknown>).startTime;
    assert.equal(isValidPersistedState(missingEventStartTime), false);

    const missingEventVenue = structuredClone(base);
    delete (missingEventVenue.events[0] as unknown as Record<string, unknown>).venueName;
    assert.equal(isValidPersistedState(missingEventVenue), false);
  });

  it('rejects out-of-range numeric and invalid enum persisted state fields', () => {
    const base = createInitialSeedState();

    const negHeadcount = structuredClone(base);
    negHeadcount.rsvps[0].headcount = -5;
    assert.equal(isValidPersistedState(negHeadcount), false);

    const negGiftTotal = structuredClone(base);
    negGiftTotal.giftOrders[0].giftTotalPaise = -100;
    assert.equal(isValidPersistedState(negGiftTotal), false);

    const negAlloc = structuredClone(base);
    negAlloc.goalAllocations[0].amountPaise = -100;
    assert.equal(isValidPersistedState(negAlloc), false);

    const bogusExcStatus = structuredClone(base);
    (bogusExcStatus.exceptions[0] as unknown as Record<string, unknown>).status = 'BOGUS';
    assert.equal(isValidPersistedState(bogusExcStatus), false);

    const outOfRangeGoalOrder = structuredClone(base);
    (outOfRangeGoalOrder.goals[0] as unknown as Record<string, unknown>).displayOrder = 6;
    assert.equal(isValidPersistedState(outOfRangeGoalOrder), false);
  });

  it('throws descriptive validation errors on empty weddingDate and deleted-goal slot collisions', () => {
    const base = createInitialSeedState();
    assert.throws(
      () => adminShiftWeddingDate(base, 'wed_ananya_rohan', ''),
      /YYYY-MM-DD/,
    );
    assert.throws(
      () => updateWeddingSettings(base, 'wed_ananya_rohan', { weddingDate: '' }),
      /YYYY-MM-DD/,
    );

    const afterDelete = deleteGoal(base, 'wed_ananya_rohan', 'goal_ar_2');
    assert.throws(
      () =>
        upsertGoal(afterDelete, 'wed_ananya_rohan', {
          id: 'goal_ar_2',
          title: 'Stale Goal 2',
          description: 'Collision check',
          iconKey: 'honeymoon',
          targetPaise: 100_000,
          displayOrder: 1,
          isActive: true,
        }),
      /displayOrder 1/,
    );
  });
});
