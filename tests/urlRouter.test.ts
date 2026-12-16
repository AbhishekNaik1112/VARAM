import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildAppPath, parseAppRoute } from '../src/utils/urlRouter.ts';

const SAMPLE_WEDDINGS = [
  { id: 'wed_ananya_rohan', slug: 'ananya-weds-rohan' },
  { id: 'wed_meera_karthik', slug: 'meera-weds-karthik' },
];

describe('Shareable URL Router (/:slug, /couple, /admin)', () => {
  it('parses root, wedding slug, couple, and admin routes accurately', () => {
    assert.deepEqual(parseAppRoute('/', SAMPLE_WEDDINGS), {
      surface: 'guest',
      weddingId: null,
    });
    assert.deepEqual(parseAppRoute('/ananya-weds-rohan', SAMPLE_WEDDINGS), {
      surface: 'guest',
      weddingId: 'wed_ananya_rohan',
    });
    assert.deepEqual(parseAppRoute('/meera-weds-karthik/', SAMPLE_WEDDINGS), {
      surface: 'guest',
      weddingId: 'wed_meera_karthik',
    });
    assert.deepEqual(parseAppRoute('/couple', SAMPLE_WEDDINGS), {
      surface: 'couple',
      weddingId: null,
    });
    assert.deepEqual(parseAppRoute('/couple/meera-weds-karthik', SAMPLE_WEDDINGS), {
      surface: 'couple',
      weddingId: 'wed_meera_karthik',
    });
    assert.deepEqual(parseAppRoute('/admin', SAMPLE_WEDDINGS), {
      surface: 'admin',
      weddingId: null,
    });
    assert.deepEqual(parseAppRoute('/unknown-path', SAMPLE_WEDDINGS), {
      surface: 'guest',
      weddingId: null,
    });
  });

  it('builds canonical shareable URLs for guest, couple, and admin surfaces', () => {
    assert.equal(buildAppPath('guest', 'ananya-weds-rohan'), '/ananya-weds-rohan');
    assert.equal(buildAppPath('couple', 'ananya-weds-rohan'), '/couple/ananya-weds-rohan');
    assert.equal(buildAppPath('admin', 'ananya-weds-rohan'), '/admin');
  });
});
