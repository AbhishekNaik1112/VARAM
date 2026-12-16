import { CalendarHeart, ExternalLink, MapPin, Shirt } from 'lucide-react';
import type { WeddingEvent } from '../../types/platform.ts';
import { formatDateTimeIst } from '../../utils/dateFormat.ts';
import { sanitizeHttpUrl } from '../../utils/domainRules.ts';

interface GuestItineraryTabProps {
  events: WeddingEvent[];
}

export function GuestItineraryTab({ events }: GuestItineraryTabProps) {
  const sortedEvents = [...events].sort((a, b) => {
    const timeDiff = Date.parse(a.startTime) - Date.parse(b.startTime);
    if (!Number.isNaN(timeDiff) && timeDiff !== 0) {
      return timeDiff;
    }
    return a.displayOrder - b.displayOrder;
  });

  return (
    <div className="space-y-4 min-w-0">
      <div>
        <h2 className="font-display text-2xl font-bold" style={{ color: 'var(--text-charcoal)' }}>
          Ceremony Itinerary
        </h2>
        <p className="text-sm mt-1" style={{ color: 'var(--text-muted)' }}>
          Join us across our celebrations. Tap any venue link for direct directions.
        </p>
      </div>

      {sortedEvents.length === 0 ? (
        <div
          className="rounded-2xl border p-6 text-sm"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-soft)',
            color: 'var(--text-muted)',
          }}
        >
          Ceremony schedule is being curated by the couple.
        </div>
      ) : (
        <div data-testid="guest-itinerary-list" className="grid gap-4 md:grid-cols-2 min-w-0">
          {sortedEvents.map((ev) => {
            const safeMapsUrl = sanitizeHttpUrl(ev.mapsUrl);
            return (
              <article
                key={ev.id}
                data-testid={`guest-event-card-${ev.id}`}
                className="rounded-2xl border p-5 flex flex-col justify-between gap-4 min-w-0"
                style={{
                  backgroundColor: 'var(--bg-card)',
                  borderColor: 'var(--border-strong)',
                  boxShadow: '0 2px 8px rgba(35,31,29,0.05)',
                }}
              >
                <div className="space-y-2.5 min-w-0">
                  <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
                    <h3
                      className="font-display text-xl font-bold min-w-0 flex-1 break-words [overflow-wrap:anywhere]"
                      style={{ color: 'var(--text-charcoal)' }}
                    >
                      {ev.title}
                    </h3>
                    {ev.dressCode && (
                      <span
                        className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium max-w-full break-words [overflow-wrap:anywhere]"
                        style={{
                          backgroundColor: 'var(--bg-subtle)',
                          borderColor: 'var(--border-soft)',
                          color: 'var(--text-charcoal)',
                        }}
                      >
                        <Shirt className="h-3 w-3 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                        <span className="min-w-0 break-words [overflow-wrap:anywhere]">{ev.dressCode}</span>
                      </span>
                    )}
                  </div>

                  <div className="space-y-1.5 text-xs min-w-0" style={{ color: 'var(--text-muted)' }}>
                    <div className="flex items-center gap-2 min-w-0">
                      <CalendarHeart
                        className="h-4 w-4 shrink-0"
                        strokeWidth={1.5}
                        style={{ color: 'var(--brand-primary)' }}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                        {formatDateTimeIst(ev.startTime)} IST
                      </span>
                    </div>
                    <div className="flex items-center gap-2 min-w-0">
                      <MapPin
                        className="h-4 w-4 shrink-0"
                        strokeWidth={1.5}
                        style={{ color: 'var(--brand-primary)' }}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 break-words [overflow-wrap:anywhere]">{ev.venueName}</span>
                    </div>
                  </div>
                </div>

                <div>
                  {safeMapsUrl ? (
                    <a
                      data-testid={`guest-event-maps-link-${ev.id}`}
                      href={safeMapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 min-h-[44px] rounded-xl border px-4 py-2 text-xs font-semibold transition"
                      style={{
                        backgroundColor: 'var(--bg-subtle)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--brand-primary)',
                      }}
                    >
                      <MapPin className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                      <span>Open in Google Maps</span>
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                    </a>
                  ) : (
                    <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      Venue link unavailable
                    </span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
