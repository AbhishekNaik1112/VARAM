import { useEffect, useState } from 'react';
import { CheckCircle2, FileCheck2, RotateCcw } from 'lucide-react';
import { DEMO_REFERENCE_DATE } from '../../data/seedData.ts';
import { usePlatformStore } from '../../state/usePlatformStore.tsx';
import type { Wedding, WeddingGoal } from '../../types/platform.ts';
import { isWithinTypoRefundWindow } from '../../utils/domainRules.ts';
import { formatINR } from '../../utils/money.ts';
import { QrSvg } from '../shared/QrSvg.tsx';
import { StatusBadge } from '../shared/StatusBadge.tsx';

interface GuestReceiptsTabProps {
  wedding: Wedding;
  goals: WeddingGoal[];
  selectedOrderId: string | null;
  onSelectOrderId: (orderId: string) => void;
}

export function GuestReceiptsTab({
  wedding,
  goals,
  selectedOrderId,
  onSelectOrderId,
}: GuestReceiptsTabProps) {
  const { state, requestGiftRefund } = usePlatformStore();

  const weddingOrders = state.giftOrders.filter((o) => o.weddingId === wedding.id);
  const selectedOrder =
    weddingOrders.find((o) => o.id === selectedOrderId) ?? weddingOrders[0] ?? null;

  const [showRefundForm, setShowRefundForm] = useState(false);
  const [refundReason, setRefundReason] = useState('');
  const [refundError, setRefundError] = useState<string | null>(null);

  useEffect(() => {
    setShowRefundForm(false);
    setRefundReason('');
    setRefundError(null);
  }, [wedding.id, selectedOrder?.id]);

  const coupleNames = `${wedding.brideName} & ${wedding.groomName}`;
  const goalMap = new Map(goals.map((g) => [g.id, g.title]));

  if (!selectedOrder) {
    return (
      <div
        data-testid="guest-receipt-view"
        role="region"
        aria-label="Bank UTR Transparency Receipt"
        className="rounded-2xl border p-6 text-sm"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-soft)',
          color: 'var(--text-muted)',
        }}
      >
        No gift receipts recorded yet for {coupleNames}.
      </div>
    );
  }

  const allocations = state.goalAllocations.filter((a) => a.giftOrderId === selectedOrder.id);
  const canRequestRefund =
    (selectedOrder.status === 'CAPTURED' || selectedOrder.status === 'SETTLED') &&
    isWithinTypoRefundWindow(
      selectedOrder.capturedAt ?? selectedOrder.createdAt,
      DEMO_REFERENCE_DATE,
    );

  const handleSubmitRefund = () => {
    setRefundError(null);
    if (!refundReason.trim()) {
      setRefundError('Please enter a brief reason for your typo refund request.');
      return;
    }
    try {
      requestGiftRefund(selectedOrder.id, refundReason.trim());
      setShowRefundForm(false);
      setRefundReason('');
    } catch (err) {
      setRefundError(err instanceof Error ? err.message : 'Unable to submit refund request.');
    }
  };

  return (
    <div className="space-y-6 min-w-0">
      <div
        data-testid="guest-receipt-view"
        role="region"
        aria-label="Bank UTR Transparency Receipt"
        className="rounded-2xl border p-5 sm:p-6 space-y-5 min-w-0"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-strong)',
          boxShadow: '0 2px 8px rgba(35,31,29,0.05)',
        }}
      >
        {/* Heading (M1 Block 12) */}
        <div className="flex flex-wrap items-start justify-between gap-4 min-w-0">
          <div className="space-y-1 min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <FileCheck2
                className="h-5 w-5 shrink-0"
                strokeWidth={1.5}
                style={{ color: 'var(--brand-primary)' }}
                aria-hidden="true"
              />
              <h2 className="font-display text-2xl font-bold break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-charcoal)' }}>
                {selectedOrder.status === 'FAILED'
                  ? 'UPI Blessing Attempt Failed'
                  : 'Blessing Received & Verified'}
              </h2>
            </div>
            <p className="text-sm break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-muted)' }}>
              {selectedOrder.status === 'FAILED'
                ? `No funds were debited or credited for this ${formatINR(selectedOrder.giftTotalPaise)} attempt.`
                : `Your ${formatINR(selectedOrder.giftTotalPaise)} blessing for ${coupleNames} has been verified via NPCI Bank-to-Bank UPI.`}
            </p>
          </div>

          <StatusBadge status={selectedOrder.status} testId="guest-receipt-status-badge" />
        </div>

        {/* Receipt Body + QR */}
        <div className="grid grid-cols-1 gap-5 md:grid-cols-[minmax(0,1fr)_auto] items-start min-w-0">
          <div className="space-y-4 min-w-0">
            <div
              className="rounded-xl border p-4 grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs min-w-0"
              style={{
                backgroundColor: 'var(--bg-ivory)',
                borderColor: 'var(--border-soft)',
              }}
            >
              <div className="min-w-0">
                <div style={{ color: 'var(--text-muted)' }}>Donor</div>
                <div className="font-semibold mt-0.5 break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-charcoal)' }}>
                  {selectedOrder.guestName} ({selectedOrder.relationship})
                </div>
              </div>
              <div className="min-w-0">
                <div style={{ color: 'var(--text-muted)' }}>Bank UTR</div>
                <div
                  data-testid="guest-receipt-bank-utr"
                  className="font-mono font-semibold mt-0.5 break-all"
                  style={{ color: 'var(--text-charcoal)' }}
                >
                  {selectedOrder.bankUtr ?? 'N/A (Payment Failed)'}
                </div>
              </div>
              <div className="min-w-0">
                <div style={{ color: 'var(--text-muted)' }}>Gift Allocated / Paid</div>
                <div className="font-semibold tabular-money mt-0.5 break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-charcoal)' }}>
                  {formatINR(selectedOrder.giftTotalPaise)} • Total Paid: {formatINR(selectedOrder.totalPayablePaise)}
                </div>
              </div>
              <div className="min-w-0">
                <div style={{ color: 'var(--text-muted)' }}>Service Fee ({selectedOrder.feeBearer}) &amp; Ref</div>
                <div className="font-semibold tabular-money mt-0.5 break-all" style={{ color: 'var(--text-charcoal)' }}>
                  {formatINR(selectedOrder.platformFeePaise)} • {selectedOrder.paPaymentId ?? selectedOrder.paOrderId}
                </div>
              </div>
            </div>

            {/* Allocations Breakdown */}
            <div className="space-y-2 min-w-0">
              <div className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Milestone Split Breakdown
              </div>
              <ul data-testid="guest-receipt-allocations-list" role="list" className="space-y-1.5 min-w-0">
                {allocations.map((alloc) => (
                  <li
                    key={alloc.id}
                    className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs min-w-0"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      borderColor: 'var(--border-soft)',
                    }}
                  >
                    <span className="font-medium min-w-0 flex-1 break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-charcoal)' }}>
                      {goalMap.get(alloc.goalId) ?? alloc.goalId}
                    </span>
                    <span className="font-semibold tabular-money shrink-0" style={{ color: 'var(--brand-primary)' }}>
                      {formatINR(alloc.amountPaise)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            {selectedOrder.status !== 'FAILED' && (
              <p className="text-xs break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-muted)' }}>
                Direct T+1 settlement to {coupleNames}&rsquo;s verified account ({wedding.bankAccountMasked ?? 'Verified Account'})
                {selectedOrder.settlementUtr ? ` completed (UTR: ${selectedOrder.settlementUtr}).` : ' is scheduled.'}
              </p>
            )}
          </div>

          <div className="flex flex-col items-center gap-2">
            <QrSvg
              testId="guest-receipt-qr-svg"
              value={`varam.in/${wedding.slug}/receipt/${selectedOrder.id}/${selectedOrder.bankUtr ?? 'FAILED'}`}
              size={140}
              ariaLabel={`Transparency receipt QR for ${selectedOrder.id}`}
            />
            <span className="text-[11px] font-mono" style={{ color: 'var(--text-muted)' }}>
              {selectedOrder.id}
            </span>
          </div>
        </div>

        <p
          data-testid="guest-checkout-disclaimer"
          className="text-[11px] border-t pt-3 break-words [overflow-wrap:anywhere]"
          style={{ borderColor: 'var(--border-soft)', color: 'var(--text-muted)' }}
        >
          Zero-Custody Trust (RBI/DPSS/2025-26/141): Payments route through an RBI-authorized Payment Aggregator Escrow to the couple&rsquo;s verified bank account. Goals are personal wedding wishes, not charitable trusts.
        </p>

        {/* 24h Typo Refund Flow (M1 Block 8) */}
        {canRequestRefund && (
          <div
            className="rounded-xl border p-4 space-y-3 min-w-0"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-soft)',
            }}
          >
            <p className="text-xs break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-muted)' }}>
              24-Hour Typo Protection: Accidentally entered ₹21,000 instead of ₹2,100? Submit a refund request within 24 hours from this receipt. Once approved by {coupleNames}, funds return directly to your UPI bank account via the Payment Aggregator in 3–5 business days.
            </p>

            {!showRefundForm ? (
              <button
                type="button"
                data-testid="guest-receipt-refund-btn"
                onClick={() => setShowRefundForm(true)}
                className="inline-flex items-center gap-2 min-h-[44px] rounded-xl border px-4 py-2 text-xs font-semibold cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-card)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--brand-primary)',
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                <span>Request 24h Typo Refund</span>
              </button>
            ) : (
              <div className="space-y-2.5">
                <label
                  htmlFor="guest-receipt-refund-reason-input"
                  className="block text-xs font-semibold"
                  style={{ color: 'var(--text-charcoal)' }}
                >
                  Refund Reason
                </label>
                <input
                  id="guest-receipt-refund-reason-input"
                  data-testid="guest-receipt-refund-reason-input"
                  type="text"
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  placeholder="e.g., Accidentally entered ₹20,000 instead of ₹2,000"
                  className="w-full min-h-[44px] rounded-xl border px-3 py-2 text-sm focus:outline-none"
                  style={{
                    backgroundColor: 'var(--bg-card)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-charcoal)',
                  }}
                />
                {refundError && (
                  <div role="alert" className="text-xs font-semibold" style={{ color: 'var(--status-danger)' }}>
                    {refundError}
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-testid="guest-receipt-refund-submit-btn"
                    onClick={handleSubmitRefund}
                    className="min-h-[44px] rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer"
                    style={{
                      backgroundColor: 'var(--brand-primary)',
                      color: 'var(--text-on-primary)',
                    }}
                  >
                    Submit Refund Request
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowRefundForm(false)}
                    className="min-h-[44px] rounded-xl border px-4 py-2 text-xs font-semibold cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-card)',
                      borderColor: 'var(--border-soft)',
                      color: 'var(--text-charcoal)',
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {selectedOrder.status === 'REFUND_REQUESTED' && (
          <div
            role="status"
            className="rounded-xl border p-3 flex items-center gap-2 text-xs font-semibold min-w-0"
            style={{
              backgroundColor: 'var(--status-pending-bg)',
              borderColor: 'var(--status-pending)',
              color: 'var(--status-pending)',
            }}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            <span className="min-w-0 break-words [overflow-wrap:anywhere]">
              Typo refund requested ({selectedOrder.refundReason}). Awaiting approval from {coupleNames}.
            </span>
          </div>
        )}
      </div>

      {/* Order History Selector */}
      {weddingOrders.length > 1 && (
        <div
          className="rounded-2xl border p-5 space-y-3 min-w-0"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-soft)',
          }}
        >
          <h3 className="font-display text-lg font-bold" style={{ color: 'var(--text-charcoal)' }}>
            All Blessings &amp; Receipts ({weddingOrders.length})
          </h3>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 min-w-0">
            {weddingOrders.map((ord) => {
              const isSelected = ord.id === selectedOrder.id;
              return (
                <button
                  key={ord.id}
                  type="button"
                  onClick={() => onSelectOrderId(ord.id)}
                  className="min-h-[48px] w-full min-w-0 max-w-full rounded-xl border p-3 text-left flex flex-wrap items-center justify-between gap-2 cursor-pointer"
                  style={{
                    backgroundColor: isSelected ? 'var(--bg-subtle)' : 'var(--bg-ivory)',
                    borderColor: isSelected ? 'var(--brand-primary)' : 'var(--border-soft)',
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-charcoal)' }}>
                      {ord.guestName} • <span className="tabular-money">{formatINR(ord.giftTotalPaise)}</span>
                    </div>
                    <div className="text-[11px] font-mono break-all" style={{ color: 'var(--text-muted)' }}>
                      {ord.bankUtr ?? ord.id}
                    </div>
                  </div>
                  <StatusBadge status={ord.status} />
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
