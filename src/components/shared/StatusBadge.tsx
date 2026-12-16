import type { GiftOrderStatus, PennyDropStatus, WeddingStatus } from '../../types/platform.ts';

type BadgeTone = 'live' | 'pending' | 'action' | 'locked' | 'draft';

const WEDDING_TONE: Record<WeddingStatus, { tone: BadgeTone; label: string }> = {
  LIVE: { tone: 'live', label: 'LIVE' },
  KYC_PENDING: { tone: 'pending', label: 'KYC PENDING' },
  ACTION_REQUIRED: { tone: 'action', label: 'ACTION REQUIRED' },
  LOCKED: { tone: 'locked', label: 'LOCKED (T+15)' },
  CANCELLED: { tone: 'action', label: 'CANCELLED' },
  DRAFT: { tone: 'draft', label: 'DRAFT' },
};

const TONE_STYLES: Record<BadgeTone, { bg: string; text: string }> = {
  live: { bg: 'var(--status-live-bg)', text: 'var(--status-live-text)' },
  pending: { bg: 'var(--status-pending-bg)', text: 'var(--status-pending-text)' },
  action: { bg: 'var(--status-action-bg)', text: 'var(--status-action-text)' },
  locked: { bg: 'var(--status-locked-bg)', text: 'var(--status-locked-text)' },
  draft: { bg: 'var(--status-draft-bg)', text: 'var(--status-draft-text)' },
};

export function StatusBadge({
  status,
  testId,
}: {
  status: WeddingStatus | GiftOrderStatus | PennyDropStatus;
  testId?: string;
}) {
  let tone: BadgeTone = 'draft';
  let label: string = status;

  if (status in WEDDING_TONE) {
    const info = WEDDING_TONE[status as WeddingStatus];
    tone = info.tone;
    label = info.label;
  } else if (status === 'SETTLED' || status === 'CAPTURED' || status === 'MATCHED') {
    tone = 'live';
  } else if (status === 'PENDING' || status === 'REFUND_REQUESTED' || status === 'NOT_STARTED') {
    tone = 'pending';
  } else if (status === 'FAILED' || status === 'MISMATCH' || status === 'REFUNDED') {
    tone = 'action';
  }

  const colors = TONE_STYLES[tone];

  return (
    <span
      data-testid={testId}
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold tracking-wide uppercase whitespace-nowrap"
      style={{
        backgroundColor: colors.bg,
        color: colors.text,
      }}
    >
      <span
        className="h-1.5 w-1.5 rounded-full"
        style={{ backgroundColor: colors.text }}
        aria-hidden="true"
      />
      {label}
    </span>
  );
}
