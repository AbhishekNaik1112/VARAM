import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Hono } from 'hono';
import { createRateLimiter } from '../worker/middleware/rateLimit.ts';

describe('Worker Rate Limiter Middleware', () => {
  it('allows requests up to maxRequests, returns 429 with Retry-After on excess, isolates by IP, and resets after window', async () => {
    let nowMs = 1_700_000_000_000;
    const app = new Hono();
    app.use(
      '/limited',
      createRateLimiter({
        maxRequests: 3,
        windowMs: 60_000,
        nowFn: () => nowMs,
      }),
    );
    app.post('/limited', (c) => c.json({ ok: true }));

    const reqFromIp = (ip: string) =>
      new Request('http://localhost/limited', {
        method: 'POST',
        headers: { 'cf-connecting-ip': ip },
      });

    // 1..3 pass with decreasing X-RateLimit-Remaining
    for (let i = 0; i < 3; i += 1) {
      const res = await app.fetch(reqFromIp('1.2.3.4'));
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('x-ratelimit-remaining'), String(2 - i));
    }

    // 4th from same IP returns 429
    const blocked = await app.fetch(reqFromIp('1.2.3.4'));
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get('retry-after')) >= 1);
    const blockedBody = (await blocked.json()) as { error: string };
    assert.match(blockedBody.error, /rate limit/i);

    // Different IP still succeeds
    const otherIp = await app.fetch(reqFromIp('5.6.7.8'));
    assert.equal(otherIp.status, 200);

    // Advance past window -> original IP allowed again
    nowMs += 61_000;
    const afterWindow = await app.fetch(reqFromIp('1.2.3.4'));
    assert.equal(afterWindow.status, 200);
  });
});
