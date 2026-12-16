import { MessageCircle } from 'lucide-react';
import type { Wedding } from '../../types/platform.ts';
import { QrSvg } from '../shared/QrSvg.tsx';

interface CoupleShareTabProps {
  wedding: Wedding;
}

export function CoupleShareTab({ wedding }: CoupleShareTabProps) {
  const coupleNames = `${wedding.brideName} & ${wedding.groomName}`;
  const monogram = `${wedding.brideName.trim().charAt(0).toUpperCase()} & ${wedding.groomName.trim().charAt(0).toUpperCase()}`;
  const inviteUrl = `https://varam.in/${wedding.slug}`;
  const whatsappMessage = `Warm invitation! We would love to celebrate our wedding (${wedding.weddingDate} • ${wedding.city}) with you. View our ceremony itinerary, RSVP in 1 tap, and share your blessings here: ${inviteUrl}`;
  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(whatsappMessage)}`;

  return (
    <div className="grid gap-6 md:grid-cols-2 min-w-0">
      {/* Monogram QR Print Card */}
      <div
        className="rounded-2xl border p-6 flex flex-col items-center text-center space-y-4 min-w-0"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
      >
        <h2 className="font-display text-2xl font-bold" style={{ color: 'var(--text-charcoal)' }}>
          Print Monogram Invitation QR
        </h2>
        <QrSvg
          testId="couple-monogram-qr-svg"
          value={inviteUrl}
          size={220}
          centerMonogram={monogram}
          ariaLabel={`Monogram QR code for ${coupleNames}`}
        />
        <div className="space-y-1 min-w-0 max-w-full">
          <div className="text-xs font-semibold break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-charcoal)' }}>
            Scan for Events, RSVP &amp; Blessings • varam.in/{wedding.slug}
          </div>
          {typeof window !== 'undefined' && window.location?.origin && (
            <a
              data-testid="couple-live-share-url"
              href={`/${wedding.slug}`}
              className="block text-[11px] font-mono underline break-all"
              style={{ color: 'var(--brand-primary)' }}
            >
              {window.location.origin}/{wedding.slug}
            </a>
          )}
          <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            High-contrast modules with 4-module quiet zone for crisp wedding card &amp; table-tent printing.
          </p>
        </div>
      </div>

      {/* WhatsApp Share */}
      <div
        className="rounded-2xl border p-6 flex flex-col justify-between space-y-4 min-w-0"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
      >
        <div className="space-y-3 min-w-0">
          <h2 className="font-display text-2xl font-bold" style={{ color: 'var(--text-charcoal)' }}>
            WhatsApp Invitation Share
          </h2>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Pre-formatted message ready for family WhatsApp groups and individual invites:
          </p>
          <div
            className="rounded-xl border p-4 text-xs leading-relaxed break-words [overflow-wrap:anywhere]"
            style={{
              backgroundColor: 'var(--bg-ivory)',
              borderColor: 'var(--border-soft)',
              color: 'var(--text-charcoal)',
            }}
          >
            {whatsappMessage}
          </div>
        </div>

        <div>
          <a
            data-testid="couple-whatsapp-invite-link"
            href={whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 min-h-[48px] rounded-xl px-5 py-2.5 text-sm font-semibold"
            style={{
              backgroundColor: 'var(--brand-primary)',
              color: 'var(--text-on-primary)',
            }}
          >
            <MessageCircle className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            <span>Share Invite on WhatsApp</span>
          </a>
        </div>
      </div>
    </div>
  );
}
