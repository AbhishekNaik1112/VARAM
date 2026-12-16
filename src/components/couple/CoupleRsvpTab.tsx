import type { RsvpEntry, WeddingEvent } from '../../types/platform.ts';

interface CoupleRsvpTabProps {
  rsvps: RsvpEntry[];
  events: WeddingEvent[];
  totalHeadcount: number;
}

export function CoupleRsvpTab({ rsvps, events, totalHeadcount }: CoupleRsvpTabProps) {
  const eventMap = new Map(events.map((e) => [e.id, e.title]));

  return (
    <div
      className="rounded-2xl border p-5 sm:p-6 space-y-4 min-w-0"
      style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-xl font-bold" style={{ color: 'var(--text-charcoal)' }}>
            Live RSVP Tracker
          </h2>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Synced live from the Guest Micro-Site 1-Tap RSVP form.
          </p>
        </div>

        <div
          data-testid="couple-rsvp-total-guests"
          className="rounded-xl border px-3.5 py-2 text-xs font-semibold tabular-money"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            borderColor: 'var(--border-strong)',
            color: 'var(--brand-primary)',
          }}
        >
          {totalHeadcount} Guests ({rsvps.length} RSVPs)
        </div>
      </div>

      <div className="overflow-x-auto">
        <table data-testid="couple-rsvp-table" className="w-full text-left text-xs">
          <thead>
            <tr className="border-b" style={{ borderColor: 'var(--border-soft)', color: 'var(--text-muted)' }}>
              <th className="py-2 pr-3">Guest</th>
              <th className="py-2 pr-3">Phone</th>
              <th className="py-2 pr-3">Headcount</th>
              <th className="py-2 pr-3">Ceremonies Attending</th>
              <th className="py-2">Dietary / Travel Notes</th>
            </tr>
          </thead>
          <tbody>
            {rsvps.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-4 text-sm" style={{ color: 'var(--text-muted)' }}>
                  No RSVPs received yet.
                </td>
              </tr>
            ) : (
              rsvps.map((rsvp) => (
                <tr
                  key={rsvp.id}
                  data-testid={`couple-rsvp-row-${rsvp.id}`}
                  className="border-b last:border-b-0 align-top"
                  style={{ borderColor: 'var(--border-soft)' }}
                >
                  <td className="py-2.5 pr-3 font-semibold max-w-[180px] break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-charcoal)' }}>
                    {rsvp.guestName}
                  </td>
                  <td className="py-2.5 pr-3 font-mono" style={{ color: 'var(--text-muted)' }}>
                    {rsvp.guestPhone}
                  </td>
                  <td className="py-2.5 pr-3 tabular-money font-semibold" style={{ color: 'var(--text-charcoal)' }}>
                    {rsvp.headcount}
                  </td>
                  <td className="py-2.5 pr-3 max-w-[200px] break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-charcoal)' }}>
                    {rsvp.attendingEventIds.map((id) => eventMap.get(id) ?? id).join(', ') || 'None selected'}
                  </td>
                  <td className="py-2.5 max-w-[200px] break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-muted)' }}>
                    {rsvp.notes ?? '—'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
