import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Clock,
  IndianRupee,
  ShieldCheck,
} from 'lucide-react';
import { usePlatformStore } from '../../state/usePlatformStore.tsx';
import { computeWeddingSummaryMetrics } from '../../utils/domainRules.ts';
import { formatINR } from '../../utils/money.ts';
import { AdminExceptionsTab } from './AdminExceptionsTab.tsx';
import { AdminHealthBoardTab } from './AdminHealthBoardTab.tsx';
import { AdminKycQueueTab } from './AdminKycQueueTab.tsx';
import { AdminSchedulerTab } from './AdminSchedulerTab.tsx';

type AdminTab = 'kyc_queue' | 'health_board' | 'exceptions' | 'scheduler';

export function AdminSurfaceShell() {
  const { state, toggleGstRegisteredMode } = usePlatformStore();
  const [activeTab, setActiveTab] = useState<AdminTab>('kyc_queue');

  const kycQueueCount = state.weddings.filter(
    (w) => w.status === 'KYC_PENDING' || w.status === 'ACTION_REQUIRED',
  ).length;
  const openExceptions = state.exceptions.filter((e) => e.status === 'OPEN');

  const portfolioSummaries = state.weddings.map((wedding) => ({
    wedding,
    metrics: computeWeddingSummaryMetrics(
      wedding,
      state.giftOrders,
      state.rsvps,
      state.goals,
      state.goalAllocations,
    ),
  }));

  const totalCapturedGmv = portfolioSummaries.reduce(
    (sum, item) => sum + item.metrics.capturedGmvPaise,
    0,
  );
  const totalPlatformFees = portfolioSummaries.reduce(
    (sum, item) => sum + item.metrics.platformFeeEarnedPaise,
    0,
  );

  const dpdpCandidates = state.weddings.filter(
    (w) => w.status === 'LOCKED' || w.status === 'CANCELLED',
  );

  return (
    <section
      data-testid="admin-portal-root"
      aria-label="Operator Admin Portal"
      className="mx-auto max-w-6xl px-4 py-6 sm:px-6 space-y-6 min-w-0 overflow-x-clip"
    >
      {/* Header + GST Toggle */}
      <div
        className="rounded-2xl border p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4 min-w-0"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-strong)',
          boxShadow: '0 2px 8px rgba(35,31,29,0.05)',
        }}
      >
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-2xl sm:text-3xl font-bold break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-charcoal)' }}>
            Operator Admin — Multi-Wedding Verification &amp; Health Board
          </h1>
          <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
            Managing {state.weddings.length} simultaneous weddings across KYC underwriting, PA split settlements, exceptions, and DPDP compliance.
          </p>
        </div>

        <label
          className="inline-flex items-center gap-2.5 min-h-[44px] rounded-xl border px-3.5 py-2 text-xs font-semibold cursor-pointer"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            borderColor: 'var(--border-soft)',
            color: 'var(--text-charcoal)',
          }}
        >
          <input
            type="checkbox"
            data-testid="gst-mode-toggle"
            checked={state.gstRegisteredMode}
            onChange={(e) => toggleGstRegisteredMode(e.target.checked)}
            className="h-4 w-4 accent-[var(--brand-primary)]"
          />
          <span>18% Inclusive GST Mode ({state.gstRegisteredMode ? 'Registered' : 'Pre-GST Exempt'})</span>
        </label>
      </div>

      {/* Portfolio KPIs */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="rounded-xl border p-4" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-soft)' }}>
          <div className="flex items-center justify-between text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            <span>Total Weddings</span>
            <ShieldCheck className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          </div>
          <div className="mt-1 text-2xl font-bold tabular-money" style={{ color: 'var(--text-charcoal)' }}>
            {state.weddings.length}
          </div>
          <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
            {kycQueueCount} in KYC / Action Queue
          </div>
        </div>

        <div className="rounded-xl border p-4" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-soft)' }}>
          <div className="flex items-center justify-between text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            <span>Portfolio Captured GMV</span>
            <IndianRupee className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          </div>
          <div className="mt-1 text-2xl font-bold tabular-money" style={{ color: 'var(--brand-primary)' }}>
            {formatINR(totalCapturedGmv)}
          </div>
          <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
            Across all active &amp; locked weddings
          </div>
        </div>

        <div className="rounded-xl border p-4" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-soft)' }}>
          <div className="flex items-center justify-between text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            <span>Platform Fee Earned</span>
            <IndianRupee className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          </div>
          <div className="mt-1 text-2xl font-bold tabular-money" style={{ color: 'var(--text-charcoal)' }}>
            {formatINR(totalPlatformFees)}
          </div>
          <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
            {state.gstRegisteredMode ? 'Includes 18% GST share' : '0% Pre-GST mode'}
          </div>
        </div>

        <div className="rounded-xl border p-4" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-soft)' }}>
          <div className="flex items-center justify-between text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            <span>Open Exceptions</span>
            <AlertTriangle className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          </div>
          <div className="mt-1 text-2xl font-bold tabular-money" style={{ color: 'var(--status-danger)' }}>
            {openExceptions.length}
          </div>
          <div className="text-[11px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
            {dpdpCandidates.length} wedding(s) in DPDP purge window
          </div>
        </div>
      </div>

      {/* 4 Tabs */}
      <div
        role="tablist"
        aria-label="Admin Portal Sections"
        className="flex flex-wrap gap-2 border-b pb-3"
        style={{ borderColor: 'var(--border-soft)' }}
      >
        <button
          type="button"
          role="tab"
          data-testid="admin-tab-kyc-queue"
          aria-selected={activeTab === 'kyc_queue'}
          onClick={() => setActiveTab('kyc_queue')}
          className="inline-flex items-center gap-2 min-h-[44px] rounded-xl border px-4 py-2 text-xs font-semibold cursor-pointer"
          style={{
            backgroundColor: activeTab === 'kyc_queue' ? 'var(--brand-primary)' : 'var(--bg-card)',
            borderColor: activeTab === 'kyc_queue' ? 'var(--brand-primary)' : 'var(--border-soft)',
            color: activeTab === 'kyc_queue' ? 'var(--text-on-primary)' : 'var(--text-charcoal)',
          }}
        >
          <ShieldCheck className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          <span>KYC Approval Queue ({kycQueueCount})</span>
        </button>

        <button
          type="button"
          role="tab"
          data-testid="admin-tab-health-board"
          aria-selected={activeTab === 'health_board'}
          onClick={() => setActiveTab('health_board')}
          className="inline-flex items-center gap-2 min-h-[44px] rounded-xl border px-4 py-2 text-xs font-semibold cursor-pointer"
          style={{
            backgroundColor: activeTab === 'health_board' ? 'var(--brand-primary)' : 'var(--bg-card)',
            borderColor: activeTab === 'health_board' ? 'var(--brand-primary)' : 'var(--border-soft)',
            color: activeTab === 'health_board' ? 'var(--text-on-primary)' : 'var(--text-charcoal)',
          }}
        >
          <Activity className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          <span>Multi-Wedding Health Board</span>
        </button>

        <button
          type="button"
          role="tab"
          data-testid="admin-tab-exceptions"
          aria-selected={activeTab === 'exceptions'}
          onClick={() => setActiveTab('exceptions')}
          className="inline-flex items-center gap-2 min-h-[44px] rounded-xl border px-4 py-2 text-xs font-semibold cursor-pointer"
          style={{
            backgroundColor: activeTab === 'exceptions' ? 'var(--brand-primary)' : 'var(--bg-card)',
            borderColor: activeTab === 'exceptions' ? 'var(--brand-primary)' : 'var(--border-soft)',
            color: activeTab === 'exceptions' ? 'var(--text-on-primary)' : 'var(--text-charcoal)',
          }}
        >
          <AlertTriangle className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          <span>Exceptions Monitor ({openExceptions.length})</span>
        </button>

        <button
          type="button"
          role="tab"
          data-testid="admin-tab-scheduler"
          aria-selected={activeTab === 'scheduler'}
          onClick={() => setActiveTab('scheduler')}
          className="inline-flex items-center gap-2 min-h-[44px] rounded-xl border px-4 py-2 text-xs font-semibold cursor-pointer"
          style={{
            backgroundColor: activeTab === 'scheduler' ? 'var(--brand-primary)' : 'var(--bg-card)',
            borderColor: activeTab === 'scheduler' ? 'var(--brand-primary)' : 'var(--border-soft)',
            color: activeTab === 'scheduler' ? 'var(--text-on-primary)' : 'var(--text-charcoal)',
          }}
        >
          <Clock className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          <span>Auto-Lock &amp; DPDP Scheduler</span>
        </button>
      </div>

      {activeTab === 'kyc_queue' && <AdminKycQueueTab />}
      {activeTab === 'health_board' && <AdminHealthBoardTab />}
      {activeTab === 'exceptions' && <AdminExceptionsTab />}
      {activeTab === 'scheduler' && <AdminSchedulerTab />}
    </section>
  );
}
