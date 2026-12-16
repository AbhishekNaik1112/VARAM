import type { Env } from '../../worker/env.ts';
import type { R2Bucket, Fetcher } from '@cloudflare/workers-types';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInMemoryD1 } from './sqliteD1.ts';
import { createDb } from '../../db/index.ts';
import { seedDatabase } from '../../db/seed.ts';
import { hashPassword } from '../../worker/auth.ts';

export class InMemoryR2Bucket {
  public readonly objects = new Map<string, { body: Uint8Array; httpMetadata?: Record<string, string>; customMetadata?: Record<string, string> }>();

  async put(
    key: string,
    value: ArrayBuffer | ArrayBufferView | string | ReadableStream | Blob | null,
    options?: { httpMetadata?: Record<string, string>; customMetadata?: Record<string, string> },
  ) {
    let bytes: Uint8Array;
    if (value === null) {
      bytes = new Uint8Array(0);
    } else if (typeof value === 'string') {
      bytes = new TextEncoder().encode(value);
    } else if (value instanceof ArrayBuffer) {
      bytes = new Uint8Array(value);
    } else if (ArrayBuffer.isView(value)) {
      bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    } else {
      bytes = new Uint8Array(0);
    }
    this.objects.set(key, {
      body: bytes,
      httpMetadata: options?.httpMetadata,
      customMetadata: options?.customMetadata,
    });
    return { key, size: bytes.byteLength };
  }

  async get(key: string) {
    const entry = this.objects.get(key);
    if (!entry) return null;
    return {
      key,
      size: entry.body.byteLength,
      httpMetadata: entry.httpMetadata,
      customMetadata: entry.customMetadata,
      async arrayBuffer() {
        return entry.body.buffer.slice(entry.body.byteOffset, entry.body.byteOffset + entry.body.byteLength);
      },
      async text() {
        return new TextDecoder().decode(entry.body);
      },
    };
  }

  async delete(keys: string | string[]) {
    const list = Array.isArray(keys) ? keys : [keys];
    for (const k of list) {
      this.objects.delete(k);
    }
  }

  async head(key: string) {
    const entry = this.objects.get(key);
    if (!entry) return null;
    return { key, size: entry.body.byteLength };
  }

  async list(options?: { prefix?: string }) {
    const prefix = options?.prefix ?? '';
    const objects = [...this.objects.entries()]
      .filter(([k]) => k.startsWith(prefix))
      .map(([key, v]) => ({ key, size: v.body.byteLength }));
    return { objects, truncated: false, delimitedPrefixes: [] };
  }
}

export async function createTestWorkerEnv(): Promise<{
  env: Env;
  r2: InMemoryR2Bucket;
  cleanup: () => void;
}> {
  const d1 = createInMemoryD1();
  const sql = readFileSync(resolve('db/migrations/0001_initial.sql'), 'utf8');
  await d1.exec(sql);
  const db = createDb(d1);
  const devPasswordHash = await hashPassword('varam-dev-pass');
  await seedDatabase(db, { defaultPasswordHash: devPasswordHash });

  const r2 = new InMemoryR2Bucket();
  const env: Env = {
    DB: d1,
    PROOFS_BUCKET: r2 as unknown as R2Bucket,
    ASSETS: {
      fetch: async () => new Response('Not Found', { status: 404 }),
    } as unknown as Fetcher,
    APP_ENV: 'development',
    GST_REGISTERED_MODE: 'false',
    SESSION_SECRET: 'test-session-secret',
    WEBHOOK_HMAC_SECRET: 'test-webhook-secret',
  };

  return {
    env,
    r2,
    cleanup: () => d1.close(),
  };
}

export async function loginAs(
  app: { fetch: (req: Request, env: Env) => Response | Promise<Response> },
  env: Env,
  email: string,
  password: string = 'varam-dev-pass',
): Promise<string> {
  const res = await app.fetch(
    new Request('http://localhost/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    }),
    env,
  );
  if (res.status !== 200) {
    throw new Error(`Login failed for ${email}: ${res.status} ${await res.text()}`);
  }
  const cookie = res.headers.get('set-cookie');
  if (!cookie) {
    throw new Error('Missing set-cookie header on login');
  }
  return cookie.split(';')[0]!;
}
