import type {
  AuditLogEntry,
  FeeBearer,
  GiftOrder,
  GoalAllocation,
  GoalIconKey,
  KycDocument,
  ReconciliationException,
  RsvpEntry,
  ThemeId,
  Wedding,
  WeddingEvent,
  WeddingGoal,
} from '../types/platform.ts';
import type { FeeSplitResult } from '../utils/money.ts';

export interface ApiHealthResponse {
  status: string;
  db: string;
  weddingsCount: number;
  gstRegisteredMode: boolean;
  timestamp: string;
}

export interface ApiAuthUser {
  id: string;
  email: string | null;
  fullName: string;
  role: 'COUPLE' | 'ADMIN';
}

export interface ApiPublicWeddingSummary {
  id: string;
  slug: string;
  brideName: string;
  groomName: string;
  weddingDate: string;
  city: string;
  storySubtitle: string | null;
  themeId: ThemeId;
  pinProtected: boolean;
  showGoalProgress: boolean;
  status: Wedding['status'];
  payoutHolderName: string | null;
  bankAccountMasked: string | null;
  pennyDropStatus: Wedding['pennyDropStatus'];
  coupleFeeCapPaise: number;
  coupleFeesChargedPaise: number;
  giftingOpensAt: string;
  giftingClosesAt: string;
  referralCode: string | null;
  createdAt: string;
}

export interface ApiCoupleDashboardBundle {
  wedding: Wedding;
  events: WeddingEvent[];
  goals: WeddingGoal[];
  rsvps: RsvpEntry[];
  giftOrders: GiftOrder[];
  allocations: GoalAllocation[];
  kycDocuments: KycDocument[];
  auditLogs: AuditLogEntry[];
}

export interface ApiAdminOverviewBundle {
  weddings: Array<Wedding & { venueFingerprintCollision?: boolean }>;
  kycDocuments: KycDocument[];
  exceptions: ReconciliationException[];
  giftOrders: GiftOrder[];
  auditLogs: AuditLogEntry[];
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const contentType = res.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    throw new Error(`Unexpected non-JSON response (${res.status}) from ${url}`);
  }
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error ?? `API request failed (${res.status})`);
  }
  return data;
}

export async function checkApiHealth(): Promise<ApiHealthResponse | null> {
  try {
    const res = await fetch('/api/health', { credentials: 'include' });
    const contentType = res.headers.get('content-type') ?? '';
    if (!res.ok || !contentType.includes('application/json')) {
      return null;
    }
    const data = (await res.json()) as ApiHealthResponse;
    return data.status === 'ok' && data.db === 'connected' ? data : null;
  } catch {
    return null;
  }
}

export async function apiLogin(email: string, password: string): Promise<ApiAuthUser> {
  const data = await fetchJson<{ user: ApiAuthUser }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  return data.user;
}

export async function apiLogout(): Promise<void> {
  await fetchJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
}

export async function apiGetMe(): Promise<ApiAuthUser | null> {
  try {
    const data = await fetchJson<{ user: ApiAuthUser | null }>('/api/auth/me');
    return data.user;
  } catch {
    return null;
  }
}

export async function apiGetWeddings(): Promise<ApiPublicWeddingSummary[]> {
  const data = await fetchJson<{ weddings: ApiPublicWeddingSummary[] }>('/api/weddings');
  return data.weddings;
}

export async function apiGetWeddingBySlug(slug: string, pin?: string) {
  return fetchJson<{
    wedding: ApiPublicWeddingSummary;
    pinRequired: boolean;
    events: WeddingEvent[];
    goals: WeddingGoal[];
    goalRaisedPaiseMap?: Record<string, number>;
    blessingWall: Array<{
      id: string;
      guestName: string;
      relationship: string;
      blessingMessage: string;
      createdAt: string;
    }>;
  }>(`/api/weddings/${encodeURIComponent(slug)}`, {
    headers: pin ? { 'X-Invite-Pin': pin } : undefined,
  });
}

export async function apiSubmitRsvp(
  slug: string,
  payload: {
    guestName: string;
    guestPhone: string;
    headcount: number;
    attendingEventIds: string[];
    notes?: string;
  },
) {
  return fetchJson<{ rsvp: RsvpEntry }>(`/api/weddings/${encodeURIComponent(slug)}/rsvps`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function apiCreateOrder(
  slug: string,
  payload: {
    guestName: string;
    guestPhone: string;
    guestEmail?: string;
    guestPan?: string;
    relationship: string;
    blessingMessage: string;
    feeBearer: FeeBearer;
    consentAccepted: boolean;
    allocations: Array<{ goalId: string; amountPaise: number }>;
  },
) {
  return fetchJson<{
    order: GiftOrder;
    split: FeeSplitResult;
    paymentSession: { upiUri: string; paOrderId: string; mode: string };
  }>(`/api/weddings/${encodeURIComponent(slug)}/orders`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function apiSimulateCapture(
  orderId: string,
  outcome: 'CAPTURED' | 'SETTLED' | 'FAILED' = 'CAPTURED',
) {
  return fetchJson<{ idempotent: boolean; order: GiftOrder }>(
    '/api/webhooks/simulate-capture',
    {
      method: 'POST',
      body: JSON.stringify({ orderId, outcome }),
    },
  );
}

export async function apiRequestRefund(orderId: string, reason: string) {
  return fetchJson<{ order: GiftOrder }>(
    `/api/orders/${encodeURIComponent(orderId)}/refund-request`,
    {
      method: 'POST',
      body: JSON.stringify({ reason }),
    },
  );
}

export async function apiGetCoupleDashboard(weddingId: string): Promise<ApiCoupleDashboardBundle> {
  return fetchJson<ApiCoupleDashboardBundle>(
    `/api/couple/weddings/${encodeURIComponent(weddingId)}`,
  );
}

export async function apiUpdateWeddingSettings(
  weddingId: string,
  patch: {
    brideName?: string;
    groomName?: string;
    weddingDate?: string;
    city?: string;
    storySubtitle?: string | null;
    themeId?: ThemeId;
    showGoalProgress?: boolean;
    pin?: string | null;
  },
) {
  return fetchJson<{ wedding: Wedding }>(
    `/api/couple/weddings/${encodeURIComponent(weddingId)}/settings`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    },
  );
}

export async function apiCreateEvent(
  weddingId: string,
  eventInput: {
    title: string;
    startTime: string;
    venueName: string;
    mapsUrl?: string;
    dressCode?: string | null;
  },
) {
  return fetchJson<{ event: WeddingEvent }>(
    `/api/couple/weddings/${encodeURIComponent(weddingId)}/events`,
    {
      method: 'POST',
      body: JSON.stringify(eventInput),
    },
  );
}

export async function apiDeleteEvent(weddingId: string, eventId: string) {
  return fetchJson<{ deleted: boolean }>(
    `/api/couple/weddings/${encodeURIComponent(weddingId)}/events/${encodeURIComponent(eventId)}`,
    { method: 'DELETE' },
  );
}

export async function apiUpsertGoal(
  weddingId: string,
  goalInput: {
    id?: string;
    title: string;
    description: string;
    iconKey: GoalIconKey;
    targetPaise: number | null;
  },
) {
  return fetchJson<{ goal: WeddingGoal }>(
    `/api/couple/weddings/${encodeURIComponent(weddingId)}/goals`,
    {
      method: 'PUT',
      body: JSON.stringify(goalInput),
    },
  );
}

export async function apiDeleteGoal(weddingId: string, goalId: string) {
  return fetchJson<{ deleted?: boolean; archived?: boolean }>(
    `/api/couple/weddings/${encodeURIComponent(weddingId)}/goals/${encodeURIComponent(goalId)}`,
    { method: 'DELETE' },
  );
}

export async function apiSubmitKyc(weddingId: string, payload?: { digiLockerCode?: string }) {
  return fetchJson<{ wedding: Wedding }>(
    `/api/couple/weddings/${encodeURIComponent(weddingId)}/kyc/submit`,
    {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    },
  );
}

export async function apiEmergencyBankChange(
  weddingId: string,
  newBankMasked: string,
  newHolderName: string,
) {
  return fetchJson<{ wedding: Wedding }>(
    `/api/couple/weddings/${encodeURIComponent(weddingId)}/bank-emergency-change`,
    {
      method: 'POST',
      body: JSON.stringify({ newBankMasked, newHolderName }),
    },
  );
}

export async function apiApproveRefund(orderId: string) {
  return fetchJson<{ order: GiftOrder }>(
    `/api/couple/orders/${encodeURIComponent(orderId)}/approve-refund`,
    { method: 'POST' },
  );
}

export async function apiCancelWedding(weddingId: string) {
  return fetchJson<{ wedding: Wedding }>(
    `/api/couple/weddings/${encodeURIComponent(weddingId)}/cancel`,
    { method: 'POST' },
  );
}

export async function apiGetAdminOverview(): Promise<ApiAdminOverviewBundle> {
  return fetchJson<ApiAdminOverviewBundle>('/api/admin/overview');
}

export async function apiAdminApproveKyc(weddingId: string) {
  return fetchJson<{ wedding: Wedding }>(
    `/api/admin/weddings/${encodeURIComponent(weddingId)}/kyc/approve`,
    { method: 'POST' },
  );
}

export async function apiAdminRejectKyc(weddingId: string, reason: string) {
  return fetchJson<{ wedding: Wedding }>(
    `/api/admin/weddings/${encodeURIComponent(weddingId)}/kyc/reject`,
    {
      method: 'POST',
      body: JSON.stringify({ reason }),
    },
  );
}

export async function apiAdminResolveException(exceptionId: string, resolutionNote?: string) {
  return fetchJson<{ exception: ReconciliationException; syncedOrder: GiftOrder | null }>(
    `/api/admin/exceptions/${encodeURIComponent(exceptionId)}/resolve`,
    {
      method: 'POST',
      body: JSON.stringify({ resolutionNote }),
    },
  );
}

export async function apiAdminShiftDate(weddingId: string, weddingDate: string) {
  return fetchJson<{ wedding: Wedding }>(
    `/api/admin/weddings/${encodeURIComponent(weddingId)}/shift-date`,
    {
      method: 'POST',
      body: JSON.stringify({ weddingDate }),
    },
  );
}

export async function apiAdminRunScheduler() {
  return fetchJson<{
    stuckOrdersFlagged: number;
    weddingsAutoLocked: number;
    proofsPurged: number;
    emailsProcessed: number;
    ranAt: string;
  }>('/api/admin/scheduler/run', { method: 'POST' });
}
