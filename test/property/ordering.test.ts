import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { fromBeeline } from '../../src/hub/adapters/beeline';
import { req, roles, setup } from '../helpers/fixtures';

/**
 * Whatever order a VMS delivers its notifications in, and however often it repeats them, the hub
 * ends with the state of the highest revision.
 */
describe('delivery order does not matter', () => {
  it('any permutation with duplicates converges on the latest revision', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.integer({ min: 1, max: 40 }), { minLength: 1, maxLength: 6 }),
        fc.boolean(),
        fc.array(fc.nat(), { maxLength: 20 }),
        async (heads, cancelLast, noise) => {
          const revs = heads.map((h, i) => req(i + 1, { positions: h }));
          if (cancelLast) revs.push(req(revs.length + 1, { status: 'CANCELLED' }));
          const sent = [...revs, ...noise.map((n) => revs[n % revs.length])];
          // deterministic shuffle from the noise
          for (let i = sent.length - 1; i > 0; i--) {
            const j = (noise[i % Math.max(noise.length, 1)] ?? i) % (i + 1);
            [sent[i], sent[j]] = [sent[j], sent[i]];
          }
          const { hub, store } = setup();
          await hub.receive(sent.map((r) => fromBeeline('acme', r, roles, 0)));
          const all = await store.list();
          expect(all).toHaveLength(1);
          if (cancelLast) expect(all[0].status).toBe('CANCELLED');
          else expect(all[0]).toMatchObject({ status: 'OPEN', headcount: heads[heads.length - 1], externalVersion: heads.length });
        },
      ),
      { numRuns: 300 },
    );
  });
});
