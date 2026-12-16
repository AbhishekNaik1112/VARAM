import { useEffect, useState } from 'react';
import { DEMO_REFERENCE_DATE } from '../../data/seedData.ts';
import { usePlatformStore } from '../../state/usePlatformStore.tsx';
import { isDpdpRawKycPurgeDue } from '../../utils/domainRules.ts';
import { StatusBadge } from '../shared/StatusBadge.tsx';

export function AdminSchedulerTab() {
  const {
    state,
    adminShiftWeddingDate,
    adminTriggerAutoLock,
    adminPurgeExpiredKyc,
  } = usePlatformStore();

  const [dateDrafts, setDateDrafts] = useState<Record<string, string>>({});
  const [schedulerFeedback, setSchedulerFeedback] = useState<string | null>(null);
  const [schedulerError, setSchedulerError] = useState<string | null>(null);

  useEffect(() => {
    const next: Record<string, string> = {};
    for (const w of state.weddings) {
      next[w.id] = w.weddingDate;
    }
    setDateDrafts(next);
  }, [state.weddings]);

  const handleShiftDate = (weddingId: string) => {
    setSchedulerFeedback(null);
    setSchedulerError(null);
    const targetDate = dateDrafts[weddingId] ?? '';
    try {
      adminShiftWeddingDate(weddingId, targetDate);
      setSchedulerFeedback(`Shifted wedding date for ${weddingId} to ${targetDate} and recalculated T-30/T+15/T+45 windows.`);
    } catch (err) {
      setSchedulerError(err instanceof Error ? err.message : 'Unable to shift wedding date.');
    }
  };

  const handleAutoLock = (weddingId: string) => {
    setSchedulerFeedback(null);
    setSchedulerError(null);
    try {
      adminTriggerAutoLock(weddingId);
      setSchedulerFeedback(`Auto-locked wedding ${weddingId} (T+15 post-wedding freeze).`);
    } catch (err) {
      setSchedulerError(err instanceof Error ? err.message : 'Unable to trigger auto-lock.');
    }
  };

  const handleDpdpPurge = (weddingId: string) => {
    setSchedulerFeedback(null);
    setSchedulerError(null);
    try {
      adminPurgeExpiredKyc(weddingId);
      setSchedulerFeedback(`Purged raw KYC files for ${weddingId} while retaining extracted refs and 1-year audit logs.`);
    } catch (err) {
      setSchedulerError(err instanceof Error ? err.message : 'Unable to run DPDP purge.');
    }
  };

  return (
    <div className="space-y-6">
      <div
        className="rounded-2xl border p-5 space-y-4 min-w-0"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
      >
        <div>
          <h2 className="font-display text-xl font-bold" style={{ color: 'var(--text-charcoal)' }}>
            Auto-Lock &amp; DPDP Retention Scheduler
          </h2>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Shift postponed wedding dates (recomputing T-30..T+15 windows), trigger T+15 auto-locks, and run DPDP 30-day raw-KYC purges (retaining 1-year audit logs).
          </p>
        </div>

        {schedulerError && (
          <div
            role="alert"
            className="rounded-xl border p-3 text-xs font-semibold"
            style={{
              backgroundColor: 'var(--status-danger-bg)',
              borderColor: 'var(--status-danger)',
              color: 'var(--status-danger)',
            }}
          >
            {schedulerError}
          </div>
        )}

        {schedulerFeedback && (
          <div
            role="status"
            className="rounded-xl border p-3 text-xs font-semibold"
            style={{
              backgroundColor: 'var(--status-settled-bg)',
              borderColor: 'var(--status-settled)',
              color: 'var(--status-settled)',
            }}
          >
            {schedulerFeedback}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b" style={{ borderColor: 'var(--border-soft)', color: 'var(--text-muted)' }}>
                <th className="py-2 pr-3">Wedding</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Shift Wedding Date</th>
                <th className="py-2 pr-3">Auto-Lock (T+15)</th>
                <th className="py-2 pr-3">DPDP Raw-KYC Status</th>
                <th className="py-2">DPDP Purge</th>
              </tr>
            </thead>
            <tbody>
              {state.weddings.map((w) => {
                const isTerminal = w.status === 'LOCKED' || w.status === 'CANCELLED';
                const purgeDue = isDpdpRawKycPurgeDue(w, DEMO_REFERENCE_DATE);
                const dpdpLabel = w.kycRawPurgedAt
                  ? `PURGED (${w.kycRawPurgedAt.slice(0, 10)})`
                  : purgeDue
                    ? 'PURGE DUE'
                    : `Scheduled ${w.kycRawPurgeScheduledAt?.slice(0, 10) ?? 'N/A'}`;

                return (
                  <tr
                    key={w.id}
                    data-testid={`admin-scheduler-row-${w.id}`}
                    className="border-b last:border-b-0 align-middle"
                    style={{ borderColor: 'var(--border-soft)' }}
                  >
                    <td className="py-3 pr-3 max-w-[200px] break-words [overflow-wrap:anywhere]">
                      <div className="font-semibold" style={{ color: 'var(--text-charcoal)' }}>
                        {w.brideName} &amp; {w.groomName}
                      </div>
                      <div className="text-[11px] font-mono" style={{ color: 'var(--text-muted)' }}>
                        Closes: {w.giftingClosesAt.slice(0, 10)}
                      </div>
                    </td>

                    <td className="py-3 pr-3">
                      <StatusBadge status={w.status} />
                    </td>

                    <td className="py-3 pr-3">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="date"
                          aria-label={`New Wedding Date for ${w.brideName} & ${w.groomName}`}
                          data-testid={`admin-scheduler-date-shift-input-${w.id}`}
                          disabled={isTerminal}
                          value={dateDrafts[w.id] ?? w.weddingDate}
                          onChange={(e) =>
                            setDateDrafts((prev) => ({ ...prev, [w.id]: e.target.value }))
                          }
                          className="min-h-[36px] rounded-lg border px-2 py-1 text-xs font-mono disabled:opacity-50"
                          style={{ backgroundColor: 'var(--bg-ivory)', borderColor: 'var(--border-strong)' }}
                        />
                        <button
                          type="button"
                          data-testid={`admin-scheduler-date-shift-btn-${w.id}`}
                          disabled={isTerminal}
                          onClick={() => handleShiftDate(w.id)}
                          className="min-h-[36px] rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                          style={{
                            backgroundColor: 'var(--bg-subtle)',
                            borderColor: 'var(--border-strong)',
                            color: 'var(--text-charcoal)',
                          }}
                        >
                          Shift Date
                        </button>
                      </div>
                    </td>

                    <td className="py-3 pr-3">
                      <button
                        type="button"
                        data-testid={`admin-scheduler-autolock-btn-${w.id}`}
                        disabled={w.status !== 'LIVE'}
                        onClick={() => handleAutoLock(w.id)}
                        className="min-h-[36px] rounded-lg border px-3 py-1 text-[11px] font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                        style={{
                          backgroundColor: 'var(--bg-subtle)',
                          borderColor: 'var(--border-strong)',
                          color: 'var(--brand-primary)',
                        }}
                      >
                        Trigger Auto-Lock
                      </button>
                    </td>

                    <td
                      data-testid={`admin-scheduler-dpdp-status-${w.id}`}
                      className="py-3 pr-3 font-mono text-[11px] font-semibold"
                      style={{
                        color: w.kycRawPurgedAt ? 'var(--status-settled)' : 'var(--text-muted)',
                      }}
                    >
                      {dpdpLabel}
                    </td>

                    <td className="py-3">
                      <button
                        type="button"
                        data-testid={`admin-scheduler-dpdp-purge-btn-${w.id}`}
                        disabled={!isTerminal || w.kycRawPurgedAt !== null}
                        onClick={() => handleDpdpPurge(w.id)}
                        className="min-h-[36px] rounded-lg px-3 py-1 text-[11px] font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                        style={{
                          backgroundColor: 'var(--brand-primary)',
                          color: 'var(--text-on-primary)',
                        }}
                      >
                        Run DPDP Purge
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* 1-Year Retained Audit Logs */}
      <div
        className="rounded-2xl border p-5 space-y-3"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-soft)' }}
      >
        <h3 className="font-display text-lg font-bold" style={{ color: 'var(--text-charcoal)' }}>
          1-Year Retained Audit Logs ({state.auditLogs.length} entries)
        </h3>
        <div className="space-y-2">
          {state.auditLogs.slice(0, 12).map((log) => (
            <div
              key={log.id}
              className="rounded-lg border px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2"
              style={{ backgroundColor: 'var(--bg-ivory)', borderColor: 'var(--border-soft)' }}
            >
              <div>
                <span className="font-mono font-semibold" style={{ color: 'var(--brand-primary)' }}>
                  {log.action}
                </span>{' '}
                <span style={{ color: 'var(--text-muted)' }}>
                  ({log.actorRole}
                  {log.weddingId ? ` • ${log.weddingId}` : ''})
                </span>
              </div>
              <span className="font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {log.createdAt}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
