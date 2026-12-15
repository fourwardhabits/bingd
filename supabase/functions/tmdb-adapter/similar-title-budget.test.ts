/** A cold title blend has at most three charged attempts, including failures. */
import { assert, assertEquals, assertRejects } from '@std/assert';

import { type BlendEntry, type BlendProvider, fillTitleBlend, MAX_COLD_ATTEMPTS } from './similar-title.ts';

type Opts = { recs?: BlendEntry[]; kind?: 'movie' | 'tv'; detailId?: number; keywords?: boolean; language?: string | null; fail?: 'detail' | 'discover' };

function fake({ keywords = true, language = 'te', fail, detailId = 9_000_001, recs, kind = 'movie' }: Opts = {}) {
  const calls: { op: string; retries: number }[] = [];
  const entry = (id: number): BlendEntry => ({ id, title: `T${id}`, genre_ids: [18], original_language: 'te' });
  const boom = () => Promise.reject(new Error('TMDB 429'));
  const provider: BlendProvider<BlendEntry> = {
    kind,
    titleSignals: (patience) => {
      calls.push({ op: 'detail', retries: patience.retries });
      return fail === 'detail' ? boom() : Promise.resolve({
        id: detailId,
        original_language: language ?? undefined,
        genres: [{ id: 18 }],
        keywords: { keywords: keywords ? [{ id: 7, name: 'college' }] : [] },
        recommendations: { results: recs ?? [entry(9_000_101)] },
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

Deno.test('B401: a detail for another id is refused before any discovery or cache write', async () => {
  const { provider, calls } = fake({ detailId: 9_000_900 });
  await assertRejects(() => fillTitleBlend(9_000_001, provider), Error, 'was requested');
  assertEquals(calls.map((c) => c.op), ['detail']);
});

const named = (id: number, extra: Partial<BlendEntry> = {}): BlendEntry =>
  ({ id, title: `T${id}`, genre_ids: [18], original_language: 'te', ...extra });

Deno.test('B401: only named rows of the route kind are blended and cached', async () => {
  const recs = [
    named(9_000_301), named(9_000_302, { title: ' ' }), named(9_000_303, { title: undefined }),
    named(9_000_304, { media_type: 'tv' }), named(9_000_305, { media_type: 'person' }), named(9_000_306, { media_type: 'movie' }),
  ];
  const movie = fake({ keywords: false, language: null, recs });
  assertEquals((await fillTitleBlend(9_000_001, movie.provider)).entries.map((r) => r.id), [9_000_301, 9_000_306]);
  const tv = fake({ keywords: false, language: null, kind: 'tv', recs: [named(9_000_401, { title: undefined, name: 'Series' }), named(9_000_402)] });
  assertEquals((await fillTitleBlend(9_000_001, tv.provider)).entries.map((r) => r.id), [9_000_401]);
});

Deno.test('B401: a same-kind adult flag removes the id even when nameless; another kind does not', async () => {
  const recs = [
    named(9_000_501), { id: 9_000_501, adult: true }, named(9_000_502),
    named(9_000_503), { id: 9_000_503, adult: true, media_type: 'tv' },
  ];
  const { provider } = fake({ keywords: false, language: null, recs });
  assertEquals((await fillTitleBlend(9_000_001, provider)).entries.map((r) => r.id), [9_000_502, 9_000_503]);
});

Deno.test('B401: an id whose rows disagree on original language is omitted; aliases, years, gaps, case and other kinds are not conflicts', async () => {
  // fake(): detail, then /discover global -> 9_000_202 ('te'), language leg -> 9_000_203 ('te').
  const recs = [
    named(9_000_202, { original_language: 'en' }),
    named(9_000_601), named(9_000_601, { title: 'Alias', release_date: '1999-01-01' } as Partial<BlendEntry>),
    named(9_000_602), named(9_000_602, { original_language: undefined }), named(9_000_602, { original_language: ' TE ' }),
    named(9_000_603), { id: 9_000_603, name: 'Series', original_language: 'ko', media_type: 'tv' },
  ];
  const { provider } = fake({ recs });
  const ids = (await fillTitleBlend(9_000_001, provider)).entries.map((r) => r.id);
  assert(!ids.includes(9_000_202), 'conflicting language must be omitted');
  for (const id of [9_000_203, 9_000_601, 9_000_602, 9_000_603]) assert(ids.includes(id), `${id} wrongly omitted`);
});
