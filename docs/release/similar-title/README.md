# Title-page Similar: a separate, bounded thematic list (#398)

**Status:** built and tested offline. **Not validated against live TMDB or staging.** The
session that built it had no network route to either. Do not turn the switch on in
Production until the live eval below has been run and reviewed.

## What changes

| | Before | After, switch **off** (ships this way) | After, switch **on** |
|---|---|---|---|
| Title page Similar | `similar` facet: TMDB `/recommendations`, TMDB order | `similar_title` facet, a **copy** of `similar`; identical list | `similar_title` facet: blend of recommendations, similar, keyword recall worldwide and in the source language |
| For You, group picks | `similar` | `similar`, untouched | `similar`, untouched |
| Provider requests per cold title page | 1 | 1 (via `similar`; a warm `similar` costs 0) | at most 3 logical requests (detail with appended keywords, recommendations and similar, plus up to two `/discover`), pinned for films and series by `similar-title.test.ts`. Shared with every action: a 429 retry is a charged attempt, and an unknown genre id fetches the two genre lists once per isolate |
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

Every flag and variable is checked before the first request (IQA round 1, 2026-12-19): an
unknown flag, a missing `--out`/`--json` value, missing TMDB credentials, or a `--staging`
target that is not exactly the staging project (or a local Supabase) exits 2 having spent
nothing. Production is refused by its ref in the URL in any letter case, and by the `ref`
claim of a legacy JWT key whatever the URL says. No secret value is printed, written to the
report or written to the JSON; a film that fails is reported as that film's row and the run
carries on.

The report covers the 25 films:

- the identity resolved for each;
- before/after top nines side by side;
- expected hits;
- keyword-, genre- and language-overlap shares, with the same-language share also split
  by English and non-English sources (IQA round 2), so English films, where nearly every
  candidate shares the language, cannot mask a regional list crowding into its own;
- how many of each top nine both keyword legs recalled (marked `‡`; `why.legs` in the JSON
  names every list that carried an entry), which is where a `keywordLanguage` retune would
  start;
- how many of the before nine were kept;
- adapter requests per title;
- for every expected title that is missing, whether it is a **recall** miss (not in the
  blend's pool; the report adds whether page 2 of recommendations or similar has it) or a
  **ranking** miss (in the pool, below the nine);
- each identity's confidence. An identity found outside the film's language is flagged
  `unverified` and left out of every aggregate, because it is probably another film.

Pass bar to turn it on:

- MAD → Happy Days and Happy Days → MAD are in the nine; if not, the report says recall
  or ranking, and that becomes the documented blocker;
- no named regression elsewhere;
- mainstream English films keep at least 6 of 9 on average;
- same-language share does not jump to 9/9 for non-English films that had
  cross-language kin before.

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
  `supabase/tests/similar-title-facet.test.mjs`, including a second run.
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
- TV uses the same path (`/discover/tv`; a series' keywords arrive as `keywords.results`,
  a film's as `keywords.keywords`), pinned offline by `similar-title.test.ts`. The eval set
  is films only, so the series list has not been judged live.
- A failed `/discover` leg fails the call (BG502, or BG429 at the hourly ceiling) instead of
  caching a list without its recall for a week for every reader; the two-minute claim
  expires and the next open asks again.
- The keyword-in-language leg carries the same list weight as the worldwide leg. Its
  entries also get the language bonus, so a full in-language leg can crowd the nine; the
  live eval's same-language share is the check on that, and the weights are not tuned
  offline.
