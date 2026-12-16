import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { WeddingGoal } from '../src/types/platform.ts';
import {
  canAcceptGifts,
  canTransitionOrderStatus,
  canTransitionWeddingStatus,
  computeGiftingWindow,
  exceedsPerDonorCumulativeCap,
  hashPin,
  isBankAccountMutable,
  isDpdpRawKycPurgeDue,
  isPostWeddingAutoLockDue,
  isValidIndianPan,
  isWithinTypoRefundWindow,
  maskPan,
  normalizeIndianPhone,
  requiresDonorPan,
  requiresTypoConfirmation,
  validateGoalAllocations,
  validateMaxGoals,
  verifyPin,
} from '../src/utils/domainRules.ts';

describe('Thresholds, PAN, Phone & PIN helpers', () => {
  it('checks >₹10k typo threshold and >₹50k PAN / ₹2L cap thresholds', () => {
    assert.equal(requiresTypoConfirmation(1_000_000), false);
    assert.equal(requiresTypoConfirmation(1_000_001), true);

    assert.equal(requiresDonorPan(5_000_000, 0), false);
    assert.equal(requiresDonorPan(5_000_001, 0), true);
    assert.equal(requiresDonorPan(2_000_000, 3_500_000), true);

    assert.equal(exceedsPerDonorCumulativeCap(15_000_000, 5_000_000), false);
    assert.equal(exceedsPerDonorCumulativeCap(15_000_001, 5_000_000), true);
  });

  it('normalizes Indian phones, validates & masks PANs, and verifies PIN hashes', () => {
    assert.equal(normalizeIndianPhone('98201 12233'), '+919820112233');
    assert.equal(normalizeIndianPhone('+91-9820112233'), '+919820112233');
    assert.equal(normalizeIndianPhone('09820112233'), '+919820112233');
    assert.equal(normalizeIndianPhone('12345'), null);

    assert.equal(isValidIndianPan('abcde1234f'), true);
    assert.equal(isValidIndianPan('INVALID123'), false);
    assert.equal(maskPan('abcde1234f'), 'PAN_ENC_ABCDE****F');

    const pinHash = hashPin('1212');
    assert.equal(verifyPin('1212', pinHash), true);
    assert.equal(verifyPin('9999', pinHash), false);
    assert.equal(verifyPin('', null), true);
  });
});

describe('5-Goal constraint & Allocation validators', () => {
  const sampleGoals: WeddingGoal[] = [1, 2, 3, 4].map((n) => ({
    id: `g_${n}`,
    weddingId: 'w_1',
    title: `Goal ${n}`,
    description: 'Desc',
    iconKey: 'honeymoon',
    targetPaise: 1_000_000,
    displayOrder: n as 1 | 2 | 3 | 4,
    isActive: true,
  }));

  it('validates multi-goal cart allocations cleanly', () => {
    assert.equal(validateGoalAllocations([], sampleGoals).valid, false);
    assert.equal(
      validateGoalAllocations([{ goalId: 'g_1', amountPaise: 0 }], sampleGoals).valid,
      false,
    );
    assert.equal(
      validateGoalAllocations([{ goalId: 'foreign_goal', amountPaise: 50_000 }], sampleGoals).valid,
      false,
    );

    const fiveGoals: WeddingGoal[] = [
      ...sampleGoals,
      {
        id: 'g_5',
        weddingId: 'w_1',
        title: 'Goal 5',
        description: 'Desc',
        iconKey: 'charity',
        targetPaise: 1_000_000,
        displayOrder: 5,
        isActive: true,
      },
    ];
    const ok = validateGoalAllocations(
      fiveGoals.map((g) => ({ goalId: g.id, amountPaise: 20_000 })),
      fiveGoals,
    );
    assert.equal(ok.valid, true);
    assert.equal(ok.giftTotalPaise, 100_000);
  });

  it('enforces max 5 active goals and unique displayOrder', () => {
    assert.equal(validateMaxGoals(sampleGoals, { displayOrder: 5, isActive: true }).valid, true);
    assert.equal(validateMaxGoals(sampleGoals, { displayOrder: 4, isActive: true }).valid, false);

    const fiveGoals: WeddingGoal[] = [
      ...sampleGoals,
      {
        id: 'g_5',
        weddingId: 'w_1',
        title: 'Goal 5',
        description: 'Desc',
        iconKey: 'charity',
        targetPaise: 1_000_000,
        displayOrder: 5,
        isActive: true,
      },
    ];
    assert.equal(validateMaxGoals(fiveGoals, { displayOrder: 5, isActive: true }).valid, false);
  });
});

describe('State machines, bank lock, gifting window & DPDP guards', () => {
  it('enforces bank mutability and wedding/order state machines', () => {
    assert.equal(isBankAccountMutable({ status: 'DRAFT', bankLockedAt: null }), true);
    assert.equal(isBankAccountMutable({ status: 'KYC_PENDING', bankLockedAt: null }), true);
    assert.equal(
      isBankAccountMutable({ status: 'LIVE', bankLockedAt: '2026-11-18T11:00:00+05:30' }),
      false,
    );

    assert.equal(canTransitionWeddingStatus('KYC_PENDING', 'LIVE'), true);
    assert.equal(canTransitionWeddingStatus('DRAFT', 'LIVE'), false);
    assert.equal(canTransitionWeddingStatus('LOCKED', 'LIVE'), false);

    assert.equal(canTransitionOrderStatus('PENDING', 'CAPTURED'), true);
    assert.equal(canTransitionOrderStatus('CAPTURED', 'REFUND_REQUESTED'), true);
    assert.equal(canTransitionOrderStatus('REFUNDED', 'CAPTURED'), false);
  });

  it('evaluates gifting window, 24h typo refund window, auto-lock, and DPDP purge due', () => {
    const win = computeGiftingWindow('2026-12-18');
    assert.equal(win.giftingOpensAt, '2026-11-18T00:00:00+05:30');
    assert.equal(win.giftingClosesAt, '2027-01-02T23:59:59+05:30');
    assert.equal(win.kycRawPurgeScheduledAt, '2027-02-01T23:59:59+05:30');

    assert.equal(
      canAcceptGifts(
        { status: 'LIVE', bankLockedAt: '2026-11-18T11:00:00+05:30', ...win },
        '2026-12-01T10:00:00+05:30',
      ).allowed,
      true,
    );
    assert.equal(
      canAcceptGifts(
        { status: 'LIVE', bankLockedAt: '2026-11-18T11:00:00+05:30', ...win },
        '2027-01-05T10:00:00+05:30',
      ).allowed,
      false,
    );

    assert.equal(
      isWithinTypoRefundWindow('2026-12-01T06:30:00+05:30', '2026-12-01T20:00:00+05:30'),
      true,
    );
    assert.equal(
      isWithinTypoRefundWindow('2026-11-29T06:30:00+05:30', '2026-12-01T10:00:00+05:30'),
      false,
    );

    assert.equal(
      isPostWeddingAutoLockDue(
        { status: 'LIVE', giftingClosesAt: '2026-11-02T23:59:59+05:30' },
        '2026-12-01T10:00:00+05:30',
      ),
      true,
    );

    assert.equal(
      isDpdpRawKycPurgeDue(
        {
          status: 'LOCKED',
          kycRawPurgeScheduledAt: '2026-12-02T23:59:59+05:30',
          kycRawPurgedAt: null,
        },
        '2026-12-01T10:00:00+05:30',
      ),
      false,
    );
    assert.equal(
      isDpdpRawKycPurgeDue(
        {
          status: 'LOCKED',
          kycRawPurgeScheduledAt: '2026-12-02T23:59:59+05:30',
          kycRawPurgedAt: null,
        },
        '2026-12-03T00:00:00+05:30',
      ),
      true,
    );
  });
});
