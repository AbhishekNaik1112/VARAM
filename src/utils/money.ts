import type { FeeBearer, FeeWaiverReason } from '../types/platform.ts';

export const COUPLE_FEE_CAP_PAISE = 499_900; // ₹4,999.00
export const GUEST_FEE_BPS = 250; // 2.5%
export const COUPLE_FEE_BPS = 200; // 2.0%
export const TYPO_CONFIRMATION_THRESHOLD_PAISE = 1_000_000; // > ₹10,000
export const DONOR_PAN_THRESHOLD_PAISE = 5_000_000; // > ₹50,000
export const PER_DONOR_CUMULATIVE_CAP_PAISE = 20_000_000; // ₹2,00,000
export const MAX_GOALS_PER_WEDDING = 5;
export const MAX_INPUT_RUPEES = 10_000_000; // ₹1,00,00,000 safe UI input ceiling

export interface FormatInrOptions {
  decimals?: 'auto' | 'always' | 'never';
  includeSymbol?: boolean;
}

export interface FeeSplitResult {
  giftTotalPaise: number;
  feeBearer: FeeBearer;
  platformFeePaise: number;
  gstOnFeePaise: number;
  netPlatformEarningsPaise: number;
  coupleSettlementPaise: number;
  totalPayablePaise: number;
  feeWaiverReason: FeeWaiverReason;
  waivedPaise: number;
  remainingCoupleCapPaiseBefore: number;
  remainingCoupleCapPaiseAfter: number;
  newCoupleFeesChargedPaise: number;
  capReachedAfterTransaction: boolean;
}

export function formatINR(paise: number, options: FormatInrOptions = {}): string {
  if (!Number.isFinite(paise) || !Number.isSafeInteger(Math.round(paise))) {
    throw new RangeError('paise must be a finite safe integer');
  }
  const roundedPaise = Math.round(paise);
  const isNegative = roundedPaise < 0;
  const absPaise = Math.abs(roundedPaise);

  const decimalsMode = options.decimals ?? 'auto';
  const fractionDigits =
    decimalsMode === 'always'
      ? 2
      : decimalsMode === 'never'
        ? 0
        : absPaise % 100 === 0
          ? 0
          : 2;

  const rupeesValue = absPaise / 100;
  const formattedNumber = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(rupeesValue);

  const symbol = options.includeSymbol !== false ? '₹' : '';
  return `${isNegative ? '-' : ''}${symbol}${formattedNumber}`;
}

export function rupeesToPaise(rupees: number): number {
  if (!Number.isFinite(rupees)) {
    throw new RangeError('rupees must be a finite number');
  }
  const paise = Math.round(rupees * 100);
  if (!Number.isSafeInteger(paise)) {
    throw new RangeError('rupees exceeds safe integer paise range');
  }
  return paise;
}

export function paiseToRupees(paise: number): number {
  if (!Number.isFinite(paise) || !Number.isSafeInteger(Math.round(paise))) {
    throw new RangeError('paise must be a finite safe integer');
  }
  return paise / 100;
}

export function calculateFeeSplit(
  giftTotalPaise: number,
  feeBearer: FeeBearer,
  coupleFeesChargedPaise: number,
  coupleFeeCapPaise: number = COUPLE_FEE_CAP_PAISE,
  applyGst: boolean = true,
): FeeSplitResult {
  if (!Number.isSafeInteger(giftTotalPaise) || giftTotalPaise <= 0) {
    throw new RangeError('giftTotalPaise must be a positive safe integer');
  }
  if (!Number.isSafeInteger(coupleFeesChargedPaise) || coupleFeesChargedPaise < 0) {
    throw new RangeError('coupleFeesChargedPaise must be a non-negative safe integer');
  }
  if (!Number.isSafeInteger(coupleFeeCapPaise) || coupleFeeCapPaise < 0) {
    throw new RangeError('coupleFeeCapPaise must be a non-negative safe integer');
  }

  const remainingCoupleCapPaiseBefore = Math.max(0, coupleFeeCapPaise - coupleFeesChargedPaise);

  let platformFeePaise: number;
  let gstOnFeePaise: number;
  let coupleSettlementPaise: number;
  let totalPayablePaise: number;
  let feeWaiverReason: FeeWaiverReason;
  let waivedPaise: number;
  let newCoupleFeesChargedPaise: number;

  if (feeBearer === 'GUEST') {
    platformFeePaise = Math.round((giftTotalPaise * GUEST_FEE_BPS) / 10_000);
    gstOnFeePaise = applyGst && platformFeePaise > 0 ? Math.round((platformFeePaise * 18) / 118) : 0;
    coupleSettlementPaise = giftTotalPaise;
    totalPayablePaise = giftTotalPaise + platformFeePaise;
    feeWaiverReason = 'NONE';
    waivedPaise = 0;
    newCoupleFeesChargedPaise = coupleFeesChargedPaise;
  } else {
    const uncappedFeePaise = Math.round((giftTotalPaise * COUPLE_FEE_BPS) / 10_000);
    platformFeePaise = Math.min(uncappedFeePaise, remainingCoupleCapPaiseBefore);
    waivedPaise = uncappedFeePaise - platformFeePaise;
    feeWaiverReason =
      remainingCoupleCapPaiseBefore === 0
        ? 'WAIVED_CAP_REACHED'
        : waivedPaise > 0
          ? 'PARTIAL_CAP_APPLIED'
          : 'NONE';
    gstOnFeePaise = applyGst && platformFeePaise > 0 ? Math.round((platformFeePaise * 18) / 118) : 0;
    coupleSettlementPaise = giftTotalPaise - platformFeePaise;
    totalPayablePaise = giftTotalPaise;
    newCoupleFeesChargedPaise = coupleFeesChargedPaise + platformFeePaise;
  }

  const netPlatformEarningsPaise = platformFeePaise - gstOnFeePaise;
  const remainingCoupleCapPaiseAfter = Math.max(0, coupleFeeCapPaise - newCoupleFeesChargedPaise);
  const capReachedAfterTransaction = newCoupleFeesChargedPaise >= coupleFeeCapPaise;

  return {
    giftTotalPaise,
    feeBearer,
    platformFeePaise,
    gstOnFeePaise,
    netPlatformEarningsPaise,
    coupleSettlementPaise,
    totalPayablePaise,
    feeWaiverReason,
    waivedPaise,
    remainingCoupleCapPaiseBefore,
    remainingCoupleCapPaiseAfter,
    newCoupleFeesChargedPaise,
    capReachedAfterTransaction,
  };
}
