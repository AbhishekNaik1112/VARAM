import { useEffect, useState } from 'react';
import {
  Car,
  Compass,
  Gift,
  HandHeart,
  Heart,
  Home,
  Palette,
  Plane,
  ShieldAlert,
  Sparkles,
  Utensils,
} from 'lucide-react';
import type { GoalIconKey, Wedding, WeddingGoal } from '../../types/platform.ts';
import {
  formatINR,
  MAX_INPUT_RUPEES,
  paiseToRupees,
  rupeesToPaise,
} from '../../utils/money.ts';

const QUICK_AMOUNTS_RUPEES = [501, 1001, 2100, 5001] as const;

function GoalIcon({ iconKey }: { iconKey: GoalIconKey }) {
  const props = {
    className: 'h-5 w-5 shrink-0',
    strokeWidth: 1.5,
    style: { color: 'var(--brand-primary)' },
    'aria-hidden': true as const,
  };
  switch (iconKey) {
    case 'honeymoon':
      return <Plane {...props} />;
    case 'car':
      return <Car {...props} />;
    case 'home':
      return <Home {...props} />;
    case 'kitchen':
      return <Utensils {...props} />;
    case 'date_night':
      return <Heart {...props} />;
    case 'art':
      return <Palette {...props} />;
    case 'wellness':
      return <Sparkles {...props} />;
    case 'charity':
      return <HandHeart {...props} />;
    case 'travel':
      return <Compass {...props} />;
    default:
      return <Gift {...props} />;
  }
}

interface GuestGiftingTabProps {
  wedding: Wedding;
  goals: WeddingGoal[];
  goalRaisedPaiseMap: Record<string, number>;
  giftAllowed: boolean;
  giftBlockedReason?: string;
  cartPaiseByGoal: Record<string, number>;
  onChangeGoalAmount: (goalId: string, amountPaise: number) => void;
  onSplitEvenly: () => void;
  onProceedToCheckout: () => void;
}

export function GuestGiftingTab({
  wedding,
  goals,
  goalRaisedPaiseMap,
  giftAllowed,
  giftBlockedReason,
  cartPaiseByGoal,
  onChangeGoalAmount,
  onSplitEvenly,
  onProceedToCheckout,
}: GuestGiftingTabProps) {
  const [draftValues, setDraftValues] = useState<
    Record<string, { raw: string; paise: number }>
  >({});

  useEffect(() => {
    setDraftValues({});
  }, [wedding.id]);

  const activeGoals = [...goals]
    .filter((g) => g.isActive)
    .sort((a, b) => a.displayOrder - b.displayOrder)
    .slice(0, 5);

  const selectedEntries = activeGoals.filter((g) => (cartPaiseByGoal[g.id] ?? 0) > 0);
  const giftTotalPaise = selectedEntries.reduce(
    (sum, g) => sum + (cartPaiseByGoal[g.id] ?? 0),
    0,
  );

  const clearGoalDraft = (goalId: string) => {
    setDraftValues((prev) => {
      if (!(goalId in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[goalId];
      return next;
    });
  };

  const handleAmountChange = (goalId: string, rawValue: string) => {
    if (rawValue.trim() === '') {
      clearGoalDraft(goalId);
      onChangeGoalAmount(goalId, 0);
      return;
    }
    const parsed = Number(rawValue);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setDraftValues((prev) => ({ ...prev, [goalId]: { raw: rawValue, paise: 0 } }));
      onChangeGoalAmount(goalId, 0);
      return;
    }
    const clamped = Math.min(MAX_INPUT_RUPEES, parsed);
    const nextPaise = rupeesToPaise(Math.round(clamped));
    const displayRaw = parsed > MAX_INPUT_RUPEES ? String(MAX_INPUT_RUPEES) : rawValue;
    setDraftValues((prev) => ({
      ...prev,
      [goalId]: { raw: displayRaw, paise: nextPaise },
    }));
    onChangeGoalAmount(goalId, nextPaise);
  };

  const handleSplitClick = () => {
    setDraftValues({});
    onSplitEvenly();
  };

  return (
    <div className="space-y-5 pb-24 min-w-0">
      {/* Header (M1 Block 11) */}
      <div className="flex flex-wrap items-end justify-between gap-4 min-w-0">
        <div className="max-w-2xl space-y-1 min-w-0 flex-1">
          <h2 className="font-display text-2xl font-bold" style={{ color: 'var(--text-charcoal)' }}>
            Bless Our Next Chapter
          </h2>
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            Choose one or more milestones below and enter any auspicious amount—or tap &ldquo;Split Evenly&rdquo; to bless all milestones with one simple UPI payment.
          </p>
        </div>

        <button
          type="button"
          disabled={!giftAllowed || activeGoals.length === 0}
          onClick={handleSplitClick}
          className="min-h-[44px] rounded-xl border px-4 py-2 text-xs font-semibold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            borderColor: 'var(--border-strong)',
            color: 'var(--brand-primary)',
          }}
        >
          Split Evenly Across All Goals
        </button>
      </div>

      {/* Non-LIVE Gifting Disabled Banner */}
      {!giftAllowed && (
        <div
          data-testid="guest-gifting-status-banner"
          role="status"
          className="rounded-xl border p-4 flex items-start gap-3 text-sm"
          style={{
            backgroundColor: 'var(--status-pending-bg)',
            borderColor: 'var(--status-pending)',
            color: 'var(--status-pending)',
          }}
        >
          <ShieldAlert className="h-5 w-5 shrink-0 mt-0.5" strokeWidth={1.5} aria-hidden="true" />
          <div>
            <div className="font-semibold">Digital Shagun Currently Disabled</div>
            <div className="text-xs mt-0.5">
              {giftBlockedReason ?? `Blessings are accepted only when the wedding is LIVE (${wedding.status}).`}
            </div>
          </div>
        </div>
      )}

      {/* Goals Grid (Max 5) */}
      {activeGoals.length === 0 ? (
        <div
          className="rounded-2xl border p-6 text-sm"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-soft)',
            color: 'var(--text-muted)',
          }}
        >
          No active milestones are listed yet for {wedding.brideName} &amp; {wedding.groomName}.
        </div>
      ) : (
        <div data-testid="guest-goals-grid" className="grid gap-4 md:grid-cols-2 min-w-0">
          {activeGoals.map((goal) => {
            const raisedPaise = goalRaisedPaiseMap[goal.id] ?? 0;
            const currentPaise = cartPaiseByGoal[goal.id] ?? 0;
            const draft = draftValues[goal.id];
            const currentRupees =
              draft && draft.paise === currentPaise
                ? draft.raw
                : currentPaise > 0
                  ? String(Math.round(paiseToRupees(currentPaise)))
                  : '';
            const pct =
              goal.targetPaise && goal.targetPaise > 0
                ? Math.min(100, Math.round((raisedPaise / goal.targetPaise) * 100))
                : 0;

            return (
              <div
                key={goal.id}
                data-testid={`guest-goal-card-${goal.id}`}
                className="rounded-2xl border p-5 flex flex-col justify-between gap-4 min-w-0"
                style={{
                  backgroundColor: 'var(--bg-card)',
                  borderColor: currentPaise > 0 ? 'var(--brand-primary)' : 'var(--border-strong)',
                  boxShadow: '0 2px 8px rgba(35,31,29,0.05)',
                }}
              >
                <div className="space-y-3 min-w-0">
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className="rounded-xl border p-2.5 shrink-0"
                      style={{
                        backgroundColor: 'var(--bg-subtle)',
                        borderColor: 'var(--border-soft)',
                      }}
                    >
                      <GoalIcon iconKey={goal.iconKey} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3
                        className="font-display text-lg font-bold break-words [overflow-wrap:anywhere]"
                        style={{ color: 'var(--text-charcoal)' }}
                      >
                        {goal.title}
                      </h3>
                      <p
                        className="text-xs mt-0.5 break-words [overflow-wrap:anywhere]"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {goal.description}
                      </p>
                    </div>
                  </div>

                  {wedding.showGoalProgress && (
                    <div
                      data-testid={`guest-goal-progress-${goal.id}`}
                      role="progressbar"
                      aria-label={`${goal.title} progress`}
                      aria-valuenow={Math.round(paiseToRupees(raisedPaise))}
                      aria-valuemin={0}
                      aria-valuemax={
                        goal.targetPaise ? Math.round(paiseToRupees(goal.targetPaise)) : undefined
                      }
                      className="space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-xs font-semibold tabular-money">
                        <span style={{ color: 'var(--brand-primary)' }}>
                          {formatINR(raisedPaise)}
                          {goal.targetPaise ? ` / ${formatINR(goal.targetPaise)}` : ' raised'}
                        </span>
                        {goal.targetPaise ? (
                          <span style={{ color: 'var(--text-muted)' }}>{pct}%</span>
                        ) : null}
                      </div>
                      <div
                        className="h-2 w-full overflow-hidden rounded-full"
                        style={{ backgroundColor: 'var(--bg-subtle)' }}
                      >
                        <div
                          className="h-full rounded-full transition-all duration-200"
                          style={{
                            width: `${pct}%`,
                            backgroundColor: 'var(--brand-primary)',
                          }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Amount Controls */}
                <div className="space-y-2.5 pt-2 border-t" style={{ borderColor: 'var(--border-soft)' }}>
                  <div className="flex flex-wrap gap-2">
                    {QUICK_AMOUNTS_RUPEES.map((amt) => {
                      const isSelected = currentPaise === rupeesToPaise(amt);
                      return (
                        <button
                          key={amt}
                          type="button"
                          disabled={!giftAllowed}
                          onClick={() => {
                            clearGoalDraft(goal.id);
                            onChangeGoalAmount(goal.id, rupeesToPaise(amt));
                          }}
                          className="min-h-[44px] rounded-xl border px-3 py-1.5 text-xs font-semibold tabular-money transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                          style={{
                            backgroundColor: isSelected ? 'var(--brand-primary)' : 'var(--bg-subtle)',
                            borderColor: isSelected ? 'var(--brand-primary)' : 'var(--border-soft)',
                            color: isSelected ? 'var(--text-on-primary)' : 'var(--text-charcoal)',
                          }}
                        >
                          {formatINR(rupeesToPaise(amt))}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-2">
                    <label
                      htmlFor={`goal-amount-${goal.id}`}
                      className="text-xs font-semibold shrink-0"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      Custom ₹
                    </label>
                    <input
                      id={`goal-amount-${goal.id}`}
                      data-testid={`guest-goal-amount-input-${goal.id}`}
                      type="number"
                      min={0}
                      max={MAX_INPUT_RUPEES}
                      step={1}
                      disabled={!giftAllowed}
                      value={currentRupees}
                      onChange={(e) => handleAmountChange(goal.id, e.target.value)}
                      onBlur={() => clearGoalDraft(goal.id)}
                      placeholder="Enter amount in ₹"
                      aria-label={`Gift amount in INR for ${goal.title}`}
                      className="w-full min-h-[44px] rounded-xl border px-3 py-2 text-sm tabular-money focus:outline-none disabled:opacity-50"
                      style={{
                        backgroundColor: 'var(--bg-ivory)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-charcoal)',
                      }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Sticky Multi-Goal Cart Footer (M1 Block 11 + bullet separator) */}
      <div
        data-testid="guest-cart-footer"
        role="region"
        aria-label="Blessing Cart Summary"
        className="sticky bottom-2 z-30 rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 backdrop-blur-md min-w-0"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-strong)',
          boxShadow: '0 2px 8px rgba(35,31,29,0.08)',
        }}
      >
        <div
          data-testid="guest-cart-summary"
          className="text-sm font-semibold tabular-money min-w-0 break-words [overflow-wrap:anywhere]"
          style={{ color: 'var(--text-charcoal)' }}
        >
          {selectedEntries.length} Goals Selected • Gift Total: {formatINR(giftTotalPaise)}
        </div>

        <button
          type="button"
          data-testid="guest-cart-proceed-btn"
          disabled={!giftAllowed || giftTotalPaise <= 0}
          onClick={onProceedToCheckout}
          className="min-h-[48px] rounded-xl px-5 py-2.5 text-sm font-semibold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          style={{
            backgroundColor: 'var(--brand-primary)',
            color: 'var(--text-on-primary)',
          }}
        >
          Proceed to Bless →
        </button>
      </div>
    </div>
  );
}
