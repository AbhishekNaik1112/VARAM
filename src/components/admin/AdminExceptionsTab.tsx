import { CheckCircle2 } from 'lucide-react';
import { usePlatformStore } from '../../state/usePlatformStore.tsx';

export function AdminExceptionsTab() {
  const { state, adminResolveException } = usePlatformStore();

  const weddingMap = new Map(
    state.weddings.map((w) => [w.id, `${w.brideName} & ${w.groomName}`]),
  );

  const sortedExceptions = [...state.exceptions].sort((a, b) => {
    if (a.status !== b.status) {
      return a.status === 'OPEN' ? -1 : 1;
    }
    return b.detectedAt.localeCompare(a.detectedAt);
  });

  return (
    <div
      className="rounded-2xl border p-5 space-y-4 min-w-0"
      style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
    >
      <div>
        <h2 className="font-display text-xl font-bold" style={{ color: 'var(--text-charcoal)' }}>
          Exceptions &amp; Reconciliation Monitor ({state.exceptions.length})
        </h2>
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Reconcile STUCK_PENDING UPI intents, retry SETTLEMENT_FAILED payouts, and clear fraud/refund alerts.
        </p>
      </div>

      <div data-testid="admin-exceptions-list" className="space-y-3 min-w-0">
        {sortedExceptions.map((exc) => {
          const isOpen = exc.status === 'OPEN';
          return (
            <div
              key={exc.id}
              data-testid={`admin-exception-row-${exc.id}`}
              className="rounded-xl border p-4 flex flex-wrap items-start justify-between gap-3 min-w-0"
              style={{ backgroundColor: 'var(--bg-ivory)', borderColor: 'var(--border-soft)' }}
            >
              <div className="space-y-1 max-w-2xl min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span
                    data-testid={`admin-exception-status-${exc.id}`}
                    className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold shrink-0"
                    style={{
                      backgroundColor: isOpen ? 'var(--status-action-bg)' : 'var(--status-settled-bg)',
                      color: isOpen ? 'var(--status-action)' : 'var(--status-settled)',
                    }}
                  >
                    {exc.status}
                  </span>
                  <span
                    className="rounded px-1.5 py-0.5 text-[10px] font-bold shrink-0"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      color: 'var(--text-charcoal)',
                    }}
                  >
                    {exc.severity} • {exc.type}
                  </span>
                  <span className="text-xs font-medium min-w-0 break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-muted)' }}>
                    {weddingMap.get(exc.weddingId) ?? exc.weddingId}
                  </span>
                </div>
                <div className="text-sm font-semibold break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-charcoal)' }}>
                  {exc.title}
                </div>
                <p className="text-xs break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-muted)' }}>
                  {exc.description}
                </p>
                {exc.resolutionNote && (
                  <div className="text-xs font-medium break-words [overflow-wrap:anywhere]" style={{ color: 'var(--status-settled)' }}>
                    Resolution: {exc.resolutionNote}
                  </div>
                )}
              </div>

              {isOpen ? (
                <button
                  type="button"
                  data-testid={`admin-exception-resolve-btn-${exc.id}`}
                  onClick={() => adminResolveException(exc.id)}
                  className="min-h-[40px] rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer"
                  style={{
                    backgroundColor: 'var(--brand-primary)',
                    color: 'var(--text-on-primary)',
                  }}
                >
                  Resolve / Reconcile
                </button>
              ) : (
                <span
                  className="inline-flex items-center gap-1 text-xs font-semibold"
                  style={{ color: 'var(--status-settled)' }}
                >
                  <CheckCircle2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                  <span>Resolved</span>
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
