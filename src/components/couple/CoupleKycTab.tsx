import { useEffect, useState } from 'react';
import { AlertTriangle, Building2, FileCheck2, Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import { usePlatformStore } from '../../state/usePlatformStore.tsx';
import type { KycDocument, Wedding } from '../../types/platform.ts';
import { canTransitionWeddingStatus } from '../../utils/domainRules.ts';
import { StatusBadge } from '../shared/StatusBadge.tsx';

interface CoupleKycTabProps {
  wedding: Wedding;
  kycDocs: KycDocument[];
}

export function CoupleKycTab({ wedding, kycDocs }: CoupleKycTabProps) {
  const {
    simulateEmergencyBankChange,
    cancelWeddingAndRefundAll,
    coupleResubmitKyc,
  } = usePlatformStore();

  const [showEmergencyModal, setShowEmergencyModal] = useState(false);
  const [newBankMasked, setNewBankMasked] = useState('ICICI •••• 0099');
  const [newHolderName, setNewHolderName] = useState(
    wedding.payoutHolderName ?? `${wedding.brideName}`,
  );
  const [bankError, setBankError] = useState<string | null>(null);

  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  useEffect(() => {
    setShowCancelModal(false);
    setShowEmergencyModal(false);
    setBankError(null);
    setCancelError(null);
    setNewHolderName(wedding.payoutHolderName ?? wedding.brideName);
  }, [wedding.id, wedding.payoutHolderName, wedding.brideName]);

  useEffect(() => {
    if (!showEmergencyModal && !showCancelModal) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (showCancelModal) {
          setShowCancelModal(false);
        }
        if (showEmergencyModal) {
          setShowEmergencyModal(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showEmergencyModal, showCancelModal]);

  const layer1Docs = kycDocs.filter(
    (d) =>
      d.docType === 'BRIDE_PAN' ||
      d.docType === 'GROOM_PAN' ||
      d.docType === 'BRIDE_AADHAAR_SELFIE' ||
      d.docType === 'GROOM_AADHAAR_SELFIE',
  );
  const layer2Docs = kycDocs.filter((d) => d.docType === 'BANK_PENNY_DROP');
  const layer3Docs = kycDocs.filter(
    (d) => d.docType === 'VENUE_INVOICE' || d.docType === 'MARRIAGE_NOTICE',
  );

  const canEmergencyBankChange = wedding.status === 'LIVE' && wedding.bankLockedAt !== null;
  const canCancelWedding = canTransitionWeddingStatus(wedding.status, 'CANCELLED');

  const handleEmergencySubmit = () => {
    setBankError(null);
    if (!newBankMasked.trim() || !newHolderName.trim()) {
      setBankError('New masked bank account and holder name are required.');
      return;
    }
    try {
      simulateEmergencyBankChange(wedding.id, newBankMasked.trim(), newHolderName.trim());
      setShowEmergencyModal(false);
    } catch (err) {
      setBankError(err instanceof Error ? err.message : 'Unable to process emergency bank change.');
    }
  };

  const handleConfirmCancel = () => {
    setCancelError(null);
    try {
      cancelWeddingAndRefundAll(wedding.id);
      setShowCancelModal(false);
    } catch (err) {
      setCancelError(err instanceof Error ? err.message : 'Unable to cancel wedding.');
    }
  };

  return (
    <div className="space-y-6 min-w-0">
      {wedding.actionRequiredReason && (
        <div
          data-testid="couple-kyc-rejection-banner"
          role="alert"
          className="rounded-xl border p-4 flex flex-wrap items-start justify-between gap-3 text-sm min-w-0"
          style={{
            backgroundColor: 'var(--status-danger-bg)',
            borderColor: 'var(--status-danger)',
            color: 'var(--status-danger)',
          }}
        >
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <ShieldAlert className="h-5 w-5 shrink-0 mt-0.5" strokeWidth={1.5} aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <div className="font-semibold">KYC Action Required</div>
              <div className="text-xs mt-0.5 break-words [overflow-wrap:anywhere]">
                {wedding.actionRequiredReason}
              </div>
            </div>
          </div>

          {wedding.status === 'ACTION_REQUIRED' && (
            <button
              type="button"
              onClick={() => coupleResubmitKyc(wedding.id)}
              className="min-h-[40px] rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer"
              style={{
                backgroundColor: 'var(--brand-primary)',
                color: 'var(--text-on-primary)',
              }}
            >
              Re-submit for KYC Review
            </button>
          )}
        </div>
      )}

      {/* 3-Layer KYC Cards */}
      <div className="grid gap-4 md:grid-cols-3 min-w-0">
        {/* Layer 1 */}
        <div
          data-testid="couple-kyc-layer1-status"
          className="rounded-2xl border p-5 space-y-3 min-w-0"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
        >
          <div className="flex items-center gap-2 font-display text-lg font-bold">
            <ShieldCheck className="h-5 w-5" strokeWidth={1.5} style={{ color: 'var(--brand-primary)' }} aria-hidden="true" />
            <span>Layer 1: Identity (PAN &amp; DigiLocker)</span>
          </div>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Identity verification runs strictly via RBI-compliant DigiLocker / Cashfree Secure ID tokens and bank penny-drop. Varam never stores raw Aadhaar card images.
          </p>
          <ul className="space-y-1.5 text-xs">
            {layer1Docs.map((doc) => (
              <li
                key={doc.id}
                className="flex items-center justify-between rounded-lg border px-2.5 py-1.5"
                style={{ backgroundColor: 'var(--bg-ivory)', borderColor: 'var(--border-soft)' }}
              >
                <span className="font-medium">{doc.docType}</span>
                <span className="font-mono font-semibold">{doc.status}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Layer 2 */}
        <div
          data-testid="couple-kyc-layer2-status"
          className="rounded-2xl border p-5 space-y-3 min-w-0"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
        >
          <div className="flex items-center gap-2 font-display text-lg font-bold">
            <Building2 className="h-5 w-5" strokeWidth={1.5} style={{ color: 'var(--brand-primary)' }} aria-hidden="true" />
            <span>Layer 2: Bank &amp; Penny-Drop</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={wedding.pennyDropStatus} testId="couple-penny-drop-badge" />
            {wedding.bankLockedAt !== null && (
              <span
                data-testid="couple-bank-locked-badge"
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--status-settled-bg)',
                  color: 'var(--status-settled)',
                }}
              >
                <Lock className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
                Immutable Bank Lock
              </span>
            )}
          </div>

          <div className="text-xs space-y-1 min-w-0 break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-muted)' }}>
            <div>
              Holder: <strong>{wedding.payoutHolderName ?? 'Pending'}</strong>
            </div>
            <div className="font-mono">
              {wedding.bankAccountMasked ?? 'No account'} {wedding.bankIfscMasked ? `(${wedding.bankIfscMasked})` : ''}
            </div>
            {wedding.bankEmergencyFreezeUntil && (
              <div className="font-semibold" style={{ color: 'var(--status-action)' }}>
                48h Emergency Freeze active until {wedding.bankEmergencyFreezeUntil.slice(0, 16)}
              </div>
            )}
          </div>

          <ul className="space-y-1.5 text-xs min-w-0">
            {layer2Docs.map((doc) => (
              <li
                key={doc.id}
                className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 min-w-0"
                style={{ backgroundColor: 'var(--bg-ivory)', borderColor: 'var(--border-soft)' }}
              >
                <span className="font-medium min-w-0 break-all">{doc.extractedRefId}</span>
                <span className="font-mono font-semibold shrink-0">{doc.status}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Layer 3 */}
        <div
          data-testid="couple-kyc-layer3-status"
          className="rounded-2xl border p-5 space-y-3 min-w-0"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
        >
          <div className="flex items-center gap-2 font-display text-lg font-bold">
            <FileCheck2 className="h-5 w-5 shrink-0" strokeWidth={1.5} style={{ color: 'var(--brand-primary)' }} aria-hidden="true" />
            <span>Layer 3: Venue &amp; Proof</span>
          </div>
          <p className="text-xs break-all" style={{ color: 'var(--text-muted)' }}>
            Venue Fingerprint: <span className="font-mono">{wedding.venueFingerprintHash}</span>
          </p>
          <ul className="space-y-1.5 text-xs">
            {layer3Docs.map((doc) => (
              <li
                key={doc.id}
                className="flex items-center justify-between rounded-lg border px-2.5 py-1.5"
                style={{ backgroundColor: 'var(--bg-ivory)', borderColor: 'var(--border-soft)' }}
              >
                <span className="font-medium">{doc.docType}</span>
                <span className="font-mono font-semibold">{doc.status}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Security & Lifecycle Controls */}
      <div
        className="rounded-2xl border p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-soft)' }}
      >
        <div className="space-y-1 max-w-xl">
          <h3 className="font-display text-lg font-bold" style={{ color: 'var(--text-charcoal)' }}>
            Bank Security &amp; Wedding Cancellation Controls
          </h3>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Payout accounts lock permanently once LIVE. Emergency changes trigger a 48-hour payout freeze and video re-KYC. Cancelling a wedding immediately freezes gifting and refunds all unsettled blessings.
          </p>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            data-testid="couple-emergency-bank-change-btn"
            disabled={!canEmergencyBankChange}
            onClick={() => setShowEmergencyModal(true)}
            className="min-h-[44px] rounded-xl border px-4 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-charcoal)',
            }}
          >
            Emergency Bank Change
          </button>

          <button
            type="button"
            data-testid="couple-cancel-wedding-btn"
            disabled={!canCancelWedding}
            onClick={() => {
              setCancelError(null);
              setShowCancelModal(true);
            }}
            className="min-h-[44px] rounded-xl border px-4 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            style={{
              backgroundColor: 'var(--status-danger-bg)',
              borderColor: 'var(--status-danger)',
              color: 'var(--status-danger)',
            }}
          >
            Cancel Wedding &amp; Refund All
          </button>
        </div>
      </div>

      {/* Emergency Bank Change Modal */}
      {showEmergencyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="presentation">
          <div
            data-testid="couple-emergency-bank-warning-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Emergency Bank Change Security Freeze"
            className="w-full max-w-lg rounded-2xl border p-6 space-y-4"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-charcoal)',
            }}
          >
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" strokeWidth={1.5} style={{ color: 'var(--status-action)' }} aria-hidden="true" />
              <div className="space-y-1">
                <h3 className="font-display text-xl font-bold">
                  Emergency Bank Change — 48-Hour Freeze Warning
                </h3>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  Changing a locked payout account triggers an automatic <strong>48-hour payout freeze</strong>, dual-spouse verification alerts, and mandatory <strong>video re-KYC</strong> before T+1 settlements resume.
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <div className="space-y-1">
                <label htmlFor="emergency-bank-masked" className="block text-xs font-semibold">
                  New Masked Account
                </label>
                <input
                  id="emergency-bank-masked"
                  type="text"
                  value={newBankMasked}
                  onChange={(e) => setNewBankMasked(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border px-3 py-2 text-sm font-mono"
                  style={{ backgroundColor: 'var(--bg-ivory)', borderColor: 'var(--border-strong)' }}
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="emergency-holder-name" className="block text-xs font-semibold">
                  New Account Holder Name
                </label>
                <input
                  id="emergency-holder-name"
                  type="text"
                  value={newHolderName}
                  onChange={(e) => setNewHolderName(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--bg-ivory)', borderColor: 'var(--border-strong)' }}
                />
              </div>
            </div>

            {bankError && (
              <div role="alert" className="text-xs font-semibold" style={{ color: 'var(--status-danger)' }}>
                {bankError}
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowEmergencyModal(false)}
                className="min-h-[44px] rounded-xl border px-4 py-2 text-xs font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-soft)' }}
              >
                Close
              </button>
              <button
                type="button"
                onClick={handleEmergencySubmit}
                className="min-h-[44px] rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--brand-primary)', color: 'var(--text-on-primary)' }}
              >
                Initiate 48h Freeze &amp; Update
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cancel Wedding Confirmation Modal */}
      {showCancelModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="presentation">
          <div
            data-testid="couple-cancel-confirm-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Confirm Wedding Cancellation"
            className="w-full max-w-md rounded-2xl border p-6 space-y-4"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-charcoal)',
            }}
          >
            <h3 className="font-display text-xl font-bold">
              Confirm Cancellation &amp; Bulk Refund?
            </h3>
            <p className="text-xs break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-muted)' }}>
              This permanently transitions {wedding.brideName} &amp; {wedding.groomName} to{' '}
              <strong>CANCELLED</strong>, freezes all future gifts/RSVPs, and automatically refunds all unsettled CAPTURED / REFUND_REQUESTED orders.
            </p>
            {cancelError && (
              <div role="alert" className="text-xs font-semibold" style={{ color: 'var(--status-danger)' }}>
                {cancelError}
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowCancelModal(false)}
                className="min-h-[44px] rounded-xl border px-4 py-2 text-xs font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-soft)' }}
              >
                Keep Wedding Active
              </button>
              <button
                type="button"
                data-testid="couple-cancel-confirm-btn"
                onClick={handleConfirmCancel}
                className="min-h-[44px] rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--status-danger)', color: '#FFFFFF' }}
              >
                Confirm Cancellation &amp; Refund All
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
