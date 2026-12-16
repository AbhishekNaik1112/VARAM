import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  COUPLE_FEE_CAP_PAISE,
  calculateFeeSplit,
  formatINR,
  paiseToRupees,
  rupeesToPaise,
} from '../src/utils/money.ts';

describe('formatINR & paise conversions', () => {
  it('formats Indian lakhs/crores grouping accurately', () => {
    assert.equal(formatINR(18_000_000), '₹1,80,000');
    assert.equal(formatINR(10_000_000), '₹1,00,000');
    assert.equal(formatINR(102_500, { decimals: 'always' }), '₹1,025.00');
    assert.equal(formatINR(381), '₹3.81');
    assert.equal(formatINR(-214), '-₹2.14');
    assert.equal(formatINR(499_900, { includeSymbol: false }), '4,999');
  });

  it('converts rupees and paise deterministically', () => {
    assert.equal(rupeesToPaise(4999), COUPLE_FEE_CAP_PAISE);
    assert.equal(rupeesToPaise(10.25), 1025);
    assert.equal(paiseToRupees(102_500), 1025);
  });
});

describe('calculateFeeSplit', () => {
  it('computes Model A (Guest 2.5% on ₹1,000)', () => {
    const split = calculateFeeSplit(100_000, 'GUEST', 0, COUPLE_FEE_CAP_PAISE, true);
    assert.equal(split.totalPayablePaise, 102_500);
    assert.equal(split.coupleSettlementPaise, 100_000);
    assert.equal(split.platformFeePaise, 2_500);
    assert.equal(split.gstOnFeePaise, 381);
    assert.equal(split.netPlatformEarningsPaise, 2_119);
    assert.equal(split.feeWaiverReason, 'NONE');
    assert.equal(split.platformFeePaise + split.coupleSettlementPaise, split.totalPayablePaise);
  });

  it('computes Model B (Couple 2.0% on ₹1,000)', () => {
    const split = calculateFeeSplit(100_000, 'COUPLE', 0, COUPLE_FEE_CAP_PAISE, true);
    assert.equal(split.totalPayablePaise, 100_000);
    assert.equal(split.coupleSettlementPaise, 98_000);
    assert.equal(split.platformFeePaise, 2_000);
    assert.equal(split.gstOnFeePaise, 305);
    assert.equal(split.netPlatformEarningsPaise, 1_695);
    assert.equal(split.newCoupleFeesChargedPaise, 2_000);
    assert.equal(split.platformFeePaise + split.coupleSettlementPaise, split.totalPayablePaise);
  });

  it('supports pre-GST unregistered mode (0% GST on fee)', () => {
    const split = calculateFeeSplit(100_000, 'GUEST', 0, COUPLE_FEE_CAP_PAISE, false);
    assert.equal(split.gstOnFeePaise, 0);
    assert.equal(split.netPlatformEarningsPaise, split.platformFeePaise);
  });

  it('enforces ₹4,999 cap partial transition and subsequent full waiver on couple-covered gifts', () => {
    // Meera & Karthik start at 465,000 / 499,900 paise (34,900 remaining)
    const partial = calculateFeeSplit(2_500_000, 'COUPLE', 465_000, COUPLE_FEE_CAP_PAISE, true);
    assert.equal(partial.platformFeePaise, 34_900);
    assert.equal(partial.waivedPaise, 15_100); // uncapped 2% of 25,000 = 50,000 -> 15,100 waived
    assert.equal(partial.feeWaiverReason, 'PARTIAL_CAP_APPLIED');
    assert.equal(partial.newCoupleFeesChargedPaise, 499_900);
    assert.equal(partial.capReachedAfterTransaction, true);
    assert.equal(partial.platformFeePaise + partial.coupleSettlementPaise, partial.totalPayablePaise);

    // Subsequent couple-covered gift is 100% waived
    const waived = calculateFeeSplit(1_000_000, 'COUPLE', 499_900, COUPLE_FEE_CAP_PAISE, true);
    assert.equal(waived.platformFeePaise, 0);
    assert.equal(waived.gstOnFeePaise, 0);
    assert.equal(waived.coupleSettlementPaise, 1_000_000);
    assert.equal(waived.feeWaiverReason, 'WAIVED_CAP_REACHED');
    assert.equal(waived.platformFeePaise + waived.coupleSettlementPaise, waived.totalPayablePaise);

    // Guest-paid fee still charges 2.5% independently of couple cap
    const guestPaid = calculateFeeSplit(1_000_000, 'GUEST', 499_900, COUPLE_FEE_CAP_PAISE, true);
    assert.equal(guestPaid.platformFeePaise, 25_000);
    assert.equal(guestPaid.totalPayablePaise, 1_025_000);
    assert.equal(guestPaid.platformFeePaise + guestPaid.coupleSettlementPaise, guestPaid.totalPayablePaise);
  });

  it('rejects non-positive or non-integer amounts', () => {
    assert.throws(() => calculateFeeSplit(0, 'GUEST', 0), RangeError);
    assert.throws(() => calculateFeeSplit(-100, 'COUPLE', 0), RangeError);
    assert.throws(() => calculateFeeSplit(100.5, 'GUEST', 0), RangeError);
  });
});
