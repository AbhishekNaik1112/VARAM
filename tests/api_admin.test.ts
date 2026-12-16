import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import app from '../worker/index.ts';
import { createTestWorkerEnv, loginAs } from './helpers/testEnv.ts';

describe('Admin Worker API (/api/admin/*)', () => {
  it('rejects non-admin users with 403 and returns full overview to ADMIN', async () => {
    const { env, cleanup } = await createTestWorkerEnv();
    try {
      const coupleCookie = await loginAs(app, env, 'ananya.sharma@example.in');
      const forbidden = await app.fetch(
        new Request('http://localhost/api/admin/overview', {
          headers: { Cookie: coupleCookie },
        }),
        env,
      );
      assert.equal(forbidden.status, 403);

      const adminCookie = await loginAs(app, env, 'ops@shagunsetu.example.in');
      const ok = await app.fetch(
        new Request('http://localhost/api/admin/overview', {
          headers: { Cookie: adminCookie },
        }),
        env,
      );
      assert.equal(ok.status, 200);
      const json = (await ok.json()) as {
        weddings: unknown[];
        exceptions: Array<{ id: string; status: string }>;
        kycDocuments: unknown[];
      };
      assert.equal(json.weddings.length, 6);
      assert.equal(json.exceptions.filter((e) => e.status === 'OPEN').length, 5);
      assert.ok(json.kycDocuments.length > 0);
    } finally {
      cleanup();
    }
  });

  it('approves KYC_PENDING wedding to LIVE and resolves PENDING_REFUND_REQUEST exception syncing order status', async () => {
    const { env, cleanup } = await createTestWorkerEnv();
    try {
      const adminCookie = await loginAs(app, env, 'ops@shagunsetu.example.in');

      const approveRes = await app.fetch(
        new Request('http://localhost/api/admin/weddings/wed_divya_arjun/kyc/approve', {
          method: 'POST',
          headers: { Cookie: adminCookie },
        }),
        env,
      );
      assert.equal(approveRes.status, 200);
      const approveJson = (await approveRes.json()) as { wedding: { status: string; paVendorId: string | null } };
      assert.equal(approveJson.wedding.status, 'LIVE');
      assert.ok(approveJson.wedding.paVendorId);

      // exc_2 is PENDING_REFUND_REQUEST on Meera & Karthik's order
      const excRes = await app.fetch(
        new Request('http://localhost/api/admin/exceptions/exc_2/resolve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
          body: JSON.stringify({ resolutionNote: 'Approved typo refund via PA dashboard' }),
        }),
        env,
      );
      assert.equal(excRes.status, 200);
      const excJson = (await excRes.json()) as {
        exception: { status: string };
        syncedOrder: { status: string } | null;
      };
      assert.equal(excJson.exception.status, 'RESOLVED');
      assert.equal(excJson.syncedOrder?.status, 'REFUNDED');
    } finally {
      cleanup();
    }
  });
});
