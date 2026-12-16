import { useEffect, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react';
import {
  CalendarHeart,
  FileCheck2,
  Gift,
  Lock,
  MapPin,
  Palette,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { EMPTY_GUEST_CHECKOUT_DRAFT, type GuestCheckoutDraft } from '../../App.tsx';
import { DEMO_REFERENCE_DATE } from '../../data/seedData.ts';
import { usePlatformStore } from '../../state/usePlatformStore.tsx';
import type { ThemeId } from '../../types/platform.ts';
import {
  canAcceptGifts,
  computeEvenSplitCart,
  computeWeddingSummaryMetrics,
  verifyPin,
} from '../../utils/domainRules.ts';
import { THEME_OPTIONS } from '../shared/PrototypeHeader.tsx';
import { StatusBadge } from '../shared/StatusBadge.tsx';
import { GuestCheckoutFlow } from './GuestCheckoutFlow.tsx';
import { GuestGiftingTab } from './GuestGiftingTab.tsx';
import { GuestItineraryTab } from './GuestItineraryTab.tsx';
import { GuestReceiptsTab } from './GuestReceiptsTab.tsx';
import { GuestRsvpTab } from './GuestRsvpTab.tsx';

type GuestSubTab = 'itinerary' | 'rsvp' | 'gifting' | 'receipts';

interface GuestSurfaceShellProps {
  effectiveTheme: ThemeId;
  onSelectTheme: (themeId: ThemeId) => void;
  unlockedKeys: Record<string, boolean>;
  setUnlockedKeys: Dispatch<SetStateAction<Record<string, boolean>>>;
  cartByWedding: Record<string, Record<string, number>>;
  setCartByWedding: Dispatch<SetStateAction<Record<string, Record<string, number>>>>;
  receiptOrderByWedding: Record<string, string>;
  setReceiptOrderByWedding: Dispatch<SetStateAction<Record<string, string>>>;
  checkoutDraftByWedding: Record<string, GuestCheckoutDraft>;
  setCheckoutDraftByWedding: Dispatch<SetStateAction<Record<string, GuestCheckoutDraft>>>;
}

export function GuestSurfaceShell({
  effectiveTheme,
  onSelectTheme,
  unlockedKeys,
  setUnlockedKeys,
  cartByWedding,
  setCartByWedding,
  receiptOrderByWedding,
  setReceiptOrderByWedding,
  checkoutDraftByWedding,
  setCheckoutDraftByWedding,
}: GuestSurfaceShellProps) {
  const { state, activeWedding } = usePlatformStore();

  const [activeTab, setActiveTab] = useState<GuestSubTab>('itinerary');
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [showCheckoutFlow, setShowCheckoutFlow] = useState(false);

  useEffect(() => {
    setPinInput('');
    setPinError(null);
    setShowCheckoutFlow(false);
  }, [activeWedding.id, activeWedding.pinHash]);

  const pinLockKey = `${activeWedding.id}:${activeWedding.pinHash ?? ''}`;
  const isPinLocked = activeWedding.pinHash !== null && !unlockedKeys[pinLockKey];

  const handlePinSubmit = (e: FormEvent) => {
    e.preventDefault();
    setPinError(null);
    const trimmed = pinInput.trim();
    if (!/^\d{4}$/.test(trimmed)) {
      setPinError('Please enter a valid 4-digit numeric PIN.');
      return;
    }
    if (!verifyPin(trimmed, activeWedding.pinHash)) {
      setPinError('Incorrect invite PIN. Please check your invitation and try again.');
      return;
    }
    setUnlockedKeys((prev) => ({ ...prev, [pinLockKey]: true }));
    setPinInput('');
  };

  const weddingEvents = state.events
    .filter((e) => e.weddingId === activeWedding.id)
    .sort((a, b) => a.displayOrder - b.displayOrder);

  const weddingGoals = state.goals
    .filter((g) => g.weddingId === activeWedding.id && g.isActive)
    .sort((a, b) => a.displayOrder - b.displayOrder);

  const metrics = computeWeddingSummaryMetrics(
    activeWedding,
    state.giftOrders,
    state.rsvps,
    state.goals,
    state.goalAllocations,
  );

  const giftWindow = canAcceptGifts(activeWedding, DEMO_REFERENCE_DATE);
  const currentCart = cartByWedding[activeWedding.id] ?? {};

  const handleChangeGoalAmount = (goalId: string, amountPaise: number) => {
    setCartByWedding((prev) => {
      const nextWeddingCart = { ...(prev[activeWedding.id] ?? {}) };
      if (amountPaise <= 0) {
        delete nextWeddingCart[goalId];
      } else {
        nextWeddingCart[goalId] = amountPaise;
      }
      return { ...prev, [activeWedding.id]: nextWeddingCart };
    });
  };

  const handleSplitEvenly = () => {
    if (weddingGoals.length === 0) {
      return;
    }
    const nextCart = computeEvenSplitCart(
      weddingGoals.map((g) => g.id),
      currentCart,
    );
    setCartByWedding((prev) => ({ ...prev, [activeWedding.id]: nextCart }));
  };

  const checkoutAllocations = weddingGoals
    .filter((g) => (currentCart[g.id] ?? 0) > 0)
    .map((g) => ({ goalId: g.id, amountPaise: currentCart[g.id] }));

  const currentDraft = checkoutDraftByWedding[activeWedding.id] ?? EMPTY_GUEST_CHECKOUT_DRAFT;

  const handleChangeDraft = (
    updater: (prev: GuestCheckoutDraft) => GuestCheckoutDraft,
  ) => {
    setCheckoutDraftByWedding((prev) => {
      const existing = prev[activeWedding.id] ?? EMPTY_GUEST_CHECKOUT_DRAFT;
      return { ...prev, [activeWedding.id]: updater(existing) };
    });
  };

  const handleOrderCreated = (orderId: string) => {
    setShowCheckoutFlow(false);
    setCartByWedding((prev) => ({ ...prev, [activeWedding.id]: {} }));
    setCheckoutDraftByWedding((prev) => {
      const next = { ...prev };
      delete next[activeWedding.id];
      return next;
    });
    setReceiptOrderByWedding((prev) => ({ ...prev, [activeWedding.id]: orderId }));
    setActiveTab('receipts');
  };

  return (
    <section
      data-testid="guest-microsite-root"
      data-theme={effectiveTheme}
      aria-label="Guest Micro-Site"
      className="mx-auto max-w-5xl px-4 py-6 sm:px-6 space-y-6 min-w-0 overflow-x-clip"
      style={{
        backgroundColor: 'var(--bg-ivory)',
        color: 'var(--text-charcoal)',
      }}
    >
      {isPinLocked ? (
        <div
          data-testid="guest-pin-gate"
          role="region"
          aria-label="Invite PIN Gate"
          className="mx-auto max-w-md rounded-2xl border p-6 sm:p-8 space-y-5 my-8"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-strong)',
            boxShadow: '0 2px 8px rgba(35,31,29,0.05)',
          }}
        >
          <div className="flex items-center gap-2.5">
            <div
              className="rounded-xl border p-2.5"
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-strong)' }}
            >
              <Lock className="h-5 w-5" strokeWidth={1.5} style={{ color: 'var(--brand-primary)' }} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-2xl font-bold break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-charcoal)' }}>
                {activeWedding.brideName} &amp; {activeWedding.groomName}
              </h1>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                4-Digit Invite PIN Protected Micro-Site
              </p>
            </div>
          </div>

          <form onSubmit={handlePinSubmit} noValidate className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="guest-pin-input"
                className="block text-xs font-semibold"
                style={{ color: 'var(--text-charcoal)' }}
              >
                Enter 4-Digit Invite PIN
              </label>
              <input
                id="guest-pin-input"
                data-testid="guest-pin-input"
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="4-digit PIN"
                className="w-full min-h-[48px] rounded-xl border px-3.5 py-2 text-base font-mono tracking-widest focus:outline-none"
                style={{
                  backgroundColor: 'var(--bg-ivory)',
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-charcoal)',
                }}
              />
            </div>

            {pinError && (
              <div
                data-testid="guest-pin-error"
                role="alert"
                className="rounded-xl border p-3 text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--status-danger-bg)',
                  borderColor: 'var(--status-danger)',
                  color: 'var(--status-danger)',
                }}
              >
                {pinError}
              </div>
            )}

            <button
              type="submit"
              data-testid="guest-pin-submit-btn"
              className="w-full min-h-[48px] rounded-xl px-4 py-2.5 text-sm font-semibold cursor-pointer"
              style={{
                backgroundColor: 'var(--brand-primary)',
                color: 'var(--text-on-primary)',
              }}
            >
              Unlock Invitation
            </button>
          </form>
        </div>
      ) : (
        <>
          {/* Hero Invitation Card with Double-Rule Heirloom Border */}
          <div
            className="rounded-2xl border p-1.5"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-strong)',
              boxShadow: '0 2px 8px rgba(35,31,29,0.05)',
            }}
          >
            <div
              className="rounded-xl border p-5 sm:p-7 space-y-5"
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-soft)',
              }}
            >
              <div className="flex flex-wrap items-start justify-between gap-4 min-w-0">
                <div className="space-y-2.5 max-w-2xl min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <StatusBadge status={activeWedding.status} />
                    <span
                      className="inline-flex items-center gap-1 max-w-full rounded-full px-2.5 py-0.5 text-xs font-medium break-words [overflow-wrap:anywhere]"
                      style={{
                        backgroundColor: 'var(--bg-subtle)',
                        color: 'var(--text-charcoal)',
                      }}
                    >
                      <ShieldCheck className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                      <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                        {activeWedding.pennyDropStatus === 'MATCHED'
                          ? `Verified Couple • ${activeWedding.bankAccountMasked}`
                          : 'Verification In Progress'}
                      </span>
                    </span>
                  </div>

                  <h1
                    data-testid="guest-hero-couple-names"
                    className="font-display text-3xl sm:text-4xl font-bold break-words [overflow-wrap:anywhere]"
                    style={{ color: 'var(--text-charcoal)' }}
                  >
                    {activeWedding.brideName} &amp; {activeWedding.groomName}
                  </h1>

                  <div
                    data-testid="guest-hero-meta"
                    className="flex flex-wrap items-center gap-4 text-sm min-w-0"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <CalendarHeart
                        className="h-4 w-4 shrink-0"
                        strokeWidth={1.5}
                        style={{ color: 'var(--brand-primary)' }}
                        aria-hidden="true"
                      />
                      <span>{activeWedding.weddingDate}</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5 min-w-0 max-w-full">
                      <MapPin
                        className="h-4 w-4 shrink-0"
                        strokeWidth={1.5}
                        style={{ color: 'var(--brand-primary)' }}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 break-words [overflow-wrap:anywhere]">{activeWedding.city}</span>
                    </span>
                    <span className="font-mono text-xs min-w-0 break-all">varam.in/{activeWedding.slug}</span>
                  </div>

                  {activeWedding.storySubtitle && (
                    <p className="pt-1 text-sm leading-relaxed break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-muted)' }}>
                      {activeWedding.storySubtitle}
                    </p>
                  )}
                </div>

                {/* Geometric Arch Accent & Theme Switcher */}
                <div className="space-y-3 w-full sm:w-auto">
                  <div
                    data-testid="guest-theme-switcher"
                    role="group"
                    aria-label="Theme Switcher"
                    className="rounded-xl border p-3 space-y-2"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      borderColor: 'var(--border-soft)',
                    }}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--text-charcoal)' }}>
                      <Palette className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                      <span>Micro-Site Theme</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {THEME_OPTIONS.map((t) => {
                        const isSelected = effectiveTheme === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            data-testid={`guest-theme-option-${t.id}`}
                            aria-pressed={isSelected}
                            onClick={() => onSelectTheme(t.id)}
                            className="min-h-[44px] rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition cursor-pointer"
                            style={{
                              backgroundColor: isSelected ? 'var(--brand-primary)' : 'var(--bg-card)',
                              borderColor: isSelected ? 'var(--brand-primary)' : 'var(--border-strong)',
                              color: isSelected ? 'var(--text-on-primary)' : 'var(--text-charcoal)',
                            }}
                          >
                            {t.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* 4 Sub-Tabs */}
          <div
            role="tablist"
            aria-label="Guest Micro-Site Sections"
            className="flex flex-wrap gap-2 border-b pb-3"
            style={{ borderColor: 'var(--border-soft)' }}
          >
            <button
              type="button"
              role="tab"
              data-testid="guest-tab-itinerary"
              aria-selected={activeTab === 'itinerary'}
              onClick={() => setActiveTab('itinerary')}
              className="inline-flex items-center gap-2 min-h-[44px] rounded-xl border px-4 py-2 text-xs font-semibold cursor-pointer"
              style={{
                backgroundColor: activeTab === 'itinerary' ? 'var(--brand-primary)' : 'var(--bg-card)',
                borderColor: activeTab === 'itinerary' ? 'var(--brand-primary)' : 'var(--border-soft)',
                color: activeTab === 'itinerary' ? 'var(--text-on-primary)' : 'var(--text-charcoal)',
              }}
            >
              <CalendarHeart className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              <span>Itinerary ({weddingEvents.length})</span>
            </button>

            <button
              type="button"
              role="tab"
              data-testid="guest-tab-rsvp"
              aria-selected={activeTab === 'rsvp'}
              onClick={() => setActiveTab('rsvp')}
              className="inline-flex items-center gap-2 min-h-[44px] rounded-xl border px-4 py-2 text-xs font-semibold cursor-pointer"
              style={{
                backgroundColor: activeTab === 'rsvp' ? 'var(--brand-primary)' : 'var(--bg-card)',
                borderColor: activeTab === 'rsvp' ? 'var(--brand-primary)' : 'var(--border-soft)',
                color: activeTab === 'rsvp' ? 'var(--text-on-primary)' : 'var(--text-charcoal)',
              }}
            >
              <Users className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              <span>1-Tap RSVP</span>
            </button>

            <button
              type="button"
              role="tab"
              data-testid="guest-tab-gifting"
              aria-selected={activeTab === 'gifting'}
              onClick={() => setActiveTab('gifting')}
              className="inline-flex items-center gap-2 min-h-[44px] rounded-xl border px-4 py-2 text-xs font-semibold cursor-pointer"
              style={{
                backgroundColor: activeTab === 'gifting' ? 'var(--brand-primary)' : 'var(--bg-card)',
                borderColor: activeTab === 'gifting' ? 'var(--brand-primary)' : 'var(--border-soft)',
                color: activeTab === 'gifting' ? 'var(--text-on-primary)' : 'var(--text-charcoal)',
              }}
            >
              <Gift className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              <span>Bless Our Next Chapter ({weddingGoals.length}/5)</span>
            </button>

            <button
              type="button"
              role="tab"
              data-testid="guest-tab-receipts"
              aria-selected={activeTab === 'receipts'}
              onClick={() => setActiveTab('receipts')}
              className="inline-flex items-center gap-2 min-h-[44px] rounded-xl border px-4 py-2 text-xs font-semibold cursor-pointer"
              style={{
                backgroundColor: activeTab === 'receipts' ? 'var(--brand-primary)' : 'var(--bg-card)',
                borderColor: activeTab === 'receipts' ? 'var(--brand-primary)' : 'var(--border-soft)',
                color: activeTab === 'receipts' ? 'var(--text-on-primary)' : 'var(--text-charcoal)',
              }}
            >
              <FileCheck2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              <span>My Receipts &amp; Transparency</span>
            </button>
          </div>

          {activeTab === 'itinerary' && <GuestItineraryTab events={weddingEvents} />}
          {activeTab === 'rsvp' && <GuestRsvpTab wedding={activeWedding} events={weddingEvents} />}
          {activeTab === 'gifting' && (
            <GuestGiftingTab
              wedding={activeWedding}
              goals={weddingGoals}
              goalRaisedPaiseMap={metrics.goalRaisedPaiseMap}
              giftAllowed={giftWindow.allowed}
              giftBlockedReason={giftWindow.reason}
              cartPaiseByGoal={currentCart}
              onChangeGoalAmount={handleChangeGoalAmount}
              onSplitEvenly={handleSplitEvenly}
              onProceedToCheckout={() => setShowCheckoutFlow(true)}
            />
          )}
          {activeTab === 'receipts' && (
            <GuestReceiptsTab
              wedding={activeWedding}
              goals={state.goals.filter((g) => g.weddingId === activeWedding.id)}
              selectedOrderId={receiptOrderByWedding[activeWedding.id] ?? null}
              onSelectOrderId={(id) =>
                setReceiptOrderByWedding((prev) => ({ ...prev, [activeWedding.id]: id }))
              }
            />
          )}

          {showCheckoutFlow && (checkoutAllocations.length > 0 || weddingGoals.length > 0) && (
            <GuestCheckoutFlow
              wedding={activeWedding}
              goals={weddingGoals}
              cartPaiseByGoal={currentCart}
              initialGoalIds={checkoutAllocations.map((a) => a.goalId)}
              onChangeGoalAmount={handleChangeGoalAmount}
              draft={currentDraft}
              onChangeDraft={handleChangeDraft}
              onClose={() => setShowCheckoutFlow(false)}
              onOrderCreated={handleOrderCreated}
            />
          )}
        </>
      )}
    </section>
  );
}
