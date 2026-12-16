import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, QrCode, ShieldCheck, Smartphone } from 'lucide-react';
import type { GuestCheckoutDraft } from '../../App.tsx';
import { usePlatformStore } from '../../state/usePlatformStore.tsx';
import type { Wedding, WeddingGoal } from '../../types/platform.ts';
import {
  exceedsPerDonorCumulativeCap,
  isValidEmail,
  isValidIndianPan,
  normalizeIndianPhone,
  requiresDonorPan,
  requiresTypoConfirmation,
} from '../../utils/domainRules.ts';
import {
  calculateFeeSplit,
  formatINR,
  MAX_INPUT_RUPEES,
  paiseToRupees,
  rupeesToPaise,
  type FeeSplitResult,
} from '../../utils/money.ts';
import { QrSvg } from '../shared/QrSvg.tsx';

type CheckoutStage = 'checkout' | 'typo' | 'upi';

interface GuestCheckoutFlowProps {
  wedding: Wedding;
  goals: WeddingGoal[];
  cartPaiseByGoal: Record<string, number>;
  initialGoalIds: string[];
  onChangeGoalAmount: (goalId: string, amountPaise: number) => void;
  draft: GuestCheckoutDraft;
  onChangeDraft: (updater: (prev: GuestCheckoutDraft) => GuestCheckoutDraft) => void;
  onClose: () => void;
  onOrderCreated: (orderId: string) => void;
}

function makeZeroSplit(feeBearer: 'GUEST' | 'COUPLE', coupleFeesChargedPaise: number, coupleFeeCapPaise: number): FeeSplitResult {
  const remaining = Math.max(0, coupleFeeCapPaise - coupleFeesChargedPaise);
  return {
    giftTotalPaise: 0,
    feeBearer,
    platformFeePaise: 0,
    gstOnFeePaise: 0,
    netPlatformEarningsPaise: 0,
    coupleSettlementPaise: 0,
    totalPayablePaise: 0,
    feeWaiverReason: 'NONE',
    waivedPaise: 0,
    remainingCoupleCapPaiseBefore: remaining,
    remainingCoupleCapPaiseAfter: remaining,
    newCoupleFeesChargedPaise: coupleFeesChargedPaise,
    capReachedAfterTransaction: coupleFeesChargedPaise >= coupleFeeCapPaise,
  };
}

export function GuestCheckoutFlow({
  wedding,
  goals,
  cartPaiseByGoal,
  initialGoalIds,
  onChangeGoalAmount,
  draft,
  onChangeDraft,
  onClose,
  onOrderCreated,
}: GuestCheckoutFlowProps) {
  const { state, dataMode, createLiveApiOrder, simulateGiftCheckout } = usePlatformStore();

  const [stage, setStage] = useState<CheckoutStage>('checkout');
  const [modalGoalIds] = useState<string[]>(() =>
    initialGoalIds.length > 0 ? initialGoalIds : goals.slice(0, 1).map((g) => g.id),
  );
  const [allocDrafts, setAllocDrafts] = useState<
    Record<string, { raw: string; paise: number }>
  >({});
  const [typoConfirmed, setTypoConfirmed] = useState(false);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const {
    guestName,
    guestPhone,
    guestEmail,
    relationship,
    blessingMessage,
    guestPan,
    feeBearer,
    consentChecked,
  } = draft;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || isSubmitting) {
        return;
      }
      e.preventDefault();
      if (stage === 'typo' || stage === 'upi') {
        setStage('checkout');
      } else {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [stage, isSubmitting, onClose]);

  const allocations = useMemo(
    () =>
      modalGoalIds
        .map((goalId) => ({ goalId, amountPaise: cartPaiseByGoal[goalId] ?? 0 }))
        .filter((a) => a.amountPaise > 0),
    [modalGoalIds, cartPaiseByGoal],
  );

  const giftTotalPaise = useMemo(
    () => allocations.reduce((sum, item) => sum + item.amountPaise, 0),
    [allocations],
  );

  const coupleNames = `${wedding.brideName} & ${wedding.groomName}`;

  const normalizedPhone = normalizeIndianPhone(guestPhone);
  const priorCumulativeGuestPaise = useMemo(() => {
    if (!normalizedPhone) {
      return 0;
    }
    return state.giftOrders
      .filter(
        (o) =>
          o.weddingId === wedding.id &&
          o.guestPhone === normalizedPhone &&
          (o.status === 'CAPTURED' || o.status === 'SETTLED' || o.status === 'REFUND_REQUESTED'),
      )
      .reduce((sum, o) => sum + o.giftTotalPaise, 0);
  }, [state.giftOrders, wedding.id, normalizedPhone]);

  const needsPan = requiresDonorPan(giftTotalPaise, priorCumulativeGuestPaise);
  const exceedsCap = exceedsPerDonorCumulativeCap(giftTotalPaise, priorCumulativeGuestPaise);
  const panValid = guestPan.trim().length > 0 && isValidIndianPan(guestPan);
  const showPanError = needsPan && ((submitAttempted && !panValid) || (guestPan.trim().length > 0 && !panValid));

  const guestOptionSplit = useMemo(
    () =>
      giftTotalPaise > 0
        ? calculateFeeSplit(
            giftTotalPaise,
            'GUEST',
            wedding.coupleFeesChargedPaise,
            wedding.coupleFeeCapPaise,
            state.gstRegisteredMode,
          )
        : makeZeroSplit('GUEST', wedding.coupleFeesChargedPaise, wedding.coupleFeeCapPaise),
    [giftTotalPaise, wedding.coupleFeesChargedPaise, wedding.coupleFeeCapPaise, state.gstRegisteredMode],
  );

  const coupleOptionSplit = useMemo(
    () =>
      giftTotalPaise > 0
        ? calculateFeeSplit(
            giftTotalPaise,
            'COUPLE',
            wedding.coupleFeesChargedPaise,
            wedding.coupleFeeCapPaise,
            state.gstRegisteredMode,
          )
        : makeZeroSplit('COUPLE', wedding.coupleFeesChargedPaise, wedding.coupleFeeCapPaise),
    [giftTotalPaise, wedding.coupleFeesChargedPaise, wedding.coupleFeeCapPaise, state.gstRegisteredMode],
  );

  const activeSplit = feeBearer === 'GUEST' ? guestOptionSplit : coupleOptionSplit;

  const liveError = exceedsCap
    ? `This contribution exceeds the ₹2,00,000 per-donor cumulative cap for this wedding (prior verified blessings: ${formatINR(priorCumulativeGuestPaise)}).`
    : checkoutError;

  const handleInlineAllocationChange = (goalId: string, rawValue: string) => {
    setTypoConfirmed(false);
    setCheckoutError(null);
    if (rawValue.trim() === '') {
      setAllocDrafts((prev) => {
        const next = { ...prev };
        delete next[goalId];
        return next;
      });
      onChangeGoalAmount(goalId, 0);
      return;
    }
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setAllocDrafts((prev) => ({ ...prev, [goalId]: { raw: rawValue, paise: 0 } }));
      onChangeGoalAmount(goalId, 0);
      return;
    }
    const clamped = Math.min(MAX_INPUT_RUPEES, parsed);
    const nextPaise = rupeesToPaise(Math.round(clamped));
    const displayRaw = parsed > MAX_INPUT_RUPEES ? String(MAX_INPUT_RUPEES) : rawValue;
    setAllocDrafts((prev) => ({ ...prev, [goalId]: { raw: displayRaw, paise: nextPaise } }));
    onChangeGoalAmount(goalId, nextPaise);
  };

  const handlePayClick = () => {
    setSubmitAttempted(true);
    setCheckoutError(null);

    if (giftTotalPaise <= 0 || allocations.length === 0) {
      setCheckoutError('Please enter at least ₹1 across one or more milestones.');
      return;
    }
    if (!guestName.trim()) {
      setCheckoutError('Please enter your full name.');
      return;
    }
    if (!normalizedPhone) {
      setCheckoutError('Please enter a valid 10-digit Indian mobile number.');
      return;
    }
    if (guestEmail.trim().length > 0 && !isValidEmail(guestEmail.trim())) {
      setCheckoutError('Please enter a valid email address.');
      return;
    }
    if (exceedsCap) {
      setCheckoutError(
        'This contribution exceeds the ₹2,00,000 per-donor cumulative gifting cap for this wedding.',
      );
      return;
    }
    if (needsPan && !panValid) {
      setCheckoutError(
        'Valid 10-character PAN is required for single or cumulative gifts above ₹50,000.',
      );
      return;
    }
    if (!consentChecked) {
      setCheckoutError('Please confirm the DPDP & aspirational milestone consent checkbox.');
      return;
    }

    if (requiresTypoConfirmation(giftTotalPaise)) {
      setStage('typo');
      return;
    }

    setStage('upi');
  };

  const handleConfirmTypo = () => {
    setTypoConfirmed(true);
    setStage('upi');
  };

  const handleSimulateUpiOutcome = async (outcome: 'CAPTURED' | 'FAILED') => {
    if (isSubmitting) {
      return;
    }
    setIsSubmitting(true);
    setCheckoutError(null);
    try {
      if (dataMode === 'live' && outcome === 'CAPTURED') {
        const result = await createLiveApiOrder(wedding.slug, {
          guestName: guestName.trim(),
          guestPhone,
          guestEmail: guestEmail.trim() || null,
          guestPan: needsPan && guestPan.trim() ? guestPan.trim().toUpperCase() : null,
          relationship: relationship.trim() || 'Friend',
          blessingMessage: blessingMessage.trim(),
          feeBearer,
          allocations,
          typoConfirmed: requiresTypoConfirmation(giftTotalPaise) ? typoConfirmed : false,
        });
        onOrderCreated(result.order.id);
        return;
      }
      const result = simulateGiftCheckout({
        weddingId: wedding.id,
        guestName: guestName.trim(),
        guestPhone,
        guestEmail: guestEmail.trim() || null,
        guestPan: needsPan && guestPan.trim() ? guestPan.trim().toUpperCase() : null,
        relationship: relationship.trim() || 'Friend',
        blessingMessage: blessingMessage.trim(),
        feeBearer,
        allocations,
        typoConfirmed: requiresTypoConfirmation(giftTotalPaise) ? typoConfirmed : false,
        outcome,
      });
      onOrderCreated(result.order.id);
    } catch (err) {
      setIsSubmitting(false);
      setCheckoutError(err instanceof Error ? err.message : 'Unable to complete UPI checkout.');
      setStage('checkout');
    }
  };

  const goalTitleMap = new Map(goals.map((g) => [g.id, g.title]));

  if (stage === 'typo') {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="presentation">
        <div
          data-testid="guest-typo-modal"
          role="dialog"
          aria-modal="true"
          aria-label={`Confirm Your ${formatINR(giftTotalPaise)} Blessing`}
          className="w-full max-w-md rounded-2xl border p-6 space-y-4 min-w-0"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-charcoal)',
          }}
        >
          <div className="flex items-start gap-3 min-w-0">
            <AlertTriangle
              className="h-6 w-6 shrink-0 mt-0.5"
              strokeWidth={1.5}
              style={{ color: 'var(--brand-primary)' }}
              aria-hidden="true"
            />
            <div className="space-y-1.5 min-w-0 flex-1">
              <h3 className="font-display text-xl font-bold break-words [overflow-wrap:anywhere]">
                Confirm Your {formatINR(giftTotalPaise)} Blessing
              </h3>
              <p className="text-sm break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-muted)' }}>
                Just double-checking so there&rsquo;s no extra-zero typo: you are sending{' '}
                <strong className="tabular-money">{formatINR(giftTotalPaise)}</strong> across{' '}
                {allocations.length} milestone(s) to {coupleNames}. Does this amount look right?
              </p>
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2.5 pt-2">
            <button
              type="button"
              data-testid="guest-typo-edit-btn"
              onClick={() => setStage('checkout')}
              className="min-h-[44px] rounded-xl border px-4 py-2 text-xs font-semibold cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-soft)',
                color: 'var(--text-charcoal)',
              }}
            >
              Edit Amount
            </button>
            <button
              type="button"
              data-testid="guest-typo-confirm-btn"
              onClick={handleConfirmTypo}
              className="min-h-[44px] rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer"
              style={{
                backgroundColor: 'var(--brand-primary)',
                color: 'var(--text-on-primary)',
              }}
            >
              Yes, Proceed with {formatINR(giftTotalPaise)}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (stage === 'upi') {
    const upiUri = `upi://pay?pa=varam@cashfree&pn=${encodeURIComponent(
      coupleNames,
    )}&am=${paiseToRupees(activeSplit.totalPayablePaise).toFixed(2)}&cu=INR`;

    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto" role="presentation">
        <div
          data-testid="guest-upi-polling-view"
          role="dialog"
          aria-modal="true"
          aria-label="Simulated NPCI UPI Intent"
          className="w-full max-w-lg rounded-2xl border p-6 space-y-5 my-auto min-w-0"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-charcoal)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Smartphone
                className="h-5 w-5"
                strokeWidth={1.5}
                style={{ color: 'var(--brand-primary)' }}
                aria-hidden="true"
              />
              <h3 className="font-display text-xl font-bold">NPCI UPI Intent &amp; Dynamic QR</h3>
            </div>
            <span
              className="rounded-full px-2.5 py-0.5 text-xs font-semibold"
              style={{
                backgroundColor: 'var(--status-pending-bg)',
                color: 'var(--status-pending)',
              }}
            >
              Simulated Sandbox
            </span>
          </div>

          {/* M1 Block 9 WhatsApp WebView Banner */}
          <div
            className="rounded-xl border p-3 text-xs"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-soft)',
              color: 'var(--text-charcoal)',
            }}
          >
            Opened inside WhatsApp? Tap &ldquo;Open in Chrome / Safari&rdquo; for 1-tap GPay/PhonePe, or scan/screenshot the Dynamic UPI QR below in any UPI app.
          </div>

          <div className="flex flex-col items-center gap-3 py-2">
            <QrSvg
              value={upiUri}
              size={184}
              centerMonogram="UPI"
              ariaLabel={`Dynamic UPI QR for ${formatINR(activeSplit.totalPayablePaise)}`}
            />
            <div className="text-xs font-semibold text-center tabular-money" style={{ color: 'var(--text-charcoal)' }}>
              Bank-to-Bank UPI Only (0% Card/Wallet Rail) • Valid for{' '}
              {formatINR(activeSplit.totalPayablePaise)}
            </div>
            <div className="inline-flex items-center gap-2 text-xs" style={{ color: 'var(--text-muted)' }}>
              <QrCode className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              <span>Confirming with your bank... Select a simulated outcome below:</span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 min-w-0">
            <button
              type="button"
              data-testid="guest-upi-simulate-success-btn"
              disabled={isSubmitting}
              onClick={() => handleSimulateUpiOutcome('CAPTURED')}
              className="min-h-[48px] rounded-xl px-4 py-2.5 text-xs font-semibold cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: 'var(--status-settled)',
                color: '#FFFFFF',
              }}
            >
              Simulate UPI Success
            </button>
            <button
              type="button"
              data-testid="guest-upi-simulate-fail-btn"
              disabled={isSubmitting}
              onClick={() => handleSimulateUpiOutcome('FAILED')}
              className="min-h-[48px] rounded-xl border px-4 py-2.5 text-xs font-semibold cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: 'var(--status-danger-bg)',
                borderColor: 'var(--status-danger)',
                color: 'var(--status-danger)',
              }}
            >
              Simulate UPI Failure
            </button>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setStage('checkout')}
              className="text-xs font-semibold underline cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              Back to Blessing Details
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto"
      role="presentation"
    >
      <div
        data-testid="guest-checkout-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Send Your Blessing Checkout"
        className="w-full max-w-2xl rounded-2xl border p-5 sm:p-6 space-y-5 my-auto max-h-[92vh] overflow-y-auto min-w-0"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-strong)',
          color: 'var(--text-charcoal)',
        }}
      >
        <div className="flex items-start justify-between gap-3 min-w-0">
          <div className="min-w-0 flex-1">
            <h3 className="font-display text-2xl font-bold">Send Your Blessing</h3>
            <p className="text-xs mt-0.5 break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-muted)' }}>
              Blessing {coupleNames} across {allocations.length} milestone(s)
            </p>
          </div>
          <button
            type="button"
            data-testid="guest-checkout-cancel-btn"
            onClick={onClose}
            className="min-h-[40px] shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-soft)',
              color: 'var(--text-charcoal)',
            }}
          >
            Cancel
          </button>
        </div>

        {/* Inline Editable Goal Allocations */}
        <div
          className="rounded-xl border p-3.5 space-y-2.5 min-w-0"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            borderColor: 'var(--border-soft)',
          }}
        >
          <div className="text-xs font-semibold" style={{ color: 'var(--text-charcoal)' }}>
            Milestone Allocations (INR)
          </div>
          <div className="space-y-2">
            {modalGoalIds.map((goalId) => {
              const title = goalTitleMap.get(goalId) ?? 'Milestone';
              const currentPaise = cartPaiseByGoal[goalId] ?? 0;
              const allocDraft = allocDrafts[goalId];
              const inputValue =
                allocDraft && allocDraft.paise === currentPaise
                  ? allocDraft.raw
                  : currentPaise > 0
                    ? String(Math.round(paiseToRupees(currentPaise)))
                    : '';
              return (
                <div
                  key={goalId}
                  className="flex flex-wrap items-center justify-between gap-2 min-w-0"
                >
                  <label
                    htmlFor={`guest-checkout-alloc-input-${goalId}`}
                    className="text-xs font-medium min-w-0 flex-1 break-words [overflow-wrap:anywhere]"
                    style={{ color: 'var(--text-charcoal)' }}
                  >
                    {title}
                  </label>
                  <input
                    id={`guest-checkout-alloc-input-${goalId}`}
                    data-testid={`guest-checkout-alloc-input-${goalId}`}
                    type="number"
                    min={0}
                    max={MAX_INPUT_RUPEES}
                    step={1}
                    value={inputValue}
                    onChange={(e) => handleInlineAllocationChange(goalId, e.target.value)}
                    onBlur={() =>
                      setAllocDrafts((prev) => {
                        if (!(goalId in prev)) return prev;
                        const next = { ...prev };
                        delete next[goalId];
                        return next;
                      })
                    }
                    placeholder="0"
                    aria-label={`Allocation amount in INR for ${title}`}
                    className="w-36 min-h-[40px] rounded-lg border px-2.5 py-1.5 text-sm tabular-money focus:outline-none"
                    style={{
                      backgroundColor: 'var(--bg-card)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-charcoal)',
                    }}
                  />
                </div>
              );
            })}
          </div>
        </div>

        {/* Donor Inputs */}
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 min-w-0">
          <div className="space-y-1 min-w-0">
            <label htmlFor="guest-checkout-name-input" className="block text-xs font-semibold">
              Full Name *
            </label>
            <input
              id="guest-checkout-name-input"
              data-testid="guest-checkout-name-input"
              type="text"
              value={guestName}
              onChange={(e) => onChangeDraft((d) => ({ ...d, guestName: e.target.value }))}
              placeholder="e.g., Aarav Sharma"
              className="w-full min-h-[44px] rounded-xl border px-3 py-2 text-sm focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-ivory)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-charcoal)',
              }}
            />
          </div>

          <div className="space-y-1 min-w-0">
            <label htmlFor="guest-checkout-phone-input" className="block text-xs font-semibold">
              Phone / Mobile *
            </label>
            <input
              id="guest-checkout-phone-input"
              data-testid="guest-checkout-phone-input"
              type="tel"
              value={guestPhone}
              onChange={(e) => onChangeDraft((d) => ({ ...d, guestPhone: e.target.value }))}
              placeholder="10-digit Indian mobile"
              className="w-full min-h-[44px] rounded-xl border px-3 py-2 text-sm tabular-money focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-ivory)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-charcoal)',
              }}
            />
          </div>

          <div className="space-y-1 min-w-0">
            <label htmlFor="guest-checkout-email-input" className="block text-xs font-semibold">
              Email (Optional)
            </label>
            <input
              id="guest-checkout-email-input"
              data-testid="guest-checkout-email-input"
              type="email"
              value={guestEmail}
              onChange={(e) => onChangeDraft((d) => ({ ...d, guestEmail: e.target.value }))}
              placeholder="For digital receipt copy"
              className="w-full min-h-[44px] rounded-xl border px-3 py-2 text-sm focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-ivory)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-charcoal)',
              }}
            />
          </div>

          <div className="space-y-1 min-w-0">
            <label htmlFor="guest-checkout-relationship-input" className="block text-xs font-semibold">
              Relationship
            </label>
            <input
              id="guest-checkout-relationship-input"
              data-testid="guest-checkout-relationship-input"
              type="text"
              value={relationship}
              onChange={(e) => onChangeDraft((d) => ({ ...d, relationship: e.target.value }))}
              placeholder="e.g., Friend, Mama, Colleague"
              className="w-full min-h-[44px] rounded-xl border px-3 py-2 text-sm focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-ivory)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-charcoal)',
              }}
            />
          </div>
        </div>

        <div className="space-y-1 min-w-0">
          <label htmlFor="guest-checkout-blessing-input" className="block text-xs font-semibold">
            Personal Blessing Message
          </label>
          <textarea
            id="guest-checkout-blessing-input"
            data-testid="guest-checkout-blessing-input"
            rows={2}
            value={blessingMessage}
            onChange={(e) => onChangeDraft((d) => ({ ...d, blessingMessage: e.target.value }))}
            placeholder={`Write a personal note or blessing for ${coupleNames} (optional)`}
            className="w-full rounded-xl border px-3 py-2 text-sm focus:outline-none"
            style={{
              backgroundColor: 'var(--bg-ivory)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-charcoal)',
            }}
          />
        </div>

        {/* Conditional >₹50,000 PAN Prompt (M1 Block 7) */}
        {needsPan && (
          <div
            data-testid="guest-checkout-pan-section"
            className="rounded-xl border p-4 space-y-2"
            style={{
              backgroundColor: 'var(--status-pending-bg)',
              borderColor: 'var(--status-pending)',
            }}
          >
            <label
              htmlFor="guest-checkout-pan-input"
              className="block text-xs font-bold"
              style={{ color: 'var(--status-pending)' }}
            >
              Donor PAN Required (Gifts above ₹50,000)
            </label>
            <p className="text-xs" style={{ color: 'var(--text-charcoal)' }}>
              Under PMLA &amp; Income-tax record guidelines, single or cumulative gifts above ₹50,000 from your mobile number require a valid 10-character PAN (e.g., ABCDE1234F). Your PAN is encrypted and visible only in the couple&rsquo;s private tax ledger.
            </p>
            <input
              id="guest-checkout-pan-input"
              data-testid="guest-checkout-pan-input"
              type="text"
              maxLength={10}
              value={guestPan}
              onChange={(e) =>
                onChangeDraft((d) => ({ ...d, guestPan: e.target.value.toUpperCase() }))
              }
              placeholder="ABCDE1234F"
              className="w-full min-h-[44px] rounded-xl border px-3 py-2 text-sm uppercase font-mono focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-charcoal)',
              }}
            />
            {showPanError && (
              <div
                data-testid="guest-checkout-pan-error"
                role="alert"
                className="text-xs font-semibold"
                style={{ color: 'var(--status-danger)' }}
              >
                Please enter a valid 10-character Indian PAN (e.g., ABCDE1234F).
              </div>
            )}
          </div>
        )}

        {/* Neutral Two-Pill Fee-Bearer Selector (M1 Block 1) */}
        <div
          className="rounded-xl border p-4 space-y-3 min-w-0"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            borderColor: 'var(--border-soft)',
          }}
        >
          <div className="text-xs font-semibold" style={{ color: 'var(--text-charcoal)' }}>
            Choose who covers the platform service fee
          </div>

          <label className="flex items-start gap-3 min-h-[44px] min-w-0 cursor-pointer">
            <input
              type="checkbox"
              data-testid="guest-checkout-fee-toggle"
              checked={feeBearer === 'GUEST'}
              onChange={(e) =>
                onChangeDraft((d) => ({
                  ...d,
                  feeBearer: e.target.checked ? 'GUEST' : 'COUPLE',
                }))
              }
              className="mt-1 h-4 w-4 shrink-0 accent-[var(--brand-primary)]"
            />
            <span className="text-xs font-medium min-w-0 flex-1 break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-charcoal)' }}>
              Cover platform fee (2.5%) so {coupleNames} receive 100% of your gift
            </span>
          </label>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 min-w-0">
            <button
              type="button"
              onClick={() => onChangeDraft((d) => ({ ...d, feeBearer: 'GUEST' }))}
              className="min-h-[48px] min-w-0 w-full rounded-xl border p-3 text-left text-xs transition cursor-pointer"
              style={{
                backgroundColor: feeBearer === 'GUEST' ? 'var(--bg-card)' : 'var(--bg-ivory)',
                borderColor: feeBearer === 'GUEST' ? 'var(--brand-primary)' : 'var(--border-soft)',
                color: 'var(--text-charcoal)',
              }}
            >
              <div className="font-semibold break-words [overflow-wrap:anywhere]">
                Guest Covers Fee (2.5% = {formatINR(guestOptionSplit.platformFeePaise)})
              </div>
              <div className="mt-0.5 tabular-money break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-muted)' }}>
                Total {formatINR(guestOptionSplit.totalPayablePaise)} • {coupleNames} receive{' '}
                {formatINR(guestOptionSplit.coupleSettlementPaise)} (100%)
              </div>
            </button>

            <button
              type="button"
              onClick={() => onChangeDraft((d) => ({ ...d, feeBearer: 'COUPLE' }))}
              className="min-h-[48px] min-w-0 w-full rounded-xl border p-3 text-left text-xs transition cursor-pointer"
              style={{
                backgroundColor: feeBearer === 'COUPLE' ? 'var(--bg-card)' : 'var(--bg-ivory)',
                borderColor: feeBearer === 'COUPLE' ? 'var(--brand-primary)' : 'var(--border-soft)',
                color: 'var(--text-charcoal)',
              }}
            >
              <div className="font-semibold break-words [overflow-wrap:anywhere]">
                Couple Covers Fee (2% = {formatINR(coupleOptionSplit.platformFeePaise)})
                {coupleOptionSplit.feeWaiverReason === 'WAIVED_CAP_REACHED'
                  ? ' (₹4,999 cap reached — waived)'
                  : coupleOptionSplit.feeWaiverReason === 'PARTIAL_CAP_APPLIED'
                    ? ' (₹4,999 cap applied)'
                    : ''}
              </div>
              <div className="mt-0.5 tabular-money break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-muted)' }}>
                Total {formatINR(coupleOptionSplit.totalPayablePaise)} • {coupleNames} receive{' '}
                {formatINR(coupleOptionSplit.coupleSettlementPaise)}
              </div>
            </button>
          </div>

          <p className="text-[11px] break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-muted)' }}>
            Couple-covered platform margin is capped at ₹4,999 across the entire wedding (plus 0.25% PA split passthrough above ₹2.5L GMV, or 0.5% step-down post-cap so large weddings stay sustainable).
          </p>
        </div>

        {/* Transparency Breakdown */}
        <div
          className="rounded-xl border p-4 space-y-2 text-xs min-w-0"
          style={{
            backgroundColor: 'var(--bg-ivory)',
            borderColor: 'var(--border-soft)',
          }}
        >
          <div className="flex items-center justify-between gap-2 min-w-0">
            <span style={{ color: 'var(--text-muted)' }}>Gift Subtotal</span>
            <span data-testid="guest-checkout-gift-subtotal" className="font-semibold tabular-money">
              {formatINR(activeSplit.giftTotalPaise)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 min-w-0">
            <span style={{ color: 'var(--text-muted)' }}>
              Platform Fee ({feeBearer === 'GUEST' ? 'Guest 2.5%' : 'Couple 2.0%'})
            </span>
            <span data-testid="guest-checkout-fee-amount" className="font-semibold tabular-money">
              {formatINR(activeSplit.platformFeePaise)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 min-w-0">
            <span style={{ color: 'var(--text-muted)' }}>Couple Receives</span>
            <span data-testid="guest-checkout-couple-receives" className="font-semibold tabular-money">
              {formatINR(activeSplit.coupleSettlementPaise)}
            </span>
          </div>
          <div
            className="flex items-center justify-between gap-2 border-t pt-2 text-sm font-bold min-w-0"
            style={{ borderColor: 'var(--border-soft)' }}
          >
            <span>Total Payable via UPI</span>
            <span data-testid="guest-checkout-total-payable" className="tabular-money" style={{ color: 'var(--brand-primary)' }}>
              {formatINR(activeSplit.totalPayablePaise)}
            </span>
          </div>

          {/* M1 Block 2 GST Notice */}
          <p data-testid="guest-checkout-gst-note" className="pt-1 text-[11px] break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-muted)' }}>
            {state.gstRegisteredMode
              ? `Platform Service Fee (incl. 18% GST • SAC 998599): ${formatINR(activeSplit.gstOnFeePaise)} included inside ${formatINR(activeSplit.platformFeePaise)} fee — 0% GST on the wedding gift principal.`
              : 'Platform Service Fee (0% GST): Currently 0% GST as the operator is below the CGST §22 registration threshold. No GST is charged or collected on your payment.'}
          </p>
        </div>

        {/* Consent & Regulatory Disclaimers (M1 Blocks 3 & 5) */}
        <div className="space-y-3 min-w-0">
          <label className="flex items-start gap-3 min-h-[44px] min-w-0 cursor-pointer text-xs">
            <input
              type="checkbox"
              data-testid="guest-checkout-consent-checkbox"
              checked={consentChecked}
              onChange={(e) =>
                onChangeDraft((d) => ({ ...d, consentChecked: e.target.checked }))
              }
              className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--brand-primary)]"
            />
            <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
              I accept the DPDP privacy notice and confirm this is a personal wedding blessing (aspirational milestone wish, not a charitable donation).
            </span>
          </label>

          <div
            data-testid="guest-checkout-disclaimer"
            className="rounded-xl border p-3 space-y-1.5 text-[11px] min-w-0"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-soft)',
              color: 'var(--text-muted)',
            }}
          >
            <div className="flex items-center gap-1.5 font-semibold min-w-0" style={{ color: 'var(--text-charcoal)' }}>
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              <span className="min-w-0 break-words [overflow-wrap:anywhere]">Zero-Custody Trust &amp; Aspirational Milestone Notice</span>
            </div>
            <p className="break-words [overflow-wrap:anywhere]">
              Varam never holds your funds. Your Bank-to-Bank UPI payment enters an RBI-authorized Payment Aggregator&rsquo;s Scheduled Commercial Bank Escrow Account (RBI/DPSS/2025-26/141) and settles directly to {coupleNames}&rsquo;s penny-drop verified bank account (T+1).
            </p>
            <p className="break-words [overflow-wrap:anywhere]">
              Goal cards represent {coupleNames}&rsquo;s personal wedding wishes, not legally restricted charitable trusts or all-or-nothing conditions. Couples receive all partial contributions directly.
            </p>
          </div>
        </div>

        {liveError && (
          <div
            data-testid="guest-checkout-error"
            role="alert"
            className="rounded-xl border p-3 text-xs font-semibold min-w-0 break-words [overflow-wrap:anywhere]"
            style={{
              backgroundColor: 'var(--status-danger-bg)',
              borderColor: 'var(--status-danger)',
              color: 'var(--status-danger)',
            }}
          >
            {liveError}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
          <button
            type="button"
            data-testid="guest-checkout-pay-upi-btn"
            disabled={giftTotalPaise <= 0}
            onClick={handlePayClick}
            className="min-h-[48px] rounded-xl px-6 py-2.5 text-sm font-semibold transition cursor-pointer flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            style={{
              backgroundColor: 'var(--brand-primary)',
              color: 'var(--text-on-primary)',
            }}
          >
            <CheckCircle2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            <span>Pay {formatINR(activeSplit.totalPayablePaise)} via UPI</span>
          </button>
        </div>
      </div>
    </div>
  );
}
