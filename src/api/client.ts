import type { FeeBearer, GiftOrder } from '../types/platform.ts';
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
  return fetchJson<{ rsvp: unknown }>(`/api/weddings/${encodeURIComponent(slug)}/rsvps`, {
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
