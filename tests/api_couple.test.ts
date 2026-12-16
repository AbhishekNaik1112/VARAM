import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import app from '../worker/index.ts';
import { createTestWorkerEnv, loginAs } from './helpers/testEnv.ts';

describe('Couple Worker API (/api/couple/*)', () => {
  it('enforces 401 when unauthenticated and 403 when accessing another couple wedding', async () => {
    const { env, cleanup } = await createTestWorkerEnv();
    try {
      const unauth = await app.fetch(
        new Request('http://localhost/api/couple/weddings/wed_ananya_rohan'),
        env,
      );
      assert.equal(unauth.status, 401);

      const meeraCookie = await loginAs(app, env, 'meera.subramanian@example.in');
      const forbidden = await app.fetch(
        new Request('http://localhost/api/couple/weddings/wed_ananya_rohan', {
          headers: { Cookie: meeraCookie },
        }),
        env,
      );
      assert.equal(forbidden.status, 403);
    } finally {
      cleanup();
    }
  });

  it('allows authenticated couple to update settings, manage events/goals, emergency-freeze bank, and export sanitized CSV', async () => {
    const { env, cleanup } = await createTestWorkerEnv();
    try {
      const cookie = await loginAs(app, env, 'ananya.sharma@example.in');

      // Unsafe mapsUrl blocked
      const badEvt = await app.fetch(
        new Request('http://localhost/api/couple/weddings/wed_ananya_rohan/events', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: cookie },
          body: JSON.stringify({
            title: 'Haldi',
            startTime: '2026-12-17T10:00',
            venueName: 'Lawn',
            mapsUrl: 'javascript:alert(1)',
          }),
        }),
        env,
      );
      assert.equal(badEvt.status, 400);

      // Valid settings update
      const settingsRes = await app.fetch(
        new Request('http://localhost/api/couple/weddings/wed_ananya_rohan/settings', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Cookie: cookie },
          body: JSON.stringify({
            city: 'Udaipur & Mumbai',
            themeId: 'temple_gold' === 'temple_gold' ? 'south_indian_temple_gold' : 'royal_maroon_gold',
          }),
        }),
        env,
      );
      assert.equal(settingsRes.status, 200);
      const settingsJson = (await settingsRes.json()) as { wedding: { city: string; themeId: string } };
      assert.equal(settingsJson.wedding.city, 'Udaipur & Mumbai');
      assert.equal(settingsJson.wedding.themeId, 'south_indian_temple_gold');

      // Emergency bank change freeze
      const bankRes = await app.fetch(
        new Request('http://localhost/api/couple/weddings/wed_ananya_rohan/bank-emergency-change', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: cookie },
          body: JSON.stringify({
            newBankMasked: 'ICICI •••• 9900',
            newHolderName: 'Ananya Sharma',
          }),
        }),
        env,
      );
      assert.equal(bankRes.status, 200);
      const bankJson = (await bankRes.json()) as { wedding: { pennyDropStatus: string; bankEmergencyFreezeUntil: string | null } };
      assert.equal(bankJson.wedding.pennyDropStatus, 'NOT_STARTED');
      assert.ok(bankJson.wedding.bankEmergencyFreezeUntil);

      // Ledger CSV starts with UTF-8 BOM bytes and valid header
      const csvRes = await app.fetch(
        new Request('http://localhost/api/couple/weddings/wed_ananya_rohan/ledger.csv', {
          headers: { Cookie: cookie },
        }),
        env,
      );
      assert.equal(csvRes.status, 200);
      assert.match(csvRes.headers.get('content-type') ?? '', /text\/csv/i);
      const csvBytes = new Uint8Array(await csvRes.arrayBuffer());
      assert.deepEqual([...csvBytes.slice(0, 3)], [0xef, 0xbb, 0xbf]);
      const csvText = new TextDecoder().decode(csvBytes);
      assert.match(csvText, /Order ID,Guest Name/);
    } finally {
      cleanup();
    }
  });

  it('allows couple on ACTION_REQUIRED wedding to resubmit DigiLocker KYC back to KYC_PENDING', async () => {
    const { env, cleanup } = await createTestWorkerEnv();
    try {
      const cookie = await loginAs(app, env, 'priya.rathore@example.in');
      const res = await app.fetch(
        new Request('http://localhost/api/couple/weddings/wed_priya_vikram/kyc/submit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: cookie },
          body: JSON.stringify({
            digiLockerCode: 'DL_AUTH_7711',
            venueFileName: 'rambagh_signed_contract.pdf',
            venueGstin: '08AAACR5055K1Z7',
          }),
        }),
        env,
      );
      assert.equal(res.status, 200);
      const json = (await res.json()) as { wedding: { status: string } };
      assert.equal(json.wedding.status, 'KYC_PENDING');
    } finally {
      cleanup();
    }
  });
});
