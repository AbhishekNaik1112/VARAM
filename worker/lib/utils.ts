import type { Context } from 'hono';
import type { VaramDb } from '../../db/index.ts';
import * as schema from '../../db/schema.ts';
import { seedDatabase } from '../../db/seed.ts';
import type { AuditActorRole } from '../../src/types/platform.ts';
import type { AppVariables, Env } from '../env.ts';

export type AppContext = Context<{ Bindings: Env; Variables: AppVariables }>;

export function generateId(prefix: string): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

export function nowIso(override?: Date): string {
  return (override ?? new Date()).toISOString();
}

export function getClientIp(c: AppContext): string {
  return (
    c.req.header('cf-connecting-ip') ??
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
    '127.0.0.1'
  );
}

export function parseCsvJsonArray(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export async function addAuditLog(
  db: VaramDb,
  params: {
    actorId: string | null;
    actorRole: AuditActorRole;
    weddingId: string | null;
    action: string;
    metadata: Record<string, unknown>;
    ipAddress: string;
    createdAt?: string;
  },
): Promise<void> {
  await db.insert(schema.auditLogs).values({
    id: generateId('aud'),
    actorId: params.actorId,
    actorRole: params.actorRole,
    weddingId: params.weddingId,
    action: params.action,
    metadataJson: JSON.stringify(params.metadata),
    ipAddress: params.ipAddress,
    createdAt: params.createdAt ?? nowIso(),
  });
}

export async function enqueueEmail(
  db: VaramDb,
  params: {
    toEmail: string;
    subject: string;
    bodyText: string;
    createdAt?: string;
  },
): Promise<void> {
  await db.insert(schema.emailOutbox).values({
    id: generateId('mail'),
    toEmail: params.toEmail,
    subject: params.subject,
    bodyText: params.bodyText,
    status: 'PENDING',
    attempts: 0,
    lastError: null,
    sentAt: null,
    createdAt: params.createdAt ?? nowIso(),
  });
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function isGstRegistered(env: Env): boolean {
  return env.GST_REGISTERED_MODE === 'true';
}

export async function ensureDevSeeded(
  db: VaramDb,
  env: Env,
  hashPasswordFn: (password: string) => Promise<string>,
): Promise<void> {
  if (env.APP_ENV !== 'development') {
    return;
  }
  const existing = await db.select({ id: schema.weddings.id }).from(schema.weddings).limit(1);
  if (existing.length > 0) {
    return;
  }
  const devHash = await hashPasswordFn('varam-dev-pass');
  await seedDatabase(db, { defaultPasswordHash: devHash });
}
