import { Hono, type MiddlewareHandler } from 'hono';
import { eq } from 'drizzle-orm';
import { createDb } from '../db/index.ts';
import * as schema from '../db/schema.ts';
import type { AppVariables, AuthUser, Env } from './env.ts';
import { ensureDevSeeded, generateId, getClientIp, nowIso, sha256Hex } from './lib/utils.ts';

export const SESSION_COOKIE_NAME = 'varam_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) {
    bin += String.fromCharCode(b);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const derived = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: 10_000, hash: 'SHA-256' },
    key,
    256,
  );
  return `pbkdf2:10000:${toBase64Url(salt)}:${toBase64Url(new Uint8Array(derived))}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split(':');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') {
    return false;
  }
  const iterations = Number(parts[1]);
  const salt = fromBase64Url(parts[2]!);
  const expected = fromBase64Url(parts[3]!);
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const derived = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: salt as unknown as BufferSource, iterations, hash: 'SHA-256' },
      key,
      expected.length * 8,
    ),
  );
  if (derived.length !== expected.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < derived.length; i += 1) {
    diff |= derived[i]! ^ expected[i]!;
  }
  return diff === 0;
}

function parseCookies(header: string | undefined): Record<string, string> {
  if (!header) return {};
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    out[k] = decodeURIComponent(v);
  }
  return out;
}

async function createSessionCookie(
  env: Env,
  userId: string,
): Promise<{ token: string; cookieValue: string }> {
  const db = createDb(env.DB);
  const tokenBytes = crypto.getRandomValues(new Uint8Array(32));
  const token = toBase64Url(tokenBytes);
  const tokenHash = await sha256Hex(`${env.SESSION_SECRET ?? 'dev-secret'}:${token}`);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();

  await db.insert(schema.sessions).values({
    id: generateId('ses'),
    userId,
    tokenHash,
    expiresAt,
    createdAt: nowIso(),
  });

  const secureFlag = env.APP_ENV === 'production' ? '; Secure' : '';
  const cookieValue = `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}${secureFlag}`;
  return { token, cookieValue };
}

export const optionalAuth: MiddlewareHandler<{ Bindings: Env; Variables: AppVariables }> = async (
  c,
  next,
) => {
  const cookies = parseCookies(c.req.header('cookie'));
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) {
    c.set('user', null);
    await next();
    return;
  }

  const db = createDb(c.env.DB);
  const tokenHash = await sha256Hex(`${c.env.SESSION_SECRET ?? 'dev-secret'}:${token}`);
  const [session] = await db
    .select()
    .from(schema.sessions)
    .where(eq(schema.sessions.tokenHash, tokenHash))
    .limit(1);

  if (!session || new Date(session.expiresAt).getTime() <= Date.now()) {
    c.set('user', null);
    await next();
    return;
  }

  const [user] = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.id, session.userId))
    .limit(1);

  c.set(
    'user',
    user
      ? {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          role: user.role,
        }
      : null,
  );
  await next();
};

export function requireAuth(): MiddlewareHandler<{ Bindings: Env; Variables: AppVariables }> {
  return async (c, next) => {
    const user = c.get('user');
    if (!user) {
      return c.json({ error: 'Authentication required' }, 401);
    }
    await next();
  };
}

export function requireRole(
  ...roles: Array<AuthUser['role']>
): MiddlewareHandler<{ Bindings: Env; Variables: AppVariables }> {
  return async (c, next) => {
    const user = c.get('user');
    if (!user) {
      return c.json({ error: 'Authentication required' }, 401);
    }
    if (!roles.includes(user.role)) {
      return c.json({ error: 'Forbidden for your role' }, 403);
    }
    await next();
  };
}

export const authRoutes = new Hono<{ Bindings: Env; Variables: AppVariables }>();

authRoutes.post('/login', async (c) => {
  const db = createDb(c.env.DB);
  await ensureDevSeeded(db, c.env, hashPassword);

  const body = (await c.req.json().catch(() => null)) as { email?: string; password?: string } | null;
  const email = body?.email?.trim().toLowerCase() ?? '';
  const password = body?.password ?? '';

  if (!email || !password) {
    return c.json({ error: 'Email and password are required' }, 400);
  }

  const [user] = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.email, email))
    .limit(1);

  if (!user || !user.passwordHash || !(await verifyPassword(password, user.passwordHash))) {
    return c.json({ error: 'Invalid email or password' }, 401);
  }

  const { cookieValue } = await createSessionCookie(c.env, user.id);
  c.header('Set-Cookie', cookieValue);

  return c.json({
    user: {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
    },
  });
});

authRoutes.post('/magic-link', async (c) => {
  const db = createDb(c.env.DB);
  await ensureDevSeeded(db, c.env, hashPassword);

  const body = (await c.req.json().catch(() => null)) as { email?: string } | null;
  const email = body?.email?.trim().toLowerCase() ?? '';
  if (!email) {
    return c.json({ error: 'Email is required' }, 400);
  }

  const [user] = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.email, email))
    .limit(1);

  if (!user) {
    return c.json({ sent: true });
  }

  const token = toBase64Url(crypto.getRandomValues(new Uint8Array(24)));
  const tokenHash = await sha256Hex(`${c.env.SESSION_SECRET ?? 'dev-secret'}:${token}`);
  await db.insert(schema.magicLinks).values({
    id: generateId('ml'),
    userId: user.id,
    tokenHash,
    expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    usedAt: null,
    createdAt: nowIso(),
  });

  if (c.env.APP_ENV === 'development') {
    console.log(`[VARAM DEV MAGIC LINK] ${email} -> token=${token} ip=${getClientIp(c)}`);
    return c.json({ sent: true, devMagicToken: token });
  }
  return c.json({ sent: true });
});

authRoutes.post('/magic-link/verify', async (c) => {
  const db = createDb(c.env.DB);
  const body = (await c.req.json().catch(() => null)) as { token?: string } | null;
  const token = body?.token?.trim() ?? '';
  if (!token) {
    return c.json({ error: 'Token is required' }, 400);
  }

  const tokenHash = await sha256Hex(`${c.env.SESSION_SECRET ?? 'dev-secret'}:${token}`);
  const [link] = await db
    .select()
    .from(schema.magicLinks)
    .where(eq(schema.magicLinks.tokenHash, tokenHash))
    .limit(1);

  if (!link || link.usedAt || new Date(link.expiresAt).getTime() <= Date.now()) {
    return c.json({ error: 'Magic link expired or invalid' }, 401);
  }

  await db
    .update(schema.magicLinks)
    .set({ usedAt: nowIso() })
    .where(eq(schema.magicLinks.id, link.id));

  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, link.userId)).limit(1);
  if (!user) {
    return c.json({ error: 'User not found' }, 404);
  }

  const { cookieValue } = await createSessionCookie(c.env, user.id);
  c.header('Set-Cookie', cookieValue);
  return c.json({
    user: { id: user.id, email: user.email, fullName: user.fullName, role: user.role },
  });
});

authRoutes.post('/logout', async (c) => {
  const cookies = parseCookies(c.req.header('cookie'));
  const token = cookies[SESSION_COOKIE_NAME];
  if (token) {
    const db = createDb(c.env.DB);
    const tokenHash = await sha256Hex(`${c.env.SESSION_SECRET ?? 'dev-secret'}:${token}`);
    await db.delete(schema.sessions).where(eq(schema.sessions.tokenHash, tokenHash));
  }
  c.header('Set-Cookie', `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  return c.json({ ok: true });
});

authRoutes.get('/me', (c) => {
  return c.json({ user: c.get('user') });
});
