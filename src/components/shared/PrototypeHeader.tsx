import { useEffect, useState } from 'react';
import { Database, KeyRound, Palette, RotateCcw, ShieldAlert, Sparkles, UserCheck, Users } from 'lucide-react';
import { usePlatformStore } from '../../state/usePlatformStore.tsx';
import type { SurfaceMode, ThemeId } from '../../types/platform.ts';
import { AuthModal } from './AuthModal.tsx';
import { StatusBadge } from './StatusBadge.tsx';

export const THEME_OPTIONS: Array<{ id: ThemeId; label: string }> = [
  { id: 'royal_maroon_gold', label: 'Royal Maroon & Gold' },
  { id: 'modern_minimalist_ivory', label: 'Modern Minimalist Ivory' },
  { id: 'south_indian_temple_gold', label: 'South Indian Temple Gold' },
];

const SURFACE_TABS: Array<{
  id: SurfaceMode;
  label: string;
  testId: string;
  icon: typeof Users;
}> = [
  { id: 'guest', label: 'Guest Micro-Site', testId: 'nav-surface-guest', icon: Sparkles },
  { id: 'couple', label: 'Couple Dashboard', testId: 'nav-surface-couple', icon: Users },
  { id: 'admin', label: 'Admin Portal', testId: 'nav-surface-admin', icon: UserCheck },
];

interface PrototypeHeaderProps {
  effectiveTheme: ThemeId;
  onSelectTheme: (themeId: ThemeId) => void;
}

export function PrototypeHeader({
  effectiveTheme,
  onSelectTheme,
}: PrototypeHeaderProps) {
  const {
    state,
    activeWedding,
    backendStatus,
    dataMode,
    setDataMode,
    authUser,
    liveSyncError,
    clearLiveSyncError,
    loginToApi,
    logoutFromApi,
    switchActiveSurface,
    selectWedding,
    resetDemoData,
  } = usePlatformStore();

  const [showResetModal, setShowResetModal] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);

  useEffect(() => {
    if (!showResetModal) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowResetModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showResetModal]);

  const themeLabel =
    THEME_OPTIONS.find((t) => t.id === effectiveTheme)?.label ?? effectiveTheme;

  const handleConfirmReset = () => {
    resetDemoData();
    setShowResetModal(false);
  };

  return (
    <>
      <header
        data-testid="prototype-bar"
        className="sticky top-0 z-40 border-b"
        style={{
          backgroundColor: '#1F1A18',
          borderColor: '#3A302C',
          color: '#FAF6EE',
        }}
      >
        <div className="mx-auto max-w-7xl px-4 py-3 sm:px-6">
          {/* Row 1: Brand, Demo Mode Badge, Wedding Selector, Theme Switcher, Reset */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 min-w-0">
              <div className="flex items-baseline gap-2">
                <span className="font-display text-xl font-bold tracking-tight text-amber-200">
                  Varam
                </span>
                <span className="text-xs text-stone-300 hidden sm:inline">
                  Verified Wedding Micro-Sites &amp; Next-Chapter Blessings
                </span>
              </div>

              <span
                data-testid="nav-demo-banner"
                className="inline-flex items-center gap-1.5 max-w-full rounded-2xl sm:rounded-full border border-amber-400/40 bg-amber-950/60 px-3 py-1 text-xs font-medium text-amber-100"
              >
                <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
                <span className="break-words">Interactive Prototype — Simulated Data Only (No Live Payments/DB)</span>
              </span>
              {backendStatus === 'connected' && (
                <>
                  <span
                    data-testid="nav-api-status"
                    className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-950/70 px-2.5 py-1 text-[11px] font-semibold text-emerald-200"
                  >
                    D1 Live API Connected
                  </span>
                  <button
                    type="button"
                    data-testid="nav-mode-toggle"
                    onClick={() => setDataMode(dataMode === 'live' ? 'demo' : 'live')}
                    className={`inline-flex items-center gap-1.5 min-h-[34px] rounded-md border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                      dataMode === 'live'
                        ? 'border-emerald-400 bg-emerald-700/80 text-white'
                        : 'border-stone-500 bg-stone-800 text-stone-200 hover:bg-stone-700'
                    }`}
                  >
                    <Database className="h-3 w-3" aria-hidden="true" />
                    <span>{dataMode === 'live' ? 'Mode: Live D1' : 'Mode: Demo'}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="nav-auth-btn"
                    onClick={() => setShowAuthModal(true)}
                    className="inline-flex items-center gap-1.5 min-h-[34px] rounded-md border border-stone-500 bg-stone-800 px-2.5 py-1 text-[11px] font-semibold text-stone-100 hover:bg-stone-700 cursor-pointer"
                  >
                    <KeyRound className="h-3 w-3 text-amber-300" aria-hidden="true" />
                    <span>{authUser ? `${authUser.fullName} (${authUser.role})` : 'Sign In'}</span>
                  </button>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto min-w-0">
              <div className="flex items-center gap-2 min-w-0 max-w-full flex-1 sm:flex-initial">
                <label htmlFor="nav-wedding-selector" className="sr-only">
                  Select Wedding
                </label>
                <select
                  id="nav-wedding-selector"
                  data-testid="nav-wedding-selector"
                  aria-label="Select Wedding"
                  value={activeWedding.id}
                  onChange={(e) => selectWedding(e.target.value)}
                  className="min-w-0 max-w-full flex-1 sm:flex-initial sm:w-auto min-h-[40px] rounded-md border border-stone-600 bg-stone-800 px-2.5 py-1.5 text-xs font-medium text-stone-100 focus:border-amber-400 focus:outline-none truncate"
                >
                  {state.weddings.map((wedding) => (
                    <option key={wedding.id} value={wedding.id}>
                      {wedding.brideName} &amp; {wedding.groomName} ({wedding.status})
                    </option>
                  ))}
                </select>
                <StatusBadge status={activeWedding.status} testId="nav-active-wedding-status" />
              </div>

              <div className="flex items-center gap-2 min-w-0 max-w-full">
                <Palette className="h-3.5 w-3.5 shrink-0 text-amber-300" strokeWidth={1.5} aria-hidden="true" />
                <label htmlFor="nav-theme-selector" className="sr-only">
                  Wedding Theme
                </label>
                <select
                  id="nav-theme-selector"
                  data-testid="theme-select"
                  aria-label="Wedding Theme"
                  value={effectiveTheme}
                  onChange={(e) => onSelectTheme(e.target.value as ThemeId)}
                  className="min-w-0 max-w-full w-full sm:w-auto min-h-[40px] rounded-md border border-stone-600 bg-stone-800 px-2.5 py-1.5 text-xs font-medium text-stone-100 focus:border-amber-400 focus:outline-none"
                >
                  {THEME_OPTIONS.map((theme) => (
                    <option key={theme.id} value={theme.id}>
                      {theme.label}
                    </option>
                  ))}
                </select>
                <span
                  data-testid="active-theme-badge"
                  className="hidden xl:inline-flex items-center rounded-md border border-stone-600 bg-stone-800/80 px-2 py-1 text-[11px] text-amber-200 whitespace-nowrap"
                >
                  {themeLabel}
                </span>
              </div>

              <button
                type="button"
                data-testid="nav-demo-reset-btn"
                onClick={() => setShowResetModal(true)}
                className="inline-flex items-center gap-1.5 min-h-[40px] rounded-md border border-stone-500 bg-stone-800 px-3 py-1.5 text-xs font-semibold text-stone-100 transition hover:bg-stone-700 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                Reset Demo Data
              </button>
            </div>
          </div>

          {/* Row 2: Surface Switcher */}
          <nav
            aria-label="Prototype Surface Switcher"
            className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-stone-700/70 pt-2.5"
          >
            <div
              role="tablist"
              aria-label="Platform Surfaces"
              data-testid="nav-surface-tabs"
              className="flex flex-wrap items-center gap-2"
            >
              {SURFACE_TABS.map((tab) => {
                const Icon = tab.icon;
                const isActive = state.activeSurface === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    data-testid={tab.testId}
                    aria-selected={isActive}
                    onClick={() => switchActiveSurface(tab.id)}
                    className={`inline-flex items-center gap-2 min-h-[40px] rounded-lg px-3.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                      isActive
                        ? 'bg-amber-300 text-stone-950'
                        : 'bg-stone-800 text-stone-200 hover:bg-stone-700 hover:text-white'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="text-[11px] text-stone-300 min-w-0 max-w-full break-all">
              Share Link:{' '}
              <span className="font-mono text-amber-200">varam.in/{activeWedding.slug}</span>
            </div>
          </nav>

          {liveSyncError && (
            <div
              data-testid="live-api-error-banner"
              role="alert"
              className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-rose-400/50 bg-rose-950/80 px-3 py-2 text-xs text-rose-100"
            >
              <span>{liveSyncError}</span>
              <button
                type="button"
                onClick={clearLiveSyncError}
                className="underline text-[11px] font-semibold cursor-pointer shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}
        </div>
      </header>

      <AuthModal
        open={showAuthModal}
        authUser={authUser}
        onLogin={loginToApi}
        onLogout={logoutFromApi}
        onClose={() => setShowAuthModal(false)}
      />

      {showResetModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="presentation"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Reset Demo Data"
            className="w-full max-w-md rounded-2xl border p-6 space-y-4"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-charcoal)',
              boxShadow: '0 2px 8px rgba(35,31,29,0.08)',
            }}
          >
            <h2 className="font-display text-xl font-bold">Reset Demo Data?</h2>
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
              This restores all 6 weddings, RSVPs, goals, Shagun ledger entries, KYC statuses, and audit logs back to the initial simulated baseline.
            </p>
            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowResetModal(false)}
                className="min-h-[44px] rounded-lg border px-4 py-2 text-xs font-semibold cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-soft)',
                  color: 'var(--text-charcoal)',
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="nav-demo-reset-confirm-btn"
                onClick={handleConfirmReset}
                className="min-h-[44px] rounded-lg px-4 py-2 text-xs font-semibold cursor-pointer"
                style={{
                  backgroundColor: 'var(--brand-primary)',
                  color: 'var(--text-on-primary)',
                }}
              >
                Confirm Reset
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
