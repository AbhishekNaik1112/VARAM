import type { D1Database, Fetcher, R2Bucket } from '@cloudflare/workers-types';

export interface Env {
  DB: D1Database;
  PROOFS_BUCKET?: R2Bucket;
  ASSETS: Fetcher;
  APP_ENV: string;
  GST_REGISTERED_MODE: string;
  SESSION_SECRET?: string;
  WEBHOOK_HMAC_SECRET?: string;
  CASHFREE_APP_ID?: string;
  CASHFREE_SECRET_KEY?: string;
  RESEND_API_KEY?: string;
}

export interface AuthUser {
  id: string;
  email: string | null;
  fullName: string;
  role: 'COUPLE' | 'ADMIN';
}

export type AppVariables = {
  user: AuthUser | null;
};
