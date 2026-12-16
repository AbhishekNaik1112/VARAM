import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, ShieldAlert } from 'lucide-react';
import { usePlatformStore } from '../../state/usePlatformStore.tsx';
import type { Wedding, WeddingEvent } from '../../types/platform.ts';
import { normalizeIndianPhone } from '../../utils/domainRules.ts';

interface GuestRsvpTabProps {
  wedding: Wedding;
  events: WeddingEvent[];
}

export function GuestRsvpTab({ wedding, events }: GuestRsvpTabProps) {
  const { submitRsvp } = usePlatformStore();

  const sortedEvents = [...events].sort((a, b) => a.displayOrder - b.displayOrder);
  const isTerminal = wedding.status === 'LOCKED' || wedding.status === 'CANCELLED';

  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [headcount, setHeadcount] = useState('1');
  const [selectedEventIds, setSelectedEventIds] = useState<string[]>(() =>
    sortedEvents.map((e) => e.id),
  );
  const [notes, setNotes] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmationMsg, setConfirmationMsg] = useState<string | null>(null);

  useEffect(() => {
    setGuestName('');
    setGuestPhone('');
    setHeadcount('1');
    setSelectedEventIds(events.map((e) => e.id));
    setNotes('');
    setErrorMsg(null);
    setConfirmationMsg(null);
    // Reset form only when switching to a different wedding
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wedding.id]);

  const toggleEvent = (eventId: string) => {
    setSelectedEventIds((prev) =>
      prev.includes(eventId) ? prev.filter((id) => id !== eventId) : [...prev, eventId],
    );
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setConfirmationMsg(null);

    if (isTerminal) {
      setErrorMsg(`RSVPs are closed because this wedding is ${wedding.status}.`);
      return;
    }

    if (!guestName.trim()) {
      setErrorMsg('Please enter your full name.');
      return;
    }

    if (!normalizeIndianPhone(guestPhone)) {
      setErrorMsg('Please enter a valid 10-digit Indian mobile number.');
      return;
    }

    const parsedHeadcount = Number(headcount);
    if (!Number.isInteger(parsedHeadcount) || parsedHeadcount < 1 || parsedHeadcount > 20) {
      setErrorMsg('Headcount must be a whole number between 1 and 20.');
      return;
    }

    try {
      submitRsvp(wedding.id, {
        guestName: guestName.trim(),
        guestPhone,
        headcount: parsedHeadcount,
        attendingEventIds: selectedEventIds,
        notes: notes.trim() || null,
      });
      setConfirmationMsg(
        `RSVP Confirmed — Thank you, ${guestName.trim()}! Recorded ${parsedHeadcount} guest(s) across ${selectedEventIds.length} ceremony(ies) for ${wedding.brideName} & ${wedding.groomName}.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to submit RSVP.');
    }
  };

  return (
    <div className="space-y-4 min-w-0">
      <div className="min-w-0">
        <h2 className="font-display text-2xl font-bold" style={{ color: 'var(--text-charcoal)' }}>
          1-Tap Wedding RSVP
        </h2>
        <p className="text-sm mt-1 break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-muted)' }}>
          Confirm your presence so {wedding.brideName} &amp; {wedding.groomName} can plan hospitality and seating.
        </p>
      </div>

      {isTerminal && (
        <div
          role="status"
          className="rounded-xl border p-4 flex items-center gap-3 text-sm min-w-0"
          style={{
            backgroundColor: 'var(--status-action-bg)',
            borderColor: 'var(--status-action)',
            color: 'var(--status-action)',
          }}
        >
          <ShieldAlert className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
          <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">RSVPs are closed because this wedding is {wedding.status}.</span>
        </div>
      )}

      <form
        data-testid="guest-rsvp-form"
        noValidate
        onSubmit={handleSubmit}
        className="rounded-2xl border p-5 sm:p-6 space-y-5 min-w-0"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-strong)',
          boxShadow: '0 2px 8px rgba(35,31,29,0.05)',
        }}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 min-w-0">
          <div className="space-y-1.5 min-w-0">
            <label
              htmlFor="guest-rsvp-name-input"
              className="block text-xs font-semibold"
              style={{ color: 'var(--text-charcoal)' }}
            >
              Guest Name *
            </label>
            <input
              id="guest-rsvp-name-input"
              data-testid="guest-rsvp-name-input"
              type="text"
              value={guestName}
              onChange={(e) => setGuestName(e.target.value)}
              disabled={isTerminal}
              placeholder="e.g., Kavita Kulkarni"
              className="w-full min-h-[44px] rounded-xl border px-3 py-2 text-sm focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-ivory)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-charcoal)',
              }}
            />
          </div>

          <div className="space-y-1.5 min-w-0">
            <label
              htmlFor="guest-rsvp-phone-input"
              className="block text-xs font-semibold"
              style={{ color: 'var(--text-charcoal)' }}
            >
              Mobile Number *
            </label>
            <input
              id="guest-rsvp-phone-input"
              data-testid="guest-rsvp-phone-input"
              type="tel"
              value={guestPhone}
              onChange={(e) => setGuestPhone(e.target.value)}
              disabled={isTerminal}
              placeholder="10-digit Indian mobile"
              className="w-full min-h-[44px] rounded-xl border px-3 py-2 text-sm tabular-money focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-ivory)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-charcoal)',
              }}
            />
          </div>

          <div className="space-y-1.5 min-w-0">
            <label
              htmlFor="guest-rsvp-headcount-input"
              className="block text-xs font-semibold"
              style={{ color: 'var(--text-charcoal)' }}
            >
              Attending Count (1–20) *
            </label>
            <input
              id="guest-rsvp-headcount-input"
              data-testid="guest-rsvp-headcount-input"
              type="number"
              min={1}
              max={20}
              step={1}
              value={headcount}
              onChange={(e) => setHeadcount(e.target.value)}
              disabled={isTerminal}
              className="w-full min-h-[44px] rounded-xl border px-3 py-2 text-sm tabular-money focus:outline-none"
              style={{
                backgroundColor: 'var(--bg-ivory)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-charcoal)',
              }}
            />
          </div>
        </div>

        <fieldset className="space-y-2 min-w-0 w-full">
          <legend className="text-xs font-semibold" style={{ color: 'var(--text-charcoal)' }}>
            Ceremonies Attending
          </legend>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 min-w-0">
            {sortedEvents.map((ev) => {
              const checked = selectedEventIds.includes(ev.id);
              return (
                <label
                  key={ev.id}
                  className="flex items-center gap-3 min-h-[48px] min-w-0 rounded-xl border px-3.5 py-2.5 text-sm cursor-pointer"
                  style={{
                    backgroundColor: checked ? 'var(--bg-subtle)' : 'var(--bg-ivory)',
                    borderColor: checked ? 'var(--brand-primary)' : 'var(--border-soft)',
                    color: 'var(--text-charcoal)',
                  }}
                >
                  <input
                    type="checkbox"
                    data-testid={`guest-rsvp-event-checkbox-${ev.id}`}
                    checked={checked}
                    disabled={isTerminal}
                    onChange={() => toggleEvent(ev.id)}
                    className="h-4 w-4 shrink-0 accent-[var(--brand-primary)]"
                  />
                  <span className="font-medium min-w-0 flex-1 break-words [overflow-wrap:anywhere]">{ev.title}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <div className="space-y-1.5 min-w-0">
          <label
            htmlFor="guest-rsvp-notes-input"
            className="block text-xs font-semibold"
            style={{ color: 'var(--text-charcoal)' }}
          >
            Dietary / Travel Notes (Optional)
          </label>
          <textarea
            id="guest-rsvp-notes-input"
            data-testid="guest-rsvp-notes-input"
            rows={2}
            value={notes}
            disabled={isTerminal}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g., Jain meals requested, arriving on 17 Dec morning flight"
            className="w-full rounded-xl border px-3 py-2 text-sm focus:outline-none"
            style={{
              backgroundColor: 'var(--bg-ivory)',
              borderColor: 'var(--border-strong)',
              color: 'var(--text-charcoal)',
            }}
          />
        </div>

        {errorMsg && (
          <div
            data-testid="guest-rsvp-error"
            role="alert"
            className="rounded-xl border p-3 text-xs font-semibold min-w-0 break-words [overflow-wrap:anywhere]"
            style={{
              backgroundColor: 'var(--status-danger-bg)',
              borderColor: 'var(--status-danger)',
              color: 'var(--status-danger)',
            }}
          >
            {errorMsg}
          </div>
        )}

        {confirmationMsg && (
          <div
            data-testid="guest-rsvp-confirmation"
            role="status"
            className="rounded-xl border p-3.5 flex items-center gap-2.5 text-xs font-semibold min-w-0"
            style={{
              backgroundColor: 'var(--status-settled-bg)',
              borderColor: 'var(--status-settled)',
              color: 'var(--status-settled)',
            }}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">{confirmationMsg}</span>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            data-testid="guest-rsvp-submit-btn"
            disabled={isTerminal}
            className="min-h-[48px] rounded-xl px-6 py-2.5 text-sm font-semibold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            style={{
              backgroundColor: 'var(--brand-primary)',
              color: 'var(--text-on-primary)',
            }}
          >
            Confirm RSVP
          </button>
        </div>
      </form>
    </div>
  );
}
