import { useEffect, useState } from 'react';
import { Plus, Trash2, Edit2 } from 'lucide-react';
import { usePlatformStore } from '../../state/usePlatformStore.tsx';
import type {
  GoalDisplayOrder,
  GoalIconKey,
  ThemeId,
  Wedding,
  WeddingEvent,
  WeddingGoal,
} from '../../types/platform.ts';
import { sanitizeHttpUrl } from '../../utils/domainRules.ts';
import {
  formatINR,
  MAX_INPUT_RUPEES,
  paiseToRupees,
  rupeesToPaise,
} from '../../utils/money.ts';
import { THEME_OPTIONS } from '../shared/PrototypeHeader.tsx';

const GOAL_ICON_OPTIONS: Array<{ key: GoalIconKey; label: string }> = [
  { key: 'honeymoon', label: 'Honeymoon' },
  { key: 'home', label: 'First Home' },
  { key: 'car', label: 'Car / Mobility' },
  { key: 'kitchen', label: 'Kitchen & Dining' },
  { key: 'date_night', label: 'Date Nights' },
  { key: 'art', label: 'Art & Decor' },
  { key: 'wellness', label: 'Wellness' },
  { key: 'charity', label: 'Charitable Giving' },
  { key: 'travel', label: 'Travel' },
  { key: 'custom', label: 'Custom Wish' },
];

interface CoupleBuilderTabProps {
  wedding: Wedding;
  events: WeddingEvent[];
  goals: WeddingGoal[];
  goalRaisedPaiseMap: Record<string, number>;
}

export function CoupleBuilderTab({
  wedding,
  events,
  goals,
  goalRaisedPaiseMap,
}: CoupleBuilderTabProps) {
  const { updateWeddingSettings, upsertGoal, deleteGoal, resetNonce } = usePlatformStore();

  const isTerminal = wedding.status === 'LOCKED' || wedding.status === 'CANCELLED';

  const [brideName, setBrideName] = useState(wedding.brideName);
  const [groomName, setGroomName] = useState(wedding.groomName);
  const [weddingDate, setWeddingDate] = useState(wedding.weddingDate);
  const [city, setCity] = useState(wedding.city);
  const [themeId, setThemeId] = useState<ThemeId>(wedding.themeId);
  const [pinInput, setPinInput] = useState('');
  const [pinDirty, setPinDirty] = useState(false);
  const [showGoalProgress, setShowGoalProgress] = useState(wedding.showGoalProgress);
  const [settingsFeedback, setSettingsFeedback] = useState<string | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  // Events CRUD state
  const [showAddEvent, setShowAddEvent] = useState(false);
  const [eventTitle, setEventTitle] = useState('');
  const [eventTime, setEventTime] = useState(`${wedding.weddingDate}T18:00`);
  const [eventVenue, setEventVenue] = useState('');
  const [eventMapsUrl, setEventMapsUrl] = useState('https://maps.google.com/?q=India');
  const [eventDressCode, setEventDressCode] = useState('');
  const [eventError, setEventError] = useState<string | null>(null);

  // Goals CRUD state
  const [editingGoalId, setEditingGoalId] = useState<string | null>(null);
  const [showGoalForm, setShowGoalForm] = useState(false);
  const [goalTitle, setGoalTitle] = useState('');
  const [goalDesc, setGoalDesc] = useState('');
  const [goalIcon, setGoalIcon] = useState<GoalIconKey>('honeymoon');
  const [goalTargetRupees, setGoalTargetRupees] = useState('');
  const [goalError, setGoalError] = useState<string | null>(null);

  useEffect(() => {
    setThemeId(wedding.themeId);
  }, [wedding.themeId]);

  useEffect(() => {
    setBrideName(wedding.brideName);
    setGroomName(wedding.groomName);
    setWeddingDate(wedding.weddingDate);
    setCity(wedding.city);
    setThemeId(wedding.themeId);
    setPinInput('');
    setPinDirty(false);
    setShowGoalProgress(wedding.showGoalProgress);
    setSettingsFeedback(null);
    setSettingsError(null);
    setShowAddEvent(false);
    setEventTitle('');
    setEventTime(`${wedding.weddingDate}T18:00`);
    setEventVenue('');
    setEventMapsUrl('https://maps.google.com/?q=India');
    setEventDressCode('');
    setEventError(null);
    setShowGoalForm(false);
    setEditingGoalId(null);
    setGoalError(null);
    // Reset full draft form only on wedding switch or demo reset so header theme changes do not clobber unsaved edits
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wedding.id, resetNonce]);

  const sortedEvents = [...events].sort((a, b) => a.displayOrder - b.displayOrder);
  const activeGoals = [...goals]
    .filter((g) => g.isActive)
    .sort((a, b) => a.displayOrder - b.displayOrder);

  const handleSaveSettings = () => {
    setSettingsFeedback(null);
    setSettingsError(null);

    if (!brideName.trim() || !groomName.trim() || !city.trim()) {
      setSettingsError('Bride name, Groom name, and City are required.');
      return;
    }

    let pinPatch: string | null | undefined = undefined;
    if (pinDirty) {
      const trimmed = pinInput.trim();
      if (trimmed === '') {
        // Touch-and-clear leaves existing active pinHash untouched; only "Remove PIN" clears it.
        pinPatch = undefined;
      } else if (!/^\d{4}$/.test(trimmed)) {
        setSettingsError('Invite PIN must be exactly 4 numeric digits.');
        return;
      } else {
        pinPatch = trimmed;
      }
    }

    try {
      updateWeddingSettings(wedding.id, {
        brideName: brideName.trim(),
        groomName: groomName.trim(),
        weddingDate,
        city: city.trim(),
        themeId,
        showGoalProgress,
        ...(pinPatch !== undefined ? { pin: pinPatch } : {}),
      });
      setPinDirty(false);
      setPinInput('');
      setSettingsFeedback('Micro-site settings saved.');
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : 'Unable to save settings.');
    }
  };

  const handleRemovePin = () => {
    setSettingsError(null);
    try {
      updateWeddingSettings(wedding.id, { pin: null });
      setPinInput('');
      setPinDirty(false);
      setSettingsFeedback('Invite PIN removed.');
    } catch (err) {
      setSettingsError(err instanceof Error ? err.message : 'Unable to remove PIN.');
    }
  };

  const handleSaveEvent = () => {
    setEventError(null);
    if (!eventTitle.trim() || !eventVenue.trim()) {
      setEventError('Event title and venue are required.');
      return;
    }
    const rawMaps = eventMapsUrl.trim();
    const validatedMapsUrl = rawMaps
      ? sanitizeHttpUrl(rawMaps)
      : 'https://maps.google.com/?q=India';
    if (!validatedMapsUrl) {
      setEventError('Maps URL must be a valid http:// or https:// link.');
      return;
    }
    const normalizedTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(eventTime.trim())
      ? `${eventTime.trim()}:00+05:30`
      : eventTime.trim() || `${wedding.weddingDate}T18:00:00+05:30`;

    const suffix =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().slice(0, 8)
        : Math.random().toString(36).slice(2, 10);

    const newEvent: WeddingEvent = {
      id: `evt_${Date.now().toString(36)}_${suffix}`,
      weddingId: wedding.id,
      title: eventTitle.trim(),
      startTime: normalizedTime,
      venueName: eventVenue.trim(),
      mapsUrl: validatedMapsUrl,
      dressCode: eventDressCode.trim() || null,
      displayOrder: sortedEvents.length + 1,
    };

    try {
      updateWeddingSettings(wedding.id, {
        events: [...sortedEvents, newEvent],
      });
      setEventTitle('');
      setEventVenue('');
      setEventDressCode('');
      setShowAddEvent(false);
    } catch (err) {
      setEventError(err instanceof Error ? err.message : 'Unable to add event.');
    }
  };

  const handleDeleteEvent = (eventId: string) => {
    const remaining = sortedEvents
      .filter((e) => e.id !== eventId)
      .map((e, idx) => ({ ...e, displayOrder: idx + 1 }));
    updateWeddingSettings(wedding.id, { events: remaining });
  };

  const openAddGoalForm = () => {
    setEditingGoalId(null);
    setGoalTitle('');
    setGoalDesc('');
    setGoalIcon('honeymoon');
    setGoalTargetRupees('50000');
    setGoalError(null);
    setShowGoalForm(true);
  };

  const openEditGoalForm = (goal: WeddingGoal) => {
    setEditingGoalId(goal.id);
    setGoalTitle(goal.title);
    setGoalDesc(goal.description);
    setGoalIcon(goal.iconKey);
    setGoalTargetRupees(goal.targetPaise ? String(Math.round(paiseToRupees(goal.targetPaise))) : '');
    setGoalError(null);
    setShowGoalForm(true);
  };

  const handleSaveGoal = () => {
    setGoalError(null);
    if (!goalTitle.trim()) {
      setGoalError('Goal title is required.');
      return;
    }

    let targetPaise: number | null = null;
    if (goalTargetRupees.trim() !== '') {
      const parsed = Number(goalTargetRupees);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        setGoalError('Target amount must be a positive rupee number.');
        return;
      }
      if (parsed > MAX_INPUT_RUPEES) {
        setGoalError(`Target amount cannot exceed ₹${MAX_INPUT_RUPEES.toLocaleString('en-IN')}.`);
        return;
      }
      targetPaise = rupeesToPaise(Math.round(parsed));
    }

    let displayOrder: GoalDisplayOrder;
    if (editingGoalId) {
      const existing = activeGoals.find((g) => g.id === editingGoalId);
      displayOrder = existing?.displayOrder ?? 1;
    } else {
      const freeSlot = ([1, 2, 3, 4, 5] as const).find(
        (n) => !activeGoals.some((g) => g.displayOrder === n),
      );
      if (!freeSlot) {
        setGoalError('Maximum 5 active goals allowed per wedding.');
        return;
      }
      displayOrder = freeSlot;
    }

    try {
      upsertGoal(wedding.id, {
        id: editingGoalId ?? undefined,
        title: goalTitle.trim(),
        description: goalDesc.trim() || 'Next-chapter milestone',
        iconKey: goalIcon,
        targetPaise,
        displayOrder,
        isActive: true,
      });
      setShowGoalForm(false);
      setEditingGoalId(null);
    } catch (err) {
      setGoalError(err instanceof Error ? err.message : 'Unable to save goal.');
    }
  };

  const handleDeleteGoal = (goalId: string) => {
    setGoalError(null);
    try {
      deleteGoal(wedding.id, goalId);
      if (editingGoalId === goalId) {
        setShowGoalForm(false);
        setEditingGoalId(null);
        setGoalTitle('');
        setGoalDesc('');
        setGoalIcon('honeymoon');
        setGoalTargetRupees('');
        setGoalError(null);
      }
    } catch (err) {
      setGoalError(err instanceof Error ? err.message : 'Unable to delete goal.');
    }
  };

  return (
    <div className="space-y-6">
      {isTerminal && (
        <div
          role="status"
          className="rounded-xl border p-3.5 text-xs font-semibold"
          style={{
            backgroundColor: 'var(--status-locked-bg)',
            borderColor: 'var(--border-strong)',
            color: 'var(--status-locked-text)',
          }}
        >
          This wedding is {wedding.status}. Site Builder, Events, and Goals are read-only.
        </div>
      )}

      {/* Site Metadata & Settings */}
      <div
        className="rounded-2xl border p-5 sm:p-6 space-y-4"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
      >
        <h2 className="font-display text-xl font-bold" style={{ color: 'var(--text-charcoal)' }}>
          Micro-Site Settings &amp; Theme
        </h2>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-1">
            <label htmlFor="couple-bride-name-input" className="block text-xs font-semibold">
              Bride Name
            </label>
            <input
              id="couple-bride-name-input"
              data-testid="couple-bride-name-input"
              type="text"
              disabled={isTerminal}
              value={brideName}
              onChange={(e) => setBrideName(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--bg-ivory)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-charcoal)',
              }}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="couple-groom-name-input" className="block text-xs font-semibold">
              Groom Name
            </label>
            <input
              id="couple-groom-name-input"
              data-testid="couple-groom-name-input"
              type="text"
              disabled={isTerminal}
              value={groomName}
              onChange={(e) => setGroomName(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--bg-ivory)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-charcoal)',
              }}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="couple-wedding-date-input" className="block text-xs font-semibold">
              Wedding Date
            </label>
            <input
              id="couple-wedding-date-input"
              data-testid="couple-wedding-date-input"
              type="date"
              disabled={isTerminal}
              value={weddingDate}
              onChange={(e) => setWeddingDate(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--bg-ivory)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-charcoal)',
              }}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="couple-city-input" className="block text-xs font-semibold">
              City
            </label>
            <input
              id="couple-city-input"
              data-testid="couple-city-input"
              type="text"
              disabled={isTerminal}
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--bg-ivory)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-charcoal)',
              }}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="couple-theme-select" className="block text-xs font-semibold">
              Theme
            </label>
            <select
              id="couple-theme-select"
              data-testid="couple-theme-select"
              disabled={isTerminal}
              value={themeId}
              onChange={(e) => setThemeId(e.target.value as ThemeId)}
              className="w-full min-h-[44px] rounded-xl border px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--bg-ivory)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-charcoal)',
              }}
            >
              {THEME_OPTIONS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label htmlFor="couple-pin-input" className="block text-xs font-semibold">
                Invite PIN (4 digits)
              </label>
              {wedding.pinHash && !isTerminal && (
                <button
                  type="button"
                  onClick={handleRemovePin}
                  className="text-[11px] font-semibold underline cursor-pointer"
                  style={{ color: 'var(--brand-primary)' }}
                >
                  Remove PIN
                </button>
              )}
            </div>
            <input
              id="couple-pin-input"
              data-testid="couple-pin-input"
              type="text"
              inputMode="numeric"
              maxLength={4}
              disabled={isTerminal}
              value={pinInput}
              onChange={(e) => {
                setPinInput(e.target.value);
                setPinDirty(true);
              }}
              placeholder={wedding.pinHash ? 'PIN active (leave blank to keep)' : 'Optional 4-digit PIN'}
              className="w-full min-h-[44px] rounded-xl border px-3 py-2 text-sm font-mono"
              style={{
                backgroundColor: 'var(--bg-ivory)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-charcoal)',
              }}
            />
          </div>
        </div>

        <label className="inline-flex items-center gap-3 min-h-[44px] cursor-pointer text-xs font-semibold">
          <input
            type="checkbox"
            data-testid="couple-show-progress-toggle"
            disabled={isTerminal}
            checked={showGoalProgress}
            onChange={(e) => setShowGoalProgress(e.target.checked)}
            className="h-4 w-4 accent-[var(--brand-primary)]"
          />
          <span>Show Goal Progress bars &amp; rupee targets to guests</span>
        </label>

        {settingsError && (
          <div
            role="alert"
            className="rounded-xl border p-3 text-xs font-semibold"
            style={{
              backgroundColor: 'var(--status-danger-bg)',
              borderColor: 'var(--status-danger)',
              color: 'var(--status-danger)',
            }}
          >
            {settingsError}
          </div>
        )}

        {settingsFeedback && (
          <div
            role="status"
            className="rounded-xl border p-3 text-xs font-semibold"
            style={{
              backgroundColor: 'var(--status-settled-bg)',
              borderColor: 'var(--status-settled)',
              color: 'var(--status-settled)',
            }}
          >
            {settingsFeedback}
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="button"
            data-testid="couple-save-settings-btn"
            disabled={isTerminal}
            onClick={handleSaveSettings}
            className="min-h-[44px] rounded-xl px-5 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50"
            style={{
              backgroundColor: 'var(--brand-primary)',
              color: 'var(--text-on-primary)',
            }}
          >
            Save Settings
          </button>
        </div>
      </div>

      {/* Events CRUD */}
      <div
        className="rounded-2xl border p-5 sm:p-6 space-y-4"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-xl font-bold" style={{ color: 'var(--text-charcoal)' }}>
              Ceremony Events ({sortedEvents.length})
            </h2>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Changes sync immediately to the Guest Itinerary &amp; RSVP checklist.
            </p>
          </div>
          <button
            type="button"
            data-testid="couple-add-event-btn"
            disabled={isTerminal}
            onClick={() => setShowAddEvent((v) => !v)}
            className="inline-flex items-center gap-1.5 min-h-[44px] rounded-xl border px-3.5 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-strong)',
              color: 'var(--brand-primary)',
            }}
          >
            <Plus className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            <span>Add Event</span>
          </button>
        </div>

        {showAddEvent && !isTerminal && (
          <div
            className="rounded-xl border p-4 space-y-3"
            style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-soft)' }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="couple-event-title-input" className="block text-xs font-semibold">
                  Event Title *
                </label>
                <input
                  id="couple-event-title-input"
                  data-testid="couple-event-title-input"
                  type="text"
                  value={eventTitle}
                  onChange={(e) => setEventTitle(e.target.value)}
                  placeholder="e.g., Mehendi Brunch"
                  className="w-full min-h-[44px] rounded-xl border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="couple-event-time-input" className="block text-xs font-semibold">
                  Start Time *
                </label>
                <input
                  id="couple-event-time-input"
                  data-testid="couple-event-time-input"
                  type="datetime-local"
                  value={eventTime}
                  onChange={(e) => setEventTime(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="couple-event-venue-input" className="block text-xs font-semibold">
                  Venue *
                </label>
                <input
                  id="couple-event-venue-input"
                  data-testid="couple-event-venue-input"
                  type="text"
                  value={eventVenue}
                  onChange={(e) => setEventVenue(e.target.value)}
                  placeholder="e.g., Taj Lake Courtyard"
                  className="w-full min-h-[44px] rounded-xl border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="couple-event-maps-input" className="block text-xs font-semibold">
                  Maps URL
                </label>
                <input
                  id="couple-event-maps-input"
                  data-testid="couple-event-maps-input"
                  type="url"
                  value={eventMapsUrl}
                  onChange={(e) => setEventMapsUrl(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
                />
              </div>

              <div className="space-y-1 sm:col-span-2">
                <label htmlFor="couple-event-dresscode-input" className="block text-xs font-semibold">
                  Dress Code
                </label>
                <input
                  id="couple-event-dresscode-input"
                  data-testid="couple-event-dresscode-input"
                  type="text"
                  value={eventDressCode}
                  onChange={(e) => setEventDressCode(e.target.value)}
                  placeholder="e.g., Festive Pastels"
                  className="w-full min-h-[44px] rounded-xl border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
                />
              </div>
            </div>

            {eventError && (
              <div role="alert" className="text-xs font-semibold" style={{ color: 'var(--status-danger)' }}>
                {eventError}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddEvent(false)}
                className="min-h-[40px] rounded-xl border px-3.5 py-1.5 text-xs font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-soft)' }}
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="couple-save-event-btn"
                onClick={handleSaveEvent}
                className="min-h-[40px] rounded-xl px-4 py-1.5 text-xs font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--brand-primary)', color: 'var(--text-on-primary)' }}
              >
                Save Event
              </button>
            </div>
          </div>
        )}

        <div data-testid="couple-events-list" className="space-y-2.5 min-w-0">
          {sortedEvents.map((ev) => (
            <div
              key={ev.id}
              className="rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3 min-w-0"
              style={{ backgroundColor: 'var(--bg-ivory)', borderColor: 'var(--border-soft)' }}
            >
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-charcoal)' }}>
                  {ev.title}
                </div>
                <div className="text-xs break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-muted)' }}>
                  {ev.startTime} • {ev.venueName}
                  {ev.dressCode ? ` • ${ev.dressCode}` : ''}
                </div>
              </div>

              <button
                type="button"
                data-testid={`couple-delete-event-btn-${ev.id}`}
                disabled={isTerminal}
                onClick={() => handleDeleteEvent(ev.id)}
                className="inline-flex items-center gap-1 min-h-[40px] rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--bg-card)',
                  borderColor: 'var(--border-soft)',
                  color: 'var(--status-danger)',
                }}
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                <span>Delete</span>
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Max-5 Goals CRUD */}
      <div
        className="rounded-2xl border p-5 sm:p-6 space-y-4"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-xl font-bold" style={{ color: 'var(--text-charcoal)' }}>
              Next-Chapter Milestones ({activeGoals.length} / 5)
            </h2>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Hard ceiling of 5 active goals keeps the guest experience curated and calm.
            </p>
          </div>
          <button
            type="button"
            data-testid="couple-add-goal-btn"
            disabled={isTerminal || activeGoals.length >= 5}
            onClick={openAddGoalForm}
            className="inline-flex items-center gap-1.5 min-h-[44px] rounded-xl border px-3.5 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-strong)',
              color: 'var(--brand-primary)',
            }}
          >
            <Plus className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            <span>Add Goal</span>
          </button>
        </div>

        {activeGoals.length >= 5 && (
          <div
            data-testid="couple-goal-limit-banner"
            role="status"
            className="rounded-xl border p-3 text-xs font-semibold"
            style={{
              backgroundColor: 'var(--status-pending-bg)',
              borderColor: 'var(--status-pending)',
              color: 'var(--status-pending)',
            }}
          >
            Maximum 5 goals reached (5-goal limit). Delete an existing goal to add another.
          </div>
        )}

        {showGoalForm && !isTerminal && (
          <div
            className="rounded-xl border p-4 space-y-3"
            style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-soft)' }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="couple-goal-title-input" className="block text-xs font-semibold">
                  Goal Title *
                </label>
                <input
                  id="couple-goal-title-input"
                  data-testid="couple-goal-title-input"
                  type="text"
                  value={goalTitle}
                  onChange={(e) => setGoalTitle(e.target.value)}
                  placeholder="e.g., Espresso & Filter Coffee Bar"
                  className="w-full min-h-[44px] rounded-xl border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="couple-goal-target-input" className="block text-xs font-semibold">
                  Target Amount (INR)
                </label>
                <input
                  id="couple-goal-target-input"
                  data-testid="couple-goal-target-input"
                  type="number"
                  min={1}
                  step={1}
                  value={goalTargetRupees}
                  onChange={(e) => setGoalTargetRupees(e.target.value)}
                  placeholder="e.g., 50000"
                  className="w-full min-h-[44px] rounded-xl border px-3 py-2 text-sm tabular-money"
                  style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="couple-goal-icon-select" className="block text-xs font-semibold">
                  Icon
                </label>
                <select
                  id="couple-goal-icon-select"
                  data-testid="couple-goal-icon-select"
                  value={goalIcon}
                  onChange={(e) => setGoalIcon(e.target.value as GoalIconKey)}
                  className="w-full min-h-[44px] rounded-xl border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
                >
                  {GOAL_ICON_OPTIONS.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor="couple-goal-desc-input" className="block text-xs font-semibold">
                  Description
                </label>
                <input
                  id="couple-goal-desc-input"
                  data-testid="couple-goal-desc-input"
                  type="text"
                  value={goalDesc}
                  onChange={(e) => setGoalDesc(e.target.value)}
                  placeholder="Short description for guests"
                  className="w-full min-h-[44px] rounded-xl border px-3 py-2 text-sm"
                  style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
                />
              </div>
            </div>

            {goalError && (
              <div role="alert" className="text-xs font-semibold" style={{ color: 'var(--status-danger)' }}>
                {goalError}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowGoalForm(false);
                  setEditingGoalId(null);
                  setGoalError(null);
                }}
                className="min-h-[40px] rounded-xl border px-3.5 py-1.5 text-xs font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-soft)' }}
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="couple-save-goal-btn"
                onClick={handleSaveGoal}
                className="min-h-[40px] rounded-xl px-4 py-1.5 text-xs font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--brand-primary)', color: 'var(--text-on-primary)' }}
              >
                Save Goal
              </button>
            </div>
          </div>
        )}

        <div data-testid="couple-goals-list" className="space-y-2.5 min-w-0">
          {activeGoals.map((goal) => {
            const raisedPaise = goalRaisedPaiseMap[goal.id] ?? 0;
            return (
              <div
                key={goal.id}
                data-testid={`couple-goal-row-${goal.id}`}
                className="rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3 min-w-0"
                style={{ backgroundColor: 'var(--bg-ivory)', borderColor: 'var(--border-soft)' }}
              >
                <div className="space-y-0.5 min-w-0 flex-1">
                  <div className="text-sm font-semibold break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-charcoal)' }}>
                    #{goal.displayOrder} {goal.title}
                  </div>
                  <div className="text-xs break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-muted)' }}>
                    {goal.description} •{' '}
                    <span className="tabular-money font-semibold">
                      {formatINR(raisedPaise)}
                      {goal.targetPaise ? ` / ${formatINR(goal.targetPaise)}` : ''}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid={`couple-edit-goal-btn-${goal.id}`}
                    disabled={isTerminal}
                    onClick={() => openEditGoalForm(goal)}
                    className="inline-flex items-center gap-1 min-h-[40px] rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-50"
                    style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-soft)' }}
                  >
                    <Edit2 className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    data-testid={`couple-delete-goal-btn-${goal.id}`}
                    disabled={isTerminal}
                    onClick={() => handleDeleteGoal(goal.id)}
                    className="inline-flex items-center gap-1 min-h-[40px] rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--bg-card)',
                      borderColor: 'var(--border-soft)',
                      color: 'var(--status-danger)',
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
