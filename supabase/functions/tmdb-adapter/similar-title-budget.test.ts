/** A cold title blend has at most three charged attempts, including failures. */
import { assert, assertEquals, assertRejects } from '@std/assert';

import { type BlendEntry, type BlendProvider, fillTitleBlend, MAX_COLD_ATTEMPTS } from './similar-title.ts';

type Opts = { keywords?: boolean; language?: string | null; fail?: 'detail' | 'discover' };

function fake({ keywords = true, language = 'te', fail }: Opts = {}) {
  const calls: { op: string; retries: number }[] = [];
  const entry = (id: number): BlendEntry => ({ id, genre_ids: [18], original_language: 'te' });
  const boom = () => Promise.reject(new Error('TMDB 429'));
  const provider: BlendProvider<BlendEntry> = {
    titleSignals: (patience) => {
      calls.push({ op: 'detail', retries: patience.retries });
      return fail === 'detail' ? boom() : Promise.resolve({
        original_language: language ?? undefined,
        genres: [{ id: 18 }],
        keywords: { keywords: keywords ? [{ id: 7, name: 'college' }] : [] },
        recommendations: { results: [entry(9_000_101)] },
        similar: { results: [] },
      });
    },
    discover: (_filters, patience) => {
      calls.push({ op: 'discover', retries: patience.retries });
      return fail === 'discover' ? boom() : Promise.resolve({ results: [entry(9_000_200 + calls.length)] });
    },
  };
  return { provider, calls };
}

Deno.test('B401: a cold fill makes at most three provider calls, each a single attempt', async () => {
  assertEquals(MAX_COLD_ATTEMPTS, 3);
  const cases: [Opts, string[]][] = [
    [{}, ['detail', 'discover', 'discover']],
    [{ keywords: false }, ['detail', 'discover']],
    [{ keywords: false, language: null }, ['detail']],
  ];
  for (const [opts, ops] of cases) {
    const { provider, calls } = fake(opts);
    const { entries } = await fillTitleBlend(9_000_001, provider);
    assertEquals(calls.map((c) => c.op), ops);
    assert(calls.every((c) => c.retries === 0), 'every provider call must be single-attempt');
    assert(entries.length > 0);
  }
});

Deno.test('B401: a failed call rejects the whole fill and is never retried', async () => {
  const cases: [Opts['fail'], number][] = [['detail', 1], ['discover', 3]];
  for (const [fail, spent] of cases) {
    const { provider, calls } = fake({ fail });
    await assertRejects(() => fillTitleBlend(9_000_001, provider));
    assertEquals(calls.length, spent);
  }
});
