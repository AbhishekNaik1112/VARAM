import { useState } from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert } from 'lucide-react';
import { usePlatformStore } from '../../state/usePlatformStore.tsx';
import { StatusBadge } from '../shared/StatusBadge.tsx';

export function AdminKycQueueTab() {
  const { state, adminApproveKyc, adminRejectKyc } = usePlatformStore();

  const [rejectingWeddingId, setRejectingWeddingId] = useState<string | null>(null);
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
  const [actionError, setActionError] = useState<string | null>(null);

  const queueWeddings = state.weddings
    .filter((w) => w.status === 'KYC_PENDING' || w.status === 'ACTION_REQUIRED')
    .sort((a, b) => {
      if (a.status === b.status) {
        return a.createdAt.localeCompare(b.createdAt);
      }
      return a.status === 'KYC_PENDING' ? -1 : 1;
    });

  const handleApprove = (weddingId: string) => {
    setActionError(null);
    try {
      adminApproveKyc(weddingId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to approve KYC.');
    }
  };

  const handleConfirmReject = (weddingId: string) => {
    setActionError(null);
    const reason = (rejectReasons[weddingId] ?? '').trim();
    if (!reason) {
      setActionError('Rejection reason cannot be blank.');
      return;
    }
    try {
      adminRejectKyc(weddingId, reason);
      setRejectingWeddingId(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to reject KYC.');
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-display text-xl font-bold" style={{ color: 'var(--text-charcoal)' }}>
          KYC &amp; Underwriting Queue ({queueWeddings.length})
        </h2>
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Verify penny-drop match, venue fingerprint uniqueness, and DigiLocker/PAN records before unlocking LIVE gifting.
        </p>
      </div>

      {actionError && (
        <div
          role="alert"
          className="rounded-xl border p-3 text-xs font-semibold"
          style={{
            backgroundColor: 'var(--status-danger-bg)',
            borderColor: 'var(--status-danger)',
            color: 'var(--status-danger)',
          }}
        >
          {actionError}
        </div>
      )}

      {queueWeddings.length === 0 ? (
        <div
          className="rounded-2xl border p-6 flex items-center gap-2 text-sm"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-soft)', color: 'var(--text-muted)' }}
        >
          <CheckCircle2 className="h-4 w-4" strokeWidth={1.5} style={{ color: 'var(--status-settled)' }} aria-hidden="true" />
          <span>All submitted weddings have completed KYC review.</span>
        </div>
      ) : (
        <div className="space-y-4 min-w-0">
          {queueWeddings.map((w) => {
            const docs = state.kycDocuments.filter((d) => d.weddingId === w.id);
            const hasRejectedDoc = docs.some((d) => d.status === 'REJECTED');
            const duplicateFingerprintCount = state.weddings.filter(
              (other) => other.venueFingerprintHash === w.venueFingerprintHash,
            ).length;
            const hasCollisionException = state.exceptions.some(
              (exc) =>
                exc.weddingId === w.id &&
                exc.type === 'VENUE_FINGERPRINT_COLLISION' &&
                exc.status === 'OPEN',
            );
            const hasFingerprintAlert =
              w.venueFingerprintHash.includes('collision') ||
              duplicateFingerprintCount > 1 ||
              hasCollisionException;

            const canApprove =
              w.status === 'KYC_PENDING' &&
              w.pennyDropStatus === 'MATCHED' &&
              !hasRejectedDoc;
            const canReject = w.status === 'KYC_PENDING';
            const isRejectOpen = rejectingWeddingId === w.id;
            const reasonValue = rejectReasons[w.id] ?? '';

            return (
              <div
                key={w.id}
                data-testid={`admin-kyc-card-${w.id}`}
                className="rounded-2xl border p-5 space-y-4 min-w-0"
                style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
              >
                <div className="flex flex-wrap items-start justify-between gap-3 min-w-0">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={w.status} />
                      <StatusBadge
                        status={w.pennyDropStatus}
                        testId={`admin-kyc-penny-drop-${w.id}`}
                      />
                    </div>
                    <h3 className="font-display text-xl font-bold break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-charcoal)' }}>
                      {w.brideName} &amp; {w.groomName}
                    </h3>
                    <div className="text-xs break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-muted)' }}>
                      {w.city} • {w.weddingDate} • Bank: {w.payoutHolderName ?? 'Pending'} ({w.bankAccountMasked ?? 'None'})
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      data-testid={`admin-kyc-approve-btn-${w.id}`}
                      disabled={!canApprove}
                      onClick={() => handleApprove(w.id)}
                      className="min-h-[44px] rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      style={{
                        backgroundColor: 'var(--status-settled)',
                        color: '#FFFFFF',
                      }}
                    >
                      Approve &amp; Go Live
                    </button>

                    <button
                      type="button"
                      data-testid={`admin-kyc-reject-btn-${w.id}`}
                      disabled={!canReject}
                      onClick={() =>
                        setRejectingWeddingId((prev) => (prev === w.id ? null : w.id))
                      }
                      className="min-h-[44px] rounded-xl border px-4 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      style={{
                        backgroundColor: 'var(--status-danger-bg)',
                        borderColor: 'var(--status-danger)',
                        color: 'var(--status-danger)',
                      }}
                    >
                      Reject
                    </button>
                  </div>
                </div>

                {hasFingerprintAlert && (
                  <div
                    data-testid={`admin-kyc-fingerprint-alert-${w.id}`}
                    role="alert"
                    className="rounded-xl border p-3 flex items-start gap-2.5 text-xs font-semibold min-w-0"
                    style={{
                      backgroundColor: 'var(--status-action-bg)',
                      borderColor: 'var(--status-action)',
                      color: 'var(--status-action)',
                    }}
                  >
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" strokeWidth={1.5} aria-hidden="true" />
                    <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                      Venue Fingerprint Collision Alert: {w.venueFingerprintHash} requires manual proof verification.
                    </span>
                  </div>
                )}

                {w.actionRequiredReason && (
                  <div
                    className="rounded-xl border p-3 flex items-start gap-2 text-xs min-w-0"
                    style={{
                      backgroundColor: 'var(--status-danger-bg)',
                      borderColor: 'var(--status-danger)',
                      color: 'var(--status-danger)',
                    }}
                  >
                    <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" strokeWidth={1.5} aria-hidden="true" />
                    <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                      Action Required Reason: {w.actionRequiredReason}
                    </span>
                  </div>
                )}

                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 min-w-0">
                  {docs.map((doc) => (
                    <div
                      key={doc.id}
                      className="rounded-lg border p-2.5 text-[11px] min-w-0"
                      style={{ backgroundColor: 'var(--bg-ivory)', borderColor: 'var(--border-soft)' }}
                    >
                      <div className="font-semibold break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-charcoal)' }}>
                        {doc.docType}
                      </div>
                      <div className="font-mono mt-0.5 break-all" style={{ color: 'var(--text-muted)' }}>
                        {doc.status} • {doc.extractedRefId}
                      </div>
                    </div>
                  ))}
                </div>

                {isRejectOpen && canReject && (
                  <div
                    className="rounded-xl border p-4 space-y-3"
                    style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-soft)' }}
                  >
                    <label
                      htmlFor={`admin-kyc-reject-reason-input-${w.id}`}
                      className="block text-xs font-semibold"
                    >
                      Rejection Reason *
                    </label>
                    <input
                      id={`admin-kyc-reject-reason-input-${w.id}`}
                      data-testid={`admin-kyc-reject-reason-input-${w.id}`}
                      type="text"
                      value={reasonValue}
                      onChange={(e) =>
                        setRejectReasons((prev) => ({ ...prev, [w.id]: e.target.value }))
                      }
                      placeholder="Specify missing/unreadable document or mismatch"
                      className="w-full min-h-[44px] rounded-xl border px-3 py-2 text-sm"
                      style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setRejectingWeddingId(null)}
                        className="min-h-[40px] rounded-xl border px-3.5 py-1.5 text-xs font-semibold cursor-pointer"
                        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-soft)' }}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        data-testid={`admin-kyc-reject-confirm-btn-${w.id}`}
                        disabled={!reasonValue.trim()}
                        onClick={() => handleConfirmReject(w.id)}
                        className="min-h-[40px] rounded-xl px-4 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        style={{ backgroundColor: 'var(--status-danger)', color: '#FFFFFF' }}
                      >
                        Confirm Reject
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
