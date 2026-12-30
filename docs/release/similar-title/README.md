# Title-page Similar: a separate, bounded thematic list (#398)

**Status:** built and tested offline. **Not validated against live TMDB or staging.** The
session that built it had no network route to either. Do not turn the switch on in
Production until the live eval below has been run and reviewed.

## What changes

| | Before | After, switch **off** (ships this way) | After, switch **on** |
|---|---|---|---|
| Title page Similar | `similar` facet: TMDB `/recommendations`, TMDB order | `similar_title` facet, a **copy** of `similar`; identical list | `similar_title` facet: blend of recommendations, similar, keyword recall worldwide and in the source language |
| For You, group picks | `similar` | `similar`, untouched | `similar`, untouched |
| Charged provider attempts per cold title page | One plus retries and possible genre lookups | Unchanged via `similar` | At most three. The detail request includes keywords, recommendations and similar titles. Up to two discovery calls follow. Warm reads cost zero. |
| Cache | `similar`, 168 h | plus `similar_title`, 168 h | same |

The blend is `supabase/functions/tmdb-adapter/similar-title.ts`:

- It is reciprocal-rank fusion over the provider lists, plus theme, genre-overlap and
  language signals.
- Language is the smallest weight, and the property tests require that it never beats
  a shared theme.
- No film is named anywhere.

## Deploy (staging first)

1. Apply `20261212000100_a_similar_list_for_the_title_page.sql`. It adds the facet, the
   TTL key and the switch (`similar.title_blend = {"enabled": false}`).
2. Deploy `tmdb-adapter`, which adds the `similar-title` action.
3. Ship the client: Preview OTA first.
   - A client that reaches an adapter without the action gets BG400 and reads `similar`
     exactly as before.
   - With the switch off, the page is unchanged.

## Live eval (required before turning it on)

```sh
TMDB_ACCESS_TOKEN=… node scripts/rec-eval/similar-eval.mjs --out similar-398.md --json similar-398.json
# identity + cached facets for MAD / Happy Days on staging (read-only; refuses the Production ref)
SUPABASE_URL=https://fjxhcbowoxuzulwirzyr.supabase.co SUPABASE_SERVICE_ROLE_KEY=… \
TMDB_ACCESS_TOKEN=… node scripts/rec-eval/similar-eval.mjs --staging --out similar-398-staging.md
```

The report covers the 25 films:

- the identity resolved for each;
- before/after top nines side by side;
- expected hits;
- keyword-, genre- and language-overlap shares;
- how many of the before nine were kept;
- adapter requests per title;
- for every expected title that is missing, whether it is a **recall** miss or a
  **ranking** miss.

Pass bar to turn it on (B403Q, 2026-12-18): the report's **Gates** table, all PASS, and
the script exits non-zero otherwise. Every one of the 25 films carries a label now (#398
had nine), and the gates are:

- **complete**: every film and label resolved by exact title, year and language;
- **within**: MAD → Happy Days and Happy Days → MAD in the first **six** after identity and
  resolution;
- **noNamedRegression**: no label `/recommendations` found is lost, and the name collision
  (MAD ↔ Mad Max: Fury Road) never appears;
- **expectedHits**: the blend finds at least as many labels as before;
- **englishStability**: English films keep at least 6 of 9 on average;
- **crossLanguage**: non-English films average at least one other-language title in nine;
- **coldRequests**: at most 3 adapter requests per cold title (warm reads make none);
- **topicVocabulary**: every synopsis-topic keyword id (`TOPIC_KEYWORDS`) still names its
  topic on TMDB (`/keyword/{id}`); not checked is not passed.

The eval is provider-only. The adapter also has a free, same-language **catalogue** leg
(`media_items` synopses sharing the source's distinctive words, read only when TMDB's own
lists hold almost nothing in the source's language). That is how a film TMDB never tagged
(MAD) is reached from its kin (Happy Days); the eval cannot see it, so prove that direction
on staging. `BlendProvider.catalogue` is optional: a harness without it gets provider-only
recall.

Ranking (B403Q, after live S2): a synopsis sharing several distinctive words with the
source's counts as a shared theme; for a source with fewer than three keywords, a film tied
to it by genre alone, in another language, is `unrelated`; and when TMDB's first nine are
mostly in the source's language, six of them stay in the first nine (`BLEND.retain`), with
one other-language film from them that shares at least a genre kept below the first six
when the blend would show none, for a sparse source too. `why.held`
marks a film placed by that rule rather than by its score.

A **recall** miss also prints what generic retrieval would have needed: shared keyword ids,
shared genres, same language, vote count. Ranking and retrieval are generic (`plotTerms`,
`discoveryPlan` in `similar-title.ts`); no title or pair is named there. The labels are
regression labels only.

## Turn on / off (a config change, no deploy)

```sql
update app_config set value = '{"enabled": true}' where key = 'similar.title_blend';
delete from media_cache where facet = 'similar_title';   -- so the new rule applies now
```

Off is the same with `false`. The delete is safe at any time: the next title-page open
refills the facet, and `similar` is never touched.

## Rollback

- **Kill switch, immediate:** set the switch off and delete the `similar_title` rows, as
  above.
- **Full:** revert the OTA and the adapter, then run
  `docs/release/similar-title/rollback-20261212000100.sql`. It drops the facet and the
  switch and restores the old constraint; `similar` is not touched. It is rehearsed in
  `supabase/tests/similar-title-facet.test.mjs`.
- **Out of order is safe** (IQA round 1, 2026-12-19). An adapter that still has
  `similar-title` against a database without the facet (rolled back, or not yet migrated)
  answers BG400, as an adapter without the action does, and the client reads `similar`.
  Before that fix it answered BG500 and the tab showed its error state. A rollback that
  lands between the adapter's claim and its write is answered the same way (IQA round 2).

## Limitations

- Keyword recall depends on TMDB having keywords for the source. Many regional films have
  few or none. Then the only expansion is one genre-in-language `/discover` leg, which
  carries the lowest weight and no theme credit. It can widen the pool but cannot outrank
  a related provider entry.
- `/discover` is sorted by vote count, so in each leg the most-voted keyword matches win.
  A very obscure kin film can still be missed: that is a recall limit, and the eval
  reports it as one.
- The eval's keyword-overlap share favours the blend by construction. Read the expected
  hits and the side-by-side lists first.
- TV uses the same path (`/discover/tv`), but the eval set is films only.
- With the switch on, a 429 or transport failure stops the fill before a partial list can be cached.
  The claim limits repeat attempts. The built-in genre table leaves unknown genres unnamed.
- The evaluator measures requests around the blend, including any evaluator retries.
  The adapter uses one attempt per call. More than three measured requests fails the gate.
- Resolve expected labels to a single TMDB ID by title, year and original language. A missing
  label or mismatched detail record leaves the run incomplete. Both lists exclude the source,
  IDs flagged as adult on any eligible list, unnamed entries, wrong kinds and duplicate IDs.
