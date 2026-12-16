import type { MiddlewareHandler } from 'hono';

interface RateLimitOptions {
  maxRequests: number;
  windowMs: number;
  nowFn?: () => number;
  keyPrefix?: string;
}

interface BucketEntry {
  count: number;
  resetAt: number;
}

const DEFAULT_STORE = new Map<string, BucketEntry>();

export function resetRateLimitStore(): void {
  DEFAULT_STORE.clear();
}

export function createRateLimiter(options: RateLimitOptions): MiddlewareHandler {
  const store = options.nowFn ? new Map<string, BucketEntry>() : DEFAULT_STORE;
  const nowFn = options.nowFn ?? (() => Date.now());
  const prefix = options.keyPrefix ?? 'rl';

  return async (c, next) => {
    const ip =
      c.req.header('cf-connecting-ip') ??
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
      '127.0.0.1';
    const key = `${prefix}:${ip}`;
    const now = nowFn();

    // Opportunistic sweep if map grows large in long-lived isolates
    if (store.size > 500) {
      for (const [k, entry] of store) {
        if (entry.resetAt <= now) {
          store.delete(k);
        }
      }
    }

    const existing = store.get(key);
    const entry: BucketEntry =
      !existing || existing.resetAt <= now
        ? { count: 0, resetAt: now + options.windowMs }
        : existing;

    if (entry.count >= options.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      c.header('Retry-After', String(retryAfterSec));
      c.header('X-RateLimit-Remaining', '0');
      return c.json(
        { error: 'Rate limit exceeded. Please wait a moment and try again.' },
        429,
      );
    }

    entry.count += 1;
    store.set(key, entry);
    c.header('X-RateLimit-Remaining', String(Math.max(0, options.maxRequests - entry.count)));
    await next();
  };
}
