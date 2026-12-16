import type { ExecutionContext, ScheduledController } from '@cloudflare/workers-types';
import { Hono } from 'hono';
import { authRoutes, optionalAuth } from './auth.ts';
import { runScheduledMaintenance } from './cron.ts';
import type { AppVariables, Env } from './env.ts';
import { createRateLimiter } from './middleware/rateLimit.ts';
import { adminRoutes } from './routes/admin.ts';
import { coupleRoutes } from './routes/couple.ts';
import { publicRoutes } from './routes/public.ts';
import { webhookRoutes } from './routes/webhooks.ts';

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

const authRateLimiter = createRateLimiter({
  maxRequests: 25,
  windowMs: 60_000,
  keyPrefix: 'auth',
});
const orderRateLimiter = createRateLimiter({
  maxRequests: 25,
  windowMs: 60_000,
  keyPrefix: 'orders',
});

app.use('/api/auth/login', authRateLimiter);
app.use('/api/auth/magic-link', authRateLimiter);
app.use('/api/weddings/*/orders', orderRateLimiter);
app.use('/api/*', optionalAuth);

app.route('/api/auth', authRoutes);
app.route('/api/couple', coupleRoutes);
app.route('/api/admin', adminRoutes);
app.route('/api/webhooks', webhookRoutes);
app.route('/api', publicRoutes);

app.all('/api/*', (c) => c.json({ error: 'API route not found' }, 404));

app.all('*', async (c) => {
  if (c.env.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw as unknown as Parameters<Env['ASSETS']['fetch']>[0]) as unknown as Response;
  }
  return c.text('Static assets binding unavailable', 404);
});

export default {
  fetch: app.fetch,
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runScheduledMaintenance(env));
  },
};
