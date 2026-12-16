import { usePlatformStore } from '../../state/usePlatformStore.tsx';
import { computeWeddingSummaryMetrics } from '../../utils/domainRules.ts';
import { formatINR, paiseToRupees } from '../../utils/money.ts';
import { StatusBadge } from '../shared/StatusBadge.tsx';

export function AdminHealthBoardTab() {
  const { state, selectWedding } = usePlatformStore();

  return (
    <div
      className="rounded-2xl border p-5 space-y-4 min-w-0"
      style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
    >
      <div>
        <h2 className="font-display text-xl font-bold" style={{ color: 'var(--text-charcoal)' }}>
          Multi-Wedding Live Health Board ({state.weddings.length} Weddings)
        </h2>
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Real-time portfolio monitoring across captured GMV, T+1 settlements, ₹4,999 couple fee cap utilization, and open alerts.
        </p>
      </div>

      <div className="overflow-x-auto">
        <table data-testid="admin-health-table" className="w-full text-left text-xs">
          <thead>
            <tr className="border-b" style={{ borderColor: 'var(--border-soft)', color: 'var(--text-muted)' }}>
              <th className="py-2 pr-3">Couple &amp; City</th>
              <th className="py-2 pr-3">Status</th>
              <th className="py-2 pr-3">Captured GMV</th>
              <th className="py-2 pr-3">Settled</th>
              <th className="py-2 pr-3">Platform Fee</th>
              <th className="py-2 pr-3 min-w-[200px]">₹4,999 Fee Cap</th>
              <th className="py-2 pr-3">Alerts</th>
              <th className="py-2">Inspect</th>
            </tr>
          </thead>
          <tbody>
            {state.weddings.map((w) => {
              const metrics = computeWeddingSummaryMetrics(
                w,
                state.giftOrders,
                state.rsvps,
                state.goals,
                state.goalAllocations,
              );
              const openAlertsCount = state.exceptions.filter(
                (exc) => exc.weddingId === w.id && exc.status === 'OPEN',
              ).length;
              const capNowRupees = Math.round(paiseToRupees(w.coupleFeesChargedPaise));

              return (
                <tr
                  key={w.id}
                  data-testid={`admin-health-row-${w.id}`}
                  className="border-b last:border-b-0"
                  style={{ borderColor: 'var(--border-soft)' }}
                >
                  <td className="py-3 pr-3 max-w-[200px] break-words [overflow-wrap:anywhere]">
                    <div className="font-semibold" style={{ color: 'var(--text-charcoal)' }}>
                      {w.brideName} &amp; {w.groomName}
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {w.city} • {w.weddingDate}
                    </div>
                  </td>

                  <td className="py-3 pr-3">
                    <StatusBadge
                      status={w.status}
                      testId={`admin-health-status-${w.id}`}
                    />
                  </td>

                  <td
                    data-testid={`admin-health-gmv-${w.id}`}
                    className="py-3 pr-3 tabular-money font-semibold"
                    style={{ color: 'var(--text-charcoal)' }}
                  >
                    {formatINR(metrics.capturedGmvPaise)}
                  </td>

                  <td
                    data-testid={`admin-health-settled-${w.id}`}
                    className="py-3 pr-3 tabular-money font-semibold"
                    style={{ color: 'var(--status-settled)' }}
                  >
                    {formatINR(metrics.settledPaise)}
                  </td>

                  <td
                    data-testid={`admin-health-fee-earned-${w.id}`}
                    className="py-3 pr-3 tabular-money"
                    style={{ color: 'var(--text-charcoal)' }}
                  >
                    {formatINR(metrics.platformFeeEarnedPaise)}
                  </td>

                  <td className="py-3 pr-3">
                    <div
                      data-testid={`admin-health-cap-bar-${w.id}`}
                      role="progressbar"
                      aria-label={`Fee cap for ${w.brideName} & ${w.groomName}`}
                      aria-valuenow={capNowRupees}
                      aria-valuemin={0}
                      aria-valuemax={4999}
                      className="space-y-1"
                    >
                      <div className="tabular-money text-[11px] font-semibold" style={{ color: 'var(--text-charcoal)' }}>
                        {formatINR(w.coupleFeesChargedPaise)} / ₹4,999 ({metrics.capProgressPct}%)
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/10">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${metrics.capProgressPct}%`,
                            backgroundColor: 'var(--brand-primary)',
                          }}
                        />
                      </div>
                    </div>
                  </td>

                  <td className="py-3 pr-3">
                    {openAlertsCount > 0 ? (
                      <span
                        className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                        style={{
                          backgroundColor: 'var(--status-action-bg)',
                          color: 'var(--status-action)',
                        }}
                      >
                        {openAlertsCount} open
                      </span>
                    ) : (
                      <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        Clear
                      </span>
                    )}
                  </td>

                  <td className="py-3">
                    <button
                      type="button"
                      onClick={() => selectWedding(w.id)}
                      className="min-h-[36px] rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                      style={{
                        backgroundColor:
                          state.activeWeddingId === w.id
                            ? 'var(--brand-primary)'
                            : 'var(--bg-subtle)',
                        borderColor: 'var(--border-strong)',
                        color:
                          state.activeWeddingId === w.id
                            ? 'var(--text-on-primary)'
                            : 'var(--text-charcoal)',
                      }}
                    >
                      {state.activeWeddingId === w.id ? 'Selected' : 'Select'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
