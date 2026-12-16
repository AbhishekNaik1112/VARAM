import type { Env } from '../env.ts';

export interface CreateOrderInput {
  orderId: string;
  paOrderId: string;
  totalPayablePaise: number;
  coupleNames: string;
  slug: string;
  guestName: string;
  guestPhone: string;
  guestEmail: string | null;
  paVendorId: string | null;
}

export interface PaymentSessionResult {
  provider: 'CASHFREE_EASY_SPLIT';
  mode: 'SANDBOX_SIMULATOR' | 'CASHFREE_SANDBOX';
  paOrderId: string;
  paymentSessionId: string;
  upiUri: string;
  qrPayload: string;
}

export interface PaymentGatewayAdapter {
  createOrder(input: CreateOrderInput): Promise<PaymentSessionResult>;
  issueRefund(params: { paPaymentId: string; amountPaise: number; reason: string }): Promise<{ refundId: string; status: 'REFUNDED' }>;
  signWebhookPayload(timestamp: string, rawBody: string, secret: string): Promise<string>;
  verifyWebhookSignature(timestamp: string, rawBody: string, signature: string, secret: string): Promise<boolean>;
}

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) {
    bin += String.fromCharCode(b);
  }
  return btoa(bin);
}

async function computeHmacBase64(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return toBase64(new Uint8Array(sig));
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export class SandboxCashfreeAdapter implements PaymentGatewayAdapter {
  private readonly env: Env;

  constructor(env: Env) {
    this.env = env;
  }

  async createOrder(input: CreateOrderInput): Promise<PaymentSessionResult> {
    const rupees = (input.totalPayablePaise / 100).toFixed(2);
    const note = encodeURIComponent(`Varam Blessing - ${input.coupleNames}`);
    const upiUri = `upi://pay?pa=varam.escrow@cashfree&pn=Varam%20Registry&tr=${encodeURIComponent(input.paOrderId)}&tn=${note}&am=${rupees}&cu=INR`;

    return {
      provider: 'CASHFREE_EASY_SPLIT',
      mode: this.env.CASHFREE_APP_ID && this.env.CASHFREE_SECRET_KEY ? 'CASHFREE_SANDBOX' : 'SANDBOX_SIMULATOR',
      paOrderId: input.paOrderId,
      paymentSessionId: `session_sim_${input.paOrderId}`,
      upiUri,
      qrPayload: upiUri,
    };
  }

  async issueRefund(params: {
    paPaymentId: string;
    amountPaise: number;
    reason: string;
  }): Promise<{ refundId: string; status: 'REFUNDED' }> {
    return {
      refundId: `cf_rfnd_${params.paPaymentId.slice(-8)}_${params.amountPaise}`,
      status: 'REFUNDED',
    };
  }

  async signWebhookPayload(timestamp: string, rawBody: string, secret: string): Promise<string> {
    return computeHmacBase64(secret, `${timestamp}${rawBody}`);
  }

  async verifyWebhookSignature(
    timestamp: string,
    rawBody: string,
    signature: string,
    secret: string,
  ): Promise<boolean> {
    if (!timestamp || !signature || !secret) {
      return false;
    }
    const expected = await this.signWebhookPayload(timestamp, rawBody, secret);
    return constantTimeEqual(expected, signature);
  }
}

export function createPaymentAdapter(env: Env): PaymentGatewayAdapter {
  return new SandboxCashfreeAdapter(env);
}
