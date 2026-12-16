import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createInitialSeedState, DEMO_REFERENCE_DATE } from '../src/data/seedData.ts';
import {
  adminApproveKyc,
  adminPurgeExpiredKyc,
  adminRejectKyc,
  adminResolveException,
  adminShiftWeddingDate,
  adminTriggerAutoLock,
  approveRefund,
  cancelWeddingAndRefundAll,
  coupleResubmitKyc,
  deleteGoal,
  requestGiftRefund,
  simulateEmergencyBankChange,
  simulateGiftCheckout,
  submitRsvp,
  updateWeddingSettings,
  upsertGoal,
} from '../src/state/platformActions.ts';

describe('Seed Dataset Invariants', () => {
  it('contains 6 reconciled weddings across all lifecycle states and 5 OPEN exceptions', () => {
    const state = createInitialSeedState();
    assert.equal(state.weddings.length, 6);
    assert.equal(state.users.length, 7);
    assert.equal(state.exceptions.filter((e) => e.status === 'OPEN').length, 5);
    assert.equal(state.auditLogs.length, 12);

    const ananya = state.weddings.find((w) => w.id === 'wed_ananya_rohan')!;
    assert.equal(ananya.status, 'LIVE');
    assert.equal(ananya.coupleFeesChargedPaise, 10_000);
    assert.equal(
      state.goals.filter((g) => g.weddingId === ananya.id && g.isActive).length,
      5,
    );

    const meera = state.weddings.find((w) => w.id === 'wed_meera_karthik')!;
    assert.equal(meera.status, 'LIVE');
    assert.equal(meera.coupleFeesChargedPaise, 465_000);

    const divya = state.weddings.find((w) => w.id === 'wed_divya_arjun')!;
    assert.equal(divya.status, 'KYC_PENDING');
    assert.equal(divya.pennyDropStatus, 'MATCHED');

    const priya = state.weddings.find((w) => w.id === 'wed_priya_vikram')!;
    assert.equal(priya.status, 'ACTION_REQUIRED');
    assert.match(priya.venueFingerprintHash, /collision/);

    const neha = state.weddings.find((w) => w.id === 'wed_neha_siddharth')!;
    assert.equal(neha.status, 'LOCKED');
    assert.equal(neha.kycRawPurgedAt, null);

    const tara = state.weddings.find((w) => w.id === 'wed_tara_kabir')!;
    assert.equal(tara.status, 'DRAFT');
  });
});

describe('Pure Store Actions', () => {
  it('upserts RSVP by normalized phone number', () => {
    const state = createInitialSeedState();
    const afterCreate = submitRsvp(state, 'wed_ananya_rohan', {
      guestName: 'Rohan Malhotra',
      guestPhone: '9820551122',
      headcount: 2,
      attendingEventIds: ['evt_ar_3', 'evt_ar_4'],
      notes: 'Veg only',
    });
    assert.equal(afterCreate.rsvps.length, state.rsvps.length + 1);

    const afterUpdate = submitRsvp(afterCreate, 'wed_ananya_rohan', {
      guestName: 'Rohan & Diya Malhotra',
      guestPhone: '+91 98205 51122',
      headcount: 3,
      attendingEventIds: ['evt_ar_3'],
      notes: 'Updated headcount',
    });
    assert.equal(afterUpdate.rsvps.length, afterCreate.rsvps.length);
    const saved = afterUpdate.rsvps.find((r) => r.guestPhone === '+919820551122');
    assert.equal(saved?.headcount, 3);
  });

  it('executes multi-goal checkout & enforces Meera/Karthik ₹4,999 fee cap transition', () => {
    const state = createInitialSeedState();
    const res1 = simulateGiftCheckout(state, {
      weddingId: 'wed_meera_karthik',
      guestName: 'Anand Viswanathan',
      guestPhone: '9840771122',
      relationship: 'Uncle',
      feeBearer: 'COUPLE',
      typoConfirmed: true,
      allocations: [
        { goalId: 'goal_mk_1', amountPaise: 1_500_000 },
        { goalId: 'goal_mk_2', amountPaise: 1_000_000 },
      ],
    });
    assert.equal(res1.split.platformFeePaise, 34_900);
    assert.equal(res1.split.feeWaiverReason, 'PARTIAL_CAP_APPLIED');
    const meeraAfter1 = res1.nextState.weddings.find((w) => w.id === 'wed_meera_karthik')!;
    assert.equal(meeraAfter1.coupleFeesChargedPaise, 499_900);

    // Cumulative PAN check on Ananya & Rohan for Vikramaditya Mehta (prior ₹35,000 + ₹20,000 = ₹55,000 > ₹50k)
    assert.throws(() =>
      simulateGiftCheckout(res1.nextState, {
        weddingId: 'wed_ananya_rohan',
        guestName: 'Vikramaditya Mehta',
        guestPhone: '9820445566',
        relationship: 'Mama',
        feeBearer: 'GUEST',
        typoConfirmed: true,
        allocations: [{ goalId: 'goal_ar_1', amountPaise: 2_000_000 }],
      }),
    );

    const resPan = simulateGiftCheckout(res1.nextState, {
      weddingId: 'wed_ananya_rohan',
      guestName: 'Vikramaditya Mehta',
      guestPhone: '9820445566',
      guestPan: 'ABCDE1234F',
      relationship: 'Mama',
      feeBearer: 'GUEST',
      typoConfirmed: true,
      allocations: [{ goalId: 'goal_ar_1', amountPaise: 2_000_000 }],
    });
    assert.equal(resPan.order.guestPanEncrypted, 'PAN_ENC_ABCDE****F');
    assert.ok(resPan.order.bankUtr);
  });

  it('enforces max-5 goals & soft-archives allocated goals on delete', () => {
    const state = createInitialSeedState();
    assert.throws(() =>
      upsertGoal(state, 'wed_ananya_rohan', {
        title: 'Sixth Goal Blocked',
        description: 'Should fail',
        iconKey: 'custom',
        targetPaise: 100_000,
        displayOrder: 5,
      }),
    );

    const withGoal4 = upsertGoal(state, 'wed_meera_karthik', {
      title: 'Home Filter Coffee Bar',
      description: 'Brass davara set & grinder',
      iconKey: 'kitchen',
      targetPaise: 500_000,
      displayOrder: 4,
    });
    assert.equal(
      withGoal4.goals.filter((g) => g.weddingId === 'wed_meera_karthik' && g.isActive).length,
      4,
    );

    // Deleting an allocated goal sets isActive=false instead of deleting historical allocations
    const afterSoftDelete = deleteGoal(withGoal4, 'wed_meera_karthik', 'goal_mk_1');
    const archived = afterSoftDelete.goals.find((g) => g.id === 'goal_mk_1');
    assert.equal(archived?.isActive, false);
  });

  it('blocks bank edit on LIVE wedding unless using emergency flow', () => {
    const state = createInitialSeedState();
    assert.throws(() =>
      updateWeddingSettings(state, 'wed_ananya_rohan', {
        bankAccountMasked: 'HDFC •••• 9999',
      }),
    );

    const emergency = simulateEmergencyBankChange(
      state,
      'wed_ananya_rohan',
      'ICICI •••• 0001',
      'Ananya Sharma',
    );
    const updated = emergency.weddings.find((w) => w.id === 'wed_ananya_rohan')!;
    assert.equal(updated.bankAccountMasked, 'ICICI •••• 0001');
    assert.ok(updated.bankEmergencyFreezeUntil);
  });

  it('handles Admin KYC approve and reject transitions', () => {
    const state = createInitialSeedState();

    // Admin approves Divya & Arjun (KYC_PENDING -> LIVE)
    const approved = adminApproveKyc(state, 'wed_divya_arjun');
    const divya = approved.weddings.find((w) => w.id === 'wed_divya_arjun')!;
    assert.equal(divya.status, 'LIVE');
    assert.ok(divya.bankLockedAt);
    assert.ok(divya.paVendorId);

    // Rejecting a LIVE wedding throws
    assert.throws(() =>
      adminRejectKyc(approved, 'wed_divya_arjun', 'Cannot reject LIVE wedding'),
    );

    // Rejecting a KYC_PENDING wedding transitions to ACTION_REQUIRED and marks VENUE_INVOICE REJECTED
    const rejected = adminRejectKyc(state, 'wed_divya_arjun', 'Venue invoice date unclear');
    const divyaRejected = rejected.weddings.find((w) => w.id === 'wed_divya_arjun')!;
    assert.equal(divyaRejected.status, 'ACTION_REQUIRED');
    assert.equal(divyaRejected.actionRequiredReason, 'Venue invoice date unclear');
    const venueDoc = rejected.kycDocuments.find((d) => d.id === 'kyc_da_4');
    assert.equal(venueDoc?.status, 'REJECTED');
  });

  it('executes full lifecycle actions cleanly', () => {
    const state = createInitialSeedState();

    // Approve Divya & Arjun
    const s1 = adminApproveKyc(state, 'wed_divya_arjun');
    assert.equal(s1.weddings.find((w) => w.id === 'wed_divya_arjun')?.status, 'LIVE');

    // Reject cannot happen from LIVE
    assert.throws(() => adminRejectKyc(s1, 'wed_divya_arjun', 'Invalid'));

    // Re-reject Priya & Vikram or approve after fix; test STUCK_PENDING resolution (exc_1 -> ord_ar_6)
    const s2 = adminResolveException(s1, 'exc_1', 'Verified via Cashfree API');
    assert.equal(s2.giftOrders.find((o) => o.id === 'ord_ar_6')?.status, 'CAPTURED');
    assert.ok(s2.giftOrders.find((o) => o.id === 'ord_ar_6')?.bankUtr);

    // Resolve SETTLEMENT_FAILED (exc_3 -> ord_mk_4)
    const s3 = adminResolveException(s2, 'exc_3', 'IMPS retry succeeded');
    assert.equal(s3.giftOrders.find((o) => o.id === 'ord_mk_4')?.status, 'SETTLED');
    assert.ok(s3.giftOrders.find((o) => o.id === 'ord_mk_4')?.settlementUtr);

    // Request refund & approve refund on ord_ar_5
    const s4 = requestGiftRefund(s3, 'ord_ar_5', 'Typo in blessing');
    assert.equal(s4.giftOrders.find((o) => o.id === 'ord_ar_5')?.status, 'REFUND_REQUESTED');
    const s5 = approveRefund(s4, 'ord_ar_5');
    assert.equal(s5.giftOrders.find((o) => o.id === 'ord_ar_5')?.status, 'REFUNDED');

    // Cancel Ananya & Rohan and refund remaining unsettled CAPTURED/REFUND_REQUESTED orders
    const s6 = cancelWeddingAndRefundAll(s5, 'wed_ananya_rohan');
    assert.equal(s6.weddings.find((w) => w.id === 'wed_ananya_rohan')?.status, 'CANCELLED');
    assert.equal(s6.giftOrders.find((o) => o.id === 'ord_ar_6')?.status, 'REFUNDED');
    assert.equal(s6.giftOrders.find((o) => o.id === 'ord_ar_7')?.status, 'REFUNDED');

    // Auto-lock Meera & Karthik
    const s7 = adminTriggerAutoLock(s6, 'wed_meera_karthik');
    assert.equal(s7.weddings.find((w) => w.id === 'wed_meera_karthik')?.status, 'LOCKED');

    // DPDP Purge on Neha & Siddharth
    const s8 = adminPurgeExpiredKyc(s7, 'wed_neha_siddharth');
    const neha = s8.weddings.find((w) => w.id === 'wed_neha_siddharth')!;
    assert.ok(neha.kycRawPurgedAt);
    const nehaDocs = s8.kycDocuments.filter((d) => d.weddingId === 'wed_neha_siddharth');
    assert.ok(nehaDocs.every((d) => d.r2ObjectKey === null && d.fileName === null && d.status === 'PURGED' && d.extractedRefId.length > 0));
  });

  it('rejects emergency bank change on non-LIVE weddings (LOCKED, CANCELLED, DRAFT, KYC_PENDING, ACTION_REQUIRED)', () => {
    const state = createInitialSeedState();
    const cancelledState = cancelWeddingAndRefundAll(state, 'wed_ananya_rohan');

    for (const weddingId of [
      'wed_neha_siddharth', // LOCKED
      'wed_tara_kabir', // DRAFT
      'wed_divya_arjun', // KYC_PENDING
      'wed_priya_vikram', // ACTION_REQUIRED
    ]) {
      assert.throws(
        () =>
          simulateEmergencyBankChange(state, weddingId, 'FAKE •••• 9999', 'Unauthorized Holder'),
        /locked LIVE weddings/,
      );
    }

    assert.throws(
      () =>
        simulateEmergencyBankChange(
          cancelledState,
          'wed_ananya_rohan',
          'FAKE •••• 9999',
          'Unauthorized Holder',
        ),
      /locked LIVE weddings/,
    );
  });

  it('fails closed on >₹10,000 typo confirmation when typoConfirmed is undefined or false', () => {
    const state = createInitialSeedState();

    // Exact ₹10,000 does not require typo confirmation
    const exact10k = simulateGiftCheckout(state, {
      weddingId: 'wed_ananya_rohan',
      guestName: 'Exact Threshold Guest',
      guestPhone: '9820123456',
      relationship: 'Friend',
      feeBearer: 'GUEST',
      allocations: [{ goalId: 'goal_ar_1', amountPaise: 1_000_000 }],
    });
    assert.equal(exact10k.order.giftTotalPaise, 1_000_000);

    // > ₹10,000 with undefined typoConfirmed throws
    assert.throws(
      () =>
        simulateGiftCheckout(state, {
          weddingId: 'wed_ananya_rohan',
          guestName: 'Missing Confirm Guest',
          guestPhone: '9820123457',
          relationship: 'Friend',
          feeBearer: 'GUEST',
          allocations: [{ goalId: 'goal_ar_1', amountPaise: 1_000_001 }],
        }),
      /Typo confirmation required/,
    );

    // > ₹10,000 with false typoConfirmed throws
    assert.throws(
      () =>
        simulateGiftCheckout(state, {
          weddingId: 'wed_ananya_rohan',
          guestName: 'Unconfirmed Guest',
          guestPhone: '9820123458',
          relationship: 'Friend',
          feeBearer: 'GUEST',
          typoConfirmed: false,
          allocations: [{ goalId: 'goal_ar_1', amountPaise: 1_000_001 }],
        }),
      /Typo confirmation required/,
    );

    // > ₹10,000 with typoConfirmed: true succeeds
    const confirmed = simulateGiftCheckout(state, {
      weddingId: 'wed_ananya_rohan',
      guestName: 'Confirmed Guest',
      guestPhone: '9820123459',
      relationship: 'Friend',
      feeBearer: 'GUEST',
      typoConfirmed: true,
      allocations: [{ goalId: 'goal_ar_1', amountPaise: 1_000_001 }],
    });
    assert.equal(confirmed.order.giftTotalPaise, 1_000_001);
  });

  it('enforces 24-hour typo refund window in requestGiftRefund', () => {
    const state = createInitialSeedState();

    // ord_ar_5 captured 2026-11-30T21:11:04+05:30 (~12h49m before DEMO_REFERENCE_DATE) -> succeeds
    const withinWindow = requestGiftRefund(
      state,
      'ord_ar_5',
      'Entered wrong split',
      DEMO_REFERENCE_DATE,
    );
    assert.equal(
      withinWindow.giftOrders.find((o) => o.id === 'ord_ar_5')?.status,
      'REFUND_REQUESTED',
    );

    // ord_ar_1 captured 2026-11-21T11:01:12+05:30 (~10 days before DEMO_REFERENCE_DATE) -> rejected
    assert.throws(
      () =>
        requestGiftRefund(
          state,
          'ord_ar_1',
          'Late refund request 10 days later',
          DEMO_REFERENCE_DATE,
        ),
      /within 24 hours/,
    );
  });

  it('rejects mutations on LOCKED or CANCELLED weddings and locks pennyDropStatus on LIVE weddings', () => {
    const state = createInitialSeedState();
    const cancelledState = cancelWeddingAndRefundAll(state, 'wed_ananya_rohan');

    for (const [label, targetState, weddingId, eventId, goalId] of [
      ['LOCKED', state, 'wed_neha_siddharth', 'evt_ns_1', 'goal_ns_1'],
      ['CANCELLED', cancelledState, 'wed_ananya_rohan', 'evt_ar_1', 'goal_ar_1'],
    ] as const) {
      assert.throws(
        () =>
          submitRsvp(targetState, weddingId, {
            guestName: 'Blocked Guest',
            guestPhone: '9820998877',
            headcount: 2,
            attendingEventIds: [eventId],
          }),
        new RegExp(`Cannot submit RSVP for a ${label} wedding`),
      );

      assert.throws(
        () => updateWeddingSettings(targetState, weddingId, { city: 'Mumbai' }),
        new RegExp(`Cannot update settings for a ${label} wedding`),
      );

      assert.throws(
        () =>
          upsertGoal(targetState, weddingId, {
            title: 'Blocked Goal',
            description: 'Should fail',
            iconKey: 'custom',
            targetPaise: 500_000,
            displayOrder: 5,
          }),
        new RegExp(`Cannot modify goals for a ${label} wedding`),
      );

      assert.throws(
        () => deleteGoal(targetState, weddingId, goalId),
        new RegExp(`Cannot delete goals for a ${label} wedding`),
      );
    }

    // LIVE wedding cannot mutate pennyDropStatus via updateWeddingSettings
    assert.throws(
      () =>
        updateWeddingSettings(state, 'wed_ananya_rohan', {
          pennyDropStatus: 'MISMATCH',
        }),
      /Payout bank account is locked/,
    );

    // DRAFT wedding CAN update pennyDropStatus while bank is mutable
    const draftUpdated = updateWeddingSettings(state, 'wed_tara_kabir', {
      pennyDropStatus: 'MATCHED',
    });
    assert.equal(
      draftUpdated.weddings.find((w) => w.id === 'wed_tara_kabir')?.pennyDropStatus,
      'MATCHED',
    );
  });

  it('clamps COUPLE fees and order settlement when resolving STUCK_PENDING exceptions at cap', () => {
    const base = createInitialSeedState();
    // Add a PENDING COUPLE order (₹20,000 -> uncapped 2% = ₹400 = 40,000 paise) on Meera & Karthik (starts at 465,000 / 499,900)
    const pendingOrder = {
      ...base.giftOrders[0],
      id: 'ord_mk_pending_cap',
      weddingId: 'wed_meera_karthik',
      giftTotalPaise: 2_000_000,
      platformFeePaise: 40_000,
      gstOnFeePaise: 6_102,
      coupleSettlementPaise: 1_960_000,
      totalPayablePaise: 2_000_000,
      feeBearer: 'COUPLE' as const,
      feeWaiverReason: 'NONE' as const,
      status: 'PENDING' as const,
      capturedAt: null,
      settledAt: null,
      bankUtr: null,
      settlementUtr: null,
    };
    const pendingExc = {
      id: 'exc_mk_pending_cap',
      weddingId: 'wed_meera_karthik',
      orderId: 'ord_mk_pending_cap',
      type: 'STUCK_PENDING' as const,
      severity: 'MEDIUM' as const,
      title: 'Stuck COUPLE pending order',
      description: 'Test cap clamp on resolution',
      status: 'OPEN' as const,
      detectedAt: DEMO_REFERENCE_DATE,
      resolvedAt: null,
      resolvedBy: null,
      resolutionNote: null,
    };
    const seeded = {
      ...base,
      giftOrders: [pendingOrder, ...base.giftOrders],
      exceptions: [pendingExc, ...base.exceptions],
    };

    // Case 1: Partial cap clamping (465,000 + 40,000 uncapped -> clamped to 34,900 fee, 499,900 total)
    const partialResolved = adminResolveException(
      seeded,
      'exc_mk_pending_cap',
      'Recovered with partial cap clamp',
    );
    const partialOrder = partialResolved.giftOrders.find((o) => o.id === 'ord_mk_pending_cap')!;
    const partialMeera = partialResolved.weddings.find((w) => w.id === 'wed_meera_karthik')!;
    assert.equal(partialOrder.platformFeePaise, 34_900);
    assert.equal(partialOrder.coupleSettlementPaise, 1_965_100);
    assert.equal(partialOrder.feeWaiverReason, 'PARTIAL_CAP_APPLIED');
    assert.equal(partialMeera.coupleFeesChargedPaise, 499_900);

    // Case 2: Another COUPLE checkout leaves 0 remaining cap (465,000 + 34,900 = 499,900)
    const afterFullCap = simulateGiftCheckout(seeded, {
      weddingId: 'wed_meera_karthik',
      guestName: 'Cap Filler Guest',
      guestPhone: '9840778899',
      relationship: 'Friend',
      feeBearer: 'COUPLE',
      typoConfirmed: true,
      allocations: [{ goalId: 'goal_mk_1', amountPaise: 2_500_000 }],
    }).nextState;

    const resolved = adminResolveException(
      afterFullCap,
      'exc_mk_pending_cap',
      'Recovered after cap reached',
    );
    const meera = resolved.weddings.find((w) => w.id === 'wed_meera_karthik')!;
    const resolvedOrder = resolved.giftOrders.find((o) => o.id === 'ord_mk_pending_cap')!;
    assert.equal(resolvedOrder.status, 'CAPTURED');
    assert.equal(resolvedOrder.platformFeePaise, 0);
    assert.equal(resolvedOrder.gstOnFeePaise, 0);
    assert.equal(resolvedOrder.coupleSettlementPaise, 2_000_000);
    assert.equal(resolvedOrder.feeWaiverReason, 'WAIVED_CAP_REACHED');
    assert.equal(meera.coupleFeesChargedPaise, 499_900);

    const sumCoupleFees = resolved.giftOrders
      .filter(
        (o) =>
          o.weddingId === 'wed_meera_karthik' &&
          o.feeBearer === 'COUPLE' &&
          (o.status === 'CAPTURED' || o.status === 'SETTLED' || o.status === 'REFUND_REQUESTED'),
      )
      .reduce((sum, o) => sum + o.platformFeePaise, 0);
    assert.equal(sumCoupleFees, meera.coupleFeesChargedPaise);
  });

  it('blocks adminApproveKyc on ACTION_REQUIRED weddings or when REJECTED KYC docs remain', () => {
    const state = createInitialSeedState();

    // ACTION_REQUIRED wedding cannot jump straight to LIVE
    assert.throws(
      () => adminApproveKyc(state, 'wed_priya_vikram'),
      /requires KYC_PENDING status/,
    );

    // KYC_PENDING wedding with a REJECTED document cannot be approved
    const corruptedState = {
      ...state,
      kycDocuments: state.kycDocuments.map((doc) =>
        doc.id === 'kyc_da_4' ? { ...doc, status: 'REJECTED' as const } : doc,
      ),
    };
    assert.throws(
      () => adminApproveKyc(corruptedState, 'wed_divya_arjun'),
      /rejected documents remain unresolved/,
    );
  });

  it('records FAILED checkout outcome without crediting couple fee cap or goal progress', () => {
    const state = createInitialSeedState();
    const beforeWedding = state.weddings.find((w) => w.id === 'wed_ananya_rohan')!;

    const failed = simulateGiftCheckout(state, {
      weddingId: 'wed_ananya_rohan',
      guestName: 'Declined Guest',
      guestPhone: '9820119988',
      relationship: 'Friend',
      feeBearer: 'COUPLE',
      allocations: [{ goalId: 'goal_ar_1', amountPaise: 250_000 }],
      outcome: 'FAILED',
    });

    assert.equal(failed.order.status, 'FAILED');
    assert.equal(failed.order.bankUtr, null);
    assert.equal(failed.order.paPaymentId, null);
    assert.equal(failed.order.capturedAt, null);

    const afterWedding = failed.nextState.weddings.find((w) => w.id === 'wed_ananya_rohan')!;
    assert.equal(afterWedding.coupleFeesChargedPaise, beforeWedding.coupleFeesChargedPaise);
  });

  it('shifts wedding date and recomputes gifting window, while blocking LOCKED/CANCELLED', () => {
    const state = createInitialSeedState();
    const shifted = adminShiftWeddingDate(state, 'wed_ananya_rohan', '2026-12-28');
    const ananya = shifted.weddings.find((w) => w.id === 'wed_ananya_rohan')!;
    assert.equal(ananya.weddingDate, '2026-12-28');
    assert.equal(ananya.giftingOpensAt, '2026-11-28T00:00:00+05:30');
    assert.equal(ananya.giftingClosesAt, '2027-01-12T23:59:59+05:30');

    assert.throws(
      () => adminShiftWeddingDate(state, 'wed_neha_siddharth', '2026-12-28'),
      /LOCKED/,
    );
  });

  it('allows couple to resubmit KYC from ACTION_REQUIRED to KYC_PENDING', () => {
    const state = createInitialSeedState();
    const resubmitted = coupleResubmitKyc(state, 'wed_priya_vikram');
    const priya = resubmitted.weddings.find((w) => w.id === 'wed_priya_vikram')!;
    assert.equal(priya.status, 'KYC_PENDING');
    assert.equal(priya.actionRequiredReason, null);
    const rejectedDocs = resubmitted.kycDocuments.filter(
      (d) => d.weddingId === 'wed_priya_vikram' && d.status === 'REJECTED',
    );
    assert.equal(rejectedDocs.length, 0);
  });
});
