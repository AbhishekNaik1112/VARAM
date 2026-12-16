import { Download, MessageCircle, RotateCcw } from 'lucide-react';
import { usePlatformStore } from '../../state/usePlatformStore.tsx';
import type { GiftOrder, GoalAllocation, Wedding, WeddingGoal } from '../../types/platform.ts';
import { escapeCsvCell } from '../../utils/domainRules.ts';
import { formatINR, paiseToRupees } from '../../utils/money.ts';
import { StatusBadge } from '../shared/StatusBadge.tsx';

export { escapeCsvCell };

interface CoupleLedgerTabProps {
  wedding: Wedding;
  orders: GiftOrder[];
  goals: WeddingGoal[];
  allocations: GoalAllocation[];
}

export function CoupleLedgerTab({
  wedding,
  orders,
  goals,
  allocations,
}: CoupleLedgerTabProps) {
  const { approveRefund } = usePlatformStore();
  const goalMap = new Map(goals.map((g) => [g.id, g.title]));
  const coupleNames = `${wedding.brideName} & ${wedding.groomName}`;

  const handleExportCsv = () => {
    const headers = [
      'Order ID',
      'Date',
      'Guest Name',
      'Phone',
      'Relationship',
      'PAN',
      'Goal Allocations',
      'Gift Amount (INR)',
      'Fee Bearer',
      'Platform Fee (INR)',
      'GST (INR)',
      'Couple Settlement (INR)',
      'Status',
      'Bank UTR',
      'Settlement UTR',
      'Refund Reason',
    ];

    const rows = orders.map((order) => {
      const orderAllocs = allocations
        .filter((a) => a.giftOrderId === order.id)
        .map((a) => `${goalMap.get(a.goalId) ?? a.goalId}: INR ${paiseToRupees(a.amountPaise)}`)
        .join(' | ');

      return [
        order.id,
        order.createdAt,
        order.guestName,
        order.guestPhone,
        order.relationship,
        order.guestPanEncrypted ?? '',
        orderAllocs,
        String(paiseToRupees(order.giftTotalPaise)),
        order.feeBearer,
        String(paiseToRupees(order.platformFeePaise)),
        String(paiseToRupees(order.gstOnFeePaise)),
        String(paiseToRupees(order.coupleSettlementPaise)),
        order.status,
        order.bankUtr ?? '',
        order.settlementUtr ?? '',
        order.refundReason ?? '',
      ]
        .map(escapeCsvCell)
        .join(',');
    });

    const csvContent = '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `varam-shagun-ledger-${wedding.slug}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="space-y-4">
      {/* M1 Block 4 Income-tax Act 2025 §92(3)(b) Notice */}
      <div
        className="rounded-xl border p-4 text-xs"
        style={{
          backgroundColor: 'var(--bg-subtle)',
          borderColor: 'var(--border-soft)',
          color: 'var(--text-charcoal)',
        }}
      >
        <strong>Tax-Ready Digital Shagun Ledger:</strong> Under Section 92(3)(b) of the Income-tax Act, 2025, genuine wedding gifts received by the bride and groom on the occasion of their own marriage are exempt from income tax. Every verified blessing generates a UTR-backed entry for your bank and tax records.
      </div>

      <div
        className="rounded-2xl border p-5 space-y-4 min-w-0"
        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-strong)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-bold" style={{ color: 'var(--text-charcoal)' }}>
              Digital Shagun Ledger ({orders.length} orders)
            </h2>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Approve 24h typo refund requests or send 1-tap WhatsApp thank-you notes.
            </p>
          </div>

          <button
            type="button"
            data-testid="couple-ledger-export-csv-btn"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-2 min-h-[44px] rounded-xl border px-4 py-2 text-xs font-semibold cursor-pointer"
            style={{
              backgroundColor: 'var(--brand-primary)',
              borderColor: 'var(--brand-primary)',
              color: 'var(--text-on-primary)',
            }}
          >
            <Download className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            <span>Export CSV</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table data-testid="couple-ledger-table" className="w-full text-left text-xs">
            <thead>
              <tr className="border-b" style={{ borderColor: 'var(--border-soft)', color: 'var(--text-muted)' }}>
                <th className="py-2 pr-3">Donor</th>
                <th className="py-2 pr-3">Allocations</th>
                <th className="py-2 pr-3">Amount &amp; Fee</th>
                <th className="py-2 pr-3">Bank / Settlement UTR</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {orders.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-4 text-sm" style={{ color: 'var(--text-muted)' }}>
                    No shagun contributions recorded yet for {coupleNames}.
                  </td>
                </tr>
              ) : (
                orders.map((order) => {
                  const orderAllocs = allocations.filter((a) => a.giftOrderId === order.id);
                  const phoneDigits = order.guestPhone.replace(/\D/g, '');
                  const thankYouText = `Dear ${order.guestName}, thank you from the bottom of our hearts for your ${formatINR(order.giftTotalPaise)} wedding blessing for ${coupleNames}! (Ref: ${order.bankUtr ?? order.id})`;
                  const waHref = `https://wa.me/${phoneDigits}?text=${encodeURIComponent(thankYouText)}`;

                  return (
                    <tr
                      key={order.id}
                      data-testid={`couple-ledger-row-${order.id}`}
                      className="border-b last:border-b-0 align-top"
                      style={{ borderColor: 'var(--border-soft)' }}
                    >
                      <td className="py-3 pr-3 max-w-[200px] break-words [overflow-wrap:anywhere]">
                        <div className="font-semibold" style={{ color: 'var(--text-charcoal)' }}>
                          {order.guestName}
                        </div>
                        <div style={{ color: 'var(--text-muted)' }}>
                          {order.relationship} • {order.guestPhone}
                        </div>
                        {order.guestPanEncrypted && (
                          <div className="font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>
                            {order.guestPanEncrypted}
                          </div>
                        )}
                      </td>

                      <td className="py-3 pr-3 max-w-[200px] break-words [overflow-wrap:anywhere]">
                        <ul className="space-y-0.5">
                          {orderAllocs.map((a) => (
                            <li key={a.id} className="tabular-money">
                              {goalMap.get(a.goalId) ?? a.goalId}: {formatINR(a.amountPaise)}
                            </li>
                          ))}
                        </ul>
                      </td>

                      <td className="py-3 pr-3 tabular-money">
                        <div className="font-semibold" style={{ color: 'var(--text-charcoal)' }}>
                          {formatINR(order.giftTotalPaise)}
                        </div>
                        <div style={{ color: 'var(--text-muted)' }}>
                          {order.feeBearer} fee: {formatINR(order.platformFeePaise)}
                        </div>
                      </td>

                      <td className="py-3 pr-3 font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        <div>UTR: {order.bankUtr ?? '—'}</div>
                        {order.settlementUtr && <div>Settle: {order.settlementUtr}</div>}
                      </td>

                      <td className="py-3 pr-3 max-w-[180px] break-words [overflow-wrap:anywhere]">
                        <StatusBadge
                          status={order.status}
                          testId={`couple-ledger-status-${order.id}`}
                        />
                        {order.refundReason && (
                          <div className="text-[11px] mt-1 break-words [overflow-wrap:anywhere]" style={{ color: 'var(--text-muted)' }}>
                            {order.refundReason}
                          </div>
                        )}
                      </td>

                      <td className="py-3">
                        <div className="flex flex-wrap gap-2">
                          {order.status === 'REFUND_REQUESTED' && (
                            <button
                              type="button"
                              data-testid={`couple-ledger-approve-refund-btn-${order.id}`}
                              onClick={() => approveRefund(order.id)}
                              className="inline-flex items-center gap-1 min-h-[36px] rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                              style={{
                                backgroundColor: 'var(--brand-primary)',
                                color: 'var(--text-on-primary)',
                              }}
                            >
                              <RotateCcw className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
                              <span>Approve Refund</span>
                            </button>
                          )}

                          {(order.status === 'CAPTURED' || order.status === 'SETTLED') && (
                            <a
                              data-testid={`couple-ledger-whatsapp-thanks-btn-${order.id}`}
                              href={waHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 min-h-[36px] rounded-lg border px-2.5 py-1 text-[11px] font-semibold"
                              style={{
                                backgroundColor: 'var(--bg-subtle)',
                                borderColor: 'var(--border-strong)',
                                color: 'var(--status-settled)',
                              }}
                            >
                              <MessageCircle className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
                              <span>WhatsApp Thanks</span>
                            </a>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
