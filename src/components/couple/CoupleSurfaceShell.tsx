import { useState } from 'react';
import {
  FileSpreadsheet,
  Lock,
  QrCode,
  ShieldCheck,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { usePlatformStore } from '../../state/usePlatformStore.tsx';
import { computeWeddingSummaryMetrics, isBankAccountMutable } from '../../utils/domainRules.ts';
import { formatINR } from '../../utils/money.ts';
import { StatusBadge } from '../shared/StatusBadge.tsx';
import { CoupleBuilderTab } from './CoupleBuilderTab.tsx';
import { CoupleKycTab } from './CoupleKycTab.tsx';
import { CoupleLedgerTab } from './CoupleLedgerTab.tsx';
import { CoupleRsvpTab } from './CoupleRsvpTab.tsx';
import { CoupleShareTab } from './CoupleShareTab.tsx';

type CoupleTab = 'builder' | 'kyc' | 'ledger' | 'rsvps' | 'share';

export function CoupleSurfaceShell() {
  const { state, activeWedding } = usePlatformStore();
  const [activeTab, setActiveTab] = useState<CoupleTab>('builder');

  const metrics = computeWeddingSummaryMetrics(
    activeWedding,
    state.giftOrders,
    state.rsvps,
    state.goals,
    state.goalAllocations,
  );

  const weddingEvents = state.events.filter((e) => e.weddingId === activeWedding.id);
  const weddingGoals = state.goals.filter((g) => g.weddingId === activeWedding.id);
  const weddingOrders = state.giftOrders.filter((o) => o.weddingId === activeWedding.id);
  const weddingRsvps = state.rsvps.filter((r) => r.weddingId === activeWedding.id);
  const weddingKycDocs = state.kycDocuments.filter((d) => d.weddingId === activeWedding.id);
  const bankMutable = isBankAccountMutable(activeWedding);

  return (
    <section
      data-testid="couple-dashboard-root"
      aria-label="Couple Dashboard"
      className="mx-auto max-w-6xl px-4 py-6 sm:px-6 space-y-6 min-w-0 overflow-x-clip"
    >
      {/* Couple Header */}
      <div
        className="rounded-2xl border p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4 min-w-0"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-strong)',
          boxShadow: '0 2px 8px rgba(35,31,29,0.05)',
        }}
      >
        <div className="space-y-1.5 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={activeWedding.status} testId="couple-status-badge" />
            <StatusBadge status={activeWedding.pennyDropStatus} />
            <span
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium"
              style={{
                backgroundColor: bankMutable ? 'var(--status-pending-bg)' : 'var(--status-settled-bg)',
                color: bankMutable ? 'var(--status-pending)' : 'var(--status-settled)',
              }}
            >
              <Lock className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
              {bankMutable ? 'Bank Editable (Pre-LIVE)' : 'Immutable Bank Lock'}
            </span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-charcoal)' }}>
            Couple Dashboard — {activeWedding.brideName} &amp; {activeWedding.groomName}
          </h1>
          <p className="text-xs break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-muted)' }}>
            varam.in/{activeWedding.slug} • {activeWedding.weddingDate} • {activeWedding.city}
          </p>
        </div>

        <div
          className="rounded-xl border px-4 py-3 min-w-0 sm:min-w-[240px] w-full sm:w-auto"
          style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-soft)' }}
        >
          <div className="flex items-center justify-between text-xs font-semibold" style={{ color: 'var(--text-charcoal)' }}>
            <span>Couple ₹4,999 Fee Cap</span>
            <span className="tabular-money">{metrics.capProgressPct}%</span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-black/10">
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${metrics.capProgressPct}%`,
                backgroundColor: 'var(--brand-primary)',
              }}
            />
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[11px]" style={{ color: 'var(--text-muted)' }}>
            <span className="tabular-money">
              Charged: {formatINR(activeWedding.coupleFeesChargedPaise)}
            </span>
            <span className="tabular-money">
              Remaining: {formatINR(metrics.remainingCapPaise)}
            </span>
          </div>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="rounded-xl border p-4" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-soft)' }}>
          <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            Gifts Captured
          </div>
          <div
            data-testid="couple-stats-gmv"
            className="mt-1 text-xl font-bold tabular-money"
            style={{ color: 'var(--text-charcoal)' }}
          >
            {formatINR(metrics.capturedGmvPaise)}
          </div>
        </div>

        <div className="rounded-xl border p-4" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-soft)' }}>
          <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            Settled to Bank
          </div>
          <div
            data-testid="couple-stats-settled"
            className="mt-1 text-xl font-bold tabular-money"
            style={{ color: 'var(--status-settled)' }}
          >
            {formatINR(metrics.settledPaise)}
          </div>
        </div>

        <div className="rounded-xl border p-4" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-soft)' }}>
          <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            Confirmed RSVPs
          </div>
          <div
            data-testid="couple-stats-rsvp-count"
            className="mt-1 text-xl font-bold tabular-money"
            style={{ color: 'var(--text-charcoal)' }}
          >
            {metrics.totalHeadcount} Guests ({metrics.rsvpCount} RSVPs)
          </div>
        </div>

        <div className="rounded-xl border p-4" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-soft)' }}>
          <div className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
            Fee Cap Usage
          </div>
          <div
            data-testid="couple-stats-fee-cap"
            className="mt-1 text-xl font-bold tabular-money"
            style={{ color: 'var(--brand-primary)' }}
          >
            {formatINR(activeWedding.coupleFeesChargedPaise)} / ₹4,999
          </div>
        </div>
      </div>

      {/* 5 Tabs */}
      <div
        role="tablist"
        aria-label="Couple Dashboard Sections"
        className="flex flex-wrap gap-2 border-b pb-3"
        style={{ borderColor: 'var(--border-soft)' }}
      >
        <button
          type="button"
          role="tab"
          data-testid="couple-tab-builder"
          aria-selected={activeTab === 'builder'}
          onClick={() => setActiveTab('builder')}
          className="inline-flex items-center gap-2 min-h-[44px] rounded-xl border px-4 py-2 text-xs font-semibold cursor-pointer"
          style={{
            backgroundColor: activeTab === 'builder' ? 'var(--brand-primary)' : 'var(--bg-card)',
            borderColor: activeTab === 'builder' ? 'var(--brand-primary)' : 'var(--border-soft)',
            color: activeTab === 'builder' ? 'var(--text-on-primary)' : 'var(--text-charcoal)',
          }}
        >
          <SlidersHorizontal className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          <span>Site Builder &amp; Goals</span>
        </button>

        <button
          type="button"
          role="tab"
          data-testid="couple-tab-kyc"
          aria-selected={activeTab === 'kyc'}
          onClick={() => setActiveTab('kyc')}
          className="inline-flex items-center gap-2 min-h-[44px] rounded-xl border px-4 py-2 text-xs font-semibold cursor-pointer"
          style={{
            backgroundColor: activeTab === 'kyc' ? 'var(--brand-primary)' : 'var(--bg-card)',
            borderColor: activeTab === 'kyc' ? 'var(--brand-primary)' : 'var(--border-soft)',
            color: activeTab === 'kyc' ? 'var(--text-on-primary)' : 'var(--text-charcoal)',
          }}
        >
          <ShieldCheck className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          <span>KYC, Bank &amp; Status</span>
        </button>

        <button
          type="button"
          role="tab"
          data-testid="couple-tab-ledger"
          aria-selected={activeTab === 'ledger'}
          onClick={() => setActiveTab('ledger')}
          className="inline-flex items-center gap-2 min-h-[44px] rounded-xl border px-4 py-2 text-xs font-semibold cursor-pointer"
          style={{
            backgroundColor: activeTab === 'ledger' ? 'var(--brand-primary)' : 'var(--bg-card)',
            borderColor: activeTab === 'ledger' ? 'var(--brand-primary)' : 'var(--border-soft)',
            color: activeTab === 'ledger' ? 'var(--text-on-primary)' : 'var(--text-charcoal)',
          }}
        >
          <FileSpreadsheet className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          <span>Digital Shagun Ledger</span>
        </button>

        <button
          type="button"
          role="tab"
          data-testid="couple-tab-rsvps"
          aria-selected={activeTab === 'rsvps'}
          onClick={() => setActiveTab('rsvps')}
          className="inline-flex items-center gap-2 min-h-[44px] rounded-xl border px-4 py-2 text-xs font-semibold cursor-pointer"
          style={{
            backgroundColor: activeTab === 'rsvps' ? 'var(--brand-primary)' : 'var(--bg-card)',
            borderColor: activeTab === 'rsvps' ? 'var(--brand-primary)' : 'var(--border-soft)',
            color: activeTab === 'rsvps' ? 'var(--text-on-primary)' : 'var(--text-charcoal)',
          }}
        >
          <Users className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          <span>RSVP Tracker</span>
        </button>

        <button
          type="button"
          role="tab"
          data-testid="couple-tab-share"
          aria-selected={activeTab === 'share'}
          onClick={() => setActiveTab('share')}
          className="inline-flex items-center gap-2 min-h-[44px] rounded-xl border px-4 py-2 text-xs font-semibold cursor-pointer"
          style={{
            backgroundColor: activeTab === 'share' ? 'var(--brand-primary)' : 'var(--bg-card)',
            borderColor: activeTab === 'share' ? 'var(--brand-primary)' : 'var(--border-soft)',
            color: activeTab === 'share' ? 'var(--text-on-primary)' : 'var(--text-charcoal)',
          }}
        >
          <QrCode className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          <span>Monogram QR &amp; WhatsApp Share</span>
        </button>
      </div>

      {activeTab === 'builder' && (
        <CoupleBuilderTab
          wedding={activeWedding}
          events={weddingEvents}
          goals={weddingGoals}
          goalRaisedPaiseMap={metrics.goalRaisedPaiseMap}
        />
      )}
      {activeTab === 'kyc' && (
        <CoupleKycTab wedding={activeWedding} kycDocs={weddingKycDocs} />
      )}
      {activeTab === 'ledger' && (
        <CoupleLedgerTab
          wedding={activeWedding}
          orders={weddingOrders}
          goals={weddingGoals}
          allocations={state.goalAllocations}
        />
      )}
      {activeTab === 'rsvps' && (
        <CoupleRsvpTab
          rsvps={weddingRsvps}
          events={weddingEvents}
          totalHeadcount={metrics.totalHeadcount}
        />
      )}
      {activeTab === 'share' && <CoupleShareTab wedding={activeWedding} />}
    </section>
  );
}
